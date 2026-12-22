/* ============================================================================
   CAMPAIGN
   ----------------------------------------------------------------------------
   The story missions after Mission 1. Every mission is data plus a small script:
     { id, name, blurb, level, time, act, card: [story lines], setup(M), step(M), music(M) }
   setup() builds the mission's props, targets and riders; step() runs every fixed step and moves the
   story on through M.phase. The pieces they share are here:
     * props      : boxes, cylinders and cones, optionally solid (CAMP_OBS) or rideable (CAMP_DECKS)
     * targets    : things with health that bullets hit (masts, generators, trucks, gun nests), each on a team
     * gunners    : targets that turn and shoot (a sandbag nest, Sable on her gantry)
     * vehicles   : trucks that drive a path at a set speed (escorts and convoys)
     * riders     : clan riders and co-op wingmen, using the same AI as the warehouse clan
     * scrap      : every wreck drops a crate; scrap buys parts in Rosie's garage
     * the HUD    : the objective box, markers over targets and the scrap count
   Teams: 'coop' (you, Pike, the town) and 'clan'. Bullets never hurt their own team.
   ========================================================================== */

// ---- Teams, foes and the player's parts --------------------------------------------------------
function riderTeam(r) {
  if (!r) return null;
  if (r.team) return r.team;
  if (r === player) return 'coop';
  return r.ai && r.ai.hostile ? 'clan' : null;
}
// What an AI rider is fighting right now: something with { pos, vel, crashed } (the player's state by default)
function aiFoe(rider) {
  const f = rider.ai && rider.ai.foe;
  if (f && !f.crashed && !(f.gone && f.gone())) return f;
  return player.state;
}
function playerMaxHealth() { return player.maxHealth || GUN.maxHealth; }
function gripFor(rider, g) {
  const k = rider.gripMul || 1;
  if (k === 1) return g;
  return { staticMu: g.staticMu * k, kineticMu: g.kineticMu * k, slick: g.slick };
}
CALIBERS.hunter = { id: 'hunter', name: "Sable's Rifle", color: [1.0, 0.42, 0.18], damage: 7, speed: 1.35, tracer: 2.6, semi: true, mag: 6, reserves: 8 };

// ---- Ground: palettes for the new levels, and the colour of the pads under buildings ----------
TERRAIN_PALETTES.quarry = {
  grassLow: new THREE.Color(0x8a5a3a), grassHigh: new THREE.Color(0x9b6a44), dirt: new THREE.Color(0xa8714a),
  rock: new THREE.Color(0x7d3f28), snow: new THREE.Color(0xffffff),
};
TERRAIN_PALETTES.snow = {
  grassLow: new THREE.Color(0xdfe6ee), grassHigh: new THREE.Color(0xeef3f8), dirt: new THREE.Color(0x9aa3ad),
  rock: new THREE.Color(0x5a5f66), snow: new THREE.Color(0xf4f7fb),
};
const PAD_COLORS = { dirt: new THREE.Color(0x9c7a55), asphalt: new THREE.Color(0x3b3c3f), concrete: new THREE.Color(0x76777a) };
function campPadColor(x, z) {
  const pads = LEVEL_PADS[currentLevel.id];
  for (const pd of pads) {
    const d = Math.hypot(x - pd.x, z - pd.z); if (d > pd.r + 10) continue;
    const k = 1 - smoothstep01((d - pd.r + 18) / 28);
    const m = 0.9 + 0.2 * hash2D(Math.floor(x * 0.4), Math.floor(z * 0.4));
    tempColor.lerp(PAD_COLORS[pd.color] || PAD_COLORS.dirt, 0.92 * k); tempColor.r *= m; tempColor.g *= m; tempColor.b *= m;
  }
  if (currentLevel.id === 'wavy') {                     // the dry creek bed and the railway embankment
    const c = creekDist(x, z); if (c < 22) tempColor.lerp(PAD_COLORS.dirt, 0.8 * (1 - smoothstep01((c - 10) / 12)));
    const r = railDist(x, z); if (r < 9) tempColor.lerp(_ballast, 0.85 * (1 - smoothstep01((r - 5) / 4)));
  }
  if (currentLevel.id === 'pass') {
    const d = Math.abs(x - passRoadX(z)); if (d < 12) tempColor.lerp(PAD_COLORS.dirt, 0.65 * (1 - smoothstep01((d - 7) / 5)));
  }
}
const _ballast = new THREE.Color(0x6b625a);
LEVEL_PADS.pass = [];
LEVEL_PADS.quarry = [];

// ---- Wavy Hills additions: a dry creek and an old railway embankment, both pressed into the ground ----
const CREEK = [[-2600, -300], [-1900, 400], [-1500, 1100], [-1150, 1500], [-700, 1950], [-100, 2350], [600, 2700], [1500, 2900]];
const RAIL = [[-3200, 2100], [-1600, 1500], [-400, 1050], [700, 700], [2200, 300], [3400, 100]];
function polyDist(P, x, z) {
  let best = 1e9;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i][0], az = P[i][1], bx = P[i + 1][0], bz = P[i + 1][1], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}
