/* ============================================================================
   TREES: the needles of the Giant Tree and of the forest along the road
   ----------------------------------------------------------------------------
   Every tree is covered in fir boughs: slightly bent cards that show one of the four boughs in textures/boughs.webp, painted out of photos
   of real fir twigs (tools/trees/boughs.py). They lie over each other like shingles, each with its own size, tilt and color, so no
   pattern repeats. Behind them stands a dark, plain core, so you never look through a tree.
     1. The bough: its shape, its picture and its material
     2. The Giant Tree: five skirts of boughs, the hollow round the ramp, and leafy tunnels where the exit roads come out
     3. The forest trees: one crown, drawn once for every tree
   Until the picture has loaded, or where it can't be (opened straight from disk), the trees are plain green cones.
   ============================================================================ */
(function () {
  const TWO = Math.PI * 2, FEW = GFX_PHONE ? 1.45 : 1;                          // the Phone preset spaces the boughs wider
  let seed = 11; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const between = (a, b) => a + (b - a) * rnd();

  // ---- 1. The bough --------------------------------------------------------------------------------
  // One bough, 1 long: it grows along +z from its root at 0, +y is its upper side. It hangs a little toward the tip and at both sides.
  const SEG = GFX_PHONE ? 2 : 4;
  function boughShape() {
    const pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= SEG; i++) for (let j = 0; j < 3; j++) {
      const z = i / SEG, x = (j - 1) / 2; pos.push(x, 0.16 * z - 0.26 * z * z - 0.13 * Math.abs(j - 1), z);
      const n = new THREE.Vector3((j - 1) * 0.55, 0.8, 0.15 + 0.35 * z).normalize(); nor.push(n.x, n.y, n.z); uv.push(j / 2, z);
      if (i < SEG && j < 2) { const k = i * 3 + j; idx.push(k, k + 3, k + 1, k + 1, k + 3, k + 4); }
    }
    return { pos, nor, uv, idx };
  }
  const SHAPE = boughShape();

  // The exit roads run through the needles: everything inside these tunnels is left out. x, y: which way the road goes, z: its height, w: where it ends
  const exits = GT.exits.map(e => new THREE.Vector4(Math.cos(e.phi), Math.sin(e.phi), GT.y0 + e.yb, e.rEnd));
  const TUNNEL = { half: 30, top: 66, open: 0.06 };                            // half its width and its height at the trunk, and how much both grow per unit outward
  const TUNNEL_GLSL = `
    uniform vec4 uExits[${exits.length}];
    bool inTunnel(vec3 p) {
      vec2 d = p.xz - vec2(${GT.cx.toFixed(1)}, ${GT.cz.toFixed(1)});
      for (int i = 0; i < ${exits.length}; i++) {
        vec4 e = uExits[i]; float along = dot(d, e.xy), side = dot(d, vec2(-e.y, e.x)), up = p.y - e.z, more = ${TUNNEL.open} * (along - ${GT.R.toFixed(1)});
        if (along < ${GT.R.toFixed(1)}) continue;
        float a = side / (${TUNNEL.half.toFixed(1)} + more), b = up > 0.0 ? up / (${TUNNEL.top.toFixed(1)} + more) : up / 14.0;
        if (up > 0.0 ? a * a + b * b < 1.0 : abs(a) < 1.0 && b > -1.0) return true;
      }
      return false;
    }`;
  const picture = { value: null }, uExits = { value: exits };
  const SMOOTH = !GFX_PHONE && renderer.capabilities.isWebGL2;                  // soft edges need the antialiased picture
  // tunnels: leave the exit roads' tunnels free
  function boughMaterial(tunnels) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide }); mat.alphaToCoverage = SMOOTH;
    mat.onBeforeCompile = sh => {
      sh.uniforms.uBoughs = picture; sh.uniforms.uExits = uExits;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aBough; attribute vec2 aAt; varying vec2 vAt; varying vec4 vBough; varying vec3 vPlace; varying vec2 vCell;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 bp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          bp = instanceMatrix * bp;
        #endif
        vPlace = (modelMatrix * bp).xyz; vAt = aAt; vBough = aBough; vCell = (aAt + aBough.xy) * 0.5;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uBoughs; varying vec2 vAt; varying vec4 vBough; varying vec3 vPlace; varying vec2 vCell;
        ${tunnels ? TUNNEL_GLSL : ''}`)
        .replace('#include <map_fragment>', `
        ${tunnels ? 'if (inTunnel(vPlace)) discard;' : ''}
        vec4 leaf = texture2D(uBoughs, vCell); vec2 px = fwidth(vCell) * 2048.0; float small = max(0.0, log2(max(px.x, px.y)));
        float cover = leaf.a * (1.0 + 0.22 * small);                              // (far away the gaps between the needles would eat the bough up)
        vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); cover *= smoothstep(0.08, 0.32, abs(dot(flatN, normalize(vViewPosition))));      // (a card seen from its edge would only show streaks)
        cover *= smoothstep(0.0, 0.14, vAt.y - 0.3 * abs(vAt.x - 0.5) + 0.02);          // (the root end is pointed, not cut off straight)
        cover = clamp((cover - 0.5) / max(fwidth(cover), 0.02) + 0.5, 0.0, 1.0);
        if (cover < ${SMOOTH ? '0.05' : '0.5'}) discard;
        diffuseColor.a = cover;
        // darker near the root, where the next row lies over it; the underside is in the shade. vBough.z: how light it is, vBough.w: 0 fresh green .. 1 dead and brown
        float shade = vBough.z * mix(0.50, 1.12, smoothstep(0.05, 0.75, vAt.y)) * (gl_FrontFacing ? 1.0 : 0.62);
        vec3 green = leaf.rgb * vec3(0.80, 1.16, 0.96), dead = vec3(dot(leaf.rgb, vec3(0.36))) * vec3(1.55, 1.12, 0.72);
        diffuseColor.rgb = mix(green, dead, vBough.w) * shade * 1.24;`)
        .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0; vec3 normal = normalize(vNormal); vec3 geometryNormal = normal;');       // (one side of a bough is lit like the other: light comes through the needles)
    };
    mat.customProgramCacheKey = () => 'bough' + (tunnels ? 1 : 0) + (SMOOTH ? 1 : 0);
    return mat;
  }
  // The dark inside of a tree. It is also the whole tree while there is no picture, so its color changes when the boughs are there.
  // Then it wears the same boughs, big and in deep shade, for the places where you see past the outer ones.
  const cores = [], uCore = { value: 0 };
  function coreMaterial(tunnels, size) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x35663a, roughness: 1, side: THREE.DoubleSide }); cores.push(mat);
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uExits, uBoughs: picture, uCore });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 bp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          bp = instanceMatrix * bp;
        #endif
        vPlace = (modelMatrix * bp).xyz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; uniform sampler2D uBoughs; uniform float uCore;' + (tunnels ? TUNNEL_GLSL : '')).replace('#include <map_fragment>', `
        ${tunnels ? 'if (inTunnel(vPlace)) discard;' : ''}
        if (uCore > 0.5) {
          vec3 px = dFdx(vPlace) / ${size.toFixed(1)}, py = dFdy(vPlace) / ${size.toFixed(1)}, at = vPlace / ${size.toFixed(1)}, a = abs(cross(px, py)); vec2 q, dx, dy;
          if (a.y > a.x && a.y > a.z) { q = at.xz; dx = px.xz; dy = py.xz; } else if (a.x > a.z) { q = -at.zy; dx = -px.zy; dy = -py.zy; } else { q = -at.xy; dx = -px.xy; dy = -py.xy; }
          vec4 l1 = textureGrad(uBoughs, q, dx, dy), l2 = textureGrad(uBoughs, q.yx * 0.77 + 0.31, dx.yx * 0.77, dy.yx * 0.77);
          diffuseColor.rgb = mix(mix(vec3(0.03, 0.05, 0.028), l2.rgb * vec3(0.24, 0.35, 0.27), l2.a), l1.rgb * vec3(0.36, 0.53, 0.43), l1.a);
        }`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (uCore > 0.5) normal = geometryNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');      // (lit from above everywhere, like the boughs in front of it: no black undersides)
    };
    mat.customProgramCacheKey = () => 'treecore' + (tunnels ? 1 : 0) + size;
    return mat;
  }

  // A list of boughs: where each root is, which way it points (`out` flat, `down` in radians below level), its length, and how it looks
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  class Boughs {
    constructor() { this.m = []; this.look = []; }
    add(x, y, z, ox, oz, down, len, light, o = {}) {
      Z.set(ox * Math.cos(down), -Math.sin(down), oz * Math.cos(down)); X.crossVectors(UP, Z).normalize(); Y.crossVectors(Z, X);
      const r = (o.roll || 0) + between(-0.22, 0.22), w = len * between(0.88, 1.08) * (o.wide || 1) * (rnd() < 0.5 ? -1 : 1), c = Math.cos(r), s = Math.sin(r);
      const x2 = X.clone().multiplyScalar(c).addScaledVector(Y, s), y2 = Y.clone().multiplyScalar(c).addScaledVector(X, -s);
      this.m.push(new THREE.Matrix4().makeBasis(x2.multiplyScalar(w), y2.multiplyScalar(len), Z.clone().multiplyScalar(len)).setPosition(x, y, z));
      this.look.push(rnd() < 0.5 ? 0 : 1, rnd() < 0.5 ? 0 : 1, light * between(0.84, 1.14), rnd() < (o.fresh ? 0 : 0.015) ? between(0.4, 0.8) : between(0, 0.13));
    }
    // drawn instanced: every bough on its own
    mesh(mat) {
      const g = new THREE.BufferGeometry(), n = this.m.length; g.setIndex(SHAPE.idx);
      g.setAttribute('position', new THREE.Float32BufferAttribute(SHAPE.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(SHAPE.nor, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(SHAPE.uv, 2));
      g.setAttribute('aBough', new THREE.InstancedBufferAttribute(new Float32Array(this.look), 4));
      const mesh = new THREE.InstancedMesh(g, mat, n), box = new THREE.Box3(), p = new THREE.Vector3(); let long = 0;
      this.m.forEach((m, i) => { mesh.setMatrixAt(i, m); box.expandByPoint(p.setFromMatrixPosition(m)); long = Math.max(long, p.setFromMatrixColumn(m, 2).length()); });
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += long;        // (so the whole lot is skipped when it is out of sight)
      return mesh;
    }
    // one solid shape out of all of them (a crown that is itself drawn many times)
    geometry() {
      const pos = [], nor = [], at = [], look = [], idx = [], p = new THREE.Vector3(), nm = new THREE.Matrix3(), V = SHAPE.pos.length / 3;
      this.m.forEach((m, b) => {
        nm.getNormalMatrix(m); const flip = m.determinant() < 0;
        for (let v = 0; v < V; v++) {
          p.fromArray(SHAPE.pos, v * 3).applyMatrix4(m); pos.push(p.x, p.y, p.z); p.fromArray(SHAPE.nor, v * 3).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z);
          at.push(SHAPE.uv[v * 2], SHAPE.uv[v * 2 + 1]); look.push(...this.look.slice(b * 4, b * 4 + 4));
        }
        for (let k = 0; k < SHAPE.idx.length; k += 3) { const [a, c, d] = SHAPE.idx.slice(k, k + 3); idx.push(b * V + a, b * V + (flip ? d : c), b * V + (flip ? c : d)); }
      });
      const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2)); g.setAttribute('aBough', new THREE.Float32BufferAttribute(look, 4)); return g;
    }
  }
  const leafy = [];                                                              // everything that waits for the picture
  const show = m => { m.visible = false; leafy.push(m); return m; };

  // ---- 2. The Giant Tree ---------------------------------------------------------------------------
  (function giantTree() {
    const { cx, cz, y0, sc, R, Wr } = GT, group = new THREE.Group(); roadGroup.add(group);
    const mat = boughMaterial(true), lining = boughMaterial(false), core = coreMaterial(true, 620), TOP = 12.5 * sc, TIP = { b: 9.9 * sc, H: 2.6 * sc, Rb: sc, Rin: 0 };
    const put = (g, m) => { const o = new THREE.Mesh(g, m); o.position.set(cx, y0, cz); o.receiveShadow = false; group.add(o); return o; };
    // how far the needles reach at an azimuth and height: no skirt is a clean circle
    const uneven = (phi, y) => 1 + 0.055 * Math.sin(phi * 3 + y * 0.0021) + 0.045 * Math.sin(phi * 7 - y * 0.0037 + 1.3) + 0.03 * Math.sin(phi * 13 + y * 0.009);
    const out = new THREE.Vector2();
    const skirts = [...GT.tiers, TIP];
    skirts.forEach((t, i) => {
      const list = new Boughs(), next = skirts[i + 1], rin = i < GT.tiers.length ? t.Rin + i * 2 : 0;
      const slope = Math.atan2(t.H, t.Rb - t.Rin), yEnd = next ? Math.min(t.b + t.H, next.b + 300) : t.b + t.H * 0.97, rAt = y => t.Rb + (t.Rin - t.Rb) * (y - t.b) / t.H;
      // the skirt: rows of boughs from the bottom edge up, each lying over the one below
      for (let y = t.b, row = 0; y < yEnd; row++) {
        const r = rAt(y), L = clamp(r * 0.27, 150, 520), n = Math.max(5, Math.round(TWO * r / (L * 0.50 * FEW))), edge = row === 0 ? 0.62 : row === 1 ? 0.30 : 0;   // the bottom rows stand out more: a ragged hem
        for (let k = 0; k < n; k++) {
          const phi = TWO * (k + 0.5 * (row % 2) + between(-0.3, 0.3)) / n, len = L * between(0.78, 1.16) * (rnd() < 0.08 ? 1.25 : 1), down = Math.max(0.16, slope - 0.36 - edge + between(-0.13, 0.13));
          const yy = y + between(-0.1, 0.1) * L, rr = rAt(yy) * uneven(phi, yy) - len * Math.cos(down) * 0.52; out.set(Math.cos(phi), Math.sin(phi));
          list.add(cx + out.x * rr, y0 + yy + len * Math.sin(down) * 0.52, cz + out.y * rr, out.x, out.y, down, len, 1.02 + 0.10 * Math.sin(phi * 5 + y * 0.004) + (row ? 0 : -0.06));
        }
        y += L * 0.36 * Math.sin(slope) * FEW;
      }
      // its underside: boughs lying nearly flat, in deep shade
      const inner = i === 0 ? rin + 40 : i < GT.tiers.length ? skirts[i - 1].Rb + (skirts[i - 1].Rin - skirts[i - 1].Rb) * (t.b - skirts[i - 1].b) / skirts[i - 1].H - 120 : t.Rb;
      for (let r = inner; r < t.Rb - 180; r += 200 * FEW) {
        const n = Math.round(TWO * r / (270 * FEW)); for (let k = 0; k < n; k++) { const phi = TWO * (k + between(-0.35, 0.35)) / n; out.set(Math.cos(phi), Math.sin(phi)); list.add(cx + out.x * r, y0 + t.b - between(0, 45), cz + out.y * r, out.x, out.y, between(-0.02, 0.24), between(330, 470), 0.44); }
      }
      if (!next) for (let k = 0; k < 9; k++) { const phi = TWO * k / 9; list.add(cx, y0 + TOP - 300 + k * 14, cz, Math.cos(phi), Math.sin(phi), -1.35 - 0.02 * k, 380 - 8 * k, 1.0, { wide: 0.6 }); }
      group.add(show(list.mesh(mat)));
      // the dark core behind it, a little smaller
      const s = 0.88, ri = rin + 34, yb = t.b + 70, prof = rin ? [[ri, yb], [t.Rb * s, yb], [ri, yb + (t.H - 70) * s], [ri, yb]] : [[0, t.b], [t.Rb * 0.88, t.b], [0, t.b + t.H * 0.95]];
      put(new THREE.LatheGeometry(prof.map(q => new THREE.Vector2(...q)), 72), core);
    });
    // big limbs under the lowest skirt, from the hollow to the hem
    const limb = new THREE.CylinderGeometry(7, 24, 1, 9, 1, true); limb.translate(0, 0.5, 0); const t0 = GT.tiers[0], LIMBS = 17;
    const limbs = new THREE.InstancedMesh(limb, gritty(new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 }), { photo: SURF.bark, size: 60, bump: 1.6, world: true }), LIMBS), q = new THREE.Quaternion(), dir = new THREE.Vector3();
    for (let k = 0; k < LIMBS; k++) { const phi = TWO * (k + between(-0.25, 0.25)) / LIMBS, len = between(0.72, 0.9) * (t0.Rb - t0.Rin); dir.set(Math.cos(phi), between(-0.10, -0.02), Math.sin(phi)).normalize(); limbs.setMatrixAt(k, new THREE.Matrix4().compose(new THREE.Vector3(cx + Math.cos(phi) * (t0.Rin + 26), y0 + t0.b + 14, cz + Math.sin(phi) * (t0.Rin + 26)), q.setFromUnitVectors(UP, dir), new THREE.Vector3(1, len, 1))); }
    limbs.frustumCulled = false; group.add(limbs);

    // what you ride past: boughs hanging down the wall of the hollow round the ramp, and round the tunnels. Only there while you are near.
    const wall = new Boughs(), yTop = GT.exits[GT.exits.length - 1].yb + 330;
    for (let y = t0.b + 70, row = 0; y < yTop; y += 46 * FEW, row++) {
      const r = R + Wr + 40, n = Math.round(TWO * r / (68 * FEW));
      for (let k = 0; k < n; k++) { const phi = TWO * (k + 0.5 * (row % 2) + between(-0.3, 0.3)) / n, len = between(95, 150); out.set(Math.cos(phi), Math.sin(phi)); wall.add(cx + out.x * r, y0 + y + between(-14, 14), cz + out.y * r, -out.x, -out.y, between(1.36, 1.5), len, 0.92 + 0.16 * Math.sin(phi * 4 + y * 0.01), { fresh: true }); }
    }
    const near = new THREE.Group(); { const m = wall.mesh(mat); m.renderOrder = -1; near.add(m); }
    GT.exits.forEach(e => {
      const list = new Boughs(), ca = Math.cos(e.phi), sa = Math.sin(e.phi);
      for (let al = R + Wr + 45, row = 0; al < e.rEnd - 130; al += 58 * FEW, row++) {
        const more = TUNNEL.open * (al - R), half = TUNNEL.half + more, top = TUNNEL.top + more, n = Math.round((Math.PI * (half + top) / 2 + 40) / (38 * FEW));
        for (let k = 0; k <= n; k++) {                                            // round the arch, from the left of the road over the top to the right
          const a = -0.5 + (Math.PI + 1.0) * (k + between(-0.3, 0.3)) / n, side = Math.cos(a) * (half + 12), up = Math.sin(a) * (top + 12), len = between(90, 135);
          const px = GT.cx + ca * al - sa * side, pz = GT.cz + sa * al + ca * side, lean = Math.cos(a) * 0.09;                           // along the road, leaning in a little
          list.add(px, y0 + e.yb + up, pz, ca + sa * lean, sa - ca * lean, up > top * 0.6 ? between(0.10, 0.28) : between(-0.05, 0.35), len, 0.80, { roll: Math.PI / 2 - a, fresh: true });
        }
      }
      // a dark tube right behind them, so nothing shows between them
      const ARCH = 14, STEPS = 6, pos = [], idx = [];
      for (let i = 0; i <= STEPS; i++) for (let k = 0; k <= ARCH; k++) {
        const al = R + Wr + 36 + (e.rEnd - 190 - R - Wr) * i / STEPS, more = TUNNEL.open * (al - R), a = -0.75 + (Math.PI + 1.5) * k / ARCH, side = Math.cos(a) * (TUNNEL.half + more + 32);
        pos.push(cx + ca * al - sa * side, y0 + e.yb + Math.sin(a) * (TUNNEL.top + more + 32), cz + sa * al + ca * side);
        if (i < STEPS && k < ARCH) { const v = i * (ARCH + 1) + k; idx.push(v, v + ARCH + 1, v + 1, v + 1, v + ARCH + 1, v + ARCH + 2); }
      }
      const tube = new THREE.BufferGeometry(); tube.setIndex(idx); tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tube.computeVertexNormals(); near.add(new THREE.Mesh(tube, coreMaterial(false, 210)));
      const m = list.mesh(lining); m.renderOrder = -2; near.add(m);              // (drawn first: from inside a tunnel it hides nearly everything else)
    });
    const lod = new THREE.LOD(); lod.position.set(cx, y0 + GT.exits[1].yb, cz); near.position.set(-cx, -y0 - GT.exits[1].yb, -cz); lod.addLevel(near, 0); lod.addLevel(new THREE.Object3D(), 3600); group.add(show(lod));
  })();

  // ---- 3. The forest trees -------------------------------------------------------------------------
  // In units of a tree's own scale: the needles start 3 up and end 12.5 up. Three kinds of crown, turned every which way.
  (function forest() {
    if (!FOREST.length) return;
    const mat = boughMaterial(false), core = coreMaterial(false, 560), KINDS = 3, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s3 = new THREE.Vector3();
    const coreG = new THREE.LatheGeometry([[0, 3.9], [2.0, 4.0], [1.15, 7.7], [1.4, 8.2], [0, 11.8]].map(a => new THREE.Vector2(...a)), 10);
    const cone = new THREE.InstancedMesh(coreG, core, FOREST.length); cone.castShadow = true; cone.frustumCulled = false; roadGroup.add(cone);
    const kinds = Array.from({ length: KINDS }, () => {
      const list = new Boughs(), reach = y => y < 7.4 ? 3.05 - 0.36 * (y - 3) : 2.35 * (12.4 - y) / 5.0;               // two skirts, like the old cones
      for (let y = 3.0, row = 0; y < 11.9; row++) {
        const r = Math.max(0.12, reach(y)), L = clamp(r * 0.85, 0.9, 2.3), n = Math.max(4, Math.round(TWO * r / (L * 0.62 * FEW))), lean = y < 3.4 || (y > 7.4 && y < 7.9) ? 0.45 : 0.8;
        for (let k = 0; k < n; k++) { const phi = TWO * (k + 0.5 * (row % 2) + between(-0.28, 0.28)) / n, len = L * between(0.82, 1.18), down = lean + between(-0.14, 0.14), rr = Math.max(0, r * between(0.92, 1.08) - len * Math.cos(down) * 0.62); list.add(Math.cos(phi) * rr, y + len * Math.sin(down) * 0.55, Math.sin(phi) * rr, Math.cos(phi), Math.sin(phi), down, len, 1.0); }
        y += L * 0.40 * FEW;
      }
      for (const r of [0.55, 1.35]) { const n = Math.round(r * 8.5 / FEW) + 3; for (let k = 0; k < n; k++) { const phi = TWO * (k + between(-0.3, 0.3)) / n; list.add(Math.cos(phi) * r, between(3.0, 3.3), Math.sin(phi) * r, Math.cos(phi), Math.sin(phi), between(0, 0.2), between(1.3, 1.8), 0.5); } }      // the underside
      for (let k = 0; k < 4; k++) list.add(0, 11.3, 0, Math.cos(k * 1.57), Math.sin(k * 1.57), -1.42, 1.5, 1.0, { wide: 0.55 });
      return list.geometry();
    });
    const meshes = kinds.map(g => { const m = new THREE.InstancedMesh(g, mat, FOREST.length); m.count = 0; m.frustumCulled = false; roadGroup.add(show(m)); return m; });
    FOREST.forEach((t, i) => {
      m4.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(UP, rnd() * TWO), s3.set(t.sc, t.sc * between(0.96, 1.05), t.sc)); cone.setMatrixAt(i, m4); const m = meshes[i % KINDS]; m.setMatrixAt(m.count++, m4);
    });
  })();

  const img = new THREE.TextureLoader().load('textures/boughs.webp?v=' + GAME_VERSION, t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; picture.value = t; uCore.value = 1; leafy.forEach(m => { m.visible = true; }); TREES.ready = true;
  });
  img.anisotropy = Math.min(GFX_PHONE ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
  const TREES = window.TREES = { ready: false, leafy, cores, uCore };
})();
