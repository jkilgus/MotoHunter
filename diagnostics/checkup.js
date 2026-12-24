// MOTO HUNTER - diagnostics: the check-up (loaded after diagnostics.js, which runs it right after the frame rate rides)
/* ============================================================================
   Goes through the whole game looking for things that are wrong, not slow.

     1. Pictures: stands still at places on every level and in every part of every mission, and compares pictures that should be the same:
          flicker          the same moment drawn twice
          surfaces that fight   the camera moved less than a hair. Two surfaces in the same place swap over all across them; anything else hardly changes
          holes            only the ground, on a pink sky, drawn as distances. Pink with ground above it is a hole, and so is ground far too low
          pop-in           the ground's detail rings moved on the way riding does, with the camera left where it is
          crawling shadows the shadow map moved a little, with the camera left where it is
          black, blank     areas of pure black, a picture that is all one color, almost black or almost white
          a hidden bike    how much of the bike is left when the rest of the world is in front of it
          loose wheels     the ground as it is drawn against the ground as it is ridden
     2. Rides: every part of every mission on the autopilot, with the checks of diagnostics.js every second, plus riders that get stuck, sink or
        end up inside walls, how long the physics take, and how often something hides the bike
     3. Roads: bumps along the middle of every road
     4. Sound: whether the music files are there

   Each finding: { kind, text, places, pictures }. The limits below are well above what the game gives when nothing is wrong.
   For scripts: ?benchmark=1&rides=glitches,missions,roads,sound runs only this, and &views=0-9 only some of the places.
   ========================================================================== */