const creekDist = (x, z) => polyDist(CREEK, x, z);
const railDist = (x, z) => polyDist(RAIL, x, z);
function wavyHillsCampaign(x, z) {
  let h = padHeight(wavyHillsHeight, LEVEL_PADS.wavy, x, z);
  const c = creekDist(x, z);
  if (c < 40) h -= 9 * (1 - smoothstep01((c - 9) / 31));                          // the creek: a flat sandy bed about 18 wide with sloping banks
  const r = railDist(x, z);
  if (r < 30 && c > 34) h += 5 * (1 - smoothstep01((r - 5) / 25));                // the embankment, cut where it crosses the creek (a trestle spans the gap)
  return h;
}

// ---- Red Quarry: an open pit of spiral benches with one straight haul ramp, in a plateau of red rock ----
const QY = { R0: 900, R1: 230, bw: 95, bh: 16, rampAng: -Math.PI / 2, rampHalf: 0.16, wall: 0.2 };
QY.k = QY.bh / QY.bw;
function quarryHeight(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(z, x);
  const n1 = smoothNoise(x * 0.004 + 3, z * 0.004 - 7), n2 = smoothNoise(x * 0.012 - 11, z * 0.012 + 5);
  let out = 6 + 14 * n1 + 4 * n2 + Math.max(0, r - 1700) * 0.22 + Math.max(0, r - 2600) * 0.35;   // the plateau, rising to hills far off
  for (const [hx, hz, hh, hr] of [[1150, 250, 34, 120], [-1050, 520, 28, 110], [380, 1120, 40, 140]]) {   // spoil heaps beside the rim, to launch off
    const d = Math.hypot(x - hx, z - hz); if (d < hr) out += hh * (1 - (d / hr) ** 1.6);
  }
  if (r >= QY.R0) return out;
  const rimBlend = smoothstep01((QY.R0 - r) / 40);
  const depth = QY.k * (QY.R0 - Math.max(r, QY.R1));
  const u = (QY.R0 - r) / QY.bw + th / (Math.PI * 2), f = u - Math.floor(u);
  let dang = Math.abs(wrapAngle(th - QY.rampAng));
  const ramp = 1 - smoothstep01((dang - QY.rampHalf) / 0.12);                     // 1 on the haul ramp, where the benches give way to a straight slope
  const w = QY.wall + (1 - QY.wall) * ramp;
  const st = clamp((f - 1 + w) / w, 0, 1), S = st * st * (3 - 2 * st);
  const p = QY.bh * f - QY.bh * (S + (st - S) * ramp);                             // periodic in u: flat bench, then a steep face
  const fade = smoothstep01((QY.R0 - r) / QY.bw) * smoothstep01((r - QY.R1 + 20) / 60);
  const pit = -depth + p * fade;
  return out * (1 - rimBlend) + (out - 6 - 14 * n1 * 0.5 + pit) * rimBlend;
}
function quarryShade(height, x, z) {
  const band = 0.5 + 0.5 * Math.sin(height * 0.55 + smoothNoise(x * 0.02, z * 0.02) * 2);     // layered strata on the bench faces
  tempColor.multiplyScalar(0.86 + 0.18 * band);
  const r = Math.hypot(x, z);
  if (r < QY.R1 + 10) tempColor.lerp(PAD_COLORS.dirt, 0.35);
}

// ---- Snowline Pass: a road climbing a snowy valley, a gorge with a timber bridge, and an avalanche gallery ----
const PASS = { gorgeZ: 700, gorgeHalf: 60, bridgeHalf: 90, roadHalf: 9, z0: -2450, z1: 2450 };
function passRoadX(z) {
  const k = smoothstep01((Math.abs(z - PASS.gorgeZ) - 120) / 220);               // straight across the gorge
  return (260 * Math.sin(z * 0.0011) + 70 * Math.sin(z * 0.0043 + 1)) * k + 260 * Math.sin(PASS.gorgeZ * 0.0011) * (1 - k);
}
const passRoadY = z => 40 + z * 0.045;
function passHeight(x, z) {
  const rx = passRoadX(z), d = Math.abs(x - rx), base = passRoadY(z);
  const n = smoothNoise(x * 0.003 + 9, z * 0.003 - 4), n2 = smoothNoise(x * 0.011, z * 0.011);
  let h = base + 2 * n2 * smoothstep01((d - 14) / 20);
  h += Math.max(0, d - 70) * (0.55 + 0.25 * n) + Math.max(0, d - 400) * 0.6 + 80 * n * smoothstep01((d - 120) / 300);   // valley walls
  const g = Math.abs(z - PASS.gorgeZ);
  if (g < PASS.gorgeHalf + 40) h -= 260 * (1 - smoothstep01((g - PASS.gorgeHalf + 25) / 65));      // the gorge
  if (z < PASS.z0) h += (PASS.z0 - z) * 0.6; if (z > PASS.z1) h += (z - PASS.z1) * 0.6;
  return h;
}

