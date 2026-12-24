// MOTO HUNTER - diagnostics: the pictures of the check-up, from your own graphics card (loaded after diagnostics.js, which runs it)
/* ============================================================================
   Goes through the game and saves what this computer's graphics card really draws, as one zip file:

     pictures     fixed scenes on every level and in every mission, close-ups of the bike, the garage, explosions
     motion       eight frames in a row, the middle of the picture at full size: shimmer and flicker show up as differences between them
     clips        a few seconds of real riding as video (left out if the browser can't record)
     scenes.json  for every picture: the scene, the time of day, where the camera was, its size and brightness, and what the card can do
     report.txt   the same report COPY REPORT gives, with the frame rates and what the check-up found
     report.json  the same as SAVE REPORT FILE

   Every scene is set up the same way each time (same luck, same number of steps), so the same picture can be drawn on another computer
   at the same size and the two compared.

   For scripts: ?benchmark=1&rides=pictures, with &shots=wavy-noon,den3 for only some of them. DIAG.bench.result.shots has the files.
   ========================================================================== */
(() => {
  const D = window.DIAG, K = D.kit, { r1, r2, r3 = v => Math.round(v * 1000) / 1000, safe, esc, gl, nextFrame } = K;
  const MAX_W = 2560, PIC_KB = 450, CLIP_S = 4;                                       // (the whole file stays small enough to attach to a message)
  const P = D.pictures = {};
  let clock = 0;
  const frame = (draw = false) => { clock += 1000 / 60; frameBody(1 / 60, 1 / 60, clock, draw); };

  // ================================================================ THE SCENES =================================================================
  const level = (id, o) => () => K.go(id, o), onRoad = s => { const p = roadAt(s); return [p.x, p.z, Math.atan2(p.tx, p.tz)]; };
  const mission = (id, part = 1) => () => {
    K.riders(0); player.bike = BIKES.b80; setBikeDefaultGear('b80'); const m = MISSIONS.find(q => q.id === id);
    m.retry = part > 1 ? { stage: part - 1, hp: 100, scrap: 0, steps: 0 } : null; startMission(m); if (CAMP.endCut) CAMP.endCut();
  };
  // The camera beside the bike: how far ahead, to the right and up from it, and the same for the point it looks at
  const beside = (ahead, right, up, la = 0, lr = 0, lu = 0.7, who = () => player) => () => {
    const s = who().state, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), at = (a, r, u) => new THREE.Vector3(s.pos.x + sy * a - cy * r, s.pos.y + u, s.pos.z + cy * a + sy * r);
    const p = at(ahead, right, up); groundRefY = s.pos.y; p.y = Math.max(p.y, getTerrainHeight(p.x, p.z) + 0.35); groundRefY = -1e9; camera.position.copy(p); camera.lookAt(at(la, lr, lu));
  };
  const nearest = () => aiRiders.filter(r => !r.state.crashed && r.health > 0).sort((a, b) => a.state.pos.distanceToSquared(player.state.pos) - b.state.pos.distanceToSquared(player.state.pos))[0] || player;
  const roll = v => ({ gas: true, gasAmt: v }), fight = { mode: 'approach', i: 0, target: 'any', fire: true, range: 400, speed: 25, stop: 0 };
  // id, name, how to get there, and: secs of riding first, drive (controls) or auto (autopilot), cam (where to look from), last (just before the picture)
  const SCENES = [
    ['wavy-noon', 'Open hills, noon', level('wavy')], ['wavy-sunset', 'Open hills, low sun', level('wavy', { time: 0.735, at: [700, 500, 1.7] })], ['wavy-dawn', 'Open hills, first light', level('wavy', { time: 0.262, at: [-900, 1300, 3.4] })],
    ['wavy-night', 'Open hills, night, lights on', () => { K.go('wavy', { time: 0.95 }); player.lights = true; }, { drive: roll(0.6) }],
    ['road-noon', 'Clan road, noon', () => K.go('big', { at: onRoad(420) }), { drive: roll(0.5) }], ['road-late', 'Clan road, late sun', () => K.go('big', { time: 0.7, at: onRoad(1500) }), { drive: roll(0.5) }],
    ['glide-sunset', 'Gliding at sunset', level('big', { time: 0.74, at: [-3000, -3000, 0], up: 500, speed: 45, glide: true }), { drive: { gas: false } }],
    ['quarry-noon', 'Quarry, noon', level('quarry')], ['quarry-sunset', 'Quarry, low sun', level('quarry', { time: 0.74, at: [700, 500, 1.7] })],
    ['pass-morning', 'Snow, morning', level('pass', { time: 0.36 })], ['pass-noon', 'Snow, noon', level('pass', { at: [700, 500, 1.7] })], ['pass-night', 'Snow, night, lights on', () => { K.go('pass', { time: 0.95 }); player.lights = true; }, { drive: roll(0.6) }],
    ...[['break'], ['lookout'], ['haul'], ['haul', 3], ['tree'], ['tree', 3], ['home'], ['home', 3], ['ledger'], ['debt'], ['quarry'], ['quarry', 3], ['pass'], ['pass', 2], ['den'], ['den', 2], ['den', 3], ['den', 4]]
      .map(([id, part = 1]) => { const m = MISSIONS.find(q => q.id === id), s = m && m.stages && m.stages[part - 1]; return m && (part === 1 || s) && [id + part, m.name + ', part ' + part + (s ? ' (' + s.name + ')' : ''), mission(id, part), { secs: 3, auto: { mode: 'approach', i: 0, target: 'hostile', fire: true, range: 300, speed: 22 } }]; }).filter(Boolean),
    ['town-noon', 'Saltwell, noon', () => D.rides.find(q => q.id === 'town').set(), { secs: 7, auto: () => D.rides.find(q => q.id === 'town').auto() }],
    ['bike-side', 'The bike from the side, noon', level('wavy'), { drive: { gas: false }, cam: beside(0, 4, 1) }],
    ['bike-front', 'The bike from the front, low sun', level('wavy', { time: 0.735 }), { drive: { gas: false }, cam: beside(3.8, -2.2, 1.3) }],
    ['bike-ground', 'Tires on the ground, late afternoon', level('wavy', { time: 0.68 }), { drive: roll(0.4), cam: beside(-2.4, 2.8, 0.3, 0.2, 0, -0.1) }],
    ['bike-night', 'The bike at night', () => { K.go('wavy', { time: 0.95 }); player.lights = true; }, { drive: { gas: false }, cam: beside(3.2, 2.8, 1.1) }],
    ['first-person', 'From the saddle', () => { K.go('big', { at: onRoad(420) }); setViewMode(2); }, { drive: roll(0.5) }],
    ['enemy', 'An enemy up close', mission('home', 3), { secs: 3, auto: { mode: 'approach', i: 0, target: 'hostile', fire: false, range: 300, speed: 22 }, cam: () => beside(3.6, 2.6, 1.2, 0, 0, 0.7, nearest)() }],
    ['fight', 'Eight riders and gunfire', level('wavy', { riders: 8 }), { secs: 5, auto: fight }],
    ['explosion', 'An explosion', level('wavy', { time: 0.6 }), { drive: { gas: false }, last: () => { const s = player.state, x = s.pos.x + Math.sin(s.yaw) * 34, z = s.pos.z + Math.cos(s.yaw) * 34; CAMP.boom(x, getTerrainHeight(x, z) + 1, z, 1); for (let i = 0; i < 10; i++) frame(); } }],
    ['garage', 'The garage', () => { K.go('wavy'); openWorkshop(); CAMP.scene = null; refreshSetupHeader(); }, { drive: { gas: false }, still: true }],
  ].map(([id, name, set, o = {}]) => Object.assign({ id, name, set, secs: 1.5 }, o));
  const MOTION = ['road', 'town', 'quarry', 'night'], CLIPS = ['road', 'town', 'fight', 'sunset'];
  const rideOf = id => D.rides.find(r => r.id === id);

  // ================================================================ TAKING THEM ================================================================
  const canvas = renderer.domElement, blobOf = (cv, q) => new Promise(k => cv.toBlob(k, 'image/jpeg', q));
  const copy = (w, h, f) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; f(cv.getContext('2d')); return cv; };      // (has to happen right after drawing: the browser throws the picture away once it has shown it)
  async function small(cv, kb) { let b; for (const q of [0.93, 0.87, 0.8, 0.7, 0.6]) { b = await blobOf(cv, q); if (b && b.size < kb * 1024) break; } return b; }
  function light(cv) {                                      // average, darkest and brightest, 0 to 255
    const c = copy(64, 36, q => q.drawImage(cv, 0, 0, 64, 36)).getContext('2d').getImageData(0, 0, 64, 36).data; let s = 0, lo = 255, hi = 0;
    for (let i = 0; i < c.length; i += 4) { const v = c[i] * 0.3 + c[i + 1] * 0.59 + c[i + 2] * 0.11; s += v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return [s / (64 * 36), lo, hi].map(Math.round);
  }
  const where = () => ({ level: currentLevel.id, time: r3(sky.dayT), sun: r1(sky.elevation), bike: [player.state.pos.x, player.state.pos.y, player.state.pos.z, player.state.yaw].map(r2), camera: camera.position.toArray().map(r2), turned: camera.quaternion.toArray().map(r3), fov: r1(camera.fov) });
  function start(set, drive, auto) {
    if (game.workshop) game.workshop = false; if (viewMode) setViewMode(0);
    clock = 0; BOT.auto = null; BOT.controls = { gas: false }; if (D.seed) D.seed(7); set(); if (!game.workshop) game.paused = false;
    if (auto) { BOT.controls = null; BOT.auto = typeof auto === 'function' ? auto() : Object.assign({}, auto); } else BOT.controls = drive || { gas: true, gasAmt: 0.5 };
  }
  async function still(s) {
    start(s.set, s.drive, s.auto);
    for (let i = 0; i < Math.round(s.secs * 60); i++) { frame(); if (CAMP.cut && CAMP.endCut) CAMP.endCut(); if (i % 60 === 59) await nextFrame(); }
    if (s.last) s.last();
    for (let i = 0; i < 3; i++) { frame(true); await nextFrame(); }                       // (the shaders get ready, and the shadows and reflections catch up)
    if (s.still) frame(true); else { if (s.cam) { s.cam(); updateSkyForCamera(); } renderMainScene(); }
    const cv = copy(canvas.width, canvas.height, q => q.drawImage(canvas, 0, 0));
    return { cv, info: where() };
  }
  async function motion(ride) {
    start(ride.set, ride.drive && ride.drive()); if (ride.auto) { BOT.controls = null; BOT.auto = ride.auto(); }
    for (let i = 0; i < ((ride.skip || 0) + 2.5) * 60; i++) { frame(); if (CAMP.cut && CAMP.endCut) CAMP.endCut(); if (i % 60 === 59) await nextFrame(); }
    for (let i = 0; i < 3; i++) { frame(true); await nextFrame(); }
    const w = Math.min(640, canvas.width), h = Math.min(360, canvas.height), info = where();
    const cv = copy(w * 2, h * 4, q => { for (let i = 0; i < 8; i++) { frame(true); q.drawImage(canvas, (canvas.width - w) >> 1, (canvas.height - h) >> 1, w, h, (i % 2) * w, (i >> 1) * h, w, h); } });
    return { cv, info };
  }
  const format = () => window.MediaRecorder && canvas.captureStream ? ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t)) : null;
  async function clip(ride) {
    start(ride.set, ride.drive && ride.drive()); if (ride.auto) { BOT.controls = null; BOT.auto = ride.auto(); }
    for (let i = 0; i < ((ride.skip || 0) + 1) * 60; i++) { frame(); if (CAMP.cut && CAMP.endCut) CAMP.endCut(); if (i % 60 === 59) await nextFrame(); }
    for (let i = 0; i < 6; i++) { frame(true); await nextFrame(); }
    const info = where(), type = format(), stream = canvas.captureStream(60), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), parts = [], ended = new Promise(k => { rec.onstop = k; rec.onerror = k; });
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; rec.start(500);
    const t0 = performance.now(); let last = t0, n = 0, worst = 0;
    while (performance.now() - t0 < CLIP_S * 1000) { await nextFrame(); const t = performance.now(), dt = t - last; last = t; worst = Math.max(worst, dt); n++; clock += dt; frameBody(Math.min(MAX_FRAME_TIME, dt / 1000), dt / 1000, clock, true); }
    rec.stop(); await ended; for (const t of stream.getTracks()) t.stop();
    return { blob: new Blob(parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', info: Object.assign(info, { frames: n, seconds: r2((last - t0) / 1000), slowestFrameMs: r1(worst) }) };
  }
  function card() {                                         // what can make the same shader look different on another card
    const f = (s, p) => { const q = gl.getShaderPrecisionFormat(gl[s], gl[p]); return q && q.precision; }, n = k => safe(() => gl.getParameter(gl[k]), null);
    return { fragmentHigh: f('FRAGMENT_SHADER', 'HIGH_FLOAT'), fragmentMedium: f('FRAGMENT_SHADER', 'MEDIUM_FLOAT'), depthBits: n('DEPTH_BITS'), samples: n('SAMPLES'), colorBits: [n('RED_BITS'), n('GREEN_BITS'), n('BLUE_BITS'), n('ALPHA_BITS')], anisotropy: renderer.capabilities.getMaxAnisotropy(), textures: n('MAX_TEXTURE_IMAGE_UNITS'), wideColorScreen: matchMedia('(color-gamut: p3)').matches, extensions: gl.getSupportedExtensions() };
  }

  const pick = () => { const m = /[?&]shots=([\w,-]+)/.exec(location.search), ids = m && m[1].split(','), w = q => !ids || ids.includes(q); return { stills: SCENES.filter(s => w(s.id)), motion: MOTION.filter(id => w('motion-' + id)), clips: format() ? CLIPS.filter(id => w('clip-' + id)) : [] }; };
  P.steps = only => { if (only && !only.split(',').includes('pictures')) return 0; const p = pick(); return p.stills.length + p.motion.length + p.clips.length; };
  P.run = async progress => {
    const p = pick(), t0 = performance.now(), res = { files: [], scenes: [], failed: [], canRecord: !!format(), seconds: 0 };
    const size = () => canvas.width + 'x' + canvas.height; if (canvas.width > MAX_W) renderer.setPixelRatio(renderer.getPixelRatio() * MAX_W / canvas.width);
    const add = async (id, name, job) => {
      progress(name); await nextFrame();
      try {
        const q = await job(), blob = q.blob || await small(q.cv, PIC_KB), file = String(res.files.length + 1).padStart(2, '0') + '-' + id + '.' + (q.ext || 'jpg');
        if (!blob || !blob.size) throw Error('nothing came out');
        const l = q.cv && light(q.cv); if (l && l[2] - l[1] < 6) D.problem('graphics', 'Picture "' + name + '" came out as one flat color');
        res.files.push({ name: file, blob }); res.scenes.push(Object.assign({ file, id, name, size: q.cv ? q.cv.width + 'x' + q.cv.height : size(), light: l || undefined }, q.info));
        if (q.cv) res.scenes[res.scenes.length - 1].thumb = copy(320, 180, c => { const k = Math.max(320 / q.cv.width, 180 / q.cv.height); c.drawImage(q.cv, (320 - q.cv.width * k) / 2, (180 - q.cv.height * k) / 2, q.cv.width * k, q.cv.height * k); }).toDataURL('image/jpeg', 0.75);
      } catch (e) { res.failed.push(name); D.problem('error', 'Pictures: "' + name + '" did not work: ' + e.message, e.stack); }
    };
    for (const s of p.stills) await add(s.id, s.name, () => still(s));
    for (const id of p.motion) await add('motion-' + id, rideOf(id).name + ', eight frames in a row', () => motion(rideOf(id)));
    for (const id of p.clips) await add('clip-' + id, rideOf(id).name + ', video', () => clip(rideOf(id)));
    K.checkGl(); res.seconds = Math.round((performance.now() - t0) / 1000);
    res.card = safe(card, null); return res;
  };

  // ================================================================ ONE ZIP FILE ===============================================================
  // Pictures and video are packed as they are: they don't get any smaller
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  P.zip = async files => {
    const out = [], list = [], d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate(); let at = 0;
    const head = (sig, size, rows) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); for (const [o, n, val] of rows) if (n === 2) v.setUint16(o, val, true); else v.setUint32(o, val, true); return new Uint8Array(v.buffer); };
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = new TextEncoder().encode(f.name), sum = crc(data), n = data.length;
      out.push(head(0x04034b50, 30, [[4, 2, 20], [10, 2, time], [12, 2, date], [14, 4, sum], [18, 4, n], [22, 4, n], [26, 2, name.length]]), name, data);
      list.push(head(0x02014b50, 46, [[4, 2, 20], [6, 2, 20], [12, 2, time], [14, 2, date], [16, 4, sum], [20, 4, n], [24, 4, n], [28, 2, name.length], [42, 4, at]]), name); at += 30 + name.length + n;
    }
    const len = list.reduce((s, b) => s + b.length, 0);
    return new Blob([...out, ...list, head(0x06054b50, 22, [[8, 2, files.length], [10, 2, files.length], [12, 4, len], [16, 4, at]])], { type: 'application/zip' });
  };
  P.pack = async r => {
    const s = r.shots, text = (name, t) => ({ name, blob: new Blob([t]) });
    return P.zip([...s.files, text('scenes.json', JSON.stringify({ version: r.version, date: r.date, device: r.device, screenHz: r.screenHz, card: s.card, failed: s.failed, scenes: s.scenes.map(q => Object.assign({}, q, { thumb: undefined })) }, null, 1)), text('report.txt', D.text()), text('report.json', JSON.stringify(Object.assign(D.report(true), { benchmark: Object.assign({}, r, { shots: undefined }) })))]);
  };
  P.save = async r => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(await P.pack(r)); a.download = 'motohunter-checkup-' + r.date.slice(0, 16).replace(/[T:]/g, '-') + '.zip';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  P.send = r => '<p>Press <b>SAVE EVERYTHING</b> below and attach the file (about ' + Math.max(1, Math.round(r.shots.files.reduce((n, f) => n + f.blob.size, 0) / 1048576)) + ' MB) to a message in the chat. It holds this page, the pictures and clips, your play log, and what your browser and graphics card are called. Your player name is not in it.</p>';
  P.html = r => {
    const s = r.shots, stills = s.scenes.filter(q => q.thumb), clips = s.scenes.length - stills.length;
    return '<h3>Pictures</h3><p>Took ' + stills.length + (stills.length === 1 ? ' picture' : ' pictures') + (clips ? ' and ' + clips + (clips === 1 ? ' video clip' : ' video clips') : '') + ' on your ' + esc(r.device.graphicsCard) + ' in ' + s.seconds + ' seconds.</p>' +
      (s.canRecord ? '' : '<p>This browser can\'t record video, so there are only pictures.</p>') + (s.failed.length ? '<p>Did not work: ' + esc(s.failed.join(', ')) + '.</p>' : '') +
      '<div class="db-shots">' + stills.map(q => '<figure><img alt="" src="' + q.thumb + '"><figcaption>' + esc(q.name) + '</figcaption></figure>').join('') + '</div>';
  };
})();
