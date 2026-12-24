// MOTO HUNTER - weapons, part 2 of 2: rockets (loaded after weapons/tires.js)
/* ============================================================================
   Whistlers: a rack of three rockets on the left of the bike. One press lights all three, one after another, and each one flies dead
   straight along the line the bike was pointing when it left. They don't steer and they don't drop, so you aim with the bike.
   (With a target locked near your sights they leave at its height, because a bike can't look up or down, and otherwise just clear of the
   ground right ahead. The rest is up to you.)
   The rack holds a few salvos and refills by itself. In the story it is bought at the garage; on a free ride it is a tick box in Bike Setup.
   The first of what can become several rockets: everything that makes a Whistler a Whistler is in ROCKET.
   The game works without this file: every call into it is optional.
   ========================================================================== */
(() => {
  const DT = FIXED_STEP, K = bulletWorldScale, V3 = (x, y, z) => new THREE.Vector3(x, y, z), S = CAMP.sfx, $ = id => document.getElementById(id);
  const ROCKET = CAMP.ROCKET = {
    salvo: 3, gap: 0.12,                      // rockets per press, and the seconds between them
    speed: 150, top: 430, push: 800,          // world units / s as it leaves (on top of your own speed), flat out, and how hard it speeds up
    life: 2.6,                                // seconds until it burns out and bursts
    direct: 14, blast: 12, radius: 11,        // damage of a square hit, and of the blast at its middle, fading to nothing at the edge
    self: 0.35,                               // your share if you are too close to your own
    fuse: 0.9,                                // how far past the edge of a bike it still goes off
    spread: 0.004,
    salvos: 4, reload: 9, cool: 0.55,         // salvos carried, seconds to refill one, seconds between two presses
    cone: 0.16, range: 420,                   // when a locked target sets the height they leave at
    clear: 60,                                // with nobody locked, they are tipped up enough to clear the ground this far ahead
    punch: 14,                                // the shared punch button throws a punch when an enemy is nearer than this, and lights rockets when nobody is
  };
  const TUBES = [[0.5, 0.74, 0.55], [0.7, 0.74, 0.55], [0.6, 0.91, 0.55]];           // the back ends of the three tubes, in the bike's own frame

  // ---- the rack
  const rack = CAMP.rack = { salvos: ROCKET.salvos, fill: 0, left: 0, gapT: 0, cool: 0, was: false, run: null, punchT: -9 };
  let free = loadSetting('rockets', '1') === '1';
  { const c = $('bs-rockets'); if (c) { c.checked = free; c.addEventListener('change', () => { free = c.checked; saveSetting('rockets', free ? '1' : '0'); c.blur(); }); } }
  const level = CAMP.rocketLevel = () => (game.mission ? CAMP.up('rockets') : free ? 1 : 0);
  CAMP.rocketRack = k => {                                                           // three lengths of exhaust pipe, hose clamps and a bracket cut from a road sign
    const M = CAMP.MAT;
    TUBES.forEach(([x, y, z], i) => { k.cyl(x, y, z, 0.085, 0.085, 0.95, 12, [0x8d8577, 0x7a6a58, 0x9a8f80][i], M.paint, { axis: 'z', ao: 1, open: true, profile: [[0.07, 0], [0.085, 0.03], [0.085, 0.92], [0.094, 0.95], [0.07, 0.95], [0.07, 0.6]] }); for (const d of [0.16, 0.7]) k.cyl(x, y, z + d, 0.095, 0.095, 0.05, 12, 0x3a3d42, M.paint, { axis: 'z', ao: 1, open: true }); });
    k.box(0.6, 0.6, 0.95, 0.44, 0.05, 0.62, 0xc9a227, M.paint, { ao: 1 }); k.box(0.36, 0.56, 0.95, 0.24, 0.07, 0.1, 0x3b3f45, M.paint, { ao: 1 }); k.rod([0.5, 0.74, 0.55], [0.24, 0.62, 0.3], 0.018, 0xb3342a); k.rod([0.6, 0.91, 0.55], [0.22, 0.74, 0.32], 0.018, 0x222222);
  };
  let mount = null, tips = [];
  function showRack() {
    const on = level() > 0; if (!on && !mount) return;
    if (!mount) { const k = new CAMP.Kit(); CAMP.rocketRack(k); mount = new THREE.Group(); mount.add(k.mesh()); tips = TUBES.map(t => { const m = bodyMesh(); m.position.set(t[0], t[1], t[2] + 0.62); mount.add(m); return m; }); player.model.chassis.add(mount); }
    mount.visible = on; const n = rack.left > 0 ? rack.left : rack.salvos > 0 ? ROCKET.salvo : 0; tips.forEach((m, i) => { m.visible = i >= ROCKET.salvo - n; });
  }

  // ---- the rockets
  const live = CAMP.rockets = [], pool = [];
  let bodyGeo = null, flameGeo = null;
  function bodyMesh() {
    if (!bodyGeo) { const k = new CAMP.Kit(), M = CAMP.MAT; k.cyl(0, 0, -0.4, 0.062, 0.062, 0.62, 10, 0xd8cba6, M.paint, { axis: 'z', ao: 1 }); k.cyl(0, 0, -0.12, 0.066, 0.066, 0.09, 10, 0xb3342a, M.paint, { axis: 'z', ao: 1 }); k.cyl(0, 0, 0.22, 0.066, 0.008, 0.22, 10, 0xb3342a, M.paint, { axis: 'z', ao: 1 }); k.box(0, -0.13, -0.32, 0.02, 0.26, 0.16, 0x3a3d42, 0, { ao: 1 }); k.box(0, -0.01, -0.32, 0.26, 0.02, 0.16, 0x3a3d42, 0, { ao: 1 }); bodyGeo = k.geometry(); }
    const m = new THREE.Mesh(bodyGeo, CAMP.propMat); m.castShadow = true; return m;
  }
  function rocketModel() {
    if (pool.length) { const g = pool.pop(); g.visible = true; return g; }
    if (!flameGeo) { flameGeo = new THREE.ConeGeometry(0.15, 1.7, 10, 1, true); flameGeo.rotateX(-Math.PI / 2); flameGeo.translate(0, 0, -1.2); }
    const g = new THREE.Group(), b = bodyMesh(); b.scale.setScalar(1.7); g.add(b);
    g.add(new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })));
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: CAMP.glowTex(), color: 0xff9a3c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); h.position.z = -0.8; h.scale.setScalar(3.4); g.add(h); scene.add(g); return g;
  }
  const drop = i => { const r = live[i]; r.g.visible = false; pool.push(r.g); live[i] = live[live.length - 1]; live.pop(); };
  const clear = CAMP.clearRockets = () => { while (live.length) drop(live.length - 1); Object.assign(rack, { salvos: ROCKET.salvos, fill: 0, left: 0, cool: 0 }); };
  { const o = CAMP.leave; CAMP.leave = q => { clear(); o(q); }; }

  const _e = new THREE.Euler(), _d = V3(0, 0, 0), _t = V3(0, 0, 0);
  function launch(n) {
    const s = player.state, T = TUBES[n % 3]; _e.set(s.pitch, s.yaw, s.roll, 'YXZ'); const p = V3(T[0], T[1], T[2] + 1.1).applyEuler(_e).add(s.pos), rnd = () => (Math.random() - 0.5) * 2 * ROCKET.spread; _d.set(0, 0, 1).applyEuler(_e);
    const f = CAMP.target; let aimed = false; if (f && CAMP.foeOk(f)) {
      const q = CAMP.foePos(f), dx = q.x - p.x, dz = q.z - p.z, far = Math.hypot(dx, dz), up = q.y + (f.isThing || f.isTruck ? f.aimY || (f.isTruckThing ? 1.6 : 0) : 0.7 * (f.bossScale || 1)) - p.y;
      if (far > 6 && far < ROCKET.range && Math.abs(wrapAngle(Math.atan2(dx, dz) - s.yaw)) < ROCKET.cone && Math.abs(up / far) < 0.7) { const a = Math.atan2(up, far); aimed = true; _d.set(Math.sin(s.yaw) * Math.cos(a), Math.sin(a), Math.cos(s.yaw) * Math.cos(a)); }
    }
    if (s.grounded && !aimed) {                                                       // nobody locked, riding: tipped up just enough to clear the ground right ahead, or a small rise would eat all three
      const sx = Math.sin(s.yaw), sz = Math.cos(s.yaw); let a = Math.asin(clamp(_d.y, -1, 1)); const most = a + 0.35; for (let k = 6; k <= ROCKET.clear; k += 6) a = Math.max(a, Math.atan2(getTerrainHeight(p.x + sx * k, p.z + sz * k) + 0.9 - p.y, k));
      a = Math.min(a, most); _d.set(sx * Math.cos(a), Math.sin(a), sz * Math.cos(a));
    }
    _d.x += rnd(); _d.y += rnd(); _d.z += rnd(); _d.normalize(); const g = rocketModel(), own = Math.max(0, s.vel.dot(_d) * K);
    g.position.copy(p); g.lookAt(_t.copy(p).add(_d)); live.push({ g, p, d: _d.clone(), v: ROCKET.speed + own, top: ROCKET.top + own * 0.5, t: 0, trail: 0 });
    spawnPuffs(p.x - _d.x * 1.8, p.y - _d.y * 1.8, p.z - _d.z * 1.8, 5, 'rsmoke'); spawnPuffs(p.x, p.y, p.z, 2, 'flame'); CAMP.shake(p.x, p.y, p.z, 0.1);
    S.noise(0.55, { f: 700, f2: 2600, v: 0.5, a: 0.012, q: 0.6 }); S.noise(0.12, { type: 'lowpass', f: 900, f2: 200, v: 0.5 }); S.tone(2300 + n * 170, 0.75, { f2: 900, v: 0.035, type: 'triangle', at: 0.04 }); botEvent('rocket', 'launched');
  }
  // `want`: the rocket button is down. Called once a step, after the player's other weapons
  CAMP.rocketTrigger = want => {
    const s = player.state, ok = level() > 0 && !s.crashed && !player.bail && !CAMP.cut && !(CAMP.run && CAMP.run.over), hit = want && !rack.was; rack.was = want; if (rack.cool > 0) rack.cool -= DT;
    if (!ok) { rack.left = 0; return; }
    if (hit && !rack.left && rack.cool <= 0) { if (rack.salvos > 0) { rack.salvos--; rack.left = ROCKET.salvo; rack.gapT = 0; rack.cool = ROCKET.cool; } else playDryClick(); }
    if (rack.left > 0 && (rack.gapT -= DT) <= 0) { launch(ROCKET.salvo - rack.left); rack.left--; rack.gapT += ROCKET.gap; }
  };
  // the shared button (RB): rockets, unless somebody is close enough to punch, or you were punching a moment ago
  CAMP.rocketsNotFists = () => {
    if (!level()) return false; const p = player.state.pos, near = aiRiders.some(r => !r.ai.ally && r.state && !r.state.crashed && r.health > 0 && Math.hypot(r.state.pos.x - p.x, r.state.pos.z - p.z) < ROCKET.punch);
    if (near) rack.punchT = simTime; return !near && simTime - rack.punchT > 0.9;
  };

  function burst(r, foe, thing) {
    const { x, y, z } = r.p, n = GFX_PHONE ? 0.5 : 1; spawnPuffs(x, y, z, Math.round(22 * n), 'blast'); spawnPuffs(x, y, z, Math.round(10 * n), 'fireball'); spawnPuffs(x, y, z, Math.round(8 * n), 'flame'); spawnPuffs(x, y + 0.4, z, Math.round(5 * n), 'plume'); spawnPuffs(x, y, z, 10, 'spark'); if (y - getTerrainHeight(x, z) < 3) spawnPuffs(x, y, z, Math.round(16 * n), 'dirt');
    spawnFlash(x, y, z, 0.3); if (y - getTerrainHeight(x, z) < 4) spawnShockwave(x, z, 40, 13, 1.6); CAMP.shake(x, y, z, 0.4);
    const v = Math.max(0.12, 1 - r.p.distanceTo(camera.position) / 700); S.noise(0.75, { type: 'lowpass', f: 2600, f2: 90, v: 0.85 * v, a: 0.003 }); S.tone(95, 0.45, { f2: 32, v: 0.7 * v, a: 0.003 });
    if (foe) { foe.state.vel.x += r.d.x * 6; foe.state.vel.z += r.d.z * 6; foe.state.vel.y += 3; damageRider(foe, player, ROCKET.direct, x, y, z); }
    if (thing) CAMP.hurtThing(thing, ROCKET.direct, player, x, y, z);
    for (const o of [player, ...aiRiders]) {
      if (o === foe || !o.state || o.state.crashed || o.health <= 0 || (o !== player && CAMP.sameTeam(player, o))) continue; const q = o.state.pos, d = Math.hypot(q.x - x, q.y + 0.5 - y, q.z - z); if (d >= ROCKET.radius) continue;
      const f = 1 - d / ROCKET.radius, h = Math.hypot(q.x - x, q.z - z) || 1, me = o === player; o.state.vel.x += (q.x - x) / h * 6 * f; o.state.vel.z += (q.z - z) / h * 6 * f; o.state.vel.y += 4 * f; damageRider(o, me ? { boom: 1 } : player, ROCKET.blast * f * (me ? ROCKET.self : 1), q.x, q.y + 1, q.z);
    }
    for (const t of CAMP.things.slice()) if (t !== thing && t.alive && t.team !== 'us') { const d = t.pos.distanceTo(r.p) - (t.solid ? 0 : t.r); if (d < ROCKET.radius) CAMP.hurtThing(t, ROCKET.blast * (1 - Math.max(0, d) / ROCKET.radius), player); }
    botEvent('rocket', foe ? 'hit ' + (foe.kind || 'rider') : thing ? 'hit ' + thing.name : 'burst');
  }
  CAMP.stepRockets = () => {
    const now = CAMP.run || game.mission || currentLevel; if (rack.run !== now) { rack.run = now; clear(); }                                     // a new ride starts with a full rack
    if (rack.salvos < ROCKET.salvos && level() > 0 && (rack.fill += DT / ROCKET.reload) >= 1) { rack.fill = 0; rack.salvos++; }
    for (let i = live.length - 1; i >= 0; i--) {
      const r = live[i], p = r.p; r.t += DT; r.v = Math.min(r.top, r.v + ROCKET.push * DT); const dx = r.d.x * r.v * DT, dy = r.d.y * r.v * DT, dz = r.d.z * r.v * DT, L2 = dx * dx + dy * dy + dz * dz; let best = 2, foe = null, thing = null;
      const c1 = p.y + dy - getTerrainHeight(p.x + dx, p.z + dz); if (c1 <= 0) { const c0 = p.y - getTerrainHeight(p.x, p.z); best = c0 > 0 ? c0 / (c0 - c1) : 0; }
      best = Math.min(best, warehouseSegmentHit(p.x, p.y, p.z, p.x + dx, p.y + dy, p.z + dz));
      for (const o of aiRiders) { if (!o.state || o.state.crashed || o.health <= 0 || CAMP.sameTeam(player, o)) continue; const q = o.state.pos, bs = o.bossScale || 1, R = GUN.hitRadius * bs + ROCKET.fuse, cx = q.x - p.x, cy = q.y + 0.6 * bs - p.y, cz = q.z - p.z, t = clamp((cx * dx + cy * dy + cz * dz) / L2, 0, 1); if ((cx - dx * t) ** 2 + (cy - dy * t) ** 2 + (cz - dz * t) ** 2 <= R * R && t <= best) { best = t; foe = o; } }
      const h = CAMP.sweepThings('us', p.x, p.y, p.z, dx, dy, dz); if (h.hit && h.k <= best + (h.hit.solid ? 0.02 : 0)) { best = h.k; thing = h.hit; foe = null; }
      const k = Math.min(1, best); p.x += dx * k; p.y += dy * k; p.z += dz * k;
      if (best <= 1 || r.t > ROCKET.life) { drop(i); burst(r, foe, thing); continue; }
      r.trail += r.v * DT * k; const gap = GFX_PHONE ? 7 : 3.2; while (r.trail > gap) { r.trail -= gap; spawnPuffs(p.x - r.d.x * (1.6 + r.trail), p.y - r.d.y * (1.6 + r.trail), p.z - r.d.z * (1.6 + r.trail), 1, 'rsmoke'); }
    }
  };
  CAMP.drawRockets = () => { showRack(); for (const r of live) { const a = accumulator * r.v; r.g.position.set(r.p.x + r.d.x * a, r.p.y + r.d.y * a, r.p.z + r.d.z * a); const f = 0.8 + 0.4 * Math.random(); r.g.children[1].scale.set(f, f, 0.8 + 0.5 * Math.random()); } };

  // ---- on the glass: one little rocket per salvo, to the left of the health bar. The next one fills up
  CAMP.rocketHud = (c, W, H) => {
    if (!level()) return; const touch = document.body.classList.contains('touch-on'), n = ROCKET.salvos, x0 = W / 2 - Math.min(touch ? 150 : 210, W * (touch ? 0.15 : 0.21)) - 16 - n * 13, y0 = H - (touch ? 34 : 45);
    for (let i = 0; i < n; i++) {
      const x = x0 + i * 13, k = i < rack.salvos ? 1 : i === rack.salvos ? rack.fill : 0, shape = () => { c.beginPath(); c.moveTo(x + 4, y0); c.quadraticCurveTo(x + 8, y0 + 5, x + 8, y0 + 9); c.lineTo(x + 8, y0 + 17); c.lineTo(x + 10, y0 + 23); c.lineTo(x - 2, y0 + 23); c.lineTo(x, y0 + 17); c.lineTo(x, y0 + 9); c.quadraticCurveTo(x, y0 + 5, x + 4, y0); c.closePath(); };
      shape(); c.fillStyle = 'rgba(14,9,5,0.65)'; c.fill(); if (k > 0) { c.save(); c.beginPath(); c.rect(x - 3, y0 + 23 * (1 - k), 14, 23 * k); c.clip(); shape(); c.fillStyle = k < 1 ? 'rgba(224,168,62,0.5)' : '#e8a93c'; c.fill(); if (k === 1) { c.fillStyle = '#b3342a'; c.fillRect(x - 3, y0, 14, 7); } c.restore(); if (k === 1) { shape(); } } else shape(); c.lineWidth = 1.2; c.strokeStyle = 'rgba(20,12,4,0.9)'; c.stroke();
    }
  };
  // ---- touch: a button of its own
  { const b = $('t-rkt'), up = () => { touchCtl.rocket = false; b.classList.remove('down'); }; if (b) { b.addEventListener('pointerdown', e => { e.preventDefault(); touchCtl.rocket = true; b.classList.add('down'); try { b.setPointerCapture(e.pointerId); } catch (x) {} }); ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => b.addEventListener(n, up)); } }
  { const o = CAMP.uiFrame; CAMP.uiFrame = dt => { if (o) o(dt); const b = $('t-rkt'); if (b) { b.classList.toggle('on', touchCtl.on && level() > 0); b.classList.toggle('off', !rack.salvos); } }; }
})();