// ---- Rideable decks (bridges, platforms) -------------------------------------------------------
function campDeckSurface(x, z, refY) {
  let best = -1e9;
  for (const d of CAMP_DECKS) {
    if (d.off || x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1) continue;
    const y = d.y(x, z);
    if (refY > y - 2.5 && y > best) best = y;                        // only when you are on it or above it (you can ride underneath)
  }
  return best;
}
function campHazardGrip(x, z) {
  for (const h of CAMP_HAZ) if ((x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r) return OIL_GRIP;
  return null;
}
const OIL_GRIP = { staticMu: 0.22, kineticMu: 0.14, slick: true };

// ---- Prop kit ------------------------------------------------------------------------------------
// Everything a mission builds goes in CAMP.group (thrown away when the mission ends); a level's own
// buildings go in that level's group and stay. Solid props add a collider to the matching list.
const CAMP = { group: new THREE.Group(), levelGroups: {}, levelObs: {}, obs: [], decks: [], targets: [], gunners: [], vehicles: [], scrap: [], lights: [], fires: [], M: null, mats: {} };
scene.add(CAMP.group);
function campMat(color, rough = 0.85, metal = 0, extra) {
  const key = color + ':' + rough + ':' + metal + (extra ? ':' + extra : '');
  if (!CAMP.mats[key]) CAMP.mats[key] = extra === 'glow' ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  return CAMP.mats[key];
}
// A builder that puts meshes into one group and colliders into one list, with y measured from the ground
function propKit(group, obsList, hf) {
  const K = {
    group, obs: obsList, h: hf || ((x, z) => currentLevel.height(x, z)),
    add(m, cast = true) { m.castShadow = cast; m.receiveShadow = true; group.add(m); return m; },
    // a box with its base on the ground at (x, z) + y; solid adds an axis-aligned collider (rotY must be 0 or 90 degrees for that)
    box(w, h, d, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), o.mat || campMat(color, o.rough, o.metal, o.glow ? 'glow' : undefined)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) { const sw = o.rotY && Math.abs(Math.sin(o.rotY)) > 0.7 ? d : w, sd = o.rotY && Math.abs(Math.sin(o.rotY)) > 0.7 ? w : d; obsList.push({ x0: x - sw / 2, x1: x + sw / 2, z0: z - sd / 2, z1: z + sd / 2, y0: gy + y - 1, y1: gy + y + h }); }
      return m;
    },
    cyl(rt, rb, h, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg || 14, 1, !!o.open), o.mat || campMat(color, o.rough, o.metal, o.glow ? 'glow' : undefined)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotX) m.rotation.x = o.rotX; if (o.rotZ) m.rotation.z = o.rotZ; if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) obsList.push({ r: Math.max(rt, rb), x, z, y0: gy + y - 1, y1: gy + y + h });
      return m;
    },
    cone(r, h, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.ConeGeometry(r, h, o.seg || 4, 1), o.mat || campMat(color, o.rough)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) obsList.push({ r: r * 0.8, x, z, y0: gy + y - 1, y1: gy + y + h });
      return m;
    },
    // a flat sign or banner, its texture drawn by draw(ctx, w, h)
    sign(w, h, draw, x, z, y, rotY = 0, o = {}) {
      const c = document.createElement('canvas'); c.width = o.cw || 256; c.height = o.ch || Math.round(256 * h / w); draw(c.getContext('2d'), c.width, c.height);
      const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide, transparent: !!o.transparent }));
      m.position.set(x, (o.abs ? 0 : K.h(x, z)) + y, z); m.rotation.y = rotY; K.add(m, false); return m;
    },
    // a solid post-and-rail fence between two points
    fence(x0, z0, x1, z1, color = 0x6b4a2c) {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 6)), a = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; K.box(0.35, 2.2, 0.35, color, x, z, 0); }
      for (let i = 0; i < n; i++) {
        const xa = x0 + (x1 - x0) * i / n, za = z0 + (z1 - z0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n, zb = z0 + (z1 - z0) * (i + 1) / n;
        const ya = K.h(xa, za), yb = K.h(xb, zb);
        for (const hy of [0.9, 1.8]) { const m = K.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, L / n), campMat(color))); m.position.set((xa + xb) / 2, (ya + yb) / 2 + hy, (za + zb) / 2); m.rotation.y = a; m.rotation.x = -Math.atan2(yb - ya, L / n); }
      }
    },
    // a lamp: a glowing bulb plus a real point light (kept to a handful)
    lamp(x, z, y, color = 0xffc070, power = 1.2, dist = 60, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const b = K.add(new THREE.Mesh(new THREE.SphereGeometry(o.size || 0.35, 10, 8), campMat(color, 1, 0, 'glow')), false); b.position.set(x, gy + y, z);
      if (o.noLight) return b;
      const l = new THREE.PointLight(color, power, dist, 2); l.position.set(x, gy + y, z); group.add(l); CAMP.lights.push(l); return b;
    },
  };
  return K;
}
// A burning fire (bonfire, barrel, wreck): flames and smoke puffed from step to step
function addFire(x, y, z, size = 1, light = true) {
  const f = { x, y, z, size, t: Math.random() * 10 };
  if (light && CAMP.fires.filter(q => q.light).length < 4) { f.light = new THREE.PointLight(0xff8a3a, 1.4 * size, 40 * size, 2); f.light.position.set(x, y + 1.5, z); CAMP.group.add(f.light); }
  CAMP.fires.push(f); return f;
}
function stepFires() {
  const cam = camera.position;
  for (const f of CAMP.fires) {
    f.t += FIXED_STEP;
    if (f.light) f.light.intensity = (1.2 + 0.35 * Math.sin(f.t * 17) + 0.2 * Math.sin(f.t * 41)) * f.size;
    if ((f.x - cam.x) ** 2 + (f.z - cam.z) ** 2 > 500 * 500) continue;
    if (Math.random() < 0.22 * f.size) spawnPuffs(f.x + (Math.random() - 0.5) * f.size, f.y + 0.4, f.z + (Math.random() - 0.5) * f.size, 1, 'flame');
    if (Math.random() < 0.06 * f.size) spawnPuffs(f.x, f.y + 1.5 * f.size, f.z, 1, 'bsmoke');
  }
}

