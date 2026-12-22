
// ---- Mission helpers --------------------------------------------------------------------------------
const dist2 = (a, x, z) => Math.hypot(a.pos.x - x, a.pos.z - z);
function setStart(x, z, yaw) { spawnOverride = { x, z, yaw }; resetPlayer(); camBase = null; }
// A wave of clan riders round (x, z), each given the same job and foe rules
function clanWave(n, x, z, o = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + Math.random() * 0.5, d = (o.spread || 25) * (0.5 + Math.random() * 0.5);
    out.push(addCampRider(Object.assign({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, yaw: o.yaw !== undefined ? o.yaw : Math.atan2(player.state.pos.x - x, player.state.pos.z - z) }, o)));
  }
  return out;
}
// Riders who go for a target (a building, a truck) unless you come close, then turn on you
function raidJob(getT, near = 100) {
  return {
    job: r => { const T = getT(r); if (!T || !T.alive || dist2(player.state, r.state.pos.x, r.state.pos.z) < near && !player.state.crashed) return null;
      const a = simTime * 0.25 + r.id * 1.7, rr = T.ring || 36; return { x: T.x + Math.cos(a) * rr, z: T.z + Math.sin(a) * rr }; },
    foe: r => { const T = getT(r); return (!T || !T.alive || (dist2(player.state, r.state.pos.x, r.state.pos.z) < near + 20 && !player.state.crashed)) ? player.state : (T.state || targetFoe(T)); },
  };
}
function addPike(x, z, yaw, o = {}) {
  return addCampRider(Object.assign({ x, z, yaw, team: 'coop', palette: PIKE_PALETTE, bike: BIKES.b80, hp: 60, name: 'PIKE', power: 1.05 }, o));
}
function mountainPoint(S, yaw, d) { return { x: S.x + Math.sin(yaw) * d, z: S.z + Math.cos(yaw) * d }; }
function bannerAt(K, x, z, y, rotY = 0) { K.box(0.25, y + 2.5, 0.25, 0x333333, x, z, 0, { solid: true }); K.sign(2.4, 3.2, drawClaw('#1b1b1f'), x + Math.cos(rotY) * 1.3, z - Math.sin(rotY) * 1.3, y + 0.8, rotY, { cw: 128, ch: 170 }); }
function tent(K, x, z, rotY = 0, c = 0x6d6a4e) { const m = K.cone(3.2, 3.4, c, x, z, 0, { seg: 4, rotY: rotY + Math.PI / 4 }); K.obs.push({ r: 2.6, x, z, y0: K.h(x, z) - 1, y1: K.h(x, z) + 3.4 }); return m; }
function drums(K, x, z, n = 4) { for (let i = 0; i < n; i++) K.cyl(0.55, 0.55, 1.5, [0x2d6a4f, 0xb5271f, 0x31475e][i % 3], x + (i % 2) * 1.2, z + Math.floor(i / 2) * 1.2, 0, { solid: i === 0 }); }
// A destructible prop whose look is a group built by fn(K, group-local add)
function propTarget(K, x, z, o, build) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); K.group.add(g);
  build(g, (geo, c, px, py, pz, opt = {}) => { const m = new THREE.Mesh(geo, opt.mat || campMat(c, opt.rough || 0.8, opt.metal || 0, opt.glow ? 'glow' : undefined)); m.position.set(px, py, pz); m.castShadow = !opt.glow; m.receiveShadow = true; g.add(m); return m; });
  return addTarget(Object.assign({ x, y: gy + (o.hy || 2), z, mesh: g, wreck: charWreck }, o));
}
function generator(K, x, z, name) {
  return propTarget(K, x, z, { name, hp: 100, hx: 2.4, hy: 1.6, hz: 1.6, solid: true, scrap: 4 }, (g, add) => {
    add(new THREE.BoxGeometry(4.6, 2.4, 3), 0x3f6b3a, 0, 1.2, 0); add(new THREE.BoxGeometry(1.2, 1.2, 0.2), 0xffd24a, 1.2, 1.6, 1.55, { glow: true });
    add(new THREE.CylinderGeometry(0.25, 0.25, 1.8, 8), 0x333333, -1.5, 3.0, 0); });
}
function nightLights(on) { player.lights = on; }
const ROSIE = 'rosie', PIKE = 'pike';

// ---- The ten missions ---------------------------------------------------------------------------------
// Mission 1 is the warehouse mission as it always was (its own code above); the campaign gives it a story card and a debrief.
Object.assign(MISSIONS[0], {
  act: 1, music: undefined,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'The Big Break', level: 'big', mark: [80, 372], lines: [
    'Somebody has been emptying the co-op warehouses on the Big Hills road.',
    'Fuel, tyres, spare parts. The valley runs on them, and the shelves keep coming up bare.',
    'Rosie runs the co-op garage and the radio. She pays riders who can fight in salvage, and today she is paying you.',
    'Go and see who is in the first warehouse.'] },
  reward: [['glider', 'Hang glider'], ['mg', "The Commander's machine guns"]],
});

