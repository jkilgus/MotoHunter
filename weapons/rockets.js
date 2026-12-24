// MOTO HUNTER - weapons, part 2 of 2: rockets (loaded after weapons/tires.js)
/* ============================================================================
   Rockets are a weapon you bolt onto a hard point in place of a machine gun. The bike has three: two on the front and one on the back.
   A hard point loaded with rockets fires three, one after another, each dead straight along the way it is pointing when it leaves. They
   don't steer and they don't drop, so you aim with the bike. A front pod fires forward, the rear pod fires backward.
   (With a target locked near where a pod points, the rockets leave at its height, because a bike can't look up or down; otherwise they
   just clear the ground ahead.) Each pod holds a few salvos and refills by itself. It fires with that hard point's own trigger.
   In the story rockets are unlocked at Rosie's garage; on a free ride you pick them from a hard point's menu in Bike Setup.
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
    salvos: 4, reload: 9, cool: 0.55,         // salvos a pod carries, seconds to refill one, seconds between two presses
    cone: 0.16, range: 420,                   // when a locked target sets the height they leave at
    clear: 60,                                // with nobody locked, they are tipped up enough to clear the ground this far ahead
  };
  // the three hard points, in the bike's own frame: where the pod sits and whether it points backward. (The front two sit beside the
  // handlebars like the guns; the rear one points back over the tail.)
  const HP = [
    { x: 0.46, y: 0.9, z: 0.5, back: false },
    { x: -0.46, y: 0.9, z: 0.5, back: false },
    { x: 0, y: 0.96, z: -1.5, back: true },
  ];
  const PTUBE = [[-0.085, 0, 0], [0.085, 0, 0], [0, 0.15, 0]];                       // the three tubes of one pod, centred, pointing +z
  const isRocket = CAMP.isRocket = gi => !!(player.gunOn[gi] && player.gunCal[gi] && player.gunCal[gi].rocket);
  const anyRocket = () => isRocket(0) || isRocket(1) || isRocket(2);
  CAMP.rocketsUnlocked = () => (game.mission ? CAMP.up('rockets') > 0 : true);       // whether rockets may be fitted at all (story: bought at the garage)

  // ---- building a pod (three stubby tubes of exhaust pipe on a road-sign bracket). Built pointing +z; the group is turned for the rear
  let podGeo = null;
  CAMP.rocketPod = k => {
    const M = CAMP.MAT;
    PTUBE.forEach(([x, y], i) => { k.cyl(x, y, -0.4, 0.08, 0.08, 0.85, 12, [0x8d8577, 0x7a6a58, 0x9a8f80][i], M.paint, { axis: 'z', ao: 1, open: true, profile: [[0.065, 0], [0.08, 0.03], [0.08, 0.82], [0.088, 0.85], [0.065, 0.85], [0.065, 0.5]] }); for (const d of [0.12, 0.62]) k.cyl(x, y, -0.4 + d, 0.09, 0.09, 0.05, 12, 0x3a3d42, M.paint, { axis: 'z', ao: 1, open: true }); });
    k.box(0, 0.05, -0.42, 0.42, 0.05, 0.5, 0xc9a227, M.paint, { ao: 1 }); k.box(0, 0.06, -0.42, 0.2, 0.09, 0.08, 0x3b3f45, M.paint, { ao: 1 });
  };
  function podMesh() { if (!podGeo) { const k = new CAMP.Kit(); CAMP.rocketPod(k); podGeo = k.geometry(); } const m = new THREE.Mesh(podGeo, CAMP.propMat); m.castShadow = true; return m; }

  // show / hide rocket pods on any bike model, one per hard point that carries rockets. flags[gi] is true where a pod belongs.
  CAMP.dressPods = (model, flags) => {
    let pods = model.__pods; if (!pods) { pods = model.__pods = HP.map(hp => { const g = new THREE.Group(); g.add(podMesh()); const tip = podMesh(); tip.scale.setScalar(0.42); g.add(tip); g.__tip = tip; g.position.set(hp.x, hp.y, hp.z); g.rotation.y = hp.back ? Math.PI : 0; model.chassis.add(g); return g; }); }
    pods.forEach((g, gi) => { g.visible = !!flags[gi]; });
    return pods;
  };

  // ---- the flying rockets
  const live = CAMP.rockets = [], pool = [];
  let bodyGeo = null, flameGeo = null;
  function bodyMesh() {
    if (!bodyGeo) { const k = new CAMP.Kit(); k.cyl(0, 0, -0.4, 0.062, 0.062, 0.62, 10, 0xd8cba6, CAMP.MAT.paint, { axis: 'z', ao: 1 }); k.cyl(0, 0, -0.12, 0.066, 0.066, 0.09, 10, 0xb3342a, CAMP.MAT.paint, { axis: 'z', ao: 1 }); k.cyl(0, 0, 0.22, 0.066, 0.008, 0.22, 10, 0xb3342a, CAMP.MAT.paint, { axis: 'z', ao: 1 }); k.box(0, -0.13, -0.32, 0.02, 0.26, 0.16, 0x3a3d42, 0, { ao: 1 }); k.box(0, -0.01, -0.32, 0.26, 0.02, 0.16, 0x3a3d42, 0, { ao: 1 }); bodyGeo = k.geometry(); }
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

  // ---- one pod per hard point, each with its own ammo
  const racks = HP.map((hp, gi) => ({ gi, hp, salvos: ROCKET.salvos, fill: 0, left: 0, gapT: 0, cool: 0, was: false }));
  let runWas = null;
  const resetRacks = () => racks.forEach(r => Object.assign(r, { salvos: ROCKET.salvos, fill: 0, left: 0, gapT: 0, cool: 0, was: false }));
  const clear = CAMP.clearRockets = () => { while (live.length) drop(live.length - 1); resetRacks(); };
  { const o = CAMP.leave; CAMP.leave = q => { clear(); o(q); }; }

  const _e = new THREE.Euler(), _d = V3(0, 0, 0), _t = V3(0, 0, 0);
  function launch(L) {
    const s = player.state, hp = L.hp, yaw = s.yaw + (hp.back ? Math.PI : 0); _e.set(s.pitch, s.yaw, s.roll, 'YXZ');
    const tz = hp.z + (hp.back ? -0.55 : 0.55), jig = (Math.random() - 0.5) * 0.14;
    const p = V3(hp.x + jig, hp.y, tz).applyEuler(_e).add(s.pos), rnd = () => (Math.random() - 0.5) * 2 * ROCKET.spread;
    const sx = Math.sin(yaw), sz = Math.cos(yaw); _d.set(sx, 0, sz);
    const f = CAMP.target; let aimed = false;
    if (f && CAMP.foeOk(f)) {
      const q = CAMP.foePos(f), dx = q.x - p.x, dz = q.z - p.z, far = Math.hypot(dx, dz), up = q.y + (f.isThing || f.isTruck ? f.aimY || (f.isTruckThing ? 1.6 : 0) : 0.7 * (f.bossScale || 1)) - p.y;
      if (far > 6 && far < ROCKET.range && Math.abs(wrapAngle(Math.atan2(dx, dz) - yaw)) < ROCKET.cone && Math.abs(up / far) < 0.7) { const a = Math.atan2(up, far); aimed = true; _d.set(sx * Math.cos(a), Math.sin(a), sz * Math.cos(a)); }
    }
    if (s.grounded && !aimed) {                                                       // nobody locked: tip it up just enough to clear the ground ahead, so a small rise doesn't eat all three
      let a = 0; const most = 0.35; for (let k = 6; k <= ROCKET.clear; k += 6) a = Math.max(a, Math.atan2(getTerrainHeight(p.x + sx * k, p.z + sz * k) + 0.9 - p.y, k));
      a = Math.min(a, most); _d.set(sx * Math.cos(a), Math.sin(a), sz * Math.cos(a));
    }
    _d.x += rnd(); _d.y += rnd(); _d.z += rnd(); _d.normalize(); const g = rocketModel(), own = Math.max(0, s.vel.dot(_d) * K);
    g.position.copy(p); g.lookAt(_t.copy(p).add(_d)); live.push({ g, p, d: _d.clone(), v: ROCKET.speed + own, top: ROCKET.top + own * 0.5, t: 0, trail: 0 });
    spawnPuffs(p.x - _d.x * 1.8, p.y - _d.y * 1.8, p.z - _d.z * 1.8, 5, 'rsmoke'); spawnPuffs(p.x, p.y, p.z, 2, 'flame'); CAMP.shake(p.x, p.y, p.z, 0.1);
    S.noise(0.55, { f: 700, f2: 2600, v: 0.5, a: 0.012, q: 0.6 }); S.noise(0.12, { type: 'lowpass', f: 900, f2: 200, v: 0.5 }); S.tone(2300 + (ROCKET.salvo - L.left) * 170, 0.75, { f2: 900, v: 0.035, type: 'triangle', at: 0.04 }); botEvent('rocket', 'launched');
  }
  // one pod, once a step. `want` = its trigger is down
  function firePod(L, want, ok) {
    if (L.cool > 0) L.cool -= DT; const hit = want && !L.was; L.was = want;
    if (!ok) { L.left = 0; return; }
    if (hit && !L.left && L.cool <= 0) { if (L.salvos > 0) { L.salvos--; L.left = ROCKET.salvo; L.gapT = 0; L.cool = ROCKET.cool; } else playDryClick(); }
    if (L.left > 0 && (L.gapT -= DT) <= 0) { launch(L); L.left--; L.gapT += ROCKET.gap; }
  }
  // Called once a step with each hard point's trigger (front-left, front-right, rear). A rocket pod fires with that hard point's trigger.
  CAMP.fireRockets = (held, behind) => {
    const s = player.state, ok = !s.crashed && !player.bail && !CAMP.cut && !(CAMP.run && CAMP.run.over) && !game.paused;
    const touchAll = !!(typeof touchCtl !== 'undefined' && touchCtl.rocket);
    for (const L of racks) firePod(L, ok && isRocket(L.gi) && (held[L.gi] || touchAll), ok && isRocket(L.gi));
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
    const now = CAMP.run || game.mission || currentLevel; if (runWas !== now) { runWas = now; clear(); }                                      // a new ride starts with full pods
    for (const L of racks) if (isRocket(L.gi) && L.salvos < ROCKET.salvos && (L.fill += DT / ROCKET.reload) >= 1) { L.fill = 0; L.salvos++; }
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
  CAMP.drawRockets = () => {
    const pods = CAMP.dressPods(player.model, [isRocket(0), isRocket(1), isRocket(2)]);
    racks.forEach(L => { const g = pods[L.gi]; if (!g.visible) return; const n = L.left > 0 ? L.left : L.salvos > 0 ? ROCKET.salvo : 0; g.__tip.visible = n > 0; });
    for (const r of live) { const a = accumulator * r.v; r.g.position.set(r.p.x + r.d.x * a, r.p.y + r.d.y * a, r.p.z + r.d.z * a); const f = 0.8 + 0.4 * Math.random(); r.g.children[1].scale.set(f, f, 0.8 + 0.5 * Math.random()); }
  };

  // ---- on the glass: a little row of rockets for each loaded hard point, left of the health bar; the next one fills up
  CAMP.rocketHud = (c, W, H) => {
    const active = racks.filter(L => isRocket(L.gi)); if (!active.length) return;
    const touch = document.body.classList.contains('touch-on'), n = ROCKET.salvos, x0 = W / 2 - Math.min(touch ? 150 : 210, W * (touch ? 0.15 : 0.21)) - 16 - n * 13;
    active.forEach((L, row) => {
      const y0 = H - (touch ? 34 : 45) - row * 25;
      for (let i = 0; i < n; i++) {
        const x = x0 + i * 13, k = i < L.salvos ? 1 : i === L.salvos ? L.fill : 0, shape = () => { c.beginPath(); c.moveTo(x + 4, y0); c.quadraticCurveTo(x + 8, y0 + 5, x + 8, y0 + 9); c.lineTo(x + 8, y0 + 17); c.lineTo(x + 10, y0 + 23); c.lineTo(x - 2, y0 + 23); c.lineTo(x, y0 + 17); c.lineTo(x, y0 + 9); c.quadraticCurveTo(x, y0 + 5, x + 4, y0); c.closePath(); };
        shape(); c.fillStyle = 'rgba(14,9,5,0.65)'; c.fill(); if (k > 0) { c.save(); c.beginPath(); c.rect(x - 3, y0 + 23 * (1 - k), 14, 23 * k); c.clip(); shape(); c.fillStyle = k < 1 ? 'rgba(224,168,62,0.5)' : '#e8a93c'; c.fill(); if (k === 1) { c.fillStyle = '#b3342a'; c.fillRect(x - 3, y0, 14, 7); } c.restore(); if (k === 1) { shape(); } } else shape(); c.lineWidth = 1.2; c.strokeStyle = 'rgba(20,12,4,0.9)'; c.stroke();
      }
    });
  };
  // ---- touch: a ROCKET button that fires every loaded hard point at once
  { const b = $('t-rkt'), up = () => { touchCtl.rocket = false; b.classList.remove('down'); }; if (b) { b.addEventListener('pointerdown', e => { e.preventDefault(); touchCtl.rocket = true; b.classList.add('down'); try { b.setPointerCapture(e.pointerId); } catch (x) {} }); ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => b.addEventListener(n, up)); } }
  { const o = CAMP.uiFrame; CAMP.uiFrame = dt => { if (o) o(dt); const b = $('t-rkt'); if (b) { b.classList.toggle('on', touchCtl.on && anyRocket()); b.classList.toggle('off', !racks.some(L => isRocket(L.gi) && L.salvos > 0)); } }; }
})();