// ---- Targets: anything with health a bullet can hit ----------------------------------------------
// { name, team, x, y, z (centre), hx, hy, hz (half sizes), hp, maxHp, mesh (group to hide or wreck), onDestroy, marker, solid }
function addTarget(o) {
  const t = Object.assign({ team: 'clan', hp: 10, alive: true, hx: 2, hy: 2, hz: 2, marker: true }, o);
  t.maxHp = t.maxHp || t.hp;
  CAMP.targets.push(t); CAMP_TARGETS.push(t);
  if (t.solid) { t.ob = { x0: t.x - t.hx, x1: t.x + t.hx, z0: t.z - t.hz, z1: t.z + t.hz, y0: t.y - t.hy - 1, y1: t.y + t.hy }; CAMP.obs.push(t.ob); rebuildCampObs(); }
  return t;
}
// The slab test: where along the segment (x0,y0,z0)+(dx,dy,dz)*t, 0..1, does it first enter a target the shooter may hit
function campSegmentHit(x0, y0, z0, dx, dy, dz, owner) {
  const ot = riderTeam(owner);
  let best = null, bt = 2;
  for (const T of CAMP_TARGETS) {
    if (!T.alive || T.team === ot || T.invulnerable === 'quiet') continue;
    if (ot === null && T.team === 'coop') continue;
    const lo = [T.x - T.hx, T.y - T.hy, T.z - T.hz], hi = [T.x + T.hx, T.y + T.hy, T.z + T.hz], o = [x0, y0, z0], d = [dx, dy, dz];
    let tn = 0, tf = 1, ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) ok = false; continue; }
      let t1 = (lo[a] - o[a]) / d[a], t2 = (hi[a] - o[a]) / d[a]; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
      tn = Math.max(tn, t1); tf = Math.min(tf, t2); if (tn > tf) ok = false;
    }
    if (ok && tn < bt) { bt = tn; best = T; }
  }
  return best ? { t: bt, target: best } : null;
}
function campDamage(T, shooter, amount, hx, hy, hz) {
  spawnPuffs(hx, hy, hz, 3, 'spark');
  if (T.invulnerable) { if (shooter === player && T.onArmor) T.onArmor(); return; }
  T.hp = Math.max(0, T.hp - amount); T.hitAt = performance.now();
  if (shooter === player) playHitPing(T.hp <= 0);
  if (T.onHit) T.onHit(T, shooter);
  if (T.hp <= 0) destroyTarget(T);
}
function destroyTarget(T, quiet) {
  if (!T.alive) return;
  T.alive = false;
  if (T.ob) { const i = CAMP.obs.indexOf(T.ob); if (i >= 0) CAMP.obs.splice(i, 1); rebuildCampObs(); }
  if (!quiet) {
    const s = Math.max(1, (T.hx + T.hy + T.hz) / 4);
    spawnPuffs(T.x, T.y, T.z, Math.round(30 * s), 'blast'); spawnPuffs(T.x, T.y, T.z, Math.round(20 * s), 'flame'); spawnPuffs(T.x, T.y, T.z, 14, 'spark');
    if (s > 2) { spawnFlash(T.x, T.y + 1, T.z); spawnShockwave(T.x, T.z, 50, 70 * Math.min(2, s / 2), 3); }
    playWreckBoom(T.x, T.y, T.z);
    if (T.burn !== false) addFire(T.x, T.y - T.hy + 0.3, T.z, Math.min(2.5, s * 0.8), s > 1.5);
  }
  if (T.mesh) { if (T.wreck) T.wreck(T); else T.mesh.visible = false; }
  if (T.scrap && !quiet) dropScrap(T.x, T.z, T.scrap);
  botEvent('mission', 'target destroyed: ' + T.name);
  if (T.onDestroy) T.onDestroy(T);
}
// Darkens a destroyed prop and tips it over a little, instead of hiding it
function charWreck(T) {
  T.mesh.traverse(o => { if (o.isMesh) { o.material = campMat(0x1c1a18, 1); } });
  T.mesh.rotation.z += (Math.random() - 0.5) * 0.25; T.mesh.position.y -= T.hy * 0.25;
}

