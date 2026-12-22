
// ---- The levels' own buildings: built the first time a level is loaded, then kept -------------------
CAMP.levelDecks = {}; CAMP.levelHide = {}; CAMP.level = {};
function campOnLevel(level) {
  for (const id in CAMP.levelGroups) CAMP.levelGroups[id].visible = id === level.id;
  if (!CAMP.levelGroups[level.id] && LEVEL_BUILDERS[level.id]) {
    const g = new THREE.Group(); scene.add(g); CAMP.levelGroups[level.id] = g;
    CAMP.levelObs[level.id] = []; CAMP.levelDecks[level.id] = [];
    CAMP.level[level.id] = {};
    const K = propKit(g, CAMP.levelObs[level.id], (x, z) => level.height(x, z));
    K.decks = CAMP.levelDecks[level.id];
    LEVEL_BUILDERS[level.id](K, CAMP.level[level.id]);
  }
  rebuildCampObs();
}
// Weathered board-and-tin textures, drawn once
const CAMP_TEX = {};
function campTex(name) {
  if (CAMP_TEX[name]) return CAMP_TEX[name];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  if (name === 'boards' || name === 'boardsRed' || name === 'boardsBlue' || name === 'boardsGreen') {
    const base = { boards: [140, 110, 78], boardsRed: [150, 62, 46], boardsBlue: [70, 96, 120], boardsGreen: [86, 110, 80] }[name];
    for (let x = 0; x < 128; x += 16) { const k = 0.8 + Math.random() * 0.3; g.fillStyle = 'rgb(' + base.map(v => Math.round(v * k)).join(',') + ')'; g.fillRect(x, 0, 16, 128); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, 0, 1.5, 128); }
    for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(255,240,220,' + Math.random() * 0.08 + ')'; g.fillRect(Math.random() * 128, Math.random() * 128, 1, 4 + Math.random() * 10); }
  } else if (name === 'tin') {
    for (let x = 0; x < 128; x += 8) { g.fillStyle = x % 16 ? '#8f969c' : '#a7aeb3'; g.fillRect(x, 0, 8, 128); }
    for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(140,70,30,' + (0.15 + Math.random() * 0.25) + ')'; g.beginPath(); g.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 2 + Math.random() * 18, 0, 0, 7); g.fill(); }
  } else if (name === 'container') {
    g.fillStyle = '#8a3b22'; g.fillRect(0, 0, 128, 128); for (let x = 0; x < 128; x += 10) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 3, 128); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(60,30,10,' + Math.random() * 0.4 + ')'; g.fillRect(Math.random() * 128, Math.random() * 128, 6, 6); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; CAMP_TEX[name] = t; return t;
}
function texMat(name, rx = 1, ry = 1, rough = 0.9, metal = 0) { const t = campTex(name).clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: metal }); }
// Painted signs and the clan's claw mark
function drawSign(text, bg = '#e8dcc0', fg = '#3a2a1a', font = 'bold 56px Georgia, serif') {
  return (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 3);
    for (let i = 0; i < 300; i++) { g.fillStyle = 'rgba(0,0,0,' + Math.random() * 0.08 + ')'; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); } };
}
function drawClaw(bg = null, col = '#b3261e') {
  return (g, w, h) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.strokeStyle = col; g.lineCap = 'round';
    for (let i = 0; i < 3; i++) { g.lineWidth = w * 0.07; g.beginPath(); const x = w * (0.3 + i * 0.2); g.moveTo(x - w * 0.12, h * 0.12); g.quadraticCurveTo(x + w * 0.02, h * 0.5, x + w * 0.12, h * 0.9); g.stroke(); }
  };
}
// A western shop front: a box with a tall false front and a painted sign
function shopFront(K, x, z, w, d, h, tex, sign, facing) {
  const gy = K.h(x, z), m = texMat(tex, w / 8, h / 8);
  const b = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)); b.position.set(x, gy + h / 2, z);
  K.obs.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: gy - 1, y1: gy + h });
  const roof = K.add(new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.4, d + 1), campMat(0x4b4a48, 0.9))); roof.position.set(x, gy + h + 0.2, z);
  const fz = z + facing * (d / 2 + 0.15);
  const front = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, 0.3), m)); front.position.set(x, gy + h + 1.6, fz);
  if (sign) K.sign(w * 0.75, 2.2, drawSign(sign), x, fz + facing * 0.2, h + 1.6, facing < 0 ? Math.PI : 0, { cw: 512 });
  const porch = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, 3), campMat(0x6b4a2c))); porch.position.set(x, gy + h * 0.62, z + facing * (d / 2 + 1.5));
  for (const sx of [-1, 1]) K.box(0.3, h * 0.62, 0.3, 0x5a3d26, x + sx * (w / 2 - 0.4), z + facing * (d / 2 + 2.8), 0);
  const door = K.add(new THREE.Mesh(new THREE.BoxGeometry(2, 3.4, 0.1), campMat(0x2b1d12))); door.position.set(x, gy + 1.7, z + facing * (d / 2 + 0.06));
  for (const sx of [-1, 1]) { const win = K.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 0.1), campMat(0x1a2530, 0.2, 0.2)), false); win.position.set(x + sx * w * 0.28, gy + 2.6, z + facing * (d / 2 + 0.06)); }
  return b;
}
function waterTower(K, x, z, Tgt) {
  const g = new THREE.Group(), gy = K.h(x, z); g.position.set(x, gy, z); K.group.add(g);
  const wood = campMat(0x6b4a2c), add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = true; g.add(o); return o; };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { add(new THREE.BoxGeometry(0.6, 16, 0.6), wood, sx * 4, 8, sz * 4); K.obs.push({ r: 0.6, x: x + sx * 4, z: z + sz * 4, y0: gy - 1, y1: gy + 16 }); }
  for (const y of [5, 11]) { add(new THREE.BoxGeometry(8.6, 0.3, 0.3), wood, 0, y, 4); add(new THREE.BoxGeometry(8.6, 0.3, 0.3), wood, 0, y, -4); add(new THREE.BoxGeometry(0.3, 0.3, 8.6), wood, 4, y, 0); add(new THREE.BoxGeometry(0.3, 0.3, 8.6), wood, -4, y, 0); }
  add(new THREE.CylinderGeometry(5.5, 5.5, 7, 20), texMat('boards', 6, 1), 0, 19.5, 0);
  add(new THREE.ConeGeometry(6.2, 2.6, 20), campMat(0x3f3f3f), 0, 24.3, 0);
  for (const y of [17, 22]) add(new THREE.TorusGeometry(5.55, 0.12, 6, 24), campMat(0x2a2a2a, 0.5, 0.6), 0, y, 0).rotation.x = Math.PI / 2;
  return g;
}
function windmill(K, x, z) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); K.group.add(g);
  const steel = campMat(0x8a8f94, 0.5, 0.6);
  for (const a of [0, 1, 2, 3]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 18, 6), steel); const dx = (a % 2 ? 1 : -1) * 1.6, dz = (a < 2 ? 1 : -1) * 1.6; leg.position.set(dx * 0.5, 9, dz * 0.5); leg.rotation.set(-dz * 0.08, 0, dx * 0.08); g.add(leg); }
  K.obs.push({ r: 2, x, z, y0: gy - 1, y1: gy + 18 });
  const hub = new THREE.Group(); hub.position.set(0, 18.5, 0.8); g.add(hub);
  for (let i = 0; i < 14; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.4, 0.05), steel); b.position.set(Math.sin(i / 14 * 6.283) * 2.2, Math.cos(i / 14 * 6.283) * 2.2, 0); b.rotation.z = -i / 14 * 6.283; hub.add(b); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 3), campMat(0xd8d2c0)); tail.position.set(0, 18.5, -2.2); g.add(tail);
  CAMP.spinners = CAMP.spinners || []; CAMP.spinners.push(hub);
}
function fuelTank(K, x, z, rotY, color = 0xc9ccd1) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); g.rotation.y = rotY; K.group.add(g);
  const t = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 11, 20), campMat(color, 0.4, 0.5)); t.rotation.z = Math.PI / 2; t.position.y = 3.4; t.castShadow = true; g.add(t);
  for (const sx of [-4, 0, 4]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 4.4), campMat(0x444444)); s.position.set(sx, 0.7, 0); g.add(s); }
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 1, 20), campMat(0xb5271f, 0.6)); band.rotation.z = Math.PI / 2; band.position.y = 3.4; g.add(band);
  return g;
}

