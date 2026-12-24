// MOTO HUNTER - diagnostics, part 2 (loaded after the game and the campaign; checkup.js, capture.js and playlog.js follow)
/* ============================================================================
   Finds out what the game is doing and what is wrong with it. It hooks into the game from outside by wrapping its functions, so the
   game files know nothing about it and the game still runs if this folder is missing.

     1. Black box: always running. Remembers the last minute of frames, what each part of the game cost, stutters and their likely cause
     2. Checks: once a second, looks for things that should never happen (riders under the ground, broken numbers, memory that keeps growing)
     3. Controllers: what the controller really sends, what the game makes of it, and a log of every move
     4. On-screen readout (F3): performance, ride, controller
     5. Marks (F8): a picture and the state of the game at the moment something looked wrong
     6. Reports: everything above as text to paste, or as a file
     7. Benchmark: fixed rides, each frame timed to the end, and what each graphics feature costs, then pictures and clips (capture.js) and the check-up (checkup.js), all in one run and one file
     8. The Diagnostics page and the Controller test page

   For scripts and tests: DIAG.report() gives everything as an object, DIAG.text() as text, and opening the page with ?benchmark=1 runs
   the benchmark by itself (DIAG.bench.result is set when it is done; &rides=wavy,town,features runs only some of it).
   ========================================================================== */