// ---- Gunners: targets that turn and fire at the nearest co-op rider in range ------------------
// A gunner is a target plus a stand-in "rider" that spawnBullet can fire from.
function addGunner(o) {
  const T = addTarget(Object.assign({ name: 'gun nest', hp: 18, hx: 1.6, hy: 1.4, hz: 1.6, scrap: 3 }, o));
  const gr = { state: { pos: new THREE.Vector3(T.x, T.y - 0.6, T.z), vel: new THREE.Vector3(), pitch: 0, yaw: 0, roll: 0, crashed: false },
    ai: { hostile: true }, team: T.team, gunCal: [o.cal || CALIBERS.w762, o.cal || CALIBERS.w762, CALIBERS.w762], gunOn: [true, false, false],
    spread: o.spread || 0.006, fireRate: o.rate || 7, flash: [0, 0, 0], gunCharge: [1, 1, 1], volley: 0, range: o.range || 260, burst: Math.floor(Math.random() * 300), isGunner: true, T };
  T.gunner = gr; CAMP.gunners.push(gr);
  return T;
}
function stepGunners() {
  for (const g of CAMP.gunners) {
    if (!g.T.alive) continue;
    const s = g.state; s.pos.set(g.T.x, g.T.y - 0.6, g.T.z);
    let foe = null, fd = g.range;
    for (const r of [player].concat(aiRiders)) {
      if (!r.state || r.state.crashed || r.dead || riderTeam(r) === g.team || riderTeam(r) === null) continue;
      const d = Math.hypot(r.state.pos.x - s.pos.x, r.state.pos.y - s.pos.y, r.state.pos.z - s.pos.z); if (d < fd) { fd = d; foe = r; }
    }
    if (g.T.head) g.T.head.rotation.y = s.yaw;
    if (!foe) continue;
    const fs = foe.state, k = bulletWorldScale, lead = fd / (GUN.muzzleSpeed * g.gunCal[0].speed);
    const ax = fs.pos.x - s.pos.x + fs.vel.x * k * lead, az = fs.pos.z - s.pos.z + fs.vel.z * k * lead;
    const ay = fs.pos.y + 0.9 - (s.pos.y + 1.1) + fs.vel.y * k * lead + 0.5 * GUN.gravity * lead * lead;
    s.yaw = Math.atan2(ax, az);
    g.burst = (g.burst + 1) % stepsFor(260);
    if (g.burst > stepsFor(110)) continue;                                        // short bursts, then a pause
    const speed = Math.hypot(fs.vel.x, fs.vel.z) * k;
    g.spread = Math.min(0.05, (g.baseSpread || (g.baseSpread = g.spread)) + 0.0001 * speed);
    g.aimDir = _hAim.set(ax, ay, az).normalize();
    if (g.gunCal[0].semi) {
      g.gunCharge[0] += g.fireRate * FIXED_STEP; if (g.gunCharge[0] >= 1) { g.gunCharge[0] = 0; spawnBullet(g, 0); playGunSoundAt(s.pos, g.gunCal[0]); }
    } else {
      g.gunCharge[0] += g.fireRate * FIXED_STEP;
      while (g.gunCharge[0] >= 1) { g.gunCharge[0] -= 1; spawnBullet(g, 0); g.sfx = ((g.sfx || 0) + 1) % 3; if (!g.sfx) playGunSoundAt(s.pos, g.gunCal[0]); }
    }
    g.flash[0] = 0;
  }
}
function playGunSoundAt(pos, cal) {
  const p = player.state.pos, level = 0.55 * (1 - Math.min(1, Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z) / 340));
  if (level > 0.03) playGunSound(level, 0, cal);
}
// A sandbag nest with a gun on a tripod and a gunner in clan colours
function buildGunNest(K, x, z, y = 0, o = {}) {
  const g = new THREE.Group(); const gy = (o.abs ? 0 : K.h(x, z)) + y;
  g.position.set(x, gy, z); K.group.add(g);
  const bag = campMat(0x8b7a55, 1);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; if (Math.abs(wrapAngle(a - (o.open || 0))) < 0.4) continue; const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 0.8), bag); m.position.set(Math.cos(a) * 2.3, 0.3 + (i % 2) * 0.04, Math.sin(a) * 2.3); m.rotation.y = -a + Math.PI / 2; m.castShadow = true; g.add(m); const m2 = m.clone(); m2.position.y += 0.55; m2.rotation.y += 0.3; g.add(m2); }
  const head = new THREE.Group(); head.position.y = 0.2; g.add(head);
  const leg = campMat(0x2b2b2b, 0.5, 0.6);
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), leg); const a = i * 2.1; m.position.set(Math.cos(a) * 0.35, 0.6, Math.sin(a) * 0.35); m.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); g.add(m); }
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 2.2), leg); gun.position.set(0, 1.2, 0.6); head.add(gun);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.4), campMat(0x1c1c22)); body.position.set(0, 1.0, -0.6); head.add(body);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), campMat(0x7a1010, 0.4)); helm.position.set(0, 1.62, -0.6); head.add(helm);
  const T = addGunner(Object.assign({ x, y: gy + 1.2, z, mesh: g, wreck: charWreck }, o.target || {}));
  T.head = head;
  return T;
}