MISSIONS.push(
// ---------------- 2. Lookout ----------------
{ name: 'Mission 2: Lookout', blurb: 'Knock out the clan radio on the summit at dawn', level: 'big', ready: true, camp: true, act: 1, time: 0.255, music: 2,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Lookout', level: 'big', mark: [-1000, 62000], lines: [
    'The Commander is ash, and in his wreck you found a map with a circle drawn on the top of the giant mountain.',
    "Rosie's guess: a lookout. From up there the clan can watch every truck on every road in the valley.",
    'Get up there before the sun does. Knock out their radio, and do not let anyone ride down to warn the others.'] },
  brief: [[ROSIE, "Morning, sugar. That mast on the summit is how they talk to the valley."], [ROSIE, 'Knock it down before they finish their call.']],
  reward: [['binoculars', "Scout's binoculars: clan riders marked on screen"]],
  setup(M, K) {
    const S = findSummit(), down = S.yaw, start = mountainPoint(S, down, 300);
    setStart(start.x, start.z, down + Math.PI);
    M.S = S;
    for (let i = 0; i < 6; i++) { const a = down + 1.2 + i * 0.75, p = mountainPoint(S, a, 26 + (i % 2) * 10); tent(K, p.x, p.z, a, i % 2 ? 0x6d6a4e : 0x4f5a3a); }
    for (let i = 0; i < 3; i++) { const p = mountainPoint(S, down + 2.4 + i * 1.3, 18); drums(K, p.x, p.z, 3); }
    { const p = mountainPoint(S, down + Math.PI, 14); K.box(0.4, 0.6, 3, 0x4a3526, p.x, p.z, 0); addFire(p.x, K.h(p.x, p.z) + 0.3, p.z, 1.6); }
    for (const a of [0.8, -0.8, Math.PI]) { const p = mountainPoint(S, down + a, 40); bannerAt(K, p.x, p.z, 4, down + a); }
    // the radio mast: a lattice tower with guy wires and a red light on top
    M.mast = propTarget(K, S.x, S.z, { name: 'Radio mast', hp: 140, hx: 1.6, hy: 13, hz: 1.6, scrap: 6 }, (g, add) => {
      const steel = campMat(0xb7bcc2, 0.5, 0.6);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(new THREE.CylinderGeometry(0.1, 0.16, 26, 6), 0, sx * 0.9, 13, sz * 0.9, { mat: steel });
      for (let y = 1; y < 26; y += 2.2) { add(new THREE.BoxGeometry(1.9, 0.08, 0.08), 0, 0, y, 0.9, { mat: steel }); add(new THREE.BoxGeometry(1.9, 0.08, 0.08), 0, 0, y, -0.9, { mat: steel }); add(new THREE.BoxGeometry(0.08, 0.08, 1.9), 0, 0.9, y, 0, { mat: steel }); add(new THREE.BoxGeometry(0.08, 0.08, 1.9), 0, -0.9, y, 0, { mat: steel }); }
      add(new THREE.SphereGeometry(0.4, 10, 8), 0xff2a1a, 0, 26.4, 0, { glow: true });
      add(new THREE.BoxGeometry(1.2, 0.8, 0.3), 0xd0d0d0, 0.9, 20, 0.9);
      add(new THREE.BoxGeometry(2.6, 2, 2), 0x4b4f53, 2.4, 1, 0);                                   // the radio hut
    });
    M.mast.wreck = T => { T.mesh.rotation.z = 1.35; T.mesh.position.y -= 1; T.mesh.traverse(o => { if (o.isMesh) o.material = campMat(0x2a2a2a, 0.9); }); };
    M.guards = clanWave(3, S.x, S.z, { spread: 30, hp: 12 });
    M.timer = 150;
    M.onTimeout = () => { if (M.mast.alive) { campSay(M, 'clan', 'Lookout to the Den. Rider on the mountain. Send everybody.'); campFail(M, 'The lookouts finished their call. The whole clan knows you are coming.'); } };
    campObjectives(M, ['Knock down the radio mast', 'Stop the scouts reaching the valley']);
    M.phase = 'mast';
  },
  step(M) {
    if (M.phase === 'mast' && !M.mast.alive) {
      campTick(M, 0); M.timer = null; M.phase = 'scouts';
      const S = M.S, end = mountainPoint(S, S.yaw + 0.5, 5200); M.end = end;
      M.marks.push({ x: end.x, y: currentLevel.height(end.x, end.z) + 30, z: end.z, label: 'Valley', kind: 'danger' });
      M.scouts = clanWave(2, S.x + Math.sin(S.yaw) * 20, S.z + Math.cos(S.yaw) * 20, { hp: 10, power: 0.95, yaw: S.yaw, name: 'SCOUT', scrap: 4, job: r => ({ x: end.x, z: end.z }) });
      M.scouts.forEach(r => { r.ai.mode = 'flee'; });
      campSayList(M, [[ROSIE, "Mast's down! Two of them are bolting down the mountain."], [ROSIE, 'Run them down, sugar. Take the glider if you have to.']]);
    }
    if (M.phase === 'scouts') {
      for (const r of M.scouts) if (!r.dead && !r.state.crashed && dist2(r.state, M.end.x, M.end.z) < 250) return campFail(M, 'A scout made it down to the valley.');
      if (allClanDown()) { campTick(M, 1); campSay(M, ROSIE, "That's the lookout gone. Come on home, sugar."); campWin(M); }
    }
  },
},
// ---------------- 3. Night Haul ----------------
{ name: 'Mission 3: Night Haul', blurb: 'Escort the fuel truck down the clan road at night', level: 'big', ready: true, camp: true, act: 1, time: 0.855, music: 0,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Night Haul', level: 'big', mark: [CLAN_ROAD.w2x, CLAN_ROAD.w2z], lines: [
    'With the lookout gone the clan is blind, for a night or two.',
    "The co-op has a tanker of fuel stuck at the far warehouse, and the town's pumps are nearly dry.",
    'Rosie wants it brought down the clan road tonight. You ride escort.'] },
  brief: [[ROSIE, "Stay with the truck, honey. If it burns, the town goes dry."], [ROSIE, "They'll try to block the road. Clear anything in its way."]],
  reward: [['armor', 'Armor plates (in the garage)']],
  setup(M, K) {
    nightLights(true);
    const path = []; for (let s = ROAD.len - 20; s >= 10; s -= 18) { const q = roadAt(s); path.push([q.x, q.z]); }
    // a timber bridge carries the road over the river gap (the truck can't jump it)
    const gap = ROAD.jumps.find(j => j.type === 'gap');
    let bridge = null;
    if (gap) {
      const s0 = gap.s - 55, s1 = gap.s + 55, half = ROAD.halfW + 1;
      for (let s = s0; s < s1; s += 5) { const q = roadAt(s + 2.5); const p = K.add(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.45, 5.3), campMat(0x6b4a2c))); p.position.set(q.x, q.h - 0.2, q.z); p.rotation.y = Math.atan2(q.tx, q.tz); }
      for (let s = s0 + 10; s < s1; s += 22) { const q = roadAt(s); const bot = currentLevel.height(q.x, q.z); if (q.h - bot < 2) continue; for (const sd of [-1, 1]) { const px = q.x + q.tz * (half - 0.8) * sd, pz = q.z - q.tx * (half - 0.8) * sd; const m = K.cyl(0.35, 0.4, q.h - bot, 0x4a3526, px, pz, 0); } }
      bridge = { x0: -1e9, x1: 1e9, z0: -1e9, z1: 1e9, y: (x, z) => { const keep = { d: ROADQ.d, s: ROADQ.s, h: ROADQ.h, lat: ROADQ.lat, i: ROADQ.i, t: ROADQ.t }; let y = -1e9; if (roadQuery(x, z) && ROADQ.s > s0 && ROADQ.s < s1 && Math.abs(ROADQ.lat) < half) y = roadAt(ROADQ.s).h + 0.05; Object.assign(ROADQ, keep); return y; } };
      CAMP.decks.push(bridge); M.gapS = gap.s;
    }
    M.truck = addVehicle({ name: 'Fuel truck', path, speed: 34, kind: 'tanker', color: 0x2f5d8a, hp: 260, marker: true,
      yf: (x, z) => { const h = currentLevel.height(x, z); return bridge ? Math.max(h, bridge.y(x, z)) : h; } });
    M.truck.T.label = 'TRUCK';
    // two log roadblocks, burning barrels beside them
    M.blocks = [0.33, 0.66].map((f, i) => {
      const s = ROAD.len * (1 - f), q = roadAt(s), a = Math.atan2(q.tx, q.tz);
      const T = propTarget(K, q.x, q.z, { name: 'Roadblock', label: 'ROADBLOCK', hp: 70, hx: ROAD.halfW, hy: 1.2, hz: ROAD.halfW, scrap: 3 }, (g, add) => {
        for (let k = 0; k < 4; k++) { const l = add(new THREE.CylinderGeometry(0.55, 0.6, ROAD.halfW * 2.2, 10), 0x5a3d26, 0, 0.55 + (k > 1 ? 0.95 : 0), (k % 2 - 0.5) * 1.2); l.rotation.z = Math.PI / 2; l.rotation.y = a + Math.PI / 2 - a; }
        g.rotation.y = a + Math.PI / 2; });
      T.ob = { x0: q.x - ROAD.halfW * 0.7, x1: q.x + ROAD.halfW * 0.7, z0: q.z - ROAD.halfW * 0.7, z1: q.z + ROAD.halfW * 0.7, y0: T.y - 3, y1: T.y + 1.5 }; CAMP.obs.push(T.ob);
      T.s = M.truck.len * f;
      for (const sd of [-1, 1]) { const bx = q.x + q.tz * (ROAD.halfW + 3) * sd, bz = q.z - q.tx * (ROAD.halfW + 3) * sd; K.cyl(0.55, 0.55, 1.4, 0x5a5a5a, bx, bz, 0, { solid: true }); addFire(bx, K.h(bx, bz) + 1.4, bz, 0.7, sd > 0); }
      return T;
    });
    M.truck.blockAt = () => M.blocks.some(T => T.alive && T.s > M.truck.s && T.s - M.truck.s < 45);
    M.truck.onArrive = () => { M.arrived = true; };
    M.truck.T.onDestroy = () => campFail(M, 'The fuel truck burned.');
    { const q = roadAt(ROAD.len - 110); setStart(q.x, q.z, Math.atan2(-q.tx, -q.tz)); }
    M.waves = [{ f: 0.14, n: 3 }, { f: 0.45, n: 4 }, { f: 0.8, n: 4, big: true }];
    campObjectives(M, ['Keep the fuel truck alive', { text: 'Clear the roadblocks', count: () => M.blocks.filter(b => !b.alive).length + '/2' }, 'Bring the truck to the first warehouse']);
  },
  step(M) {
    const v = M.truck, f = v.s / v.len;
    for (const w of M.waves) if (!w.done && f > w.f - 0.06) {
      w.done = true;
      const ahead = vehicleAt(v, Math.min(v.len, v.s + 260)), side = (Math.random() < 0.5 ? 1 : -1);
      const job = raidJob(() => v.T, 90);
      const riders = clanWave(w.n, ahead.x + Math.cos(ahead.yaw) * 80 * side, ahead.z - Math.sin(ahead.yaw) * 80 * side, Object.assign({ hp: 12, spread: 30 }, job));
      if (w.big) addCampRider(Object.assign({ x: ahead.x, z: ahead.z, hp: 34, scale: 1.4, name: 'BRUISER', scrap: 8, bike: BIKES.b125 }, job));
      campSay(M, ROSIE, w.f < 0.2 ? "Lights in the trees! Here they come." : w.f < 0.6 ? 'More of them at the river, sugar!' : "Last stretch. They're throwing everything at that truck.");
    }
    if (M.blocks.every(b => !b.alive)) campTick(M, 1);
    if (M.blocks.some(b => b.alive && b.s > v.s && b.s - v.s < 60) && !M.warnBlock) { M.warnBlock = true; campSay(M, ROSIE, "Roadblock ahead! Shoot it apart or the truck can't pass."); setTimeout(() => { M.warnBlock = false; }, 20000); }
    if (M.arrived && liveClan().length === 0) { campTick(M, 0); campTick(M, 2); campSay(M, ROSIE, "That's my rider! The town's got fuel."); campWin(M); }
    else if (M.arrived && !M.saidArrive) { M.saidArrive = true; campSay(M, ROSIE, 'Truck is home! Clear the stragglers.'); }
  },
},
// ---------------- 4. Tree Fort ----------------
{ name: 'Mission 4: Tree Fort', blurb: 'Take the Giant Tree back from the clan', level: 'big', ready: true, camp: true, act: 1, time: 0.6, music: 4,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Tree Fort', level: 'big', mark: [GT.cx, GT.cz], lines: [
    'Kids from Saltwell used to ride the spiral up the Giant Tree on Sundays.',
    'Now the clan has sandbags on every branch, and guns that cover the whole road.',
    'Their lieutenant, Hatchet, has made it his. Rosie says it is time he lost it.'] },
  brief: [[ROSIE, 'Three gun nests, one on each branch exit. Climb and clear them.'], [ROSIE, 'Hatchet will be up top. He likes to fly.']],
  reward: [['w762', '7.62 rifle rounds (pick them in the garage)']],
  setup(M, K) {
    const ph = Math.PI / 2 + 0.15;
    setStart(GT.cx + 560 * Math.cos(ph), GT.cz + 560 * Math.sin(ph), Math.atan2(-Math.cos(ph), -Math.sin(ph)) + 0.9);
    M.nests = GT.exits.map((e, i) => {
      const x = GT.cx + Math.cos(e.phi) * 515, z = GT.cz + Math.sin(e.phi) * 515, y = GT.y0 + e.yb;
      const T = buildGunNest(K, x, z, y, { abs: true, open: e.phi + Math.PI, target: { name: 'Gun nest ' + (i + 1), label: 'NEST', hp: 60 } });
      T.gunner.range = 360;
      for (const sd of [-1, 1]) { const bx = GT.cx + Math.cos(e.phi + sd * 0.03) * 525, bz = GT.cz + Math.sin(e.phi + sd * 0.03) * 525; K.lamp(bx, bz, y + 3, 0xffb050, 0, 1, { abs: true, noLight: true }); }
      K.sign(3, 4, drawClaw('#1b1b1f'), x + Math.cos(e.phi) * 4, z + Math.sin(e.phi) * 4, y + 6, -e.phi + Math.PI / 2, { abs: true, cw: 128, ch: 170 });
      return T;
    });
    for (let i = 0; i < 6; i++) { const a = i * 1.05, x = GT.cx + Math.cos(a) * 640, z = GT.cz + Math.sin(a) * 640; bannerAt(K, x, z, 5, -a); }
    M.guards = clanWave(4, GT.cx + 560 * Math.cos(ph + 0.3), GT.cz + 560 * Math.sin(ph + 0.3), { hp: 12, spread: 40 });
    campObjectives(M, [{ text: 'Clear the gun nests', count: () => M.nests.filter(n => !n.alive).length + '/3' }, 'Bring down Hatchet']);
    M.phase = 'nests';
  },
  step(M) {
    if (M.phase === 'nests' && M.nests.every(n => !n.alive)) {
      campTick(M, 0); M.phase = 'hatchet';
      const e = GT.exits[2], x = GT.cx + Math.cos(e.phi) * 515, z = GT.cz + Math.sin(e.phi) * 515;
      M.boss = addCampRider({ x, z, yaw: e.phi + Math.PI / 2, hp: 40, scale: 1.8, boss: true, glide: true, name: 'HATCHET', aura: false, bike: BIKES.b125, power: 1.1, scrap: 12, glideLine: "You'll never catch me in the air!" });
      M.boss.state.pos.y = GT.y0 + e.yb + 1.3;
      clanWave(3, GT.cx + 700, GT.cz, { hp: 12 });
      campSayList(M, [['clan', 'Who let the co-op dog up my tree?'], [ROSIE, "That's Hatchet. Take him down, sugar."]]);
    }
    if (M.phase === 'hatchet' && allClanDown()) { campTick(M, 1); M.phase = 'done'; campSay(M, ROSIE, "The tree's ours again. The kids are going to love you."); campWin(M); }
  },
},
// ---------------- 5. Homestead ----------------
{ name: 'Mission 5: Homestead', blurb: 'Defend Saltwell from three waves of raiders', level: 'wavy', ready: true, camp: true, act: 2, time: 0.5, music: 0,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: 'Homestead', level: 'wavy', mark: [260, 820], lines: [
    'Saltwell is two hundred people, one water tower, one fuel depot and one garage.',
    'The clan has stopped hiding. Their scout captain, Sable, is bringing riders to burn the town.',
    'An old enduro racer named Pike rode in last night, looking for work. He may be the help you need.'] },
  brief: [[ROSIE, "This is home, sugar. They're going for the fuel depot first."], [ROSIE, "Don't let them burn the depot or the water tower."]],
  reward: [['pike', 'Pike rides with you as your wingman']],
  setup(M, K) {
    const L = CAMP.level.wavy, T0 = LEVEL_PADS.wavy[0];
    setStart(T0.x - 150, T0.z + 4, Math.PI / 2);
    M.depot = addTarget({ name: 'Fuel depot', label: 'DEPOT', team: 'coop', x: L.depot.x, y: currentLevel.height(L.depot.x, L.depot.z) + 3.5, z: L.depot.z, hx: 6, hy: 3.5, hz: 9, hp: 140, ring: 40, onDestroy: () => campFail(M, 'The clan burned the fuel depot.') });
    M.tower = addTarget({ name: 'Water tower', label: 'WATER', team: 'coop', x: L.tower.x, y: currentLevel.height(L.tower.x, L.tower.z) + 19, z: L.tower.z, hx: 5.5, hy: 4, hz: 5.5, hp: 140, ring: 38, onDestroy: () => campFail(M, 'The water tower came down.') });
    M.garage = addTarget({ name: "Rosie's garage", label: 'GARAGE', team: 'coop', x: L.garage.x, y: currentLevel.height(L.garage.x, L.garage.z) + 5, z: L.garage.z + 20, hx: 15, hy: 5, hz: 11, hp: 180, ring: 45, onDestroy: () => campFail(M, "They burned Rosie's garage.") });
    for (const T of [M.depot, M.tower, M.garage]) T.marker = true;
    M.wave = 0; M.waveT = secs(6);
    campObjectives(M, [{ text: 'Hold off the raiders', count: () => Math.min(3, M.wave) + '/3' }, 'Keep the depot, tower and garage standing']);
  },
  step(M) {
    const T0 = LEVEL_PADS.wavy[0];
    if (M.waveT > 0 && --M.waveT === 0) {
      M.wave++;
      const src = [[T0.x - 650, T0.z + 40], [T0.x + 60, T0.z + 680], [T0.x + 680, T0.z - 160]][M.wave - 1];
      const tgt = [M.depot, M.tower, M.garage][M.wave - 1];
      M.riders = clanWave(M.wave === 1 ? 4 : 5, src[0], src[1], Object.assign({ hp: 12, spread: 35 }, raidJob(() => tgt.alive ? tgt : [M.depot, M.tower, M.garage].find(t => t.alive), 90)));
      M.marks = [{ x: src[0], y: currentLevel.height(src[0], src[1]) + 12, z: src[1], label: 'RAIDERS', kind: 'danger', until: M.t + secs(12) }];
      if (M.wave === 1) campSay(M, ROSIE, 'Dust to the west. Here they come!');
      if (M.wave === 2) { const p = addPike(T0.x - 30, T0.z - 140, 0); M.pike = p; campSayList(M, [[PIKE, "Name's Pike. Looked like you could use a hand."], [ROSIE, "They're going for the water tower!"]]); }
      if (M.wave === 3) {
        M.sable = addCampRider(Object.assign({ x: src[0], z: src[1], hp: 50, scale: 1.3, palette: SABLE_PALETTE, name: 'SABLE', bike: BIKES.b125, power: 1.15, scrap: 0 }, raidJob(() => M.garage, 120)));
        M.sable.ai.noRun = true;
        campSayList(M, [['sable', 'Burn the garage. Leave the old woman her radio, so she can tell everyone.'], [ROSIE, "That's Sable, their scout captain. Watch her!"]]);
      }
    }
    for (const k of M.marks) if (k.until && M.t > k.until) k.off = true;
    if (M.sable && !M.sableGone) {
      const s = M.sable;
      if (!s.dead && !s.state.crashed && s.health < s.maxHealth * 0.35 && !s.ai.fleeing) {
        s.ai.fleeing = true; s.ai.mode = 'flee'; const far = { x: T0.x + 1800, z: T0.z + 1400 }; s.ai.job = () => far; s.ai.foeFn = () => player.state;
        campSayList(M, [['sable', "This isn't over, hunter. The Lynx will hear your name."], [PIKE, "She's running. Let her go, we have to hold the town."]]);
      }
      if (s.ai.fleeing && (dist2(player.state, s.state.pos.x, s.state.pos.z) > 700 || s.dead || s.state.crashed)) { M.sableGone = true; if (!s.dead && !s.state.crashed) s.ai.remove = true; }
      if (s.dead || s.state.crashed) M.sableGone = true;
    }
    const left = liveClan().filter(r => r !== M.sable);
    if (M.waveT === 0 && M.wave < 3 && left.length === 0) { M.waveT = secs(8); campTick(M, -1); campSay(M, ROSIE, M.wave === 1 ? "That's the first lot. More coming from the north!" : 'One more wave. Hold on, sugar.'); campRenderObjs(M); }
    if (M.wave === 3 && left.length === 0 && M.sableGone && !M.winning) { campTick(M, 0); campTick(M, 1); campSayList(M, [[PIKE, "Not bad, Hunter. Not bad at all."], [ROSIE, 'Saltwell is still standing. Thank you, both of you.']]); campWin(M); }
  },
},
// ---------------- 6. Ledger Run ----------------
{ name: 'Mission 6: Ledger Run', blurb: 'Catch the thief with the route book before he reaches the clan', level: 'wavy', ready: true, camp: true, act: 2, time: 0.755, music: 5,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: 'Ledger Run', level: 'wavy', mark: [-2900, 2700], lines: [
    "Every truck the co-op runs is written in Rosie's route book: what it carries, where, and when.",
    'This evening a clan rider walked into the garage, took it off the desk and rode away.',
    'If that book reaches the clan, every haul in the valley is theirs for the taking.'] },
  brief: [[ROSIE, "He's heading west for their smoke signal. Do not let him reach it!"], [PIKE, "He'll drop oil and spikes behind him. Watch the road."]],
  reward: [['tires', 'Grippy tyres (in the garage)']],
  setup(M, K) {
    const L = CAMP.level.wavy, T0 = LEVEL_PADS.wavy[0];
    setStart(T0.x + 20, T0.z - 30, -1.75);
    M.sig = { x: -2900, z: 2700 };
    { const gy = currentLevel.height(M.sig.x, M.sig.z); K.box(2, 1, 2, 0x4a3526, M.sig.x, M.sig.z, 0); addFire(M.sig.x, gy + 0.8, M.sig.z, 2.2); bannerAt(K, M.sig.x + 8, M.sig.z, 5, 0); }
    M.marks.push({ x: M.sig.x, y: currentLevel.height(M.sig.x, M.sig.z) + 20, z: M.sig.z, label: 'SIGNAL', kind: 'danger' });
    const route = [[T0.x - 300, T0.z + 120], [-400, 1000], [L.trestle.x + 40, L.trestle.z - 30], [L.trestle.x - 30, L.trestle.z + 30], [-1250, 1450], [L.gas.x + 20, L.gas.z], [L.gas.x - 60, L.gas.z + 40], [-2200, 2250], [M.sig.x, M.sig.z]];
    let wp = 0;
    M.thief = addCampRider({ x: T0.x - 80, z: T0.z + 20, yaw: -1.4, hp: 30, name: 'THIEF', bike: BIKES.b125, power: 1.25, scrap: 10,
      job: r => { while (wp < route.length - 1 && dist2(r.state, route[wp][0], route[wp][1]) < 45) wp++; return { x: route[wp][0], z: route[wp][1] }; } });
    M.thief.ai.mode = 'flee';
    if (profileHas('pike')) M.pike = addPike(T0.x + 10, T0.z - 50, -1.6);
    M.dropT = secs(5); M.spikeT = secs(9);
    M.escortsSent = false;
    campObjectives(M, ['Stop the thief before he reaches the signal fire']);
  },
  step(M) {
    const th = M.thief;
    if (!th.dead && !th.state.crashed) {
      if (dist2(th.state, M.sig.x, M.sig.z) < 70) return campFail(M, 'The thief reached the signal fire. The route book is gone.');
      if (--M.dropT <= 0) { M.dropT = secs(4.5 + Math.random() * 2); dropOil(th.state.pos.x - Math.sin(th.state.yaw) * 6, th.state.pos.z - Math.cos(th.state.yaw) * 6); }
      if (--M.spikeT <= 0) { M.spikeT = secs(8 + Math.random() * 3); dropSpikes(th.state.pos.x - Math.sin(th.state.yaw) * 8, th.state.pos.z - Math.cos(th.state.yaw) * 8); }
      if (!M.escortsSent && dist2(th.state, CAMP.level.wavy.gas.x, CAMP.level.wavy.gas.z) < 300) { M.escortsSent = true; clanWave(2, CAMP.level.wavy.gas.x - 120, CAMP.level.wavy.gas.z + 80, { hp: 12 }); campSay(M, PIKE, 'Two more at the gas station! Stay on the thief!'); }
      if (!M.saidSpikes && player.slowUntil) { M.saidSpikes = true; campSay(M, PIKE, 'Spikes! Ride round them next time.'); }
    } else if (!M.winning) { campTick(M, 0); campSayList(M, [[ROSIE, 'Got him! And the book is in one piece.'], [PIKE, '...Huh. That rider had a Lynx brand on his glove.']]); campWin(M); }
    // caltrops
    for (const sp of CAMP.spikes || []) if (!sp.hit && near(player.state, sp.x, sp.z, 4.5) && player.state.grounded !== false) { sp.hit = true; player.slowUntil = simTime + 3; player.powerMul = (player.basePowerMul || 1) * 0.45; showToast('CALTROPS!'); playThud(sp.x, player.state.pos.y, sp.z); }
  },
  cleanup() { CAMP.spikes = []; },
},
// ---------------- 7. Pike's Debt ----------------
{ name: "Mission 7: Pike's Debt", blurb: 'A meeting at the old drive-in. Bring guns.', level: 'wavy', ready: true, camp: true, act: 2, time: 0.87, music: 2,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: "Pike's Debt", level: 'wavy', mark: [1900, -350], lines: [
    'Pike has a contact who says he will sell out the clan: where they sleep, where the Lynx keeps the fuel.',
    'The meeting is at the old Starlite drive-in, after dark.',
    'Pike says it is safe. Rosie says nothing at all, which is worse.'] },
  brief: [[PIKE, "Hang back by the gate. I'll go talk to him at the snack bar."]],
  setup(M, K) {
    nightLights(true);
    const L = CAMP.level.wavy, D = L.drivein;
    setStart(D.x - 40, D.z - 170, 0.15);
    for (const [dx, dz] of [[-60, -60], [60, -60], [0, 40]]) { K.box(0.3, 7, 0.3, 0x333333, D.x + dx, D.z + dz, 0, { solid: true }); K.lamp(D.x + dx, D.z + dz, 7.2, 0xffd08a, 2.2, 120); }
    L.screen.userData.day = L.screen.material; L.screen.material = new THREE.MeshBasicMaterial({ color: 0x9fb4c8 });
    M.pike = addPike(D.x - 30, D.z - 160, 0.1, { hp: 400 });
    M.pike.ai.job = r => M.phase === 'meet' ? { x: L.booth.x + 6, z: L.booth.z + 12 } : null;
    M.phase = 'meet';
    M.contact = addCampRider({ x: L.booth.x - 10, z: L.booth.z + 20, yaw: 0, hp: 12, palette: { bike: 0x444444, jersey: 0x4b4b4b, pants: 0x222222, helmet: 0x777777, backPatch: true }, job: () => ({ x: L.booth.x - 10, z: L.booth.z + 20, brake: true }), foe: () => ({ pos: new THREE.Vector3(0, -1e5, 0), vel: new THREE.Vector3(), crashed: true }) });
    M.contact.team = 'neutral';
    campObjectives(M, ['Wait while Pike meets his contact']);
    M.waitT = 0;
  },
  step(M) {
    const L = CAMP.level.wavy, D = L.drivein;
    if (M.phase === 'meet') {
      if (near(M.pike.state, L.booth.x + 6, L.booth.z + 12, 25)) M.waitT++;
      if (M.waitT === secs(2)) campSayList(M, [[PIKE, "Evening. You said you had something for me."], ['clan', 'I do, Pike. The Lynx says hello.']]);
      if (M.waitT > secs(7)) {
        M.phase = 'ambush';
        M.contact.team = 'clan'; M.contact.ai.job = null; M.contact.ai.foeFn = null;
        const scr = L.screen; scr.userData.mat = scr.material; scr.material = new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; drawClaw('#0b0b0b', '#e0281e')(c.getContext('2d'), 256, 128); return new THREE.CanvasTexture(c); })() });
        M.screenOn = true;
        clanWave(5, D.x, D.z + 90, { hp: 12, spread: 50 });
        buildGunNest(K, L.booth.x + 6, L.booth.z, 5.3, { target: { name: 'Roof gun', label: 'GUN', hp: 50 } });
        campObjectives(M, ['Survive the ambush', 'Protect Pike']);
        campSayList(M, [[PIKE, "It's a setup! Hunter, they're everywhere!"], [ROSIE, 'Get out of there, both of you!']]);
        M.wave2 = secs(20);
      }
    }
    if (M.phase === 'ambush') {
      if (M.wave2 > 0 && --M.wave2 === 0) { clanWave(4, D.x + 160, D.z - 60, { hp: 12 }); campSay(M, 'clan', 'Nobody leaves the picture show, Pike!'); }
      if (M.wave2 === 0 && allClanDown() && !CAMP.gunners.some(g => g.T.alive)) {
        campTick(M, 0); M.phase = 'taken';
        const path = [[D.x - 140, D.z - 300], [D.x - 60, D.z - 120], [D.x, D.z - 40], [D.x + 60, D.z + 40], [D.x + 260, D.z + 200], [D.x + 700, D.z + 380], [D.x + 1300, D.z + 520], [D.x + 1900, D.z + 900]];
        M.truck = addVehicle({ name: 'Clan pickup', path, speed: 30, kind: 'pickup', color: 0x1b1b1f, team: 'clan', hp: 999, invulnerable: true, onArmor: () => { if (!M.saidArmor) { M.saidArmor = true; campSay(M, ROSIE, "Bullets are bouncing off it! That thing's armored."); } } });
        M.truck.T.label = 'PICKUP';
        M.truck.onArrive = () => { M.gone = true; };
        M.grabbed = false;
        clanWave(2, D.x - 160, D.z - 260, { hp: 12 });
        campSayList(M, [[ROSIE, "Truck coming in through the gate. They're after Pike!"]]);
        campObjectives(M, [{ text: 'Survive the ambush', done: true }, 'Stop them taking Pike']);
      }
    }
    if (M.phase === 'taken') {
      const v = M.truck;
      if (!M.grabbed && near(M.pike.state, v.T.x, v.T.z, 60) || !M.grabbed && v.s > v.len * 0.33) {
        M.grabbed = true; M.pike.ai.remove = true; M.pike.dead = true;
        campSayList(M, [[PIKE, "They've got me! Hunter, don't let them..."], ['clan', "The Lynx wants a word with his old friend."], [ROSIE, 'After that truck!']]);
      }
      if (M.gone) {
        campObjectives(M, [{ text: 'Survive the ambush', done: true }, { text: 'Stop them taking Pike', done: false }]);
        campSayList(M, [[ROSIE, "They're gone into the hills. Come home, sugar."], [ROSIE, "There's something you need to know about Pike."]]);
        M.phase = 'end'; campWin(M);
      }
    }
  },
  cleanup(M) { const L = CAMP.level.wavy; if (L && L.screen && L.screen.userData.day) { L.screen.material = L.screen.userData.day; L.screen.userData.day = null; } },
},
// ---------------- 8. Red Quarry ----------------
{ name: 'Mission 8: Red Quarry', blurb: 'Break into the quarry and bring Pike out', level: 'quarry', ready: true, camp: true, act: 3, time: 0.875, music: 3,
  card: { kicker: 'ACT THREE \u00b7 RED QUARRY', title: 'Red Quarry', level: 'quarry', mark: [-90, 5], lines: [
    'Rosie told you the rest. Years ago Pike rode with the Cat Slash clan. He left owing the Lynx, and the Lynx does not forget.',
    'The clan has dragged him to its workshop at the bottom of the old red quarry.',
    'Floodlights, a fence with power in it, guns on the benches, and Sable on the conveyor with her long rifle.'] },
  brief: [[ROSIE, 'Kill the two generators. That cuts the lights and the power to the gate.'], [ROSIE, "Then go get our boy. He'll be slow, his bike is wrecked."]],
  reward: [['hunter', "Sable's rifle (pick it in the garage)"]],
  setup(M, K) {
    nightLights(true);
    const L = CAMP.level.quarry, fy = L.floorY;
    setStart(0, -1120, 0);
    M.floods = [[160, -120], [-170, 120], [0, 180], [-40, -170]].map(([x, z]) => { const l = new THREE.PointLight(0xfff0d0, 2.6, 420, 1.6); l.position.set(x, L.floorY + 23, z); CAMP.group.add(l); return l; });
    M.gens = [generator(K, -55, -75, 'Generator'), generator(K, -40, 95, 'Generator')];
    M.gens.forEach(g => { g.label = 'GENERATOR'; });
    // the yard fence and its powered gate
    const yx = L.yard.x, yz = L.yard.z;
    for (const [x0, z0, x1, z1] of [[yx - 30, yz - 55, yx - 30, yz + 55], [yx - 30, yz + 55, yx + 25, yz + 55], [yx - 30, yz - 55, yx + 25, yz - 55], [yx + 25, yz - 55, yx + 25, yz - 12], [yx + 25, yz + 12, yx + 25, yz + 55]]) {
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 4);
      for (let i = 0; i <= n; i++) K.box(0.25, 4, 0.25, 0x777777, x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, 0);
      const w = K.add(new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.1, 3.6, Math.abs(z1 - z0) + 0.1), new THREE.MeshStandardMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.25, roughness: 0.6, metalness: 0.4 })), false);
      w.position.set((x0 + x1) / 2, fy + 2, (z0 + z1) / 2);
      K.obs.push({ x0: Math.min(x0, x1) - 0.3, x1: Math.max(x0, x1) + 0.3, z0: Math.min(z0, z1) - 0.3, z1: Math.max(z0, z1) + 0.3, y0: fy - 1, y1: fy + 4 });
    }
    M.gate = propTarget(K, yx + 25, yz, { name: 'Yard gate', label: 'GATE', hp: 80, hx: 1, hy: 2, hz: 12, solid: true, invulnerable: true, scrap: 2, onArmor: () => { if (!M.saidGate) { M.saidGate = true; campSay(M, ROSIE, "The gate's live, sugar. Kill the generators first."); } } }, (g, add) => {
      for (let i = -11; i <= 11; i += 2) add(new THREE.BoxGeometry(0.3, 4, 0.3), 0x8a8f94, 0, 2, i, { metal: 0.6 });
      add(new THREE.BoxGeometry(0.5, 0.5, 24), 0xffd24a, 0, 3.8, 0); add(new THREE.BoxGeometry(0.5, 0.5, 24), 0xffd24a, 0, 0.5, 0); });
    // Pike's cage between the sheds
    M.cageAt = { x: yx - 2, z: yz };
    M.cage = K.box(4, 4, 4, 0x777777, M.cageAt.x, M.cageAt.z, 0, { mat: new THREE.MeshStandardMaterial({ color: 0x555a5e, wireframe: true }) });
    M.pikeFig = K.box(0.7, 1.8, 0.5, 0x9c6b3a, M.cageAt.x, M.cageAt.z, 0);
    M.marks.push({ x: M.cageAt.x, y: fy + 6, z: M.cageAt.z, label: 'PIKE', kind: 'ally' });
    // Sable on the conveyor gantry, guns on the benches, riders on the floor
    M.sable = addGunner({ name: 'Sable', label: 'SABLE', x: L.gantry.x, y: L.gantry.y + 1, z: L.gantry.z, hp: 70, hx: 1, hy: 1.4, hz: 1, cal: CALIBERS.hunter, rate: 0.9, spread: 0.0015, range: 520, scrap: 10, mesh: (() => {
      const g = new THREE.Group(); g.position.set(L.gantry.x, L.gantry.y, L.gantry.z); K.group.add(g);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.4), campMat(0x3a1636)); b.position.y = 1.2; g.add(b);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), campMat(0xb32d54, 0.4)); h.position.y = 2.0; g.add(h);
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.4), campMat(0x2a2a2a, 0.4, 0.6)); r.position.set(0.2, 1.5, 0.6); g.add(r); return g; })(), wreck: T => { T.mesh.rotation.x = 1.4; } });
    M.sable.head = M.sable.mesh;
    M.sable.onDestroy = () => campSay(M, 'sable', "You... you're as bad as he is...");
    for (const [x, z] of [[300, -300], [-330, 250], [210, 380]]) buildGunNest(K, x, z, 0, { target: { name: 'Gun nest', label: 'NEST', hp: 60 } });
    clanWave(4, 40, -40, { hp: 12, spread: 60 });
    campObjectives(M, [{ text: 'Destroy the generators', count: () => M.gens.filter(g => !g.alive).length + '/2' }, 'Break the yard gate', 'Free Pike', 'Take down Sable', 'Get Pike out of the pit']);
    M.phase = 'gens';
  },
  cleanup() { const L = CAMP.level.quarry; if (L) for (const f of L.flood) f.visible = true; },
  step(M) {
    const L = CAMP.level.quarry;
    if (M.phase === 'gens' && M.gens.every(g => !g.alive)) {
      M.phase = 'gate'; campTick(M, 0); M.gate.invulnerable = false;
      for (const f of L.flood) f.visible = false; for (const l of M.floods) l.intensity = 0;
      campSayList(M, [[ROSIE, "Lights are out and the gate's dead. Knock it down!"]]);
    }
    if (M.phase === 'gate' && !M.gate.alive) { M.phase = 'free'; campTick(M, 1); }
    if (M.phase === 'free' && near(player.state, M.cageAt.x, M.cageAt.z, 14)) {
      M.phase = 'out'; campTick(M, 2); M.cage.visible = false; M.pikeFig.visible = false; M.marks.length = 0;
      M.pike = addPike(M.cageAt.x + 6, M.cageAt.z, Math.PI / 2, { hp: 70, power: 0.8 });
      const route = [[-10, -60], [0, -220], [0, -500], [0, -800], [0, -1080]]; let wp = 0;
      M.pike.ai.job = r => { if (r.ai.foe && !r.ai.foe.crashed && dist2(r.ai.foe, r.state.pos.x, r.state.pos.z) < 60) return null; while (wp < route.length - 1 && dist2(r.state, route[wp][0], route[wp][1]) < 30) wp++; return { x: route[wp][0], z: route[wp][1] }; };
      M.exit = { x: 0, z: -1080 }; M.marks.push({ x: 0, y: currentLevel.height(0, -1080) + 10, z: -1080, label: 'EXIT', kind: 'goal' });
      M.onCoopDown = r => { if (r === M.pike) campFail(M, 'Pike went down. They have him again.'); };
      clanWave(3, 0, -760, { hp: 12, spread: 40 });
      campSayList(M, [[PIKE, "Hunter! I knew you'd come. Bike's half dead, but she'll ride."], [ROSIE, 'Up the haul ramp, both of you. Riders coming down to meet you.']]);
    }
    if (!M.sable.alive) campTick(M, 3);
    if (M.phase === 'out' && near(M.pike.state, M.exit.x, M.exit.z, 50)) {
      campTick(M, 4);
      if (!M.sable.alive && !M.winning) { campSayList(M, [[PIKE, "I owe you one. More than one."], [ROSIE, "Now we finish this. The Lynx is up on the big mountain."]]); campWin(M); }
      else if (!M.saidSable) { M.saidSable = true; campSay(M, ROSIE, "Pike's out! Now take Sable off that gantry."); }
    }
  },
},
// ---------------- 9. Snowline Pass ----------------
{ name: 'Mission 9: Snowline Pass', blurb: 'Stop the fuel convoy before it crosses the gorge', level: 'pass', ready: true, camp: true, act: 3, time: 0.36, music: 0,
  card: { kicker: 'ACT THREE \u00b7 SNOWLINE PASS', title: 'Snowline Pass', level: 'pass', mark: [0, 700], lines: [
    'Every drop of fuel the clan ever stole is going up to their fortress on the summit, over Snowline Pass.',
    'Two tankers, with outriders, crossing the old timber bridge over the gorge this morning.',
    "If they get across, the Lynx can hold that mountain all winter. The road is snow. Your tyres won't like it."] },
  brief: [[ROSIE, 'Both tankers, sugar. Neither of them crosses that bridge.'], [PIKE, "There's charges under the bridge from the old days. Blow them if you have to."]],
  reward: [['b125', 'The 125cc two-stroke (pick it in the garage)']],
  setup(M, K) {
    const path = []; for (let z = -2000; z <= 2400; z += 20) path.push([passRoadX(z), z]);
    const yf = (x, z) => { const L = CAMP.level.pass, on = L && L.bridge && !L.bridge.deck.off && Math.abs(z - PASS.gorgeZ) < PASS.bridgeHalf; return on ? passRoadY(z) + 0.05 : Math.max(passRoadY(z) - 0.2, currentLevel.height(x, z)); };
    setStart(passRoadX(-2350), -2350, 0);
    M.trucks = [0, 1].map(i => addVehicle({ name: 'Tanker ' + (i + 1), path, s: 140 - i * 40, speed: 26, kind: 'tanker', color: 0x1b1b1f, team: 'clan', hp: 260, scrap: 10, yf }));
    M.trucks.forEach(v => { v.T.label = 'TANKER'; v.onArrive = () => campFail(M, 'A tanker reached the summit road. The Den has its fuel.'); });
    const bS = M.trucks[0].len * ((PASS.gorgeZ - PASS.bridgeHalf + 2000) / 4400);
    M.bridgeS = [bS, bS + PASS.bridgeHalf * 2];
    for (const v of M.trucks) v.blockAt = () => CAMP.level.pass.bridge.deck.off && v.s < M.bridgeS[0] && v.s > M.bridgeS[0] - 40;
    const C = CAMP.level.pass.chargeAt;
    M.charges = addTarget({ name: 'Bridge charges', label: 'CHARGES', x: C.x, y: C.y, z: C.z, hx: 1.2, hy: 0.8, hz: 1.6, hp: 25, burn: false, onDestroy: () => blowBridge(M) });
    M.chargeMesh = K.box(1.6, 1.2, 2.6, 0xb5271f, C.x, C.z, C.y - 0.6, { abs: true });
    M.charges.mesh = M.chargeMesh;
    M.outriders = [0, 1, 2, 3].map(i => addCampRider({ x: passRoadX(-1820 - i * 30) + (i % 2 ? 6 : -6), z: -1820 - i * 30, yaw: 0, hp: 12, bike: BIKES.b125,
      job: r => { const v = M.trucks[i % 2]; if (v.dead || dist2(player.state, r.state.pos.x, r.state.pos.z) < 160) return null; const q = vehicleAt(v, Math.min(v.len, v.s + 30 - i * 14)); return { x: q.x + (i % 2 ? 7 : -7), z: q.z }; } }));
    campObjectives(M, [{ text: 'Destroy both tankers', count: () => M.trucks.filter(v => v.dead).length + '/2' }]);
  },
  step(M) {
    if (M.trucks.every(v => v.dead) && !M.winning) { campTick(M, 0); campSayList(M, [[ROSIE, "That's all their fuel, burning in the snow."], [PIKE, "Now there's just him. Let's go see the Lynx."]]); campWin(M); }
    const lead = Math.max(...M.trucks.filter(v => !v.dead).map(v => v.s), 0);
    if (!M.warnBridge && lead > M.bridgeS[0] - 500) { M.warnBridge = true; campSay(M, PIKE, "They're nearly at the bridge! The charges, Hunter, under the deck!"); }
  },
  cleanup() { collapseBridge(false); },
},
// ---------------- 10. The Den ----------------
{ name: 'Mission 10: The Den', blurb: 'Storm the summit fortress and face the Lynx', level: 'big', ready: true, camp: true, act: 3, time: 0.715, music: 0,
  card: { kicker: 'ACT THREE \u00b7 THE SUMMIT', title: 'The Den', level: 'big', mark: [-1000, 62000], lines: [
    'Where the lookout stood, the clan has built a fortress out of everything it ever stole: shipping containers, truck parts, a gate made from a bulldozer blade.',
    "The Lynx is inside. No fuel is coming. The clan's riders are tired and scared, and so are you.",
    'Pike rides beside you, and two of the co-op boys behind. Up the mountain, one last time.'] },
  brief: [[ROSIE, "Break the gate, burn the fuel tanks, and he'll have to come out."], [PIKE, "Leave the Lynx to us, Hunter. Well. To you."]],
  setup(M, K) {
    const S = findSummit(), down = S.yaw, start = mountainPoint(S, down, 700);
    setStart(start.x, start.z, down + Math.PI);
    M.S = S;
    // square walls of containers, the gate on the side that faces down the mountain
    const half = 56, side = Math.round(((down % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 2)) % 4;     // 0 +z, 1 +x, 2 -z, 3 -x
    const cMat = texMat('container', 2, 1, 0.7, 0.3), cMat2 = cMat.clone(); cMat2.color = new THREE.Color(0x6688aa);
    const wall = (x0, z0, x1, z1, gate) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 12); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (gate && Math.abs(t - 0.5) < 0.09) continue; const along = Math.abs(x1 - x0) > 1; for (let lv = 0; lv < (i % 3 === 1 ? 2 : 1); lv++) { const m = K.box(along ? 12 : 2.6, 2.6, along ? 2.6 : 12, 0, x, z, lv * 2.6, { mat: (i + lv) % 2 ? cMat : cMat2, solid: lv === 0 }); } } };
    const sx = S.x, sz = S.z, corners = [[sx - half, sz + half, sx + half, sz + half], [sx + half, sz + half, sx + half, sz - half], [sx + half, sz - half, sx - half, sz - half], [sx - half, sz - half, sx - half, sz + half]];
    corners.forEach((c, i) => wall(c[0], c[1], c[2], c[3], i === side));
    const gc = [[sx, sz + half], [sx + half, sz], [sx, sz - half], [sx - half, sz]][side], gAlong = side % 2 === 0;
    M.gate = propTarget(K, gc[0], gc[1], { name: 'Gate', label: 'GATE', hp: 160, hx: gAlong ? 7 : 1.4, hy: 3, hz: gAlong ? 1.4 : 7, solid: true, scrap: 4 }, (g, add) => {
      add(new THREE.BoxGeometry(gAlong ? 13 : 1.2, 5.5, gAlong ? 1.2 : 13), 0xd9a521, 0, 2.75, 0, { metal: 0.5, rough: 0.5 });
      for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(gAlong ? 0.4 : 1.4, 5.8, gAlong ? 1.4 : 0.4), 0x2a2a2a, gAlong ? i * 2.6 : 0, 2.9, gAlong ? 0 : i * 2.6); });
    M.tanks = [[-22, -18], [20, -24], [-4, 26]].map(([dx, dz], i) => propTarget(K, sx + dx, sz + dz, { name: 'Fuel tank', label: 'FUEL', hp: 120, hx: 3, hy: 3, hz: 3, solid: true, scrap: 5 }, (g, add) => {
      add(new THREE.CylinderGeometry(2.8, 2.8, 6, 18), 0xc9ccd1, 0, 3, 0, { metal: 0.5, rough: 0.4 }); add(new THREE.CylinderGeometry(2.85, 2.85, 0.8, 18), 0xb5271f, 0, 4.5, 0); }));
    for (const [dx, dz] of [[-half + 6, -half + 6], [half - 6, half - 6], [half - 6, -half + 6], [-half + 6, half - 6]]) {
      const x = sx + dx, z = sz + dz; for (const ox of [-1.5, 1.5]) for (const oz of [-1.5, 1.5]) K.box(0.3, 12, 0.3, 0x777777, x + ox, z + oz, 0); K.box(4, 0.4, 4, 0x4a3526, x, z, 12, { solid: false }); K.box(1.4, 1, 1.4, 0x222222, x, z, 12.4); K.lamp(x, z, 13.4, 0xfff3d0, 0, 1, { noLight: true, size: 0.6 });
    }
    for (const a of [0.5, 2, 3.6, 5]) { const p = mountainPoint(S, a, 18); addFire(p.x, K.h(p.x, p.z) + 0.3, p.z, 1.4, a < 3); }
    K.sign(30, 20, drawClaw(null, '#b3261e'), sx + 0.1, sz - half - 30, 14, Math.PI, { cw: 256, ch: 170, transparent: true });
    for (const a of [down + 0.3, down - 0.3]) { const p = mountainPoint(S, a, half + 10); bannerAt(K, p.x, p.z, 6, a); }
    M.nests = [[-12, 0], [12, 8]].map(([dx, dz]) => buildGunNest(K, sx + dx, sz + dz, 0, { target: { name: 'Gun nest', label: 'NEST', hp: 60 } }));
    clanWave(5, sx, sz, { hp: 12, spread: 30 });
    M.team = [addPike(start.x + 10, start.z, down + Math.PI, { hp: 90 })];
    for (const o of [-14, 14]) M.team.push(addCampRider({ x: start.x + o, z: start.z - 12, yaw: down + Math.PI, team: 'coop', hp: 24, power: 1.1 }));
    M.wave2 = false;
    campObjectives(M, ['Break the gate', { text: 'Burn the fuel tanks', count: () => M.tanks.filter(t => !t.alive).length + '/3' }, 'Defeat the Lynx']);
    M.phase = 'assault';
  },
  step(M) {
    const S = M.S;
    if (!M.wave2 && near(player.state, S.x, S.z, 260)) { M.wave2 = true; const p = mountainPoint(S, S.yaw + 1.6, 200); clanWave(4, p.x, p.z, { hp: 14 }); campSay(M, 'clan', 'Hold the wall! Hold the wall!'); }
    if (!M.gate.alive) campTick(M, 0);
    if (M.phase === 'assault' && !M.gate.alive && M.tanks.every(t => !t.alive)) {
      campTick(M, 1); M.phase = 'lynx';
      M.lynx = addCampRider({ x: S.x, z: S.z, yaw: S.yaw, hp: 150, scale: 3.8, aura: true, boss: true, glide: true, palette: LYNX_PALETTE, bike: BIKES.b125, power: 0.8, name: 'THE LYNX', scrap: 25, glideLine: 'This mountain is mine! Catch me if you can, hunter!' });
      campSayList(M, [['lynx', 'Pike. You brought me a hunter. How thoughtful.'], [PIKE, "It's over, Lynx. Your fuel's gone."], ['lynx', 'Then I will take it out of you.']]);
    }
    if (M.phase === 'lynx' && (M.lynx.dead || M.lynx.state.crashed) && M.lynx.ai.mode !== 'fall') {
      campTick(M, 2); M.phase = 'end';
      campSayList(M, [[ROSIE, "He's down! Sugar, he's down!"], [PIKE, 'The road over the mountain is open. Let\'s go home.']]);
      campWin(M);
    }
  },
  epilogue: { kicker: 'EPILOGUE', title: 'The Road Is Open', level: 'big', lines: [
    'The Lynx came down in the valley at sundown, and the fuel on the summit burned all night. You could see it from Saltwell.',
    'The Cat Slash clan scattered. Some went over the mountains. A few turned up at the co-op asking for work, and Rosie gave it to them.',
    'Pike paid off his debt the only way he knew how. He rides the haul trucks now, and he waves every time he passes the garage.',
    'And you? Rosie keeps your bay clear and the coffee hot. Somewhere out there, there is always another road.'] },
},
);

