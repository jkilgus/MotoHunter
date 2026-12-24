// MOTO HUNTER - weapons, part 1 of 2: tires you can shoot out (loaded after campaign/engine.js)
/* ============================================================================
   Every enemy bike has two tires and every enemy truck four or six, each with its own strength. Your shots that pass through a
   wheel wear its tire down; when it goes, it goes with a bang, and the rider has to live with it:
     - a bike limps: it is slower, it weaves, and it rides on the rim. A front tire that goes at speed throws him off
     - a truck loses a bit of its speed with every tire
   Hold the target button and the aim assist goes for the tires of the locked target; hold it again to go back.
   Your own tires, and your friends', can't be shot out. The game works without this file: every call into it is optional.
   ========================================================================== */
(() => {
  const K = bulletWorldScale, V3 = (x, y, z) => new THREE.Vector3(x, y, z), S = CAMP.sfx;
  const TIRE = CAMP.TIRE = {
    hp: 5, tough: { gunner: 7, heavy: 10, jetter: 7, sable: 22, lynx: 30, thief: 18 }, truckHp: 16,      // a rifle round takes 2, a 9mm round 1
    limp: [1, 0.58, 0.42], bossLimp: [1, 0.8, 0.66],                    // share of his top speed left with 0, 1, 2 flat tires
    truckLimp: 0.13, truckMin: 0.45,                                    // speed a truck loses per tire, and the least it is left with
    toBody: 0.35,                                                       // how much of a round that hits a tire still hurts the bike
    reach: 0.62, reachAimed: 0.9,                                       // how near the middle of the wheel a shot has to pass (easier with the aim assist on the tires)
    above: 0.25,                                                        // the assist aims this far above the middle, so rounds don't plow into the ground in front of the wheel
    throwSpeed: 48,                                                     // faster than this (world units / s), a blown front tire throws the rider
    hold: 0.35,                                                         // seconds the target button is held to switch between the rider and his tires
  };
  CAMP.aimLow = false;

  // ---- bikes: 0 = rear, 1 = front
  const _e = new THREE.Euler(), _h = V3(0, 0, 0), _p = V3(0, 0, 0);
  function hub(r, w, out) {
    const s = r.state, bs = r.bossScale || 1; _e.set(s.pitch, s.yaw, s.roll, 'YXZ');
    out.set(0, -(s.restLength - (w ? s.frontComp : s.rearComp)), (w ? 1 : -1) * s.wheelBase / 2).multiplyScalar(bs).applyEuler(_e).add(s.pos);
    out.y += (s.restLength - 0.5 * (s.rearComp + s.frontComp) + s.wheelRadius) * (bs - 1); return out;
  }
  const isBoss = r => !!(r.ai && r.ai.boss), hasTires = r => r !== player && !!r.ai && !r.ai.ally && !r.glider.on && !r.bail;
  const tiresOf = r => r.tires || (r.tires = (h => ({ hp: [h, h], flat: [false, false], flats: 0 }))(TIRE.tough[r.kind] || (isBoss(r) ? 22 : TIRE.hp)));
  // Where along this step (0..1) a round of yours goes through one of his wheels, or 2. The wheel is kept in tireHit.w
  const tireHit = CAMP.tireHit = (r, x0, y0, z0, dx, dy, dz) => {
    if (!hasTires(r) || CAMP.sameTeam(player, r)) return 2;
    const L2 = dx * dx + dy * dy + dz * dz, R = (CAMP.aimLow ? TIRE.reachAimed : TIRE.reach) * (r.bossScale || 1); let best = 2;
    for (let w = 0; w < 2; w++) {
      if (r.tires && r.tires.flat[w]) continue; hub(r, w, _h); const cx = _h.x - x0, cy = _h.y - y0, cz = _h.z - z0, t = clamp((cx * dx + cy * dy + cz * dz) / L2, 0, 1);
      if ((cx - dx * t) ** 2 + (cy - dy * t) ** 2 + (cz - dz * t) ** 2 <= R * R && t < best) { best = t; tireHit.w = w; }
    }
    return best;
  };
  CAMP.hurtTire = (r, w, amount, x, y, z) => {
    const shielded = r.ai.shield; damageRider(r, player, amount * TIRE.toBody, x, y, z); if (shielded || r.dead || r.state.crashed) return;
    const T = tiresOf(r); if (T.flat[w]) return; T.hp[w] -= amount; if (T.hp[w] <= 0) blow(r, w);
  };
  function blow(r, w) {
    const T = r.tires, s = r.state, boss = isBoss(r); T.flat[w] = true; T.flats++; r.limp = (boss ? TIRE.bossLimp : TIRE.limp)[T.flats]; hub(r, w, _h);
    botEvent('tire', (r.kind || 'rider') + ' ' + (w ? 'front' : 'rear')); bang(_h); CAMP.toast(w ? 'Front tire out' : 'Rear tire out', '#ffd27a'); strips(r, w);
    const sp = Math.hypot(s.vel.x, s.vel.z) * K;
    if (boss || !s.grounded || sp < TIRE.throwSpeed || !w) { s.vel.x *= 0.8; s.vel.z *= 0.8; return; }
    if (r.health <= BAIL.damage) { damageRider(r, player, r.health + 1, _h.x, _h.y, _h.z); return; }
    startBail(r); const b = r.bail && r.bail.wreck; if (b) { b.av = 0.05; b.vel.y += 5; b.vel.x *= 0.8; b.vel.z *= 0.8; }     // the wheel digs in and the bike goes over it
  }
  function bang(p) {
    spawnPuffs(p.x, p.y, p.z, 10, 'spark'); spawnPuffs(p.x, p.y, p.z, 8, 'dirt'); spawnPuffs(p.x, p.y, p.z, 5, 'smoke');
    const v = Math.max(0.15, 1 - p.distanceTo(player.state.pos) / 500); S.noise(0.09, { type: 'lowpass', f: 3800, f2: 500, v: 0.9 * v, a: 0.001 }); S.tone(210, 0.13, { f2: 60, v: 0.5 * v, a: 0.001 }); S.noise(0.7, { type: 'highpass', f: 5200, f2: 2600, v: 0.12 * v, at: 0.05 });
  }
  // Called for every bike with its controls, just before the physics: a flat tire pulls the bars about
  CAMP.limpControls = (r, c) => {
    const T = r.tires, s = r.state; if (!T.flats || !s.grounded) return c; const sp = Math.hypot(s.vel.x, s.vel.z) * K, k = Math.min(1, sp / 25);
    c.steer = clamp((c.steer || 0) * (T.flat[1] ? 0.8 : 1) + Math.sin(simTime * 7 + r.id) * (T.flat[1] ? 0.3 : 0.2) * k, -1, 1);
    if (sp > 12) for (let w = 0; w < 2; w++) if (T.flat[w] && Math.random() < 0.09 * k) { hub(r, w, _h); const d = _h.distanceTo(camera.position); if (d < 260) { spawnPuffs(_h.x, _h.y - 0.4, _h.z, 2, 'spark'); if (Math.random() < 0.3) spawnPuffs(_h.x, _h.y - 0.3, _h.z, 1, 'smoke'); } }
    return c;
  };
  CAMP.freshTires = r => { if (!r.tires) return; r.tires = null; r.limp = 1; for (const m of [r.model.rearWheel, r.model.frontWheel]) { m.hub.scale.set(1, 1, 1); if (m.strips) m.strips.visible = false; } };

  // ---- how it looks: the tire squashed flat under the rim, with rags of rubber flying off it
  let ragGeo = null, ragMat = null;
  function strips(r, w) {
    const m = w ? r.model.frontWheel : r.model.rearWheel; if (m.strips) { m.strips.visible = true; return; }
    if (!ragGeo) { ragGeo = new THREE.BoxGeometry(0.15, 0.035, 0.36); ragGeo.translate(0, 0, 0.17); ragMat = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.95 }); }
    const g = m.strips = new THREE.Group(); for (let i = 0; i < 4; i++) { const a = i * 1.7, q = new THREE.Mesh(ragGeo, ragMat); q.position.set((i % 2 - 0.5) * 0.12, Math.cos(a) * 0.5, Math.sin(a) * 0.5); q.rotation.set(a - 0.55 - 0.2 * i, 0.3 * (i - 1.5), 0); g.add(q); } m.spin.add(g);
  }
  CAMP.drawTires = r => { const T = r.tires; if (!T.flats) return; for (let w = 0; w < 2; w++) if (T.flat[w]) { const h = (w ? r.model.frontWheel : r.model.rearWheel).hub; h.scale.set(1.18, 0.8, 1.04); h.position.y -= 0.1; } };

  // ---- trucks. (x, y, z): where the round struck the truck's side; true if that was a tire
  const wheelWorld = (t, w, out) => { const p = w.position, s = Math.sin(t.yaw), c = Math.cos(t.yaw); return out.set(t.pos.x + c * p.x + s * p.z, t.group.position.y + p.y, t.pos.z - s * p.x + c * p.z); };
  CAMP.truckTire = (t, x, y, z, amount) => {
    if (t.dead || t.team === 'us' || t.guard) return false; const s = Math.sin(t.yaw), c = Math.cos(t.yaw), dx = x - t.pos.x, dz = z - t.pos.z, lx = dx * c - dz * s, lz = dx * s + dz * c, ly = y - t.pos.y, end = Math.abs(lz) > t.L / 2 - 0.4; let hit = null, bd = 9;
    for (const w of t.wheels) { const u = w.userData, p = w.position; if (u.flat || ly > u.r * 1.8) continue; const along = Math.abs(lz - p.z), across = Math.abs(lx - p.x), d = Math.hypot(along, across); if (along < (end ? 2.4 : u.r * 1.15) && across < (end ? 1.1 : 1.3) && d < bd) { bd = d; hit = w; } }
    if (!hit) return false; const u = hit.userData; u.hp = (u.hp === undefined ? TIRE.truckHp : u.hp) - amount; if (u.hp > 0) return true;
    u.flat = true; hit.scale.setScalar(0.8); hit.position.y -= u.r * 0.2; t.flats = (t.flats || 0) + 1; t.limp = Math.max(TIRE.truckMin, 1 - TIRE.truckLimp * t.flats); t.sagR = (t.sagR || 0) - Math.sign(hit.position.x) * 0.022; t.sagP = (t.sagP || 0) + Math.sign(hit.position.z) * 0.01;
    botEvent('tire', t.name + ' ' + t.flats + ' of ' + t.wheels.length); bang(wheelWorld(t, hit, _h)); CAMP.toast('Truck tire out  ' + t.flats + '/' + t.wheels.length, '#ffd27a'); return true;
  };

  // ---- aiming at them. The point the assist goes for: a little above the middle of the nearest tire still up. Null if there is none, or
  // while a rise in the ground hides it: then it goes for the rider as usual
  const hidden = { f: null, at: -1, is: false };
  const groundHides = (f, p) => {                                       // (looked up about 14 times a second)
    if (hidden.f === f && simTime >= hidden.at && simTime - hidden.at < 0.07) return hidden.is; const a = player.state.pos; hidden.f = f; hidden.at = simTime; hidden.is = false;
    for (let i = 1; i < 12; i++) { const t = i / 12; if (getTerrainHeight(a.x + (p.x - a.x) * t, a.z + (p.z - a.z) * t) > a.y + 1.1 + (p.y - a.y - 1.1) * t) { hidden.is = true; break; } } return hidden.is;
  };
  CAMP.tirePoint = f => {
    if (!CAMP.aimLow || !f) return null; const me = player.state.pos, t = f.isTruckThing || (f.isTruck ? f : null); let best = null, bd = 1e9; const see = p => { const d = p.distanceToSquared(me); if (d < bd) { bd = d; best = _p.copy(p); } };
    if (t) { if (!t.dead && t.team !== 'us' && !t.guard) for (const w of t.wheels) if (!w.userData.flat) see(wheelWorld(t, w, _h)); }
    else if (f.state && hasTires(f)) for (let w = 0; w < 2; w++) if (!(f.tires && f.tires.flat[w])) see(hub(f, w, _h));
    if (best) best.y += TIRE.above; return best && groundHides(f, best) ? null : best;
  };
  // the target button: a press picks the next target; held, it gives back the target you had and switches between the rider and the tires
  let press = null;
  CAMP.pressTarget = () => { press = { t: simTime, was: CAMP.target }; CAMP.nextTarget(); };
  CAMP.stepAimLow = () => {
    if (!press) return; if (!(heldAct('target') || touchCtl.tgt)) { press = null; return; } if (simTime - press.t < TIRE.hold) return;
    if (press.was && CAMP.foeOk(press.was)) CAMP.target = press.was; press = null; CAMP.aimLow = !CAMP.aimLow; S.lock(); CAMP.toast(CAMP.aimLow ? 'Aiming at the tires' : 'Aiming at the rider', '#ffe07a');
  };
  CAMP.tireMark = (c, f, hot, screenOf, sc) => {
    const p = CAMP.tirePoint(f); if (!p) return; const d = p.distanceTo(player.state.pos); screenOf(p, sc); if (sc.behind) return; const q = clamp(620 / d, 7, 34), col = hot ? '#ff5a36' : '#ffe07a';
    for (const [w, k] of [[4.5, 'rgba(15,8,3,0.6)'], [2, col]]) { c.lineWidth = w; c.strokeStyle = k; c.beginPath(); c.arc(sc.x, sc.y, q, 0, 7); c.moveTo(sc.x - q - 5, sc.y); c.lineTo(sc.x - q + 3, sc.y); c.moveTo(sc.x + q - 3, sc.y); c.lineTo(sc.x + q + 5, sc.y); c.stroke(); }
    c.font = '700 11px "Courier New", monospace'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(10,6,2,0.8)'; c.strokeText('TIRES', sc.x, sc.y + q + 13); c.fillStyle = col; c.fillText('TIRES', sc.x, sc.y + q + 13);
  };
})();