// ---- Scrap: every wreck drops a crate; ride through it to collect -------------------------------
function dropScrap(x, z, n) {
  const y = getTerrainHeight(x, z);
  const g = new THREE.Group(); g.position.set(x, y + 1.1, z); CAMP.group.add(g);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 1.0), campMat(0x7a5a30, 0.9)); g.add(crate);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.18, 1.04), campMat(0xd9a521, 0.4, 0.6)); g.add(band);
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.6, 24), new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.95; g.add(glow);
  CAMP.scrap.push({ x, y: y + 1.1, z, n, g, ph: Math.random() * 6, t: 0 });
}
function stepScrap() {
  const ps = player.state; if (!ps) return;
  const t = performance.now() / 1000;
  for (let i = CAMP.scrap.length - 1; i >= 0; i--) {
    const c = CAMP.scrap[i];
    c.g.rotation.y = t * 1.4 + c.ph; c.g.position.y = c.y + Math.sin(t * 2.2 + c.ph) * 0.15;
    if (ps.crashed) continue;
    const dx = ps.pos.x - c.x, dz = ps.pos.z - c.z, dy = ps.pos.y + 0.8 - c.y;
    if (dx * dx + dz * dz + dy * dy < 4.2 * 4.2) {
      CAMP.scrap.splice(i, 1); CAMP.group.remove(c.g);
      const ms = game.mission; if (ms) { ms.scrap = (ms.scrap || 0) + c.n; }
      playScrapPickup(); flashScrap(c.n);
    }
  }
}
function campOnWreck(rider) {
  const ms = game.mission; if (!ms || ms.done) return;
  if (riderTeam(rider) !== 'clan') return;
  ms.wrecks = (ms.wrecks || 0) + 1;
  const s = rider.state;
  dropScrap(s.pos.x + (Math.random() - 0.5) * 3, s.pos.z + (Math.random() - 0.5) * 3, rider.ai && rider.ai.boss ? 12 : rider.scrapValue || 3);
}
function playScrapPickup() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  [[520, 0], [780, 0.06], [1040, 0.12]].forEach(([f, dt]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, now + dt); g.gain.linearRampToValueAtTime(0.08, now + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.14); o.connect(g); g.connect(out); o.start(now + dt); o.stop(now + dt + 0.16); });
  const len = Math.floor(ctx.sampleRate * 0.12), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 2500; g.gain.value = 0.3;
  src.connect(hp); hp.connect(g); g.connect(out); src.start(now);
}
// A short burst of CB radio static before each line someone says on the radio
function playRadioSquelch() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const len = Math.floor(ctx.sampleRate * 0.22), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (i < len * 0.15 ? i / (len * 0.15) : Math.pow(1 - (i - len * 0.15) / (len * 0.85), 1.5));
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9; g.gain.value = 0.16;
  src.connect(bp); bp.connect(g); g.connect(out); src.start(now);
  const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(1250, now + 0.2); og.gain.setValueAtTime(0.0001, now + 0.2); og.gain.linearRampToValueAtTime(0.035, now + 0.21); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
  o.connect(og); og.connect(out); o.start(now + 0.2); o.stop(now + 0.32);
}