// ---- Hazards the thief drops ----------------------------------------------------------------------------
function dropOil(x, z) {
  const y = getTerrainHeight(x, z);
  const m = new THREE.Mesh(new THREE.CircleGeometry(6, 20), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.12, z); m.renderOrder = 2; CAMP.group.add(m);
  CAMP_HAZ.push({ x, z, r: 6, until: simTime + 25, mesh: m });
}
function dropSpikes(x, z) {
  const y = getTerrainHeight(x, z), g = new THREE.Group(); g.position.set(x, y, z); CAMP.group.add(g);
  for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.TetrahedronGeometry(0.35), campMat(0x9a9a9a, 0.4, 0.8)); c.position.set((Math.random() - 0.5) * 7, 0.2, (Math.random() - 0.5) * 7); c.rotation.set(Math.random() * 3, Math.random() * 3, 0); g.add(c); }
  (CAMP.spikes = CAMP.spikes || []).push({ x, z, hit: false, g });
}
// Mission 9: the charges go off and the bridge falls, with anything on it
function blowBridge(M) {
  const L = CAMP.level.pass; collapseBridge(true);
  spawnFlash(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ); spawnPuffs(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ, 120, 'blast'); spawnPuffs(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ, 60, 'flame');
  playWreckBoom(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ); setTimeout(() => playWreckBoom(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ), 300);
  for (const v of M.trucks) if (!v.dead && v.s > M.bridgeS[0] - 6 && v.s < M.bridgeS[1] + 6) { v.fallY = v.mesh.position.y; v.falling = true; destroyTarget(v.T); }
  campSay(M, PIKE, 'There she goes! Now finish whatever is still on this side.');
}