(() => {
  const D = window.DIAG, $ = id => document.getElementById(id);
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const secs = () => r1(performance.now() / 1000);
  const safe = (f, or) => { try { return f(); } catch (e) { return or; } };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const riding = () => !game.paused && !game.quit;
  const gl = renderer.getContext(), info = renderer.info;

  // ================================================================ 1. BLACK BOX ===============================================================
  // What is timed: [function, name, the function it is part of]. "Your bike" and so on are inside "Physics & riders", so only the main ones add up
  const PARTS = [
    ['pollPad', 'Controller'], ['stepSimulation', 'Physics & riders'],
    ['stepPlayer', 'your bike', 'stepSimulation'], ['updateAiRider', 'other riders', 'stepSimulation'], ['stepBullets', 'bullets', 'stepSimulation'], ['stepWarehouse', 'warehouse', 'stepSimulation'], ['CAMP.step', 'mission', 'stepSimulation'],
    ['CAMP.frame', 'Story effects'], ['updateHud', 'Gauges'], ['updateAiSound', 'Engine sounds'], ['updateFileMusic', 'Music'], ['updateWeaponVisuals', 'Smoke, sparks, health bars'],
    ['updateTerrain', 'Ground shape'], ['updateGroundDetail', 'Grass and rocks'], ['trailPool.update', 'Wheel tracks'], ['applySky', 'Sky colors'], ['updateHillShadow', 'Hill shadows'], ['updateEnvMap', 'Reflections'],
    ['renderMainScene', 'Drawing'], ['drawMirror', 'Mirror'], ['renderWorkshop', 'Drawing (garage)'],
  ].map(([fn, name, inside]) => ({ fn, name, inside: inside || null, now: 0, total: 0, worst: 0, recent: 0 }));
  const partOf = fn => PARTS.find(p => p.fn === fn);

  // Puts `make(original)` in place of a game function. Works because the game's functions are plain globals, looked up each time they are called
  function hook(fn, make) {
    const [a, b] = fn.split('.'), host = b ? (a === 'CAMP' ? CAMP : a === 'trailPool' ? trailPool : null) : window, key = b || a;
    if (!host || typeof host[key] !== 'function') return false;
    host[key] = make(host[key]);
    return true;
  }
  for (const p of PARTS) hook(p.fn, real => function (...a) {
    const t = performance.now();
    try { return real.apply(this, a); } finally { p.now += performance.now() - t; }
  });

  const RING = 3600;                                       // a minute at 60 frames a second
  const ring = { n: 0, ms: new Float32Array(RING), js: new Float32Array(RING), gpu: new Float32Array(RING), calls: new Uint16Array(RING), tris: new Uint32Array(RING), ride: new Uint8Array(RING) };
  const box = { frames: 0, stutters: [], stutterCount: 0, median: 16.7, lostMs: 0, realMs: 0, loads: [], events: [], memory: [], lastNow: 0, lastJs: 0, hidden: 0, programs: 0, textures: 0, geometries: 0, steps: 0, loaded: false };
  D.box = box; D.ring = ring;
  document.addEventListener('visibilitychange', () => { box.hidden = performance.now(); });
  window.addEventListener('focus', () => { box.hidden = performance.now(); });
  info.autoReset = false;                                  // counted per frame, not per pass (one frame draws the shadow maps, the reflections and the picture)
  const realRender = renderer.render;                      // ...but three.js also uses this counter to see which shapes changed since the last pass, so it still has to go up with every pass
  renderer.render = function (...a) { info.render.frame++; return realRender.apply(this, a); };

  // Graphics card time: only some browsers tell (Chrome on a computer does). Read back a few frames later
  const gpuTimer = { ext: renderer.capabilities.isWebGL2 ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null, wait: [], free: [], last: 0, on: false };
  hook('renderMainScene', real => function () {
    const g = gpuTimer, use = g.on && g.ext && g.wait.length < 8;
    if (!use) return real();
    const q = g.free.pop() || gl.createQuery();
    gl.beginQuery(g.ext.TIME_ELAPSED_EXT, q);
    try { return real(); } finally { gl.endQuery(g.ext.TIME_ELAPSED_EXT); g.wait.push(q); }
  });
  function readGpuTimer() {
    const g = gpuTimer; if (!g.ext || !g.wait.length) return;
    const q = g.wait[0];
    if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
    g.wait.shift(); g.free.push(q);
    if (!gl.getParameter(g.ext.GPU_DISJOINT_EXT)) g.last = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
  }

  hook('animate', real => function (now = performance.now()) {
    const t = performance.now();
    for (const p of PARTS) p.now = 0;
    info.reset(); box.loaded = false;
    try { real(now); } finally { endFrame(now, performance.now() - t); }
  });
  function endFrame(now, js) {
    const ms = now - box.lastNow, away = performance.now() - box.hidden < 1500 || document.hidden, first = !box.lastNow;
    box.lastNow = now;
    readGpuTimer();
    if (!first && !away && ms > 0) {
      // Frame `ms` ago is the time since the last frame started, so what made it long is the work of the LAST frame
      const i = ring.n++ % RING;
      ring.ms[i] = ms; ring.js[i] = box.lastJs; ring.gpu[i] = gpuTimer.last; ring.calls[i] = Math.min(65535, info.render.calls); ring.tris[i] = info.render.triangles; ring.ride[i] = riding() ? 1 : 0;
      if (riding()) { box.realMs += ms; box.lostMs += Math.max(0, ms - MAX_FRAME_TIME * 1000); noteStutter(ms); }
      box.frames++;
      if (riding() && !D.bench.running) for (const f of D.onFrame) f(ms);
      for (const p of PARTS) { p.total += p.now; p.recent += p.now * 0.05 - p.recent * 0.05; if (p.now > p.worst) p.worst = p.now; }
    }
    box.lastJs = js;
    box.lastParts = PARTS.filter(p => p.now > 0.5).sort((a, b) => b.now - a.now).map(p => ({ name: p.name, inside: p.inside, ms: r1(p.now) }));
    box.last = { programs: info.programs ? info.programs.length : 0, textures: info.memory.textures, geometries: info.memory.geometries, loaded: box.loaded };
    if (now - tick.t > 1000) { tick.t = now; everySecond(); }
    if (now - tick.draw > 160) { tick.draw = now; drawReadout(); if (game.page === 'padtest') drawPadTest(); }
  }
  const tick = { t: 0, draw: 0 };

  // A stutter: a frame that took much longer than the ones around it. The cause is a best guess from what the game was doing in it
  let seen = { programs: 0, textures: 0, geometries: 0 };
  function noteStutter(ms) {
    const l = box.last; if (!l) return;
    const grew = { programs: l.programs - seen.programs, textures: l.textures - seen.textures, geometries: l.geometries - seen.geometries };
    seen = l;
    if (ms < 45 || ms < box.median * 2.2) return;
    box.stutterCount++;
    const parts = box.lastParts || [], top = parts.find(p => !p.inside), js = box.lastJs;
    const why = l.loaded ? 'loading a level or mission' : grew.programs > 0 ? grew.programs + ' new shader(s) prepared' : js < ms * 0.4 ? 'not the game code: the graphics card, or the browser itself (such as clearing memory)'
      : grew.textures > 0 ? grew.textures + ' new picture(s) sent to the graphics card' : grew.geometries > 5 ? grew.geometries + ' new shapes sent to the graphics card' : top ? top.name : 'unknown';
    box.stutters.push({ t: secs(), ms: Math.round(ms), js: r1(js), why, parts: parts.slice(0, 4).map(p => p.name + ' ' + p.ms).join(', '), where: where() });
    if (box.stutters.length > 40) box.stutters.shift();
  }
  for (const fn of ['loadLevel', 'startMission', 'playLevel']) hook(fn, real => function (...a) {
    const t = performance.now(); box.loaded = true;
    try { return real.apply(this, a); } finally {
      const ms = performance.now() - t;
      if (ms > 30 && fn !== 'loadLevel') { box.loads.push({ t: secs(), what: (a[0] && a[0].name) || fn, ms: Math.round(ms) }); if (box.loads.length > 20) box.loads.shift(); }
    }
  });
  D.onEvent = []; D.onSecond = []; D.onFrame = [];         // other parts of the diagnostics listen here
  hook('botEvent', real => function (type, msg) { for (const f of D.onEvent) f(type, String(msg)); box.events.push({ t: secs(), type, msg: String(msg).slice(0, 160) }); if (box.events.length > 200) box.events.shift(); return real(type, msg); });

  // Numbers for the frames in the ring that were spent riding
  function frameStats(last = RING) {
    const n = Math.min(ring.n, RING, last), ms = [], js = [], gpu = [], calls = [], tris = [];
    for (let k = 0; k < n; k++) { const i = (ring.n - 1 - k) % RING; if (!ring.ride[i]) continue; ms.push(ring.ms[i]); js.push(ring.js[i]); if (ring.gpu[i]) gpu.push(ring.gpu[i]); calls.push(ring.calls[i]); tris.push(ring.tris[i]); }
    if (!ms.length) return null;
    const slow = [...ms].sort((a, b) => b - a), worst1 = slow.slice(0, Math.max(1, Math.round(slow.length / 100)));
    return { frames: ms.length, seconds: r1(ms.reduce((a, b) => a + b, 0) / 1000), fps: r1(1000 / mean(ms)), low1: r1(1000 / mean(worst1)), worstMs: Math.round(slow[0]), medianMs: r1(slow[slow.length >> 1]), jsMs: r2(mean(js)), gpuMs: gpu.length ? r2(mean(gpu)) : null,
      over17: r1(ms.filter(v => v > 18).length / ms.length * 100), over33: r1(ms.filter(v => v > 35).length / ms.length * 100), draws: Math.round(mean(calls)), triangles: Math.round(mean(tris)) };
  }
  const partTable = () => PARTS.filter(p => p.total / Math.max(1, box.frames) > 0.002 || p.worst > 1).map(p => ({ name: p.name, inside: p.inside ? partOf(p.inside).name : null, ms: r3(p.total / Math.max(1, box.frames)), worst: r1(p.worst) }));

  // ================================================================ 2. CHECKS ==================================================================
  function where() {
    const p = player.state.pos, ms = game.mission;
    if (game.quit) return game.page ? 'title, ' + game.page + ' page' : 'title screen';
    return currentLevel.name + (ms ? ', ' + ms.m.name + (CAMP.run ? ' part ' + (CAMP.run.stage + 1) : '') : '') + ' @ ' + Math.round(p.x) + ',' + Math.round(p.y) + ',' + Math.round(p.z) + (game.paused ? ' (paused)' : '');
  }
  D.where = where;
  const strikes = {};
  function check(id, bad, times, kind, text) {             // only counts as a problem when it is still wrong `times` checks in a row
    strikes[id] = bad ? (strikes[id] || 0) + 1 : 0;
    if (strikes[id] === times) D.problem(kind, text());
  }
  D.check = () => checkWorld();
  function groundAt(x, z, y) { const keep = groundRefY; groundRefY = y; try { return getTerrainHeight(x, z); } finally { groundRefY = keep; } }
  function checkWorld() {
    const all = [player, ...aiRiders];
    all.forEach((r, i) => {
      const s = r.state, v = { x: s.pos.x, y: s.pos.y, z: s.pos.z, 'speed x': s.vel.x, 'speed y': s.vel.y, 'speed z': s.vel.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll, rpm: s.rpm };
      const bad = Object.keys(v).filter(k => typeof v[k] === 'number' && !isFinite(v[k]));
      if (bad.length) D.problem('physics', (r === player ? 'Your bike' : 'A rider') + ' has broken numbers: ' + bad.join(', '));
    });
    const free = !CAMP.cut && !player.dead && !player.bail && !player.state.crashed, p = player.state.pos, c = camera.position;
    check('under', free && p.y < groundAt(p.x, p.z, p.y) - 3, 2, 'physics', () => 'Your bike is under the ground');
    check('camera', !CAMP.cut && c.y < currentLevel.height(c.x, c.z) - 0.5, 2, 'graphics', () => 'The camera is under the ground');
    check('sound', audio.ctx && !audio.muted && audio.ctx.state !== 'running', 4, 'sound', () => 'The browser has the sound switched off (' + audio.ctx.state + ')');
    check('slow', box.realMs > 0 && box.lostMs / box.realMs > 0.15, 3, 'speed', () => 'Frames took so long that the game ran in slow motion');
    box.realMs = box.lostMs = 0;
  }
  hook('spawnBullet', real => function (rider, ...a) {     // a shot with broken numbers never hits a rider, and hits every barricade
    const n = bullets.count, r = real.call(this, rider, ...a), b = bullets;
    if (b.count > n && !isFinite(b.px[n] + b.py[n] + b.pz[n] + b.vx[n] + b.vy[n] + b.vz[n])) D.problem('physics', (rider === player ? 'Your' : 'Enemy') + ' shots have broken numbers, so they can never hit a rider (' + b.caliber[n].name + ')', rider.kind);
    return r;
  });
  let lastMem = 0;
  function noteMemory() {
    const t = performance.now(); if (t - lastMem < 10000) return; lastMem = t;
    const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    const m = { t: secs(), geometries: info.memory.geometries, textures: info.memory.textures, shaders: info.programs ? info.programs.length : 0, heapMB: heap, riders: aiRiders.length, at: currentLevel.id + (game.mission ? '/' + game.mission.m.name : '') };
    box.memory.push(m); if (box.memory.length > 60) box.memory.shift();
    const l = box.memory.slice(-13);                       // two minutes in the same place, growing every single time: something isn't being cleaned up
    for (const k of ['geometries', 'textures']) if (l.length === 13 && l.every((q, i) => !i || (q.at === l[0].at && q[k] > l[i - 1][k])) && l[12][k] - l[0][k] > 60) D.problem('memory', 'The number of ' + k + ' keeps growing (' + l[0][k] + ' to ' + l[12][k] + ' in two minutes)');
  }
  const GL_ERR = { 1280: 'INVALID_ENUM', 1281: 'INVALID_VALUE', 1282: 'INVALID_OPERATION', 1285: 'OUT_OF_MEMORY', 1286: 'INVALID_FRAMEBUFFER_OPERATION' };
  function checkGl() { for (let i = 0; i < 5; i++) { const e = gl.getError(); if (!e) return; if (e !== gl.CONTEXT_LOST_WEBGL) D.problem('graphics', 'WebGL error ' + (GL_ERR[e] || e)); } }
  renderer.domElement.addEventListener('webglcontextlost', () => D.problem('graphics', 'The graphics card dropped the game (WebGL context lost)'));
  renderer.domElement.addEventListener('webglcontextrestored', () => D.problem('graphics', 'The graphics card came back (WebGL context restored)'));
  function everySecond() {
    const n = Math.min(ring.n, 120), l = []; for (let k = 0; k < n; k++) l.push(ring.ms[(ring.n - 1 - k) % RING]);
    if (n) box.median = l.sort((a, b) => a - b)[n >> 1];
    if (riding() && !D.bench.running) { checkWorld(); if (view.mode !== 'off') checkGl(); }      // (asking for WebGL errors makes the graphics card wait, so only with the readout on)
    noteMemory();
    for (const f of D.onSecond) f(riding() && !D.bench.running);
    if (game.page === 'diag') renderPage();
  }

  // ================================================================ 3. CONTROLLERS =============================================================
  // Every move is logged from the moment something leaves its resting place until everything is back: which raw inputs moved, and what the game got from them
  const pads = {}, moves = { test: [], ride: [] };
  D.moves = moves;
  const OUT = PAD_NAMES.concat(['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y']);
  const groupOf = i => i < 17 ? i : i < 19 ? 'left stick' : 'right stick';
  const rawName = (gp, i) => i < gp.buttons.length ? 'button ' + i : 'axis ' + (i - gp.buttons.length);
  const readRaw = gp => [...gp.buttons].map((_, i) => rawBtn(gp, i)).concat([...gp.axes]);
  hook('readPad', real => function (gp) { real(gp); try { logMove(gp); } catch (e) { D.problem('controller', 'Controller log: ' + e.message); } });
  function logMove(gp) {
    const st = padStates[gp.index], raw = readRaw(gp), out = st.btn.concat(st.axes), now = performance.now();
    let p = pads[gp.index];
    if (!p || p.id !== gp.id || p.rest.length !== raw.length) { p = pads[gp.index] = { id: gp.id, rest: raw, outRest: out, last: raw, still: now, move: null }; checkLayout(st, gp); }
    p.raw = raw; p.out = out;
    if (raw.some((v, i) => Math.abs(v - p.last[i]) > 0.02)) { p.still = now; p.last = raw; }
    if (!p.move) {
      if (raw.some((v, i) => Math.abs(v - p.rest[i]) > 0.25)) p.move = { t: now, lo: [...p.rest], hi: [...p.rest], outLo: [...p.outRest], outHi: [...p.outRest], trace: [] };
      else if (now - p.still > 400) { p.rest = raw; p.outRest = out; }
    }
    const m = p.move; if (!m) return;
    raw.forEach((v, i) => { m.lo[i] = Math.min(m.lo[i], v); m.hi[i] = Math.max(m.hi[i], v); });
    out.forEach((v, i) => { m.outLo[i] = Math.min(m.outLo[i], v); m.outHi[i] = Math.max(m.outHi[i], v); });
    const end = m.trace[m.trace.length - 1];
    if (m.trace.length < 90 && (!end || (now - end.t > 25 && raw.some((v, i) => Math.abs(v - end.raw[i]) > 0.02)))) m.trace.push({ t: now, raw, out });
    const home = raw.every((v, i) => Math.abs(v - p.rest[i]) < 0.15), stuck = now - p.still > 2500;
    if (!(home && now - p.still > 80) && !stuck) return;
    const span = (lo, hi, rest) => Math.abs(hi - rest) >= Math.abs(rest - lo) ? hi : lo;
    const sent = raw.map((_, i) => ({ name: rawName(gp, i), from: r2(p.rest[i]), to: r2(span(m.lo[i], m.hi[i], p.rest[i])), path: m.trace.map(q => r2(q.raw[i])) })).filter(q => Math.abs(q.to - q.from) > 0.2);
    const got = out.map((_, i) => ({ name: OUT[i], group: groupOf(i), from: r2(p.outRest[i]), to: r2(span(m.outLo[i], m.outHi[i], p.outRest[i])) })).filter(q => Math.abs(q.to - q.from) > 0.2);
    const groups = new Set(got.map(q => q.group)).size, list = game.page === 'padtest' ? moves.test : moves.ride;
    if (sent.length) list.push({ t: secs(), pad: gp.index, held: r1((now - m.t) / 1000), sent, got: got.map(q => ({ name: q.name, from: q.from, to: q.to })), at: m.trace.map(q => Math.round(q.t - m.t)), note: groups > 1 ? 'reached ' + groups + ' controls' : !groups ? 'the game ignored it' : '', stuck });
    if (list.length > 40) list.shift();
    p.move = null; p.rest = raw; p.outRest = out;
  }
  const srcText = s => !s ? 'nothing' : s.hat !== undefined ? 'axis ' + s.hat + ' (D-pad ' + ['up', 'right', 'down', 'left'][s.d] + ')' : s.b !== undefined ? 'button ' + s.b + (s.mid ? ' (as a stick)' : '') : 'axis ' + s.a + (s.lo !== undefined ? ' (' + s.lo + ' to ' + s.hi + ')' : s.s < 0 ? ' (reversed)' : '') + (s.alt !== undefined ? ' or button ' + s.alt : '');
  const useOf = i => i === PAD_RESERVED ? 'Pause' : i < 17 ? (ACTIONS.find(a => padBindings[a.id] === i) || { label: 'not used' }).label : ['Steer', 'Lean / tilt the glider', 'Camera left / right', 'Camera up / down'][i - 17];
  const layoutTable = st => OUT.map((name, i) => ({ name, from: srcText(i < 17 ? st.layout.btn[i] : st.layout.ax[i - 17]), use: useOf(i) }));
  function checkLayout(st, gp) {                           // two controls fed by the same input can never both be right
    const used = {};
    layoutTable(st).forEach((l, i) => { const s = i < 17 ? st.layout.btn[i] : st.layout.ax[i - 17]; if (!s || s.hat !== undefined) return; const k = s.b !== undefined ? 'button ' + s.b : 'axis ' + s.a + (s.lo === 0 ? (s.hi > 0 ? '+' : '-') : ''); (used[k] = used[k] || []).push(l.name); });
    for (const k in used) if (used[k].length > 1) D.problem('controller', k + ' is read as ' + used[k].join(' and '), gp.id);
  }
  const moveText = m => m.sent.map(q => q.name + ' ' + q.from + ' > ' + q.to).join(', ') + '  =>  ' + (m.got.map(q => q.name + ' ' + q.from + ' > ' + q.to).join(', ') || 'nothing') + (m.note ? '  [' + m.note + ']' : '');
  const thin = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round(i * (a.length - 1) / (n - 1))]);
  const padList = () => safe(() => [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(g => g && g.connected), []);
  function padReport() {
    return padList().map(gp => {
      const st = padStates[gp.index], raw = readRaw(gp);
      return { id: gp.id, slot: gp.index, inUse: pad.slot === gp.index, browserMapping: gp.mapping || 'none', buttons: gp.buttons.length, axes: gp.axes.length, readAs: st ? st.layout.kind : '?', layoutData: st ? st.layout : null, raw: raw.map(r2), layout: st ? layoutTable(st) : [] };
    });
  }

  // ================================================================ 4. ON-SCREEN READOUT =======================================================
  const VIEWS = ['off', 'speed', 'ride', 'pad'];
  const view = { mode: 'off', html: '' };
  const readout = document.createElement('div'); readout.id = 'diag-readout'; readout.innerHTML = '<canvas width="300" height="64"></canvas><pre></pre>'; document.body.appendChild(readout);
  const graph = readout.querySelector('canvas'), gctx = graph.getContext('2d'), readoutText = readout.querySelector('pre');
  function setView(mode) {
    view.mode = VIEWS.includes(mode) ? mode : 'off';
    readout.style.display = view.mode === 'off' ? 'none' : 'block'; graph.style.display = view.mode === 'speed' ? 'block' : 'none';
    gpuTimer.on = view.mode !== 'off'; gpuTimer.last = 0;
    saveSetting('diag.view', view.mode);
    const sel = $('diag-view'); if (sel) sel.value = view.mode;
    drawReadout();
  }
  const pad2 = (s, n) => String(s).padEnd(n), num = (v, n = 6) => String(v).padStart(n);
  function drawGraph() {
    const w = graph.width, h = graph.height, top = 50;     // the graph is 50 ms tall
    gctx.clearRect(0, 0, w, h); gctx.fillStyle = 'rgba(0,0,0,0.35)'; gctx.fillRect(0, 0, w, h);
    for (let k = 0; k < Math.min(w, ring.n); k++) {
      const i = (ring.n - 1 - k) % RING, ms = ring.ms[i], y = Math.min(h, ms / top * h), j = Math.min(y, ring.js[i] / top * h);
      gctx.fillStyle = ms > 35 ? '#ff5a4a' : ms > 18 ? '#ffc04a' : '#6fcf97'; gctx.fillRect(w - 1 - k, h - y, 1, y);
      gctx.fillStyle = 'rgba(20,60,120,0.75)'; gctx.fillRect(w - 1 - k, h - j, 1, j);
    }
    gctx.fillStyle = 'rgba(255,255,255,0.4)'; for (const ms of [16.7, 33.3]) gctx.fillRect(0, h - ms / top * h, w, 1);
  }
  function drawReadout() {
    if (view.mode === 'off') return;
    readoutText.textContent = safe(() => view.mode === 'speed' ? speedText() : view.mode === 'ride' ? rideText() : padText(), 'readout failed');
    if (view.mode === 'speed') drawGraph();
  }
  function speedText() {
    const s = frameStats(300), i = info.memory, L = [];
    if (s) L.push(s.fps + ' FPS   slowest 1%: ' + s.low1 + '   worst ' + s.worstMs + ' ms', 'game code ' + s.jsMs + ' ms   graphics card ' + (s.gpuMs === null ? 'n/a here' : s.gpuMs + ' ms'), 'draws ' + s.draws + '   triangles ' + Math.round(s.triangles / 1000) + 'k');
    else L.push('Start riding to see numbers');
    L.push('textures ' + i.textures + '   shapes ' + i.geometries + '   shaders ' + (info.programs || []).length + (performance.memory ? '   memory ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : ''), '');
    for (const p of PARTS.filter(p => !p.inside && p.recent > 0.02).sort((a, b) => b.recent - a.recent).slice(0, 7)) {
      L.push(pad2(p.name, 27) + num(p.recent.toFixed(2)) + ' ms');
      if (p.fn === 'stepSimulation') for (const q of PARTS.filter(q => q.inside === p.fn && q.recent > 0.05)) L.push('  ' + pad2(q.name, 25) + num(q.recent.toFixed(2)));
    }
    L.push('', 'stutters ' + box.stutterCount + '   problems ' + D.problems.length);
    const last = box.stutters[box.stutters.length - 1]; if (last) L.push('last stutter: ' + last.ms + ' ms, ' + last.why);
    return L.join('\n');
  }
  function rideState() {
    const s = player.state, p = s.pos, g = safe(() => groundAt(p.x, p.z, p.y), 0);
    return { level: currentLevel.id, mission: game.mission ? game.mission.m.name : null, part: CAMP.run ? CAMP.run.stage + 1 : null, timeOfDay: clockText(sky.dayT), x: r1(p.x), y: r1(p.y), z: r1(p.z), aboveGround: r2(p.y - g), mph: r1(Math.hypot(s.vel.x, s.vel.z) * MPH_PER_UNIT), climb: r2(s.vel.y),
      yaw: r2(s.yaw), pitch: r2(s.pitch), roll: r2(s.roll), grounded: !!s.grounded, crashed: !!s.crashed, gear: s.gear, rpm: Math.round(s.rpm || 0), engineOn: !!s.engineOn, bike: player.bike.id, health: Math.round(player.health), gliding: !!player.glider.on,
      camera: { x: r1(camera.position.x), y: r1(camera.position.y), z: r1(camera.position.z), fov: r1(camera.fov), view: viewMode, orbitYaw: r2(camOrbit.yaw), orbitPitch: r2(camOrbit.pitch) }, riders: aiRiders.length };
  }
  function rideText() {
    const s = rideState(), L = [s.level + (s.mission ? ' / ' + s.mission + (s.part ? ' part ' + s.part : '') : '') + '   ' + s.timeOfDay, 'at ' + s.x + ', ' + s.y + ', ' + s.z, s.mph + ' mph   gear ' + s.gear + '   ' + s.rpm + ' rpm', (s.grounded ? 'on the ground' : 'in the air') + '   ' + s.aboveGround + ' up   climb ' + s.climb,
      'pitch ' + s.pitch + '   roll ' + s.roll + '   yaw ' + s.yaw, 'health ' + s.health + (s.crashed ? '   CRASHED' : '') + (s.gliding ? '   gliding' : ''), 'camera orbit ' + s.camera.orbitYaw + ', ' + s.camera.orbitPitch + '   fov ' + s.camera.fov, '', 'riders ' + s.riders];
    const p = player.state.pos;
    for (const r of aiRiders.map(r => ({ r, d: r.state.pos.distanceTo(p) })).sort((a, b) => a.d - b.d).slice(0, 5)) L.push('  ' + num(Math.round(r.d), 5) + ' away   health ' + Math.round(r.r.health) + '   ' + (r.r.ai && (r.r.ai.brain || r.r.ai.mode) || ''));
    L.push('', ...box.events.slice(-5).map(e => e.t + '  ' + e.type + ': ' + e.msg.slice(0, 60)));
    return L.join('\n');
  }
  function padText() {
    const st = padStates[pad.slot], p = pads[pad.slot]; if (!pad.on || !st || !p) return 'No controller found yet\n(press a button on it)';
    const gp = padList().find(g => g.index === pad.slot); if (!gp) return '';
    const L = [pad.id.slice(0, 60), 'read as: ' + st.layout.kind + '   browser: ' + (gp.mapping || 'unknown'), '', 'axes     ' + gp.axes.map((v, i) => i + ':' + v.toFixed(2)).join('  ').replace(/(.{40,}?)  /g, '$1\n         '), 'buttons  ' + ([...gp.buttons].map((_, i) => [i, rawBtn(gp, i)]).filter(b => b[1] > 0).map(b => b[0] + ':' + b[1].toFixed(2)).join('  ') || 'none'), ''];
    L.push('game gets');
    st.btn.concat(st.axes).forEach((v, i) => { if (Math.abs(v) > (i < 17 ? 0 : 0.14)) L.push('  ' + pad2(OUT[i], 15) + num(v.toFixed(2)) + '  ' + useOf(i)); });
    L.push('', 'camera orbit ' + r2(camOrbit.yaw) + ', ' + r2(camOrbit.pitch), '');
    for (const m of moves.ride.slice(-3)) L.push(moveText(m).replace('  =>  ', '\n   => '));
    return L.join('\n');
  }

  // ================================================================ 5. MARKS ===================================================================
  const marks = D.marks = [];
  function picture(w = 960, q = 0.75) {                    // must be drawn and copied in one go: the browser clears the canvas afterwards
    if (game.workshop) renderWorkshop(performance.now()); else renderMainScene();
    const c = renderer.domElement, k = Math.min(1, w / c.width), cv = document.createElement('canvas');
    cv.width = Math.round(c.width * k); cv.height = Math.round(c.height * k);
    cv.getContext('2d').drawImage(c, 0, 0, cv.width, cv.height);
    return { cv, url: cv.toDataURL('image/jpeg', q) };
  }
  function mark() {
    const m = { n: marks.length ? marks[marks.length - 1].n + 1 : 1, t: secs(), where: where(), state: safe(rideState, null), frames: frameStats(300), controls: safe(() => { const c = getKeyboardControls(); for (const k in c) if (typeof c[k] === 'number') c[k] = r2(c[k]); return c; }, null), pads: padReport(), events: box.events.slice(-15), picture: safe(() => picture().url, null) };
    safe(checkGl);
    marks.push(m); if (marks.length > 6) marks.shift();
    toast('Marked problem ' + m.n + '. To send it: pause, Diagnostics, Save report file.');
    return m;
  }
  D.mark = mark;
  let toastEl = null, toastT = 0;
  function toast(text) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'diag-toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = text; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 4200);
  }

  // ================================================================ 6. REPORTS =================================================================
  function device() {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info'), c = renderer.capabilities, size = renderer.getDrawingBufferSize(new THREE.Vector2());
    return { browser: navigator.userAgent, cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null, touch: TOUCH_DEVICE,
      graphicsCard: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), webgl2: !!c.isWebGL2, maxTexture: c.maxTextureSize, precision: c.precision, antialias: gl.getParameter(gl.SAMPLES), gpuTimer: !!gpuTimer.ext,
      window: innerWidth + 'x' + innerHeight, screen: screen.width + 'x' + screen.height, pixelRatio: r2(devicePixelRatio || 1), drawnAt: size.x + 'x' + size.y, quality: GFX_QUALITY + (GFX_PHONE ? ' (phone)' : ' (full)'), sharpness: renderScale, clockStepMs: clockStep() };
  }
  function clockStep() { let best = 1e9; for (let i = 0; i < 5; i++) { const a = performance.now(); let b = a, n = 0; while (b === a && n++ < 2e6) b = performance.now(); if (b > a) best = Math.min(best, b - a); } return r3(best); }      // how fine the browser's clock is (browsers blur it on purpose)
  function settings() {                                    // everything saved on this device except names, saved games and our own notes
    const o = {}; safe(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('dirtbike.') && !/^dirtbike\.(profile\.|players$|lastPlayer$|diag\.)/.test(k)) o[k.slice(9)] = localStorage.getItem(k).slice(0, 2000); } }); return o;
  }
  D.report = (full = false) => {
    let objects = 0; scene.traverse(() => objects++);
    const o = { game: 'Moto Hunter ' + GAME_VERSION, page: location.pathname, made: new Date().toISOString(), openFor: secs(), where: safe(where, '?'), device: device(), settings: settings(), problems: D.problems, earlierProblems: D.earlier,
      frames: frameStats(), parts: partTable(), stutterCount: box.stutterCount, stutters: box.stutters, loads: box.loads, memory: box.memory.slice(-12), sceneObjects: objects, state: safe(rideState, null),
      controllers: padReport(), controllerMoves: { test: moves.test, riding: moves.ride.slice(-15) }, events: box.events.slice(-60), play: D.play ? D.play.data : null, benchmark: D.bench.result || D.bench.saved()[0] || null, marks: marks.map(m => full ? m : Object.assign({}, m, { picture: m.picture ? 'in the report file' : null })) };
    if (full) { const n = Math.min(ring.n, RING), f = []; for (let k = n - 1; k >= 0; k--) { const i = (ring.n - 1 - k) % RING; f.push([r1(ring.ms[i]), r1(ring.js[i]), r1(ring.gpu[i]), ring.calls[i], ring.ride[i]]); } o.lastFrames = { columns: ['ms', 'game code ms', 'graphics ms', 'draws', 'riding'], rows: f }; }
    return o;
  };
  D.text = (o = D.report()) => {
    const L = [], d = o.device, line = (...a) => L.push(...a), head = t => line('', '== ' + t + ' ==');
    line('MOTO HUNTER DIAGNOSTICS', o.game + ' (' + o.page + ')   ' + o.made, 'Where: ' + o.where + '   open for ' + Math.round(o.openFor) + ' s');
    head('Device'); line('Browser: ' + d.browser, 'Graphics: ' + d.graphicsCard + '   WebGL' + (d.webgl2 ? '2' : '1') + '   antialias ' + d.antialias, 'Cores ' + d.cores + '   screen ' + d.screen + ' x' + d.pixelRatio + '   window ' + d.window + '   drawn at ' + d.drawnAt + '   quality ' + d.quality + '   sharpness ' + d.sharpness + '   clock step ' + d.clockStepMs + ' ms');
    head('Problems found (' + o.problems.length + ')');
    if (!o.problems.length) line('none');
    for (const p of o.problems) { line('[' + p.kind + '] ' + p.text + (p.count > 1 ? '   x' + p.count : '') + '   at ' + p.first + ' s, ' + p.where); if (p.extra && p.kind === 'error') line('    ' + p.extra.split('\n').slice(0, 4).join('\n    ')); }
    if (o.earlierProblems.length) { line('From the last time the game was open:'); for (const p of o.earlierProblems.slice(-8)) line('  [' + p.kind + '] ' + p.text + '   ' + p.where); }
    head('Frame rate (last minute of riding)');
    const f = o.frames; if (!f) line('no riding yet'); else line(f.fps + ' FPS over ' + f.seconds + ' s   slowest 1%: ' + f.low1 + ' FPS   worst frame ' + f.worstMs + ' ms', 'game code ' + f.jsMs + ' ms   graphics card ' + (f.gpuMs === null ? 'not measured' : f.gpuMs + ' ms') + '   over 18 ms: ' + f.over17 + '%   over 35 ms: ' + f.over33 + '%   draws ' + f.draws + '   triangles ' + f.triangles);
    if (o.parts.length) { line('Average per frame since the page opened (worst):'); for (const p of o.parts) line((p.inside ? '    ' : '  ') + p.name + ': ' + p.ms + ' ms (' + p.worst + ')'); }
    if (o.stutters.length) { head('Stutters (' + o.stutterCount + ')'); for (const s of o.stutters.slice(-12)) line(s.t + ' s: ' + s.ms + ' ms, game code ' + s.js + ' ms. ' + s.why + (s.parts ? ' (' + s.parts + ')' : '') + '. ' + s.where); }
    if (o.loads.length) line('Loading: ' + o.loads.map(l => l.what + ' ' + l.ms + ' ms').join(', '));
    const m = o.memory; if (m.length) line('Memory: ' + [m[0], m[m.length - 1]].map(q => q.t + ' s: shapes ' + q.geometries + ', textures ' + q.textures + ', shaders ' + q.shaders + (q.heapMB ? ', ' + q.heapMB + ' MB' : '')).join('  ->  ') + '   scene objects ' + o.sceneObjects);
    head('Controllers');
    if (!o.controllers.length) line('none connected');
    for (const c of o.controllers) {
      line(c.id + (c.inUse ? '  (in use)' : ''), 'browser mapping: ' + c.browserMapping + '   ' + c.buttons + ' buttons, ' + c.axes + ' axes   read as: ' + c.readAs, 'now: buttons ' + c.raw.slice(0, c.buttons).join(' ') + '   axes ' + c.raw.slice(c.buttons).join(' '));
      line(c.layout.map(l => l.name + ' = ' + l.from + ' -> ' + l.use).join('; '));
    }
    for (const [k, t] of [['test', 'Moves on the test page'], ['riding', 'Moves while riding']]) if (o.controllerMoves[k].length) { line(t + ' (what it sent => what the game got):'); for (const q of o.controllerMoves[k]) { line('  ' + moveText(q)); if (k === 'test' && (q.sent.length > 1 || q.note)) for (const w of q.sent) line('      ' + w.name + ' over time: ' + thin(w.path, 14).join(' ')); } }
    if (o.play && D.play) { head('Play log'); line(D.play.text(o.play)); }
    if (o.benchmark) { head('Check-up and benchmark'); line(benchText(o.benchmark)); }
    if (o.state) { head('Ride'); line(JSON.stringify(o.state)); }
    if (o.events.length) { head('Last events'); for (const e of o.events.slice(-15)) line(e.t + ' ' + e.type + ': ' + e.msg); }
    for (const k of o.marks) line('', 'MARK ' + k.n + ' at ' + k.t + ' s, ' + k.where + (k.frames ? ', ' + k.frames.fps + ' FPS' : ''), JSON.stringify(k.state));
    head('Settings'); line(Object.keys(o.settings).map(k => k + '=' + o.settings[k]).join('  '));
    return L.join('\n');
  };
  async function copyReport(btn) {
    const text = D.text(); let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-999px'; document.body.appendChild(ta); ta.select(); ok = safe(() => document.execCommand('copy'), false); ta.remove();
    }
    say(btn, ok ? 'COPIED. NOW PASTE IT IN THE CHAT' : 'COPYING IS BLOCKED HERE: USE THE FILE');
  }
  function saveReport(btn) {
    const o = D.report(true); o.text = D.text(o);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' }));
    a.download = 'motohunter-report-' + o.made.slice(0, 16).replace(/[T:]/g, '-') + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    say(btn, 'SAVED TO YOUR DOWNLOADS');
  }
  function say(btn, text) { if (!btn) return; const was = btn.dataset.was || (btn.dataset.was = btn.textContent); btn.textContent = text; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = was; }, 3000); }

  // ================================================================ 7. BENCHMARK ===============================================================
  // The page reloads first, so every run starts from the same clean state, and reloads again afterwards, so nothing it does to the game stays.
  // The rides are the same every time: the bike is steered by the game's own autopilot and time moves 1/60 s per frame however long a frame takes.
  // After each frame it waits until the graphics card has really finished, so the numbers don't stop at the screen's 60 (or 144) a second.
  const bench = D.bench = { running: false, result: null, failed: null, saved: () => safe(() => JSON.parse(loadSetting('diag.bench', '[]')), []) };
  const nextFrame = () => new Promise(k => requestAnimationFrame(k));
  const store = window.saveSetting;
  const levelNamed = id => LEVELS.find(l => l.id === id);
  const riders = n => { aiSlider.value = n; aiSlider.dispatchEvent(new Event('input')); };
  const go = (level, o = {}) => {
    for (const k in bikeChecks) bikeChecks[k].checked = k === 'b125';
    player.bike = BIKES.b125; setBikeDefaultGear('b125'); setGuns([true, false, false], ['mm9', 'mm9', 'mm9'], true);
    riders(o.riders || 0); playLevel(levelNamed(level), true);
    sky.dayT = o.time || 0.5; sky.dayMinutes = 1e6; sky.dirty = true; applySky();
    if (o.at) { placeRider(player, o.at[0], o.at[1], o.at[2] || 0); player.state.pos.y = getTerrainHeight(o.at[0], o.at[1]) + (o.up || 1.3); }
    if (o.speed) { const s = player.state; s.vel.x = Math.sin(s.yaw) * o.speed; s.vel.z = Math.cos(s.yaw) * o.speed; }
    if (o.glide && !player.glider.on) toggleGlider(player);
  };
  const onRoad = s => { const p = roadAt(s); return { at: [p.x, p.z, Math.atan2(p.tx, p.tz)] }; };
  const around = (s, r, n) => Array.from({ length: n }, (_, i) => { const a = s.yaw + Math.PI / 2 + i * 0.5; return [s.pos.x - Math.sin(s.yaw + Math.PI / 2) * r + Math.sin(a) * r, s.pos.z - Math.cos(s.yaw + Math.PI / 2) * r + Math.cos(a) * r]; });      // laps around a circle that starts at the bike
  const story = id => { player.bike = BIKES.b80; setBikeDefaultGear('b80'); riders(0); startMission(MISSIONS.find(m => m.id === id)); if (CAMP.endCut) CAMP.endCut(); };
  const RIDES = [
    { id: 'wavy', name: 'Open hills', set: () => go('wavy'), drive: () => ({ gas: true, gasAmt: 1 }) },
    { id: 'road', name: 'Clan road, giant trees', set: () => go('big', onRoad(420)), auto: () => ({ mode: 'path', i: 0, reach: 14, speed: 30, points: Array.from({ length: 30 }, (_, i) => { const p = roadAt(450 + i * 30); return [p.x, p.z]; }) }) },
    { id: 'fight', name: '8 riders and gunfire', set: () => go('wavy', { riders: 8 }), auto: () => ({ mode: 'approach', i: 0, target: 'any', fire: true, range: 400, speed: 25, stop: 0 }) },
    { id: 'sunset', name: 'Gliding at sunset', set: () => go('big', { time: 0.74, at: [-3000, -3000, 0], up: 500, speed: 45, glide: true }), drive: () => ({ gas: false }) },
    { id: 'night', name: 'Night, lights on', set: () => { go('wavy', { time: 0.95 }); player.lights = true; }, drive: () => ({ gas: true, gasAmt: 0.6 }) },
    { id: 'town', name: 'Saltwell under attack', set: () => story('home'), skip: 6, auto: () => ({ mode: 'path', i: 0, reach: 9, speed: 12, points: around(player.state, 22, 40) }) },
    { id: 'quarry', name: 'Red Quarry at night', set: () => story('quarry'), skip: 2, drive: () => ({ gas: true, gasAmt: 0.4 }) },
  ];
  D.rides = RIDES;
  const _px = new Uint8Array(4);
  const finishGpu = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, _px);
  let clock = 0;
  async function drawFrames(count, o = {}) {               // `still` draws the same moment over and over
    const out = { js: [], all: [], calls: 0, tris: 0, steps: 0 }, t0 = performance.now(), limit = o.limit || 9000;
    while (out.all.length < count && !(performance.now() - t0 > limit && out.all.length >= 20)) {
      const until = performance.now() + 100;
      do {
        clock += 1000 / 60; info.reset(); for (const p of PARTS) p.now = 0;
        const a = performance.now(); frameBody(o.still ? 0 : 1 / 60, 1 / 60, clock, true);
        const b = performance.now(); finishGpu(); const c = performance.now();
        out.js.push(b - a); out.all.push(c - a); out.calls += info.render.calls; out.tris += info.render.triangles;
        if (o.parts) for (const p of PARTS) if (p.now) o.parts[p.name] = (o.parts[p.name] || 0) + p.now;
      } while (performance.now() < until && out.all.length < count);
      await nextFrame();
    }
    return out;
  }
  // Looks at the finished picture: one flat color all over means the graphics failed, whatever the frame rate says
  function looksBlank(cv) {
    const s = document.createElement('canvas'); s.width = 32; s.height = 18; const c = s.getContext('2d'); c.drawImage(cv, 0, 0, 32, 18);
    const d = c.getImageData(0, 0, 32, 18).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return hi - lo < 6;
  }
  async function runRide(ride) {
    const t = performance.now();
    BOT.auto = null; BOT.controls = { gas: false }; if (D.seed) D.seed(7);      // the same luck every time
    ride.set(); game.paused = false;
    const load = performance.now() - t;
    if (ride.auto) { BOT.controls = null; BOT.auto = ride.auto(); } else BOT.controls = ride.drive();
    for (let i = 0; i < (ride.skip || 0) * 144; i++) { stepSimulation(); if (CAMP.cut && CAMP.endCut) CAMP.endCut(); if (i % 400 === 399) await nextFrame(); }
    await surfWait();
    const first = await drawFrames(30);                    // not counted: shaders are prepared and pictures are sent to the graphics card here
    const parts = {}, r = await drawFrames(300, { parts }), n = r.all.length, slow = [...r.all].sort((a, b) => b - a).slice(0, Math.max(3, Math.round(n / 100)));
    const pic = safe(() => picture(480, 0.7), null), blank = pic ? looksBlank(pic.cv) : false;
    if (blank) D.problem('graphics', 'Benchmark: "' + ride.name + '" came out as one flat color');
    checkGl();
    // the last moment of the ride again, with and without the photo textures: what they cost differs from place to place
    let photos = null; if (surfWant.on && surfWant.ready) { const ms = async on => { setPhotoTextures(on); await drawFrames(3, { still: true, limit: 1500 }); return mean((await drawFrames(20, { still: true, limit: 2000 })).all); }; const a = await ms(true), b = await ms(false), c = await ms(true); photos = r2((a + c) / 2 - b); }
    return { photos, id: ride.id, name: ride.name, fps: r1(1000 / mean(r.all)), low1: r1(1000 / mean(slow)), ms: r2(mean(r.all)), js: r2(mean(r.js)), graphics: r2(mean(r.all) - mean(r.js)), draws: Math.round(r.calls / n), triangles: Math.round(r.tris / n), frames: n, loadMs: Math.round(load), firstFrameMs: Math.round(first.all[0]),
      parts: Object.keys(parts).map(k => [k, r3(parts[k] / n)]).filter(p => p[1] > 0.005).sort((a, b) => b[1] - a[1]).slice(0, 10), blank, picture: pic && pic.url };
  }
  // What each graphics feature costs: the same still picture with and without it, in turns, so a slow drift (a warming laptop) cancels out
  const FEATURES = [
    { name: 'Redrawing the shadows', off: () => { dirLight.shadow.autoUpdate = false; }, on: () => { dirLight.shadow.autoUpdate = true; } },
    { name: 'Hill shadows', skip: GFX_PHONE, off: () => { HILL.keep = HILL.amt; HILL.amt = 0; }, on: () => { HILL.amt = HILL.keep; } },
    { name: 'Ground texture, grass and rocks', skip: () => !groundDetail.enabled, off: () => setGroundDetail(false), on: () => setGroundDetail(true) },
    { name: 'Photo textures', skip: () => !surfWant.on || !surfWant.ready, off: () => setPhotoTextures(false), on: () => setPhotoTextures(true) },
    { name: 'Ground grit', skip: () => !groundDetail.grit.value, off: () => setGroundGrit(false), on: () => setGroundGrit(true) },
    { name: 'Sky and clouds', off: () => { skyDome.visible = false; }, on: () => { skyDome.visible = true; } },
    { name: 'Trees, road and buildings', off: () => { roadGroup.visible = warehouseGroup.visible = false; }, on: () => { roadGroup.visible = warehouseGroup.visible = true; } },
    { name: 'Half of the pixels (Sharpness)', off: () => renderer.setPixelRatio(renderScale * Math.SQRT1_2), on: () => renderer.setPixelRatio(renderScale) },
  ];
  async function runFeatures(progress) {
    BOT.auto = null; BOT.controls = { gas: false };
    go('big', onRoad(420)); game.paused = false;
    for (let i = 0; i < 200; i++) stepSimulation();
    await drawFrames(20, { still: true });
    const base = [], list = [], one = async () => { const m = mean((await drawFrames(24, { still: true, limit: 2500 })).all); base.push(m); return m; };
    for (const f of FEATURES) {
      if (typeof f.skip === 'function' ? f.skip() : f.skip) continue;
      progress(f.name);
      let before = await one(), sum = 0;
      for (let k = 0; k < 2; k++) {
        f.off(); await drawFrames(4, { still: true }); const without = mean((await drawFrames(24, { still: true, limit: 2500 })).all);
        f.on(); await drawFrames(4, { still: true }); const after = await one();
        sum += (before + after) / 2 - without; before = after;
      }
      list.push({ name: f.name, ms: r2(sum / 2) });
    }
    const all = mean(base), noise = Math.sqrt(mean(base.map(v => (v - all) ** 2)));
    return { ms: r2(all), noise: r2(noise), list: list.map(l => Object.assign(l, { share: Math.round(l.ms / all * 100) })).sort((a, b) => b.ms - a.ms) };
  }
  async function runBenchmark() {
    if (bench.running) return; bench.running = true;
    const el = $('diag-bench'), status = $('db-status'), bar = $('db-bar'), only = (/[?&]rides=([\w,]+)/.exec(location.search) || [])[1] || D.benchOnly, check = D.checkup, shots = D.pictures;
    const steps = (only ? RIDES.filter(r => only.split(',').includes(r.id)).length : RIDES.length) + (!only || only.includes('features') ? FEATURES.length : 0) + (check ? check.steps(only) : 0) + (shots ? shots.steps(only) : 0); let done = 0;
    const progress = text => { status.textContent = text; bar.style.width = Math.round(done++ / steps * 100) + '%'; };
    el.className = 'on running';
    window.addEventListener('keydown', e => { e.stopImmediatePropagation(); if (e.code === 'Escape') location.reload(); else if (bench.running) e.preventDefault(); }, true);
    window.addEventListener('beforeunload', () => { bench.running = false; });
    window.animate = () => {}; window.pollPad = () => {};      // the benchmark draws every frame itself, and ignores the controller
    window.saveSetting = () => {}; BOT.on = true; BOT.god = true; setView('off');
    safe(() => { mirror.mode = 0; });                            // (no rear-view mirror: it would draw everything twice)
    const res = { version: GAME_VERSION, date: new Date().toISOString(), device: device(), rides: [], features: null, screenHz: null, tabHidden: false };
    document.addEventListener('visibilitychange', () => { if (bench.running) res.tabHidden = true; });
    try {
      status.textContent = 'Measuring your screen';
      const ts = []; for (let i = 0; i < 50; i++) ts.push(await nextFrame());
      const gaps = ts.slice(10).map((t, i) => t - ts[i + 9]).sort((a, b) => a - b); res.screenHz = Math.round(1000 / gaps[gaps.length >> 1]);
      for (const ride of RIDES) {
        if (only && !only.split(',').includes(ride.id)) continue;
        progress(ride.name);
        await nextFrame();
        try { res.rides.push(await runRide(ride)); } catch (e) { D.problem('error', 'Benchmark: "' + ride.name + '" stopped: ' + e.message, e.stack); }
      }
      if (!only || only.split(',').includes('features')) res.features = await runFeatures(name => progress('Cost of: ' + name));
      if (shots && shots.steps(only)) res.shots = await shots.run(progress);
      if (check && (!only || /glitches|missions|roads|sound/.test(only))) res.check = await check.run(only, progress);      // (last, because it draws at a small size)
    } catch (e) { bench.failed = e.message; D.problem('error', 'Benchmark stopped: ' + e.message, e.stack); }
    if (res.rides.length) {
      res.fps = r1(Math.exp(mean(res.rides.map(r => Math.log(r.fps)))));                     // the geometric mean: every ride counts the same
      const old = bench.saved(), like = old.find(o => o.device && o.device.drawnAt === res.device.drawnAt && o.device.quality === res.device.quality && o.rides.length === res.rides.length);
      if (like) res.before = { version: like.version, date: like.date, fps: like.fps, rides: like.rides.map(r => ({ id: r.id, fps: r.fps })) };
      const last = old.find(o => o.check); if (last && res.check) for (const f of res.check.findings) f.fresh = !last.check.findings.some(q => q.text === f.text);
      store('diag.bench', JSON.stringify([slim(res), ...old].slice(0, 5)));
    }
    bench.running = false; bench.result = res;
    showBench(res);
  }
  const slim = r => Object.assign({}, r, { before: undefined, shots: undefined, check: D.checkup ? D.checkup.slim(r.check) : undefined, rides: r.rides.map(q => Object.assign({}, q, { picture: undefined })) });
  const pct = (now, was) => { const p = Math.round((now / was - 1) * 100); return (p > 0 ? '+' : '') + p + '%'; };
  function verdict(r) {
    const js = mean(r.rides.map(q => q.js)), g = mean(r.rides.map(q => q.graphics)), worst = [...r.rides].sort((a, b) => a.fps - b.fps)[0];
    return 'Slowest ride: ' + worst.name + ' (' + worst.fps + ' FPS). ' + (g > js * 1.5 ? 'The graphics card is what limits the frame rate.' : js > g * 1.5 ? 'The game code (processor) is what limits the frame rate.' : 'The processor and the graphics card are about equally busy.');
  }
  function benchText(r) {
    const check = r.check && D.checkup ? '\n' + D.checkup.text(r.check) : '';
    const shots = r.shots ? '\nTook ' + r.shots.files.length + ' pictures and clips in ' + r.shots.seconds + ' seconds' + (r.shots.failed.length ? '. Did not work: ' + r.shots.failed.join(', ') : '') : '';
    if (!r.rides.length) return (shots + check).trim() || 'did not finish';
    const L = [r.fps + ' FPS overall   version ' + r.version + '   ' + r.date + '   drawn at ' + r.device.drawnAt + '   screen ' + r.screenHz + ' Hz' + (r.tabHidden ? '   (the tab was hidden for a while)' : ''), verdict(r)];
    if (r.before) L.push('Last time (' + r.before.version + '): ' + r.before.fps + ' FPS, now ' + pct(r.fps, r.before.fps));
    for (const q of r.rides) L.push('  ' + q.name + ': ' + q.fps + ' FPS (slowest 1%: ' + q.low1 + ')   game code ' + q.js + ' ms, graphics ' + q.graphics + ' ms   draws ' + q.draws + ', triangles ' + q.triangles + '   load ' + q.loadMs + ' ms, first frame ' + q.firstFrameMs + ' ms' + (typeof q.photos === 'number' ? '   photo textures ' + q.photos + ' ms' : '') + (q.blank ? '   BLANK PICTURE' : ''), '      ' + q.parts.map(p => p[0] + ' ' + p[1]).join(', '));
    if (r.features) L.push('What each feature costs (of ' + r.features.ms + ' ms, give or take ' + r.features.noise + '): ' + r.features.list.map(f => f.name + ' ' + f.ms + ' ms').join(', '));
    return L.join('\n') + shots + check;
  }
  function showBench(r) {
    const el = $('diag-bench'); el.className = 'on';
    const pics = r.shots && r.shots.files.length ? D.pictures.html(r) : ''; $('db-shots').style.display = pics ? '' : 'none'; $('db-save').style.display = pics ? 'none' : '';
    const send = pics ? D.pictures.send(r) : '', check = (r.check ? D.checkup.html(r.check) : '') + (D.play ? D.play.html() : '');
    if (!r.rides.length) { $('db-out').innerHTML = r.check || pics ? send + (r.check ? check : '') + pics : '<p>The check-up could not run: ' + esc(bench.failed || 'unknown reason') + '</p>'; return; }
    const was = id => { const o = r.before && r.before.rides.find(q => q.id === id); return o && o.fps; };
    $('db-out').innerHTML = (r.check ? '<p class="db-sum">' + (r.check.findings.length ? '<b>' + r.check.findings.length + '</b> to look at' : '<b>Nothing</b> wrong found') + ', <b>' + Math.round(r.fps) + '</b> FPS overall</p>' : '') + send + check + '<h3>Frame rate</h3><div class="db-score"><b>' + Math.round(r.fps) + '</b> FPS overall<small>' + (r.before ? pct(r.fps, r.before.fps) + ' since your last run (version ' + esc(r.before.version) + ')' : 'Your first run at this window size. The next one is compared with it.') + '</small></div>' +
      '<p>' + esc(verdict(r)) + ' Your screen shows up to ' + r.screenHz + ' frames a second' + (r.screenHz && r.rides.every(q => q.fps >= r.screenHz * 1.1) ? ', and every ride is faster than that.' : '.') + '</p>' +
      '<table><tr><th></th><th>Ride</th><th>FPS</th><th>Slowest 1%</th><th>Game code</th><th>Graphics</th><th>Draws</th>' + (r.before ? '<th>Change</th>' : '') + '</tr>' +
      r.rides.map(q => '<tr><td>' + (q.picture ? '<img alt="" src="' + q.picture + '">' : '') + '</td><td>' + esc(q.name) + (q.blank ? ' <em>blank picture</em>' : '') + '</td><td><b>' + Math.round(q.fps) + '</b></td><td>' + Math.round(q.low1) + '</td><td>' + q.js.toFixed(1) + ' ms</td><td>' + q.graphics.toFixed(1) + ' ms</td><td>' + q.draws + '</td>' + (r.before ? '<td>' + (was(q.id) ? pct(q.fps, was(q.id)) : '') + '</td>' : '') + '</tr>').join('') + '</table>' +
      (r.features ? '<h3>What each feature costs</h3><p>On the clan road, where a frame takes ' + r.features.ms.toFixed(1) + ' ms. Differences under ' + Math.max(0.05, r.features.noise * 2).toFixed(2) + ' ms are too small to measure.</p><div class="db-cost">' + r.features.list.map(f => '<span>' + esc(f.name) + '</span><i><u style="width:' + Math.max(0, Math.min(100, f.share)) + '%"></u></i><b>' + f.ms.toFixed(2) + ' ms</b>').join('') + '</div>' : '') + pics;
  }
  D.kit = { r1, r2, mean, safe, esc, gl, nextFrame, go, riders, groundAt, checkGl, hook, where };      // for checkup.js and playlog.js
  D.startBenchmark = only => { try { sessionStorage.setItem('mh.bench', only || '1'); location.reload(); } catch (e) { location.search = '?benchmark=1' + (only ? '&rides=' + only : ''); } };

  // ================================================================ 8. MENU PAGES ==============================================================
  pageEls.diag = $('page-diag'); pageEls.padtest = $('page-padtest');
  hook('openPage', real => function (name) { real(name); if (name === 'diag') renderPage(true); if (name === 'padtest') { game.capture = 'padtest'; game.capturePad = false; moves.test.length = 0; drawPadTest(true); } });      // (game.capture keeps the controller from steering the menu while you test it)
  function renderPage(all) {
    const f = frameStats(), list = $('diag-problems'), key = D.problems.map(p => p.count).join() + D.earlier.length;
    $('diag-speed').textContent = f ? f.fps + ' FPS in your last ' + Math.round(f.seconds) + ' seconds of riding, slowest 1%: ' + f.low1 + ' FPS. Stutters: ' + box.stutterCount + '.' : 'Ride for a bit, then come back here for your frame rate.';
    if (D.play) $('diag-play').textContent = D.play.short();
    if (!all && key === renderPage.key) return; renderPage.key = key;
    const rows = D.problems.slice(-6).reverse().map(p => '<li><b>' + esc(p.kind) + '</b> ' + esc(p.text.slice(0, 160)) + (p.count > 1 ? ' (x' + p.count + ')' : '') + '</li>');
    list.innerHTML = rows.join('') || '<li>None found' + (D.earlier.length ? ' yet. Last time there were ' + D.earlier.length + ', and they are in the report.' : '.') + '</li>';
    $('diag-problem-count').textContent = 'Problems found: ' + D.problems.length;
    $('diag-marks').textContent = marks.length ? 'Marked moments in this report: ' + marks.length : '';
  }
  function drawPadTest(fresh) {
    const list = padList(), gp = list.find(g => g.index === pad.slot) || list[0], st = gp && padStates[gp.index], box = $('pt-live');
    if (!gp || !st) { $('pt-id').textContent = 'No controller found yet. Press any button on it.'; box.innerHTML = ''; }
    else {
      $('pt-id').textContent = gp.id + '. ' + gp.buttons.length + ' buttons, ' + gp.axes.length + ' axes. Read as: ' + ({ moga: 'Moga', own: 'the way you set it up', plain: 'Xbox order' }[st.layout.kind] || st.layout.kind) + '.';
      const cell = (name, v, two, on) => '<div class="pt-c' + (on ? ' on' : '') + '"><span>' + name + '</span><i><u style="' + (two ? 'left:' + (v < 0 ? 50 + Math.max(-1, v) * 50 : 50) + '%;width:' + Math.min(1, Math.abs(v)) * 50 + '%' : 'left:0;width:' + Math.min(1, Math.max(0, v)) * 100 + '%') + '"></u></i><b>' + v.toFixed(2) + '</b></div>';
      const rest = pads[gp.index] ? pads[gp.index].rest : [], raw = readRaw(gp);
      box.innerHTML = '<div><h3>What the controller sends</h3>' + raw.map((v, i) => cell(rawName(gp, i), v, i >= gp.buttons.length, Math.abs(v - (rest[i] || 0)) > 0.2)).join('') + '</div>' +
        '<div><h3>What the game gets</h3>' + st.btn.concat(st.axes).map((v, i) => cell(OUT[i] + ' <small>' + esc(useOf(i)) + '</small>', v, i >= 17, Math.abs(v) > 0.2)).join('') + '</div>';
    }
    const key = moves.test.length + ':' + (moves.test.length ? moves.test[moves.test.length - 1].t : 0); if (!fresh && key === drawPadTest.key) return; drawPadTest.key = key;
    $('pt-log').innerHTML = moves.test.slice(-8).reverse().map(m => '<li' + (m.note ? ' class="bad"' : '') + '><b>' + esc(m.got.map(q => q.name).join(' + ') || 'Nothing') + '</b>' + (m.note ? ' (' + esc(m.note) + ')' : '') + ' from ' + esc(m.sent.map(q => q.name + ' ' + q.from + ' to ' + q.to).join(', ')) + '</li>').join('') || '<li>Your moves show up here.</li>';
  }
  const click = (id, f) => $(id).addEventListener('click', e => { e.currentTarget.blur(); f(e.currentTarget); });
  click('diag-mark', b => { mark(); say(b, 'MARKED'); renderPage(true); }); click('diag-copy', copyReport); click('diag-save', saveReport); click('diag-bench-btn', () => D.startBenchmark());
  click('pt-copy', copyReport); click('pt-back', () => openPage('diag'));
  click('db-copy', copyReport); click('db-save', saveReport); click('db-again', () => D.startBenchmark(D.benchOnly));
  click('db-shots', async b => { say(b, 'PACKING'); await D.pictures.save(bench.result); say(b, 'SAVED TO YOUR DOWNLOADS'); });
  click('db-close', () => { if (/[?&]benchmark/.test(location.search)) location.href = location.pathname; else location.reload(); });
  $('diag-view').addEventListener('change', e => { setView(e.target.value); e.target.blur(); });

  window.addEventListener('keydown', e => {
    if (game.page === 'padtest') { if (!e.isTrusted && e.code !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); if (e.isTrusted && e.code === 'Escape' && !e.repeat) openPage('diag'); return; }
    if (bench.running || game.capture || e.repeat || codeToAction[e.code]) return;      // (a key you gave to something else stays yours)
    if (e.code === 'F3') setView(VIEWS[(VIEWS.indexOf(view.mode) + 1) % VIEWS.length]);
    else if (e.code === 'F8') mark();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  setView(loadSetting('diag.view', 'off'));
  if (D.autoBench) { $('diag-bench').className = 'on running'; $('db-status').textContent = 'Starting'; setTimeout(runBenchmark, 1200); }      // (after the title screen has settled)
})();