// ---- Vehicles: a truck that drives along a path of points at a set speed --------------------------
// path: [[x, z], ...]; speed in world units a second; y from yf(x, z) (the road surface)
function buildTruck(kind, color) {
  const g = new THREE.Group();
  const m = c => campMat(c, 0.7, 0.2);
  const add = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(3.4, 0.5, 11), m(0x222222), 0, 1.1, 0);                                   // chassis
  add(new THREE.BoxGeometry(3.3, 2.6, 2.8), m(color), 0, 2.6, 4.0);                                   // cab
  add(new THREE.BoxGeometry(3.0, 0.9, 0.1), campMat(0x9fd3ff, 0.1, 0.3), 0, 3.2, 5.42);               // windscreen
  add(new THREE.BoxGeometry(3.4, 0.7, 0.3), m(0xbfbfbf), 0, 1.3, 5.6);                                // bumper
  for (const sx of [-1.05, 1.05]) add(new THREE.SphereGeometry(0.22, 10, 8), campMat(0xfff3c0, 1, 0, 'glow'), sx, 1.9, 5.55);
  if (kind === 'tanker') {
    const tank = add(new THREE.CylinderGeometry(1.55, 1.55, 7.2, 18), m(0xc9ccd1), 0, 2.85, -1.7); tank.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.6, 0.3, 7), m(0xb5271f), 0, 4.45, -1.7);
  } else if (kind === 'pickup') {
    add(new THREE.BoxGeometry(3.2, 1.1, 6), m(color), 0, 1.9, -2.2);
    add(new THREE.BoxGeometry(3.4, 0.25, 0.25), m(0x333333), 0, 3.3, -0.4);
  } else {
    add(new THREE.BoxGeometry(3.3, 3.2, 7.4), m(0xd8cdb5), 0, 3.0, -1.6);
  }
  const wheels = [];
  for (const z of [3.8, -0.6, -3.6]) for (const sx of [-1.5, 1.5]) { const w = add(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 14), m(0x151515), sx, 0.75, z); w.rotation.z = Math.PI / 2; wheels.push(w); }
  scene.add(g); g.userData.wheels = wheels;
  return g;
}
function addVehicle(o) {
  const v = Object.assign({ s: 0, speed: 20, stopped: false, kind: 'box', color: 0x2f5d8a, team: 'coop', hp: 60, yf: (x, z) => currentLevel.height(x, z) }, o);
  v.mesh = buildTruck(v.kind, v.color); v.mesh.parent.remove(v.mesh); CAMP.group.add(v.mesh);
  const P = v.path; v.cum = [0]; for (let i = 1; i < P.length; i++) v.cum.push(v.cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  v.len = v.cum[v.cum.length - 1];
  v.T = addTarget({ name: v.name || 'truck', team: v.team, hp: v.hp, hx: 2.2, hy: 2.2, hz: 5.5, mesh: v.mesh, marker: v.marker !== false, burn: true, wreck: T => { charWreck(T); v.dead = true; }, onDestroy: v.onDestroy, invulnerable: v.invulnerable, onArmor: v.onArmor, scrap: v.scrap });
  v.ob = { r: 4.2, x: 0, z: 0, y0: 0, y1: 0, moving: true }; CAMP.obs.push(v.ob); rebuildCampObs();
  v.state = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), crashed: false, gone: () => !v.T.alive };
  CAMP.vehicles.push(v); placeVehicle(v);
  return v;
}
function vehicleAt(v, s) {
  const P = v.path; let i = 0; while (i < P.length - 2 && v.cum[i + 1] < s) i++;
  const L = v.cum[i + 1] - v.cum[i] || 1, t = clamp((s - v.cum[i]) / L, 0, 1);
  return { x: P[i][0] + (P[i + 1][0] - P[i][0]) * t, z: P[i][1] + (P[i + 1][1] - P[i][1]) * t, yaw: Math.atan2(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) };
}
function placeVehicle(v) {
  const q = vehicleAt(v, v.s), q2 = vehicleAt(v, Math.min(v.len, v.s + 6)), q0 = vehicleAt(v, Math.max(0, v.s - 6));
  const y = v.fallY !== undefined ? v.fallY : v.yf(q.x, q.z);
  const yawT = Math.atan2(q2.x - q0.x, q2.z - q0.z);
  v.yaw = v.yaw === undefined ? yawT : v.yaw + wrapAngle(yawT - v.yaw) * 0.08;
  const px = v.mesh.position.x, pz = v.mesh.position.z;
  v.mesh.position.set(q.x, y, q.z); v.mesh.rotation.y = v.yaw;
  const yf = v.yf(q2.x, q2.z), yb = v.yf(q0.x, q0.z); if (v.fallY === undefined) v.mesh.rotation.x = -Math.atan2(yf - yb, 12) * 0.9;
  v.state.vel.set((q.x - px) / bulletWorldScale / FIXED_STEP * 0, 0, 0);
  v.state.vel.x = (q.x - px) / FIXED_STEP / bulletWorldScale; v.state.vel.z = (q.z - pz) / FIXED_STEP / bulletWorldScale;
  v.state.pos.set(q.x, y + 1.6, q.z);
  Object.assign(v.T, { x: q.x, y: y + 2.4, z: q.z });
  v.ob.x = q.x; v.ob.z = q.z; v.ob.y0 = y - 1; v.ob.y1 = y + 4.5;
  if (!v.T.alive) v.ob.y1 = v.ob.y0 - 10;           // a wreck no longer blocks
}
function stepVehicles() {
  for (const v of CAMP.vehicles) {
    if (v.dead) { if (v.falling) { v.fallV = (v.fallV || 0) + 40 * FIXED_STEP; v.fallY -= v.fallV * FIXED_STEP; if (v.fallY < currentLevel.height(v.mesh.position.x, v.mesh.position.z)) { v.fallY = currentLevel.height(v.mesh.position.x, v.mesh.position.z); v.falling = false; spawnPuffs(v.mesh.position.x, v.fallY + 1, v.mesh.position.z, 60, 'blast'); playWreckBoom(v.mesh.position.x, v.fallY, v.mesh.position.z); } placeVehicle(v); } continue; }
    let sp = v.stopped ? 0 : v.speed;
    if (v.blockAt && v.blockAt()) sp = 0;
    v.curSpeed = (v.curSpeed || 0) + clamp(sp - (v.curSpeed || 0), -30 * FIXED_STEP, 8 * FIXED_STEP);
    v.s = Math.min(v.len, v.s + v.curSpeed * FIXED_STEP);
    for (const w of v.mesh.userData.wheels) w.rotation.x += v.curSpeed * FIXED_STEP / 0.75;
    placeVehicle(v);
    if (v.s >= v.len && !v.arrived) { v.arrived = true; if (v.onArrive) v.onArrive(v); }
    const ps = player.state;                                               // a truck shoves a bike out of its way
    if (ps && !ps.crashed && Math.hypot(ps.pos.x - v.ob.x, ps.pos.z - v.ob.z) < 5 && Math.abs(ps.pos.y - v.ob.y0) < 6 && v.curSpeed > 4) { ps.vel.x += Math.sin(v.yaw) * 0.5; ps.vel.z += Math.cos(v.yaw) * 0.5; }
  }
}
function rebuildCampObs() {
  CAMP_OBS.length = 0;
  for (const o of CAMP.levelObs[currentLevel.id] || []) CAMP_OBS.push(o);
  for (const o of CAMP.obs) CAMP_OBS.push(o);
  CAMP_OBS_VER++;
  CAMP_DECKS.length = 0;
  for (const d of (CAMP.levelDecks || {})[currentLevel.id] || []) CAMP_DECKS.push(d);
  for (const d of CAMP.decks) CAMP_DECKS.push(d);
}