const LEVEL_BUILDERS = {
  // Wavy Hills: Saltwell (the co-op town), the dry creek and railway, the old gas station and the drive-in
  wavy(K, L) {
    const T = LEVEL_PADS.wavy[0], tx = T.x, tz = T.z;
    // main street runs along x; the shops face it from both sides
    const shops = [[-1, -90, 'GENERAL STORE', 'boards'], [-1, -55, 'SALOON', 'boardsRed'], [-1, -20, 'FEED & SEED', 'boards'], [-1, 25, 'POST OFFICE', 'boardsBlue'], [1, -95, 'HOTEL', 'boardsGreen'], [1, -60, 'DINER', 'boardsRed'], [1, 30, 'HARDWARE', 'boards']];
    for (const [side, dx, name, tex] of shops) shopFront(K, tx + dx, tz + side * 28, 15, 18, 6 + (Math.abs(dx) % 3), tex, name, -side);
    // Rosie's garage: a big tin shed at the end of the street
    const gx = tx + 50, gz = tz + 85;
    const shed = K.add(new THREE.Mesh(new THREE.BoxGeometry(30, 10, 22), texMat('tin', 4, 1.4, 0.6, 0.4))); shed.position.set(gx, K.h(gx, gz) + 5, gz);
    K.obs.push({ x0: gx - 15, x1: gx + 15, z0: gz - 11, z1: gz + 11, y0: K.h(gx, gz) - 1, y1: K.h(gx, gz) + 10 });
    const sroof = K.add(new THREE.Mesh(new THREE.CylinderGeometry(15.5, 15.5, 22.6, 20, 1, false, -Math.PI / 2, Math.PI), texMat('tin', 6, 2, 0.6, 0.4))); sroof.rotation.x = Math.PI / 2; sroof.rotation.z = Math.PI / 2; sroof.scale.set(1, 1, 0.3); sroof.position.set(gx, K.h(gx, gz) + 10, gz);
    K.sign(18, 3, drawSign("ROSIE'S GARAGE", '#f0e3c2', '#8a2b1a', 'bold 60px Georgia, serif'), gx, gz - 11.3, 7.5, Math.PI, { cw: 768 });
    K.lamp(gx - 6, gz - 12, 8.5, 0xffd08a, 1, 40, { noLight: true });
    L.garage = { x: gx, z: gz - 20 };
    // the water tower and the fuel depot (the town's lifeblood: the clan goes for these in Homestead)
    L.tower = { x: tx - 60, z: tz + 70 }; waterTower(K, L.tower.x, L.tower.z);
    L.depot = { x: tx + 70, z: tz - 40 };
    fuelTank(K, L.depot.x, L.depot.z - 6, 0); fuelTank(K, L.depot.x, L.depot.z + 6, 0);
    K.obs.push({ x0: L.depot.x - 6, x1: L.depot.x + 6, z0: L.depot.z - 9, z1: L.depot.z + 9, y0: K.h(L.depot.x, L.depot.z) - 1, y1: K.h(L.depot.x, L.depot.z) + 6 });
    { const px = tx + 30, pz = tz - 130, gy = K.h(px, pz);                       // pump island under a canopy at the town's gate
      for (const sx of [-6, 6]) for (const sz of [-4, 4]) K.box(0.5, 5.5, 0.5, 0xd8d2c0, px + sx, pz + sz, 0, { solid: true });
      const can = K.box(15, 0.8, 11, 0xd8d2c0, px, pz, 5.5); K.box(15.2, 0.5, 11.2, 0xb5271f, px, pz, 5.2);
      for (const sx of [-2.5, 2.5]) { K.box(1.1, 1.9, 0.8, 0xb5271f, px + sx, pz, 0.2, { solid: true }); K.box(0.9, 0.5, 0.82, 0xf0e3c2, px + sx, pz, 1.4); } }
    windmill(K, tx - 125, tz - 55);
    K.fence(tx - 130, tz - 120, tx - 80, tz - 120); K.fence(tx - 130, tz - 120, tx - 130, tz - 70); K.fence(tx - 130, tz - 70, tx - 105, tz - 70);
    K.sign(10, 2.6, drawSign('SALTWELL  pop. 212'), tx - 14, tz - 158, 3.2, 0, { cw: 512 }); K.box(0.4, 3, 0.4, 0x5a3d26, tx - 18, tz - 158, 0); K.box(0.4, 3, 0.4, 0x5a3d26, tx - 10, tz - 158, 0);
    for (const dx of [-110, -40, 10, 60]) { const lz = tz + (dx % 20 ? 10 : -10); K.lamp(tx + dx, lz, 5, 0xffc070, 1, 40, { noLight: true }); K.box(0.25, 5, 0.25, 0x333333, tx + dx, lz, 0, { solid: true }); }
    for (let i = 0; i < 6; i++) K.cyl(0.6, 0.6, 1.4, [0x2d6a4f, 0xb5271f, 0x8a8f94][i % 3], tx + 16 + (i % 3) * 1.4, tz + 50 + Math.floor(i / 3) * 1.4, 0, { solid: i === 0 });
    // the railway: rails and sleepers along the embankment, and a timber trestle where it crosses the creek
    buildRailway(K, L);
    // culvert pipes lying on the creek banks, and a few dead trees
    for (const [x, z, a] of [[-1700, 760, 0.6], [-950, 1700, 0.9], [200, 2580, 1.2]]) { const m = K.cyl(2.2, 2.2, 9, 0x8a8a86, x, z, 0, { open: true, rotZ: Math.PI / 2, rotY: a }); m.position.y += 1.2 - 4.5; K.obs.push({ r: 3, x, z, y0: K.h(x, z) - 1, y1: K.h(x, z) + 4 }); }
    // the old gas station on the flats
    { const G = LEVEL_PADS.wavy[1], x = G.x, z = G.z; L.gas = { x, z };
      for (const sx of [-9, 9]) for (const sz of [-6, 6]) K.box(0.7, 6, 0.7, 0xe8e1d0, x + sx, z + sz, 0, { solid: true });
      K.box(22, 1, 16, 0xe8e1d0, x, z, 6); K.box(22.2, 0.7, 16.2, 0x2f6f9e, x, z, 6.6);
      K.decks.push({ x0: x - 11, x1: x + 11, z0: z - 8, z1: z + 8, y: () => K.h(x, z) + 7.4 });           // you can land on the canopy roof
      for (const sx of [-4, 4]) { K.box(1.3, 2.1, 0.9, 0xe8e1d0, x + sx, z, 0, { solid: true }); K.box(1.1, 0.6, 0.92, 0xb5271f, x + sx, z, 1.4); }
      const bld = shopFront(K, x, z + 26, 18, 12, 5, 'boardsBlue', 'GAS  EATS', -1);
      K.sign(4, 7, (g, w, h) => { g.fillStyle = '#2f6f9e'; g.fillRect(0, 0, w, h); g.fillStyle = '#f0e3c2'; g.font = 'bold 60px Georgia'; g.textAlign = 'center'; g.fillText('GAS', w / 2, h * 0.35); g.fillStyle = '#ffd24a'; g.fillText('29\u00a2', w / 2, h * 0.7); }, x - 16, z - 10, 9, 0, { cw: 160, ch: 280 });
      K.box(0.5, 9, 0.5, 0x555555, x - 16, z - 10.3, 0, { solid: true });
      for (let i = 0; i < 4; i++) K.box(2.2, 0.9, 1.3, 0x1b1b1b, x + 14 + i * 0.3, z + 4 + i * 1.1, i * 0.85);     // a stack of old tyres
      K.box(5, 1.8, 3, 0x6e4a33, x - 18, z + 14, 0, { solid: true, rotY: 0 }); }                         // a rusted car body
    // the drive-in theater
    { const D = LEVEL_PADS.wavy[2], x = D.x, z = D.z; L.drivein = { x, z };
      const sx0 = x, sz0 = z + 115, gy = K.h(sx0, sz0);
      for (const px of [-24, -8, 8, 24]) K.box(1.2, 14, 1.2, 0x5a5a5a, sx0 + px, sz0 + 1.5, 0, { solid: true });
      const scr = K.box(64, 26, 1.2, 0xe9e4d8, sx0, sz0, 12, { rough: 1 }); L.screen = scr;
      K.box(66, 1, 2.5, 0x3a3a3a, sx0, sz0, 38);
      for (let row = 0; row < 6; row++) for (let i = -5; i <= 5; i++) { const px = x + i * 11, pz = z - 20 + row * 16; K.box(0.25, 1.4, 0.25, 0x3a3a3a, px, pz, 0, { solid: true }); K.box(0.6, 0.45, 0.3, 0x9a9a9a, px, pz, 1.4); }
      L.booth = { x, z: z - 75 };
      shopFront(K, x, z - 75, 20, 10, 5, 'boardsRed', 'SNACK BAR', 1);
      K.sign(16, 5, drawSign('STARLITE DRIVE-IN', '#2b1a40', '#ffcf5a', 'bold 64px Georgia'), x - 40, z - 140, 7, 0, { cw: 768 });
      K.box(0.5, 7, 0.5, 0x333333, x - 47, z - 140.3, 0, { solid: true }); K.box(0.5, 7, 0.5, 0x333333, x - 33, z - 140.3, 0, { solid: true });
      for (const [fx0, fz0, fx1, fz1] of [[x - 120, z - 125, x + 120, z - 125], [x - 120, z - 125, x - 120, z + 125], [x + 120, z - 125, x + 120, z + 125]]) K.fence(fx0, fz0, fx1, fz1, 0x5a4636); }
  },

  // Red Quarry: the crusher and workshop sheds on the pit floor, the conveyor up to the rim, floodlights and parked haul trucks
  quarry(K, L) {
    const fy = K.h(0, 0);
    L.floorY = fy;
    // the crusher: a tall steel box with a hopper on top
    K.box(14, 16, 12, 0x6a6e72, 60, 40, 0, { solid: true, metal: 0.5, rough: 0.6 });
    const hop = K.cone(9, 7, 0x7b7f84, 60, 40, 16, { seg: 4, rotY: Math.PI / 4 }); hop.rotation.x = Math.PI;
    K.box(3, 3, 18, 0x2b2b2b, 60, 58, 3);
    // the conveyor: a long inclined belt on stilts from the crusher up past the benches to the rim
    { const x0 = 60, z0 = 64, x1 = 60, z1 = 760, y0 = fy + 18, y1 = K.h(x1, z1) + 14, n = 14, L2 = Math.hypot(x1 - x0, z1 - z0);
      const belt = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, L2), campMat(0x34383c, 0.7, 0.4))); belt.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); belt.rotation.x = -Math.atan2(y1 - y0, L2);
      const rail = K.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.2, L2), campMat(0xd9a521, 0.5, 0.3))); rail.position.copy(belt.position); rail.position.y += 1.2; rail.rotation.x = belt.rotation.x;
      for (let i = 1; i < n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, gy = K.h(x, z), top = y0 + (y1 - y0) * t; if (top - gy < 2) continue; K.box(0.7, top - gy, 0.7, 0x5a5e62, x - 1.6, z, 0, { solid: true }); K.box(0.7, top - gy, 0.7, 0x5a5e62, x + 1.6, z, 0, { solid: true }); }
      L.gantry = { x: 60, z: 300, y: y0 + (y1 - y0) * ((300 - z0) / (z1 - z0)) + 1.6 }; }
    // the workshop yard on the pit floor: two steel sheds
    for (const [x, z] of [[-90, -30], [-90, 40]]) { const gy = K.h(x, z); const s = K.add(new THREE.Mesh(new THREE.BoxGeometry(26, 9, 20), texMat('tin', 4, 1, 0.6, 0.4))); s.position.set(x, gy + 4.5, z); K.obs.push({ x0: x - 13, x1: x + 13, z0: z - 10, z1: z + 10, y0: gy - 1, y1: gy + 9 }); K.box(27, 0.6, 21, 0x4b4f53, x, z, 9); }
    L.yard = { x: -90, z: 5 };
    // floodlight towers round the floor and the rim
    L.flood = [];
    for (const [x, z] of [[160, -120], [-170, 120], [0, 180], [-40, -170]]) { K.box(0.8, 22, 0.8, 0x555a5e, x, z, 0, { solid: true }); K.box(5, 2.4, 1, 0x2a2a2a, x, z, 22); const lp = K.lamp(x, z, 23.2, 0xfff3d0, 0, 1, { noLight: true, size: 0.9 }); L.flood.push(lp); }
    // parked haul trucks on the benches
    for (const [x, z, a] of [[-430, 230, 0.4], [380, -320, 2.1], [-260, -560, -0.6]]) { const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); g.rotation.y = a; K.group.add(g);
      const add = (w, h, d, c, px, py, pz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), campMat(c, 0.7, 0.2)); o.position.set(px, py, pz); o.castShadow = true; g.add(o); };
      add(7, 3, 9, 0xd9a521, 0, 4.5, -1); add(5, 3, 3.5, 0xd9a521, 0, 4, 5.5); for (const sx of [-3.4, 3.4]) for (const sz of [-3, 4.5]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.4, 14), campMat(0x151515)); w.rotation.z = Math.PI / 2; w.position.set(sx, 1.6, sz); g.add(w); }
      K.obs.push({ r: 6, x, z, y0: gy - 1, y1: gy + 7 }); }
    // rock piles on the floor, warning signs at the rim
    for (const [x, z, r] of [[130, -40, 9], [-20, 120, 7], [20, -110, 8]]) K.cone(r, r * 0.8, 0x8a5a3a, x, z, 0, { seg: 7, solid: true, rough: 1 });
    K.sign(8, 3, drawSign('DANGER  BLASTING', '#ffd24a', '#1a1a1a', 'bold 44px Arial'), -40, -960, 2.5, 0, { cw: 512 }); K.box(0.3, 3, 0.3, 0x333333, -43, -960.3, 0); K.box(0.3, 3, 0.3, 0x333333, -37, -960.3, 0);
  },

  // Snowline Pass: marker poles, a toll hut, an avalanche gallery over the road, and the timber bridge across the gorge
  pass(K, L) {
    const ry = z => passRoadY(z);
    for (let z = PASS.z0 + 40; z < PASS.z1; z += 45) { if (Math.abs(z - PASS.gorgeZ) < PASS.bridgeHalf + 10) continue; for (const sd of [-1, 1]) { const x = passRoadX(z) + sd * (PASS.roadHalf + 2.5); K.box(0.22, 3.2, 0.22, 0xff6b1a, x, z, 0, { solid: true }); K.box(0.24, 0.5, 0.24, 0x111111, x, z, 2.4); } }
    // the toll hut and its barrier
    { const z = -1650, x = passRoadX(z) + PASS.roadHalf + 6; shopFront(K, x, z, 6, 5, 3.4, 'boardsRed', 'TOLL', -1); K.box(0.4, 1.2, 0.4, 0x333333, x - 5, z - 4, 0); const arm = K.box(12, 0.3, 0.3, 0xffffff, x - 11, z - 4, 1.2); L.tollArm = arm; }
    // the avalanche gallery: a concrete roof on columns, open on the valley side
    { const za = -720, zb = -520;
      for (let z = za; z <= zb; z += 20) { const x = passRoadX(z); K.box(1.4, 7.5, 1.4, 0x9a9a96, x + PASS.roadHalf + 2, z, 0, { solid: true }); K.box(1.4, 7.5, 1.4, 0x9a9a96, x - PASS.roadHalf - 2, z, 0, { solid: true }); }
      for (let z = za; z < zb; z += 10) { const x = passRoadX(z + 5); const r = K.add(new THREE.Mesh(new THREE.BoxGeometry(PASS.roadHalf * 2 + 7, 1.2, 10.4), campMat(0x8c8c88, 0.95))); r.position.set(x, ry(z + 5) + 8.1, z + 5); const s = K.add(new THREE.Mesh(new THREE.BoxGeometry(PASS.roadHalf * 2 + 7, 0.6, 10.4), campMat(0xf4f7fb, 0.9))); s.position.set(x, ry(z + 5) + 9, z + 5); }
      L.gallery = { za, zb }; }
    // the bridge over the gorge: a timber deck on trestle piers
    buildPassBridge(K, L);
    // a snowed-in cabin and a fuel dump on the far side, where the convoy is headed
    shopFront(K, passRoadX(2200) - 34, 2200, 12, 9, 4, 'boards', 'PASS LODGE', 1);
    for (let i = 0; i < 5; i++) K.cyl(0.7, 0.7, 1.6, 0x2d6a4f, passRoadX(2300) + 18 + i * 1.6, 2300, 0, { solid: i === 0 });
  },
};
// ---- The railway on Wavy Hills -------------------------------------------------------------------
function buildRailway(K, L) {
  const pts = [];
  for (let i = 0; i < RAIL.length - 1; i++) { const [ax, az] = RAIL[i], [bx, bz] = RAIL[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 3); for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, Math.atan2(bx - ax, bz - az)]); }
  // where the line crosses the creek, the embankment is cut and a trestle carries it
  let cross = null;
  for (const p of pts) { const c = creekDist(p[0], p[1]); if (!cross || c < cross.c) cross = { c, x: p[0], z: p[1], a: p[2] }; }
  const deckY = wavyHillsHeight(cross.x, cross.z) + 5.4;
  const tieGeo = new THREE.BoxGeometry(2.8, 0.25, 0.5), ties = new THREE.InstancedMesh(tieGeo, campMat(0x4a3526), pts.length);
  const railGeo = new THREE.BoxGeometry(0.14, 0.2, 3.1), rails = new THREE.InstancedMesh(railGeo, campMat(0x6f6a66, 0.4, 0.7), pts.length * 2);
  const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  pts.forEach((p, i) => {
    const onTrestle = Math.hypot(p[0] - cross.x, p[1] - cross.z) < 46;
    const y = onTrestle ? deckY : K.h(p[0], p[1]) + 0.1;
    q.setFromAxisAngle(WORLD_UP, p[2]);
    ties.setMatrixAt(i, M4.compose(v.set(p[0], y, p[1]), q, one));
    for (const sd of [-1, 1]) rails.setMatrixAt(i * 2 + (sd > 0), M4.compose(v.set(p[0] + Math.cos(p[2]) * 0.72 * sd, y + 0.2, p[1] - Math.sin(p[2]) * 0.72 * sd), q, one));
  });
  ties.castShadow = false; rails.castShadow = false; ties.receiveShadow = true; K.group.add(ties); K.group.add(rails);
  // the trestle: timber bents every 8 units under a deck you can ride across (or under)
  const ux = Math.sin(cross.a), uz = Math.cos(cross.a);
  for (let d = -44; d <= 44; d += 8) {
    const x = cross.x + ux * d, z = cross.z + uz * d, gy = wavyHillsCampaign(x, z), hgt = deckY - gy;
    if (hgt < 1) continue;
    for (const sd of [-1, 1]) { const px = x + Math.cos(cross.a) * 1.3 * sd, pz = z - Math.sin(cross.a) * 1.3 * sd; K.cyl(0.25, 0.3, hgt, 0x5a3d26, px, pz, 0, { abs: true }).position.y = gy + hgt / 2; K.obs.push({ r: 0.4, x: px, z: pz, y0: gy - 1, y1: deckY - 0.5 }); }
    const cap = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.4, 0.5), campMat(0x5a3d26))); cap.position.set(x, deckY - 0.3, z); cap.rotation.y = cross.a;
  }
  const deck = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 92), campMat(0x6b4a2c))); deck.position.set(cross.x, deckY - 0.1, cross.z); deck.rotation.y = cross.a;
  const half = 46, wid = 1.9;
  K.decks.push({ x0: cross.x - 50, x1: cross.x + 50, z0: cross.z - 50, z1: cross.z + 50, y: (x, z) => {
    const dx = x - cross.x, dz = z - cross.z, al = dx * ux + dz * uz, lat = dx * uz - dz * ux;
    return Math.abs(al) < half && Math.abs(lat) < wid ? deckY + 0.1 : -1e9; } });
  L.trestle = { x: cross.x, z: cross.z, y: deckY };
}
// ---- The bridge on Snowline Pass ---------------------------------------------------------------------
function buildPassBridge(K, L) {
  const zc = PASS.gorgeZ, half = PASS.bridgeHalf, x = passRoadX(zc), w = PASS.roadHalf + 1;
  const g = new THREE.Group(); K.group.add(g);
  const deckMat = campMat(0x6b4a2c), timber = campMat(0x4a3526);
  for (let z = zc - half; z < zc + half; z += 6) { const p = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.5, 5.6), deckMat); p.position.set(x, passRoadY(z + 3) - 0.25, z + 3); p.receiveShadow = true; p.castShadow = true; g.add(p); }
  for (const sd of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.2, half * 2), timber); r.position.set(x + sd * w, passRoadY(zc) + 0.6, zc); r.rotation.x = -Math.atan(0.045); g.add(r); }
  for (let z = zc - half + 15; z < zc + half - 5; z += 30) { const top = passRoadY(z) - 0.5, bot = passHeight(x, z); const pier = new THREE.Mesh(new THREE.BoxGeometry(w * 1.6, top - bot, 2), timber); pier.position.set(x, (top + bot) / 2, z); pier.castShadow = true; g.add(pier); }
  const deck = { x0: x - w, x1: x + w, z0: zc - half, z1: zc + half, y: (px, pz) => passRoadY(pz) + 0.05 };
  K.decks.push(deck);
  L.bridge = { g, deck, x, zc, half };
  // two crates of charges strapped under the middle (Mission 9 can blow them)
  L.chargeAt = { x: x + w + 0.6, y: passRoadY(zc) - 1.4, z: zc };
}
// Drops the bridge into the gorge (and puts it back for the next visit)
function collapseBridge(on) {
  const L = CAMP.level.pass; if (!L || !L.bridge) return;
  L.bridge.deck.off = !!on;
  L.bridge.g.children.forEach((c, i) => { if (on) { c.userData.y0 = c.userData.y0 === undefined ? c.position.y : c.userData.y0; c.position.y -= 60 + (i % 5) * 25; c.rotation.z = (i % 3 - 1) * 0.6; } else if (c.userData.y0 !== undefined) { c.position.y = c.userData.y0; c.rotation.z = 0; } });
}