(() => {
  const D = window.DIAG, K = D.kit, { r1, r2, mean, safe, esc, gl, nextFrame } = K;
  const info = renderer.info, r3 = v => Math.round(v * 1000) / 1000;
  const W = 640, H = 360;                                  // the size of the pictures that are compared
  const LIMIT = { flicker: 30, fight: 200, holes: 7, pop: 1.5, crawl: 1500, black: 500, hidden: 0.25, gap: 0.6, bump: 0.4, dark: [25, 5] };
  const C = D.checkup = { limit: LIMIT, now: null };

  // ================================================================ 1. PICTURES ================================================================
  const shotOf = () => { info.render.frame++; renderMainScene(); const b = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
  // Which pixels differ by more than `lim`, added to `mask`
  function differ(a, b, lim, mask = new Uint8Array(W * H)) {
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) if (Math.abs(a[j] - b[j]) > lim || Math.abs(a[j + 1] - b[j + 1]) > lim || Math.abs(a[j + 2] - b[j + 2]) > lim) mask[i] = 1;
    return mask;
  }
  // Counts marked pixels in 16 x 16 tiles that have at least `per` of them (single pixels along edges don't matter), and the box around those tiles
  function patches(mask, per) {
    const T = 16, out = { n: 0, box: null };
    for (let ty = 0; ty < H; ty += T) for (let tx = 0; tx < W; tx += T) {
      let n = 0; for (let y = ty; y < Math.min(H, ty + T); y++) for (let x = tx; x < tx + T; x++) n += mask[y * W + x];
      if (n < per) continue;
      out.n += n; const b = out.box || (out.box = [tx, ty, tx + T, ty + T]);
      b[0] = Math.min(b[0], tx); b[1] = Math.min(b[1], ty); b[2] = Math.max(b[2], tx + T); b[3] = Math.max(b[3], ty + T);
    }
    return out;
  }
  // The picture on screen now, small, with a red box around what is wrong (GL counts rows from the bottom)
  function picture(box) {
    const cv = document.createElement('canvas'); cv.width = 480; cv.height = 270; const c = cv.getContext('2d'), k = 480 / W;
    renderMainScene(); c.drawImage(renderer.domElement, 0, 0, 480, 270);
    if (box) { c.strokeStyle = '#ff3b2a'; c.lineWidth = 2; c.strokeRect(box[0] * k - 1, (H - box[3]) * k - 1, (box[2] - box[0]) * k + 2, (box[3] - box[1]) * k + 2); }
    return cv.toDataURL('image/jpeg', 0.72);
  }
  function found(kind, text, place, box, shot = true) {
    const all = C.now.findings; let f = all.find(q => q.text === text);
    if (!f) all.push(f = { kind, text, count: 0, places: [], pictures: [] });
    f.count++; if (f.places.length < 12 && !f.places.includes(place)) f.places.push(place);
    if (shot && f.pictures.length < 2) f.pictures.push({ place, url: safe(() => picture(box), null) });
  }
  // Shows only some of the scene while `f` runs
  function only(keep, f) {
    const hid = scene.children.filter(o => o.visible && !o.isLight && !keep(o)); hid.forEach(o => { o.visible = false; });
    try { return f(); } finally { hid.forEach(o => { o.visible = true; }); }
  }
  const pink = (b, j) => b[j] > 250 && b[j + 1] < 5 && b[j + 2] > 250;
  const isGround = o => terrainLevels.some(l => l.mesh === o);
  // Through a hole you see either the pink behind everything or a coarser ring, which lies far below the real ground there. So the ground is drawn
  // as distances (red and green; blue stays empty), and every place that is drawn has to be near the height the ground really has
  const FAR = 95000, distances = new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: 'varying vec3 vP; void main() { float d = sqrt(min(1.0, distance(vP, cameraPosition) / ' + FAR + '.0)) * 255.0; gl_FragColor = vec4(floor(d) / 255.0, fract(d), 0.0, 1.0); }' });
  function holes() {
    const was = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha(), back = scene.background, over = scene.overrideMaterial;
    scene.background = null; renderer.setClearColor(0xff00ff, 1); scene.overrideMaterial = distances;
    let b; try { b = only(isGround, shotOf); } finally { renderer.setClearColor(was, alpha); scene.background = back; scene.overrideMaterial = over; }
    const mask = new Uint8Array(W * H), e = camera.position, ray = new THREE.Vector3();
    for (let x = 0; x < W; x += 2) {
      let ground = 0;
      for (let y = H - 2; y >= 0; y -= 2) {
        const i = y * W + x, j = i * 4;
        if (pink(b, j)) { if (ground > 3) mask[i] = 1; continue; }
        ground++; if (b[j + 2] > 4) continue;              // (a blend of ground and sky along the horizon)
        const d = Math.pow((b[j] + b[j + 1] / 255) / 255, 2) * FAR; if (d > 6000) continue;
        ray.set((x + 0.5) / W * 2 - 1, (y + 0.5) / H * 2 - 1, 0.5).unproject(camera).sub(e).normalize();
        if (e.y + ray.y * d < currentLevel.height(e.x + ray.x * d, e.z + ray.z * d) - 25 - d * 0.12) mask[i] = 1;
      }
    }
    return patches(mask, 8);
  }
  // How much of the bike can be seen, 0 to 1 (null when it isn't in the picture, or in first person). The bike is painted pink and then green:
  // whatever changes is bike that can be seen, also through a headlight beam or smoke
  const paint = c => new THREE.MeshBasicMaterial({ color: c, fog: false, side: THREE.DoubleSide, toneMapped: false }), pinkPaint = paint(0xff00ff), greenPaint = paint(0x00ff00);
  function bikeSeen() {
    const g = player.model.group; if (viewMode || !g.visible) return null;
    const was = []; g.traverse(o => { if (o.isMesh && !o.material.transparent) was.push([o, o.material]); });
    const use = m => was.forEach(q => { q[0].material = m; }), count = m => m.reduce((a, b) => a + b, 0);
    const parts = () => { use(pinkPaint); const a = shotOf(); use(greenPaint); return count(differ(a, shotOf(), 40)); };
    try { const all = only(o => o === g, parts); return all < 60 ? null : Math.min(1, parts() / all); } finally { was.forEach(([o, m]) => { o.material = m; }); }
  }
  // The drawn ground (finest ring) against the ground the wheels feel, around the bike
  function groundGap() {
    const l = terrainLevels[0], p = player.state.pos, n = TERRAIN_LOD.segments, half = n / 2, y = (a, b) => l.positions[(b * (n + 1) + a) * 3 + 1]; let sum = 0, worst = 0;
    for (let i = 0; i < 400; i++) {
      const x = p.x + (i % 20 - 9.5) * 3.1, z = p.z + (Math.floor(i / 20) - 9.5) * 3.1, u = (x - l.snapX) / l.cell + half, v = (z - l.snapZ) / l.cell + half, a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b;
      if (a < 0 || b < 0 || a >= n || b >= n) return { avg: 0, worst: 0 };
      const h = y(a, b) + (t > s ? t * (y(a, b + 1) - y(a, b)) + s * (y(a + 1, b + 1) - y(a, b + 1)) : s * (y(a + 1, b) - y(a, b)) + t * (y(a + 1, b + 1) - y(a + 1, b))), e = Math.abs(currentLevel.height(x, z) - h);
      sum += e; worst = Math.max(worst, e);
    }
    return { avg: r2(sum / 400), worst: r2(worst) };
  }
  // Broken numbers in the scene: a shape or a place that isn't a number is simply not drawn, with no error
  const scanned = new WeakSet();
  function scanScene(place) {
    scene.traverseVisible(o => {
      if (o.matrixWorld.elements.some(v => !isFinite(v))) found('picture', 'Something in the scene has a broken position (' + (o.name || o.type) + ')', place, null, false);
      const g = o.geometry, a = g && g.attributes && g.attributes.position;
      if (a && a.array && !scanned.has(g)) { scanned.add(g); for (let i = 0; i < a.array.length; i++) if (!isFinite(a.array[i])) { found('picture', 'A shape has broken numbers in it (' + (o.name || g.type) + ')', place, null, false); break; } }
      for (const m of [].concat(o.material || [])) if (m.map && !scanned.has(m.map)) { scanned.add(m.map); const i = m.map.image; if (m.map.isTexture && !m.map.isRenderTargetTexture && (!i || i.width === 0)) found('picture', 'A surface has no picture on it (' + (o.name || o.type) + ')', place, null, false); }
    });
  }
  const _p = new THREE.Vector3(), _d = new THREE.Vector3();
  function settle(n = 30) { for (let i = 0; i < n; i++) frameBody(0, 0, C.clock, false); }
  C.look = look;
  function look(place) {
    settle(); info.reset();
    const grit = groundDetail.grit.value; groundDetail.grit.value = 0;                // (sharp grit close to the camera changes with every hair the camera moves, and should)
    try { return compare(place); } finally { groundDetail.grit.value = grit; }
  }
  function compare(place) {
    const v = { place }, q = player.state.pos, a = (shotOf(), shotOf()), test = (kind, n, lim, text, box) => { v[kind] = n; if (n > lim) found('picture', text, place, box); };
    let m = patches(differ(a, shotOf(), 6), 1); test('flicker', m.n, LIMIT.flicker, 'The picture flickers while nothing moves', m.box);
    _p.copy(camera.position); camera.getWorldDirection(_d); const mask = new Uint8Array(W * H);
    for (const d of [0.0007, -0.0011, 0.0019]) { camera.position.copy(_p).addScaledVector(_d, d); differ(a, shotOf(), 50, mask); }
    camera.position.copy(_p); m = patches(mask, 8); test('fight', m.n, LIMIT.fight, 'Two surfaces in the same place flicker through each other', m.box);
    m = holes(); test('holes', m.n, LIMIT.holes, 'There is a hole in the ground', m.box);
    const shift = d => { for (let i = 0; i < 12; i++) updateTerrain(q.x + d, q.z); return patches(differ(a, shotOf(), 40), 30); };
    const near = shift(32), far = shift(128), pop = near.n > far.n ? near : far; shift(0);
    test('pop', r1(pop.n / W / H * 100), LIMIT.pop, 'The ground changes shape in view as you ride (pop-in)', pop.box);
    const x = q.x, z = q.z; q.x += 0.37; q.z += 0.21; updateShadowLight(); q.x = x; q.z = z; m = patches(differ(a, shotOf(), 25), 12); updateShadowLight();
    test('crawl', m.n, LIMIT.crawl, 'Shadow edges crawl as you ride', m.box);
    let light = 0, lo = 255, hi = 0; const dark = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < dark.length; i++, j += 4) { const y = a[j] * 0.3 + a[j + 1] * 0.59 + a[j + 2] * 0.11; light += y; lo = Math.min(lo, y); hi = Math.max(hi, y); if (!(a[j] | a[j + 1] | a[j + 2])) dark[i] = 1; }
    m = patches(dark, 200); test('black', m.n, LIMIT.black, 'Part of the picture is pure black', m.box);
    v.light = Math.round(light / W / H);
    if (hi - lo < 6) found('picture', 'The picture is one flat color', place); else if (v.light < LIMIT.dark[sky.elevation > 5 ? 0 : 1]) found('picture', 'The picture is almost black', place); else if (v.light > 246) found('picture', 'The picture is almost white', place);
    const seen = bikeSeen(); v.bike = seen === null ? null : r2(seen); if (seen !== null && seen < LIMIT.hidden) found('picture', 'Something hides the bike from the camera', place);
    const g = groundGap(); v.gap = g.avg; v.gapWorst = g.worst; if (g.avg > LIMIT.gap) found('picture', 'The wheels ride above or below the ground you see', place);
    scanScene(place);
    C.now.views.push(v); return v;
  }

  // ================================================================ 2. RIDES ===================================================================
  const spots = l => { const s = l.spawn || { x: 0, z: 0 }; return [[s.x, s.z, 0.5], [s.x + 700, s.z + 500, 0.74], [s.x - 900, s.z + 1300, 0.3], [s.x + 1500, s.z - 1100, 0.95]].map((q, i) => ({ place: l.name + ', place ' + (i + 1), set: () => K.go(l.id, { at: [q[0], q[1], i * 1.7], time: q[2] }) })); };
  const partsOf = m => (m.stages || [null]).map((s, k) => ({
    place: m.name + (s ? ', part ' + (k + 1) + ' (' + s.name + ')' : ''), ride: true, mission: m.name, part: k + 1,
    set: () => { for (const b in bikeChecks) bikeChecks[b].checked = b === 'b80'; player.bike = BIKES.b80; setBikeDefaultGear('b80'); K.riders(0); m.retry = k ? { stage: k, hp: 100, scrap: 0, steps: 0 } : null; startMission(m); if (CAMP.endCut) CAMP.endCut(); },
  }));
  const inWall = s => safe(() => CAMP.solidAt(s.pos.x, s.pos.y + 0.6, s.pos.z, -0.5), false);
  const markPos = () => { const R = CAMP.run; for (const m of (R && R.marks) || []) { const p = safe(m.pos, null); if (p) return p; } return null; };
  async function ride(step, seconds) {
    const events = {}, stuck = [], r = { place: step.place, mission: step.mission, part: step.part, riders: 0, crashes: 0, msStep: 0, worstMs: 0, air: 0, seen: [] }; let ms = 0, steps = 0, air = 0, low = 0;
    const listen = (type, msg) => { events[type] = (events[type] || 0) + 1; if (type === 'stuck') stuck.push(msg); }; D.onEvent.push(listen);
    const bad = new Map(), again = (id, wrong, times, f) => { const n = wrong ? (bad.get(id) || 0) + 1 : 0; bad.set(id, n); if (n === times) f(); };
    if (inWall(player.state)) found('ride', 'You start inside something solid', step.place);
    try {
      for (let s = 1; s <= seconds; s++) {
        const p = markPos();
        BOT.controls = null; BOT.auto = p && Math.hypot(p.x - player.state.pos.x, p.z - player.state.pos.z) > 30 ? { mode: 'goto', i: 0, x: p.x, z: p.z, stop: 12, speed: 24 } : { mode: 'approach', i: 0, target: 'hostile', fire: true, range: 300, speed: 22 };
        const t = performance.now();
        for (let i = 0; i < 144; i++) { stepSimulation(); if (CAMP.cut && CAMP.endCut) CAMP.endCut(); if (!player.state.grounded) air++; steps++; }
        const d = performance.now() - t; ms += d; r.worstMs = Math.max(r.worstMs, d / 144);
        if (game.paused || (CAMP.run && CAMP.run.over)) break;                      // won or lost: nothing more to see here
        D.check();
        r.riders = Math.max(r.riders, aiRiders.length);
        for (const o of aiRiders) {
          if (o.dead || o.health <= 0 || o.state.crashed || o.bail) continue; const q = o.state.pos, who = o.ai && (o.ai.name || o.kind) || 'rider', at = step.place + ' @ ' + Math.round(q.x) + ',' + Math.round(q.z);
          again(o.id + 'u', q.y < K.groundAt(q.x, q.z, q.y) - 4, 2, () => found('ride', 'A rider is under the ground', at + ' (' + who + ')', null, false));
          again(o.id + 'w', inWall(o.state), 3, () => found('ride', 'A rider is inside something solid', at + ' (' + who + ')', null, false));
        }
        if (s % 3 === 0 || low) {
          frameBody(0, 0, C.clock, false); info.reset(); const seen = bikeSeen();
          if (seen !== null) { r.seen.push(seen); low = seen < LIMIT.hidden ? low + 1 : 0; if (low === 2) found('ride', 'Something keeps hiding the bike from the camera', step.place + ' @ ' + [player.state.pos.x, player.state.pos.y, player.state.pos.z].map(Math.round).join()); }
        }
        if (s % 4 === 0) await nextFrame();
      }
    } finally { D.onEvent.splice(D.onEvent.indexOf(listen), 1); }
    r.crashes = events['player-crash'] || 0; r.stuck = stuck.length; r.hidden = Math.round(r.seen.filter(v => v < LIMIT.hidden).length / Math.max(1, r.seen.length) * 100); delete r.seen;
    r.air = Math.round(air / Math.max(1, steps) * 100); r.msStep = r3(ms / Math.max(1, steps)); r.worstMs = r3(r.worstMs); r.stuckAt = stuck.slice(0, 4);
    if (stuck.length >= 3) found('ride', 'Riders keep getting stuck', step.place + ': ' + stuck.slice(0, 3).join('; '), null, false);
    return r;
  }

  // ================================================================ 3. ROADS ===================================================================
  // How rough a road is: how much its height bends over 3 units each way, along the middle (a bike at 60 mph leaves the ground at about 0.4)
  const G = () => CAMP.places || {};
  const ROADS = [
    { name: 'Clan road', level: 'big', line: () => ({ len: ROAD.len, at: s => roadAt(s), skip: s => s < 40 || s > ROAD.len - 40 || ROAD.jumps.some(j => Math.abs(s - j.s) < 60 + j.ramp + j.flat) }) },
    { name: 'Old highway', level: 'wavy', line: () => G().hwy.route }, { name: 'Drive-In road', level: 'wavy', line: () => G().spur.route }, { name: 'Night Haul road', level: 'big', line: () => G().haul.route },
    { name: 'Road to the Den', level: 'big', line: () => G().denRoad.route }, { name: 'Crown road', level: 'big', line: () => G().crownRoad.route }, { name: 'Snowline Pass', level: 'pass', line: () => Object.assign(Object.create(G().pass.route), { skip: s => Math.abs(s - G().gorgeS) < 95 }) },      // the gorge: the player crosses on the timber bridge, a prop, not on the terrain the road scan follows, so the cut across it isn't a road bump
  ];
  function road(R) {
    if (currentLevel.id !== R.level) K.go(R.level);
    const l = R.line(), d = 3, bends = []; let worst = 0, at = null;
    const h = s => { const q = l.at(s); return K.groundAt(q.x, q.z, q.y === undefined ? 1e9 : q.y + 1.5); };
    for (let s = d; s < l.len - d; s += 2) { if (l.skip && l.skip(s)) continue; const b = Math.abs(h(s + d) + h(s - d) - 2 * h(s)); bends.push(b); if (b > worst) { worst = b; const q = l.at(s); at = Math.round(q.x) + ',' + Math.round(q.z); } }
    bends.sort((a, b) => a - b);
    if (worst > LIMIT.bump) found('road', 'There is a sharp bump in a road', R.name + ' @ ' + at, null, false);
    return { name: R.name, length: Math.round(l.len), rough: r3(mean(bends)), bumpy: r3(bends[Math.floor(bends.length * 0.99)] || 0), worst: r3(worst), at };
  }

  // ================================================================ RUN IT =====================================================================
  const PLACES = LEVELS.filter(l => !l.locked).flatMap(spots).concat(MISSIONS.flatMap(partsOf));
  const RIDE = 12, wants = only => k => !only || only.split(',').includes(k);
  C.steps = only => { const w = wants(only); return (w('glitches') || w('missions') ? range().length : 0) + (w('roads') ? ROADS.length : 0); };
  const range = () => { const m = /[?&]views=(\d+)-(\d+)/.exec(location.search); return m ? PLACES.slice(+m[1], +m[2] + 1) : PLACES; };
  C.run = async (only, progress) => {
    const w = wants(only), t0 = performance.now(), res = C.now = { findings: [], views: [], rides: [], roads: [], sounds: null, seconds: 0, left: 0 }, before = D.problems.length;
    window.missionSuccess = () => {};        // winning by accident must not move the saved game on
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    C.clock = performance.now();
    if (w('glitches') || w('missions')) for (const step of range()) {
      progress((step.ride ? 'Riding and looking: ' : 'Looking for glitches: ') + step.place);
      await nextFrame();
      if (performance.now() - t0 > 300000) { res.left++; continue; }                // five minutes is enough for anyone: on a slow machine the rest is skipped, and it says so
      try {
        if (D.seed) D.seed(11);
        BOT.auto = null; BOT.controls = { gas: false }; step.set(); game.paused = false;
        for (let i = 0; i < 144; i++) stepSimulation();                              // (the bike settles on its wheels)
        if (step.ride && w('missions')) res.rides.push(await ride(step, RIDE));
        if (w('glitches')) { if (CAMP.endCut && CAMP.cut) CAMP.endCut(); look(step.place); }
      } catch (e) { D.problem('error', 'Check-up: ' + step.place + ' stopped: ' + e.message, e.stack); }
    }
    BOT.auto = null; BOT.controls = { gas: false };
    if (w('roads')) for (const R of ROADS) { progress('Roads: ' + R.name); await nextFrame(); try { res.roads.push(road(R)); } catch (e) { D.problem('error', 'Check-up: ' + R.name + ' could not be measured: ' + e.message, e.stack); } }
    if (w('sound') && location.protocol.startsWith('http')) {
      const gone = (await Promise.all(MUSIC_TRACKS.map(t => fetch(t.file, { method: 'HEAD' }).then(r => r.ok ? null : t.file, () => t.file)))).filter(Boolean);
      res.sounds = { files: MUSIC_TRACKS.length, missing: gone }; for (const f of gone) found('sound', 'A music file is missing: ' + f, 'music', null, false);
    }
    K.checkGl();
    for (const p of D.problems.slice(before)) res.findings.push({ kind: p.kind, text: p.text, count: p.count, places: [p.where], pictures: [] });
    res.seconds = Math.round((performance.now() - t0) / 1000);
    return res;
  };
  C.slim = r => r && Object.assign({}, r, { findings: r.findings.map(f => Object.assign({}, f, { pictures: [] })) });

  // ================================================================ SHOW IT ====================================================================
  const sum = r => { const v = r.views, seen = r.rides, L = [];
    if (v.length) L.push('looked at ' + v.length + ' places'); if (seen.length) L.push('rode ' + seen.length + ' mission parts'); if (r.roads.length) L.push('measured ' + r.roads.length + ' roads'); if (r.sounds) L.push('checked ' + r.sounds.files + ' music files');
    return L.join(', ').replace(/, ([^,]*)$/, ' and $1') + ' in ' + r.seconds + ' seconds' + (r.left ? '. ' + r.left + ' places were skipped because this computer needed too long' : ''); };
  const byMission = r => { const m = new Map(); for (const q of r.rides) { const o = m.get(q.mission) || { name: q.mission, parts: 0, riders: 0, crashes: 0, stuck: 0, hidden: 0, ms: 0, worst: 0 }; o.parts++; o.riders = Math.max(o.riders, q.riders); o.crashes += q.crashes; o.stuck += q.stuck; o.hidden += q.hidden; o.ms += q.msStep; o.worst = Math.max(o.worst, q.worstMs); m.set(q.mission, o); } return [...m.values()].map(o => Object.assign(o, { hidden: Math.round(o.hidden / o.parts), ms: r3(o.ms / o.parts) })); };
  C.text = r => {
    const L = [r.findings.length + ' thing(s) to look at. ' + sum(r)];
    for (const f of r.findings) L.push('  [' + f.kind + '] ' + f.text + (f.count > 1 ? ' x' + f.count : '') + (f.fresh ? ' (new)' : '') + ': ' + f.places.join(' | '));
    if (r.rides.length) { L.push('Mission parts (riders, crashes, times riders got stuck, % of the time the bike was hidden, % in the air, physics ms per step and worst second):'); for (const q of r.rides) L.push('  ' + q.place + ': ' + [q.riders, q.crashes, q.stuck, q.hidden + '%', q.air + '%', q.msStep, q.worstMs].join(', ') + (q.stuckAt.length ? '   stuck: ' + q.stuckAt.join('; ') : '')); }
    if (r.roads.length) { L.push('Roads (average, 99% and worst bend in 3 units):'); for (const q of r.roads) L.push('  ' + q.name + ': ' + q.rough + ', ' + q.bumpy + ', ' + q.worst + ' at ' + q.at + '   length ' + q.length); }
    if (r.views.length) { L.push('Pictures (flicker, fighting surfaces, holes, pop-in %, shadow crawl, black, brightness, bike seen, ground gap average and worst):'); for (const v of r.views) L.push('  ' + v.place + ': ' + [v.flicker, v.fight, v.holes, v.pop, v.crawl, v.black, v.light, v.bike, v.gap, v.gapWorst].join(', ')); }
    return L.join('\n');
  };
  C.html = r => {
    const n = r.findings.length, table = (head, rows) => '<table class="db-t"><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr>' + rows.map(q => '<tr>' + q.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</table>';
    return '<h3>' + (n ? n + (n === 1 ? ' thing' : ' things') + ' to look at' : 'Nothing wrong found') + '</h3><p>The check-up ' + esc(sum(r)) + '.</p>' +
      (n ? '<ul class="db-find">' + r.findings.map(f => '<li><b>' + esc(f.text) + '</b>' + (f.fresh ? ' <em>new since your last run</em>' : '') + '<span>' + esc(f.places.slice(0, 4).join(' / ')) + (f.places.length > 4 ? ' and ' + (f.places.length - 4) + ' more' : '') + '</span>' + f.pictures.filter(p => p.url).map(p => '<img alt="' + esc(p.place).replace(/"/g, '') + '" src="' + p.url + '">').join('') + '</li>').join('') + '</ul>' : '') +
      (r.rides.length ? '<h3>Missions</h3><p>Every part of every mission, ' + RIDE + ' seconds each on the autopilot. It can\'t play them properly, so this shows trouble with the riders and the camera, not how hard they are.</p>' + table(['Mission', 'Parts', 'Riders', 'Riders stuck', 'Bike hidden', 'Physics'], byMission(r).map(q => [esc(q.name), q.parts, q.riders, q.stuck, q.hidden + '%', q.ms.toFixed(2) + ' ms'])) : '') +
      (r.roads.length ? '<h3>Roads</h3><p>How much the road bends within a bike\'s length. Lower is smoother.</p>' + table(['Road', 'Average', 'Worst bump', 'Where'], r.roads.map(q => [esc(q.name), q.rough.toFixed(3), q.worst.toFixed(2), q.at])) : '');
  };
})();