// ---- Campaign riders: the clan and your wingmen, on the warehouse clan's AI --------------------------
const PIKE_PALETTE = { bike: 0x8a6d3b, jersey: 0x9c6b3a, pants: 0x3b3226, helmet: 0xd9c9a3, backPatch: true };
const COOP_PALETTE = { bike: 0x3f6f9e, jersey: 0x2f5d8a, pants: 0x27313d, helmet: 0xe8e1d0, backPatch: true };
const SABLE_PALETTE = { bike: 0x2a1f2f, jersey: 0x3a1636, pants: 0x161616, helmet: 0xb32d54, backPatch: 'claws' };
const LYNX_PALETTE = { bike: 0x0b0b0d, jersey: 0x0b0b0d, pants: 0x0b0b0d, helmet: 0xd4a017, backPatch: 'claws' };
// o: { x, z, yaw, team, palette, bike, hp, power, job: fn(rider) -> {x, z} or null (attack), foe: fn(rider) -> state, name, scale, boss }
function addCampRider(o) {
  const team = o.team || 'clan';
  const bike = o.bike || (Math.random() < 0.5 ? BIKES.b80 : BIKES.b125);
  const base = team === 'clan' ? (bike === BIKES.b80 ? 1.05 : 0.55) : (bike === BIKES.b80 ? 1.25 : 0.72);
  const setup = Object.assign({}, AI_CONFIG.setup, { power: AI_CONFIG.setup.power * base * (o.power || 1) });
  const rider = createRider({ palette: o.palette || (team === 'clan' ? HOSTILE_PALETTE : COOP_PALETTE), setup, onCrash: team === 'clan' ? onHostileCrash : onCoopCrash, bike });
  rider.team = team; rider.pwrBase = setup.power; rider.catchup = 1; rider.campName = o.name;
  rider.ai = { target: { x: o.x, z: o.z }, speedRoll: Math.random(), wobblePhase: Math.random() * 100, stuntTimer: 0, respawnTimer: 0, stuckSteps: 0, replanCooldown: 0,
    hostile: true, camp: true, mode: 'attack', fleeAt: 0, wreckTimer: 0, remove: false, burst: Math.floor(Math.random() * 200), breakTimer: 0, breakX: 0, breakZ: 0, circle: Math.random() < 0.5 ? 1 : -1,
    job: o.job || null, foeFn: o.foe || null, foeT: 0 };
  rider.caliber = CALIBERS.hostile; rider.spread = 0.0025; rider.fireRate = team === 'clan' ? 8 : 10;
  const n = CAMP.riderN = (CAMP.riderN || 0) + 1;
  rider.gunOn = [n % 2 === 0, n % 2 === 1]; rider.gunLink = true;
  rider.gunCal = [CALIBERS[n % 3 ? 'w762' : 'mm9'], CALIBERS[n % 2 ? 'mm9' : 'w762'], CALIBERS.w762];
  placeRider(rider, o.x, o.z, o.yaw || 0);
  rider.maxHealth = rider.health = o.hp || 12;
  if (o.scale) { rider.bossScale = o.scale; }
  if (o.aura) addBossAura(rider);
  if (o.boss) { rider.ai.boss = true; rider.ai.glideLine = o.glideLine; rider.ai.noRun = !!o.noRun; rider.ai.noGlide = !o.glide; if (!o.glide) rider.ai.glided = true; }
  if (o.scrap) rider.scrapValue = o.scrap;
  aiRiders.push(rider);
  return rider;
}
function onCoopCrash(rider) {
  rider.ai.wreckTimer = stepsFor(400);
  botEvent('mission', 'co-op rider down: ' + (rider.campName || 'rider'));
  const M = CAMP.M; if (M && M.onCoopDown) M.onCoopDown(rider);
}
// Steering for campaign riders: their job (a place to go) or, for wingmen, staying near you when nothing is close
function campAiTarget(rider) {
  const ai = rider.ai, s = rider.state;
  if (--ai.foeT <= 0) { ai.foeT = stepsFor(40); ai.foe = ai.foeFn ? ai.foeFn(rider) : rider.team === 'coop' ? nearestOf(rider, 'clan', 320) : null; }
  if (ai.job) {
    const j = ai.job(rider);
    if (j) { ai.target.x = j.x; ai.target.z = j.z; ai.jobBrake = !!j.brake; return true; }
  }
  if (rider.team === 'coop' && !(ai.foe && !ai.foe.crashed)) {          // a wingman with nobody to fight rides along beside you
    const ps = player.state, side = (rider.id % 2 ? 1 : -1) * 14, cy = Math.cos(ps.yaw), sy = Math.sin(ps.yaw);
    ai.target.x = ps.pos.x + sy * 18 + cy * side; ai.target.z = ps.pos.z + cy * 18 - sy * side;
    return true;
  }
  return false;
}
// The nearest living rider (or truck, or target with a state) of a team, as a foe state
function nearestOf(rider, team, range = 1e9) {
  const s = rider.state; let best = null, bd = range;
  const pool = team === 'coop' ? [player].concat(aiRiders) : aiRiders;
  for (const r of pool) { if (r === rider || !r.state || r.dead || r.state.crashed || riderTeam(r) !== team) continue; const d = Math.hypot(r.state.pos.x - s.pos.x, r.state.pos.z - s.pos.z); if (d < bd) { bd = d; best = r.state; } }
  return best;
}
// A static target as something a rider can aim at
function targetFoe(T) { if (!T._foe) T._foe = { pos: new THREE.Vector3(T.x, T.y - 0.9, T.z), vel: new THREE.Vector3(), get crashed() { return !T.alive; } }; T._foe.pos.set(T.x, T.y - 0.9, T.z); return T._foe; }
const liveClan = () => aiRiders.filter(r => r.team === 'clan' && !r.dead && !r.state.crashed);
const allClanDown = () => !aiRiders.some(r => r.team === 'clan' && !r.dead && !r.state.crashed);
