// MOTO HUNTER - diagnostics: the play log (loaded after diagnostics.js)
/* ============================================================================
   Remembers how the game is really played, so the missions and the bike can be tuned from what happens instead of guesses: tries, wins and
   fails of every mission and why, how long each part takes, how much it hurts, where the bike crashes, gets stuck or is put back, jumps,
   landings, speed, which controls and camera are used, and the frame rate in each place.

   It stays on this device (localStorage, dirtbike.diag.play) and holds no player names. It only leaves it inside a report you copy or save.
   The Diagnostics page can clear it. Nothing is logged while a script drives the game or the check-up runs.
   ========================================================================== */
(() => {
  const D = window.DIAG, { r1, r2, safe, esc, hook } = D.kit, STORE = 'dirtbike.diag.play';
  const fresh = () => ({ since: new Date().toISOString().slice(0, 10), version: GAME_VERSION, seconds: 0, missions: {}, levels: {}, crashes: [], stuck: [], resets: [], hardest: [], topMph: 0, longestAir: 0, jumps: 0, glide: 0, controls: {}, camera: {} });
  const P = D.play = { data: safe(() => Object.assign(fresh(), JSON.parse(localStorage.getItem(STORE) || '{}')), null) || fresh(), always: false };
  const on = () => P.always || (!D.autoBench && !D.bench.running && !BOT.on && !game.debug);
  let dirty = false;
  const save = () => { if (dirty && on()) { dirty = false; safe(() => localStorage.setItem(STORE, JSON.stringify(P.data))); } };
  P.clear = () => { P.data = fresh(); safe(() => localStorage.removeItem(STORE)); };
  window.addEventListener('pagehide', save); document.addEventListener('visibilitychange', save);

  const keep = (list, item, n) => { list.push(item); if (list.length > n) list.shift(); };
  const spot = () => { const p = player.state.pos; return { at: currentLevel.id + (game.mission ? '/' + game.mission.m.id + '/' + ((CAMP.run ? CAMP.run.stage : 0) + 1) : ''), x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) }; };
  const mph = () => Math.round(Math.hypot(player.state.vel.x, player.state.vel.z) * MPH_PER_UNIT);
  const missionLog = m => P.data.missions[m.id] || (P.data.missions[m.id] = { name: m.name, tries: 0, wins: 0, quits: 0, seconds: 0, best: null, fails: [], parts: {} });
  const partLog = (M, m, k) => M.parts[k + 1] || (M.parts[k + 1] = { name: m.stages && m.stages[k] ? m.stages[k].name : '', done: 0, seconds: 0, fails: 0, damage: 0 });

  // ---- missions: the game tells what happens through botEvent
  let now = null;                                          // the try that is going on: { m, M, part, steps }
  const time = () => game.mission ? game.mission.steps * FIXED_STEP : 0;
  const endPart = won => { if (!now || now.part === null) return; const p = partLog(now.M, now.m, now.part), t = Math.max(0, time() - now.from); p.seconds += t; if (won) { p.done++; p.best = r1(Math.min(p.best || 1e9, t)); } else p.fails++; p.seconds = r1(p.seconds); now.part = null; };
  D.onEvent.push((type, msg) => {
    if (!on()) return; const m = game.mission && game.mission.m;
    if (type === 'mission' && msg === 'Mission started' && m) { now = { m, M: missionLog(m), part: null, from: 0 }; now.M.tries++; if (!m.stages) { now.part = 0; } }
    else if (!now || !m || now.m !== m) return;
    else if (type === 'stage') { endPart(true); now.part = parseInt(msg, 10) || 0; now.from = time(); }
    else if (type === 'hit') { const a = parseFloat((/took ([\d.]+)/.exec(msg) || [])[1]) || 0; if (now.part !== null) { const p = partLog(now.M, m, now.part); p.damage = r1(p.damage + a); } }
    else if (type === 'mission' && /FAILED/.test(msg)) { const why = msg.replace(/^FAILED: /, ''); keep(now.M.fails, Object.assign({ why: why.slice(0, 80), part: (now.part || 0) + 1, sec: Math.round(time() - now.from) }, spot()), 30); endPart(false); now = null; }
    else if (type === 'mission' && msg === 'MISSION SUCCESS') { endPart(true); now.M.wins++; now.M.best = r1(Math.min(now.M.best || 1e9, time())); now = null; }
    else return;
    dirty = true;
  });
  hook('quitToMenu', real => function (...a) { if (on() && now && game.mission && !game.mission.done) { now.M.quits++; keep(now.M.fails, Object.assign({ why: 'quit', part: (now.part || 0) + 1, sec: Math.round(time() - now.from) }, spot()), 30); dirty = true; } now = null; const r = real.apply(this, a); save(); return r; });

  // ---- riding: crashes, resets, jumps and landings
  D.onEvent.push((type, msg) => { if (on() && (type === 'player-crash' || type === 'bail' && msg.startsWith('player'))) { keep(P.data.crashes, Object.assign({ mph: mph(), how: type === 'bail' ? 'thrown off' : player.dead ? 'shot' : 'wrecked' }, spot()), 80); dirty = true; } });
  hook('doAction', real => function (...a) { if (a[0] === 'reset' && on() && !game.paused && !game.quit && !(game.mission && !game.mission.done)) { keep(P.data.resets, Object.assign({ crashed: !!player.state.crashed }, spot()), 40); dirty = true; } return real.apply(this, a); });
  let air = 0, fall = 0, still = 0;
  D.onFrame.push(ms => {
    if (!on() || CAMP.cut) return; const s = player.state, d = P.data;
    if (player.glider.on || s.crashed || player.bail) { air = 0; return; }
    if (!s.grounded) { air += ms / 1000; fall = s.vel.y; return; }
    if (air > 0.5) { d.jumps++; d.longestAir = r1(Math.max(d.longestAir, Math.min(air, 60))); if (fall < -8) { d.hardest.push(Object.assign({ fall: r1(-fall), air: r1(air) }, spot())); d.hardest.sort((a, b) => b.fall - a.fall); d.hardest.length = Math.min(d.hardest.length, 12); } dirty = true; }
    air = 0;
  });
  const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  let lastInput = 'keys', frames = 0, saved = 0;
  D.onFrame.push(() => frames++);
  window.addEventListener('keydown', e => { if (e.isTrusted) lastInput = 'keys'; }, true); window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') lastInput = 'touch'; }, true);
  hook('pollPad', real => function (...a) { const r = real.apply(this, a); if (pad.on && (pad.btn.some(v => v > 0.3) || Math.abs(pad.lx) + Math.abs(pad.ly) + Math.abs(pad.rx) + Math.abs(pad.ry) > 0.4)) lastInput = 'controller'; return r; });
  D.onSecond.push(live => {
    const f = frames; frames = 0;
    if (!live || !on() || CAMP.cut) return;
    const d = P.data, s = player.state, v = mph(), place = game.mission ? missionLog(game.mission.m) : (d.levels[currentLevel.id] || (d.levels[currentLevel.id] = { name: currentLevel.name, seconds: 0 }));
    d.seconds++; place.seconds++; place.fps = r1((place.fps || f) + (f - (place.fps || f)) * Math.max(0.01, 1 / Math.min(100, place.seconds)));
    d.topMph = Math.max(d.topMph, player.glider.on ? 0 : v); if (player.glider.on) d.glide++;
    add(d.controls, lastInput); add(d.camera, ['chase', 'first person', 'first person with bike'][viewMode]);
    // stuck: the throttle is open and the bike doesn't go anywhere
    still = hudInfo.gas && v < 3 && s.grounded && !s.crashed && !player.glider.on ? still + 1 : 0;
    if (still === 4) keep(d.stuck, spot(), 40);
    dirty = true; if (++saved % 15 === 0) save();
  });

  // ================================================================ SHOW IT ====================================================================
  const mins = s => s < 90 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min', share = o => { const t = Object.values(o).reduce((a, b) => a + b, 0) || 1; return Object.keys(o).sort((a, b) => o[b] - o[a]).map(k => k + ' ' + Math.round(o[k] / t * 100) + '%').join(', '); };
  const at = q => q.at + ' @ ' + q.x + ',' + q.y + ',' + q.z;
  P.text = (d = P.data) => {
    if (!d.seconds && !Object.keys(d.missions).length) return 'empty';
    const L = ['Since ' + d.since + ': ' + mins(d.seconds) + ' of riding, top speed ' + d.topMph + ' mph, ' + d.jumps + ' jumps, longest ' + d.longestAir + ' s in the air, gliding ' + mins(d.glide), 'Controls: ' + share(d.controls) + '   camera: ' + share(d.camera)];
    for (const k in d.levels) L.push('  ' + d.levels[k].name + ': ' + mins(d.levels[k].seconds) + ', ' + d.levels[k].fps + ' FPS');
    for (const k in d.missions) {
      const m = d.missions[k]; L.push('  ' + m.name + ': ' + m.tries + ' tries, ' + m.wins + ' wins' + (m.quits ? ', quit ' + m.quits + ' times' : '') + ', ' + mins(m.seconds) + ', best ' + (m.best ? mins(m.best) : 'none') + (m.fps ? ', ' + m.fps + ' FPS' : ''));
      for (const n in m.parts) { const p = m.parts[n]; L.push('      part ' + n + ' ' + p.name + ': done ' + p.done + ', failed ' + p.fails + ', average ' + mins(p.seconds / Math.max(1, p.done + p.fails)) + (p.best ? ', best ' + mins(p.best) : '') + ', damage ' + Math.round(p.damage)); }
      for (const f of m.fails.slice(-8)) L.push('      ended: ' + f.why + ' in part ' + f.part + ' after ' + f.sec + ' s at ' + f.x + ',' + f.y + ',' + f.z);
    }
    for (const [name, list, more] of [['Crashes', d.crashes, q => ' ' + q.mph + ' mph, ' + q.how], ['Stuck with the throttle open', d.stuck, () => ''], ['Put back with the reset button', d.resets, q => q.crashed ? ' (after a crash)' : ''], ['Hardest landings', d.hardest, q => ' falling ' + q.fall + ', ' + q.air + ' s in the air']]) if (list.length) L.push(name + ' (' + list.length + '): ' + list.slice(-15).map(q => at(q) + more(q)).join(' | '));
    return L.join('\n');
  };
  P.html = (d = P.data) => {
    const ids = Object.keys(d.missions); if (!d.seconds && !ids.length) return '<h3>Your play log</h3><p>Empty so far. It fills up while you ride and goes into the report.</p>';
    const hard = m => Object.keys(m.parts).filter(n => m.parts[n].fails).sort((a, b) => m.parts[b].fails - m.parts[a].fails)[0];
    return '<h3>Your play log</h3><p>' + esc(mins(d.seconds)) + ' of riding since ' + esc(d.since) + ': top speed ' + d.topMph + ' mph, ' + d.jumps + ' jumps, ' + d.crashes.length + ' crashes, stuck ' + d.stuck.length + ' times.</p>' +
      (ids.length ? '<table class="db-t"><tr><th>Mission</th><th>Tries</th><th>Wins</th><th>Time spent</th><th>Hardest part</th></tr>' + ids.map(k => { const m = d.missions[k], h = hard(m); return '<tr><td>' + esc(m.name) + '</td><td>' + m.tries + '</td><td>' + m.wins + '</td><td>' + mins(m.seconds) + '</td><td>' + (h ? esc((m.parts[h].name || 'part ' + h) + ', failed ' + m.parts[h].fails) : '') + '</td></tr>'; }).join('') + '</table>' : '');
  };
  P.short = () => { const d = P.data, m = Object.values(d.missions); return d.seconds < 1 ? 'Nothing logged yet.' : mins(d.seconds) + ' of riding, ' + m.reduce((a, q) => a + q.tries, 0) + ' mission tries, ' + m.reduce((a, q) => a + q.wins, 0) + ' wins, ' + d.crashes.length + ' crashes.'; };
  const btn = document.getElementById('diag-play-clear'); if (btn) btn.addEventListener('click', () => { btn.blur(); P.clear(); document.getElementById('diag-play').textContent = P.short(); });
})();
