// MOTO HUNTER - story campaign, part 1 of 6: the prop kit (loaded after the main game file)
/* ============================================================================
   Everything built for the campaign (sheds, trucks, bridges, fences, towers...) is made from simple parts merged into one mesh per
   cluster, so a whole town is a handful of draw calls. Surfaces are drawn by a shader, with photos on top once they have
   loaded (they can't be when the game is opened straight from disk): every vertex carries a "material number" and its place on the surface in world units.

     const k = new CAMP.Kit();                     collects parts
     k.box(x, y, z, w, h, d, colour, MAT.plank)    centre x/z, bottom y
     k.at(x, y, z, yaw, () => { ... })             parts drawn inside are moved and turned together
     k.solid(...) / k.deck(...)                    what bikes bump into / what they can ride on
     k.build(group)                                makes the mesh and registers the solids
   ========================================================================== */
(() => {
  const MAT = { plain: 0, plank: 1, tin: 2, concrete: 3, cloth: 4, paint: 5, stone: 6, rock: 7, bark: 8, mesh: 9, lamp: 10, rubber: 11, snow: 12, brick: 13, shingle: 14, tar: 15, glass: 16, leaf: 17 };
  const NIGHT = { value: 0 }, CLOCK = { value: 0 };


  // The photographed look of a surface (see "Surface photos" in the main file): which photo, how big, and what the years on the road did to it.
  // Rust runs, paint flakes off, boards bleach and mud sticks. Nobody here owns a scrub brush. The drawn look below it is used until the photos are there.
  const PHOTO = `
            int L = 12; float S = 3.0, bump = 1.0; vec2 q = uv; vec3 wn = normalize(cross(dFdx(vLoc), dFdy(vLoc))); float flatUp = abs(wn.y);
            vec2 wt = abs(vec2(wn.z, wn.x)), wd = wt.x > 2.4 * wt.y ? vec2(1.0, 0.0) : wt.y > 2.4 * wt.x ? vec2(0.0, 1.0) : wn.x * wn.z > 0.0 ? vec2(0.707, -0.707) : vec2(0.707);
            vec2 wq = flatUp > 0.6 ? vLoc.xz + 5.0 : vec2(dot(vLoc.xz, wd), vLoc.y); vec2 wdx = dFdx(wq), wdy = dFdy(wq);                 // the same spot in the world, so stains run across parts
            float n1 = fb(wq * vec2(0.55, flatUp > 0.6 ? 0.55 : 0.16) + 3.0), n2 = fb(wq * 0.9 + 17.0);                              // streaks down a wall, blotches
            if (id == 1.0) { L = 0; S = 4.42; float b = floor(uv.y / 0.34); q = vec2(uv.x + ph(vec2(b, 3.0)) * 37.0, uv.y + floor(ph(vec2(b, 9.0)) * 13.0) * 0.34); }
            else if (id == 2.0) { L = 1; S = 3.4; bump = 1.3; } else if (id == 3.0) { L = 4; S = 5.0; } else if (id == 4.0) { L = 16; S = 0.95; bump = 0.8; }
            else if (id == 5.0) { L = 3; S = 2.3; bump = 0.7; } else if (id == 6.0) { L = 5; S = 3.4; bump = 1.4; } else if (id == 7.0) { L = 6; S = 5.0; bump = 1.6; }
            else if (id == 8.0) { L = 7; S = 2.2; bump = 1.5; } else if (id == 13.0) { L = 8; S = 4.0; } else if (id == 14.0) { L = 9; S = 8.0; bump = 1.4; } else if (id == 15.0) { L = 10; S = 6.5; q = uv.yx; }
            else if (id == 0.0) { L = 11; S = 0.7; bump = 0.3; } else { S = 1.3; }
            vec2 du = dFdx(uv), dv = dFdy(uv); if (id == 5.0) { q = wq; du = wdx; dv = wdy; }                     // (sheet metal has round ends and corners: no stretching there)
            vec2 dx = du / S, dy = dv / S; if (id == 15.0) { dx = dx.yx; dy = dy.yx; } q /= S; vec3 T = surfWear(L, q, dx, dy);
            // (two layers of asphalt, so the same crack never comes back every few yards)
            if (id == 15.0) T = mix(T, surfWear(L, q * vec2(1.0, -1.0) + vec2(0.37, 0.21), dx, dy), smoothstep(0.42, 0.58, fb(uv * vec2(0.11, 0.3) + 5.0))); float lum = dot(T, vec3(0.333)); vec3 paint = c;
            float dirt = smoothstep(0.52, 0.80, n2 * 0.65 + n1 * 0.35) * (id == 15.0 || id == 7.0 || id == 8.0 ? 0.25 : 0.55); vec3 mud = vec3(0.0), rust = vec3(0.0);
            if (dirt > 0.0 || id == 11.0) mud = surfPhoto(12, wq / 3.1, wdx / 3.1, wdy / 3.1) * vec3(1.35, 1.2, 1.0); if (id == 2.0 || id == 5.0) rust = surfPhoto(2, wq / 2.6, wdx / 2.6, wdy / 2.6) * vec3(1.15, 1.05, 1.0);
            gRough = 0.92;
            if (id == 1.0) {                                                                    // boards: any paint on them is flaking off
              float tone = ph(vec2(floor(uv.y / 0.34), 5.0)), sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)), lit = max(c.r, max(c.g, c.b)); float painted = smoothstep(0.42, 0.62, lit);
              vec3 bare = SURF_MEAN[0] * T * 1.55 * (0.75 + 0.5 * tone); c *= mix(vec3(1.0), T, mix(0.95, 0.6, painted)) * (0.82 + 0.34 * tone);
              float flake = painted * smoothstep(0.50, 0.62, n1 * 0.55 + n2 * 0.25 + (1.0 - min(lum, 1.4)) * 0.35 + tone * 0.14); c = mix(c, bare, flake * 0.9);
            } else if (id == 2.0) {                                                             // tin sheets: rust from the nails and the edges down
              float ru = smoothstep(0.47, 0.66, n1 * 0.7 + n2 * 0.3 + (1.0 - lum) * 0.16); c = mix(c * T, rust * (0.55 + 0.5 * lum), ru * 0.92); gRough = mix(0.66, 0.95, ru); gMetal = 0.2 * (1.0 - ru);
            } else if (id == 5.0) {                                                             // painted metal: the photo's rust comes through where it is worst
              vec3 P = T * SURF_MEAN[3]; float bad = 1.0 - smoothstep(0.18, 0.52, P.b), ru = bad * smoothstep(0.40, 0.60, n1 * 0.45 + n2 * 0.55); c = c * mix(1.0, clamp(P.b * 1.6, 0.45, 1.15), 0.55);
              c = mix(c, P * vec3(0.72, 0.62, 0.7), ru); c = mix(c, rust * 0.8, 0.5 * smoothstep(0.56, 0.74, n1)); gRough = mix(0.45, 0.95, max(ru, 0.4 * n2)); gMetal = 0.15 * (1.0 - ru);
            } else if (id == 15.0) { c *= mix(vec3(1.0), T, 1.0) * (0.86 + 0.3 * n2); } else if (id == 0.0) { c *= mix(vec3(1.0), T, 0.5); } else if (id == 11.0) { c = mix(c * (0.7 + 0.4 * lum), mud * 0.7, 0.45 * smoothstep(0.42, 0.7, n2)); }
            else c *= mix(vec3(1.0), T, 0.92);
            c = mix(c, mud * (0.45 + 0.75 * dot(paint, vec3(0.333))), dirt); c *= 0.94;
            if (px < 0.25) { gSlope = surfSlope(L, q, dx, dy) * bump * (1.0 - smoothstep(0.1, 0.25, px)) * (1.0 - 0.6 * dirt); gDx = dx; gDy = dy; }`;

  // ---- The one material all the props share --------------------------------------------------------
  function makePropMaterial(opts = {}) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide }, opts));
    m.onBeforeCompile = sh => {
      if (SURF_OK) Object.assign(sh.uniforms, surf); sh.uniforms.uNight = NIGHT; sh.uniforms.uClock = CLOCK;
      // vLoc is the place on the thing itself, not in the world, so the dirt on a truck drives along with it
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPat; varying vec4 vPat; varying vec3 vLoc;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = aPat; vLoc = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vPat; varying vec3 vLoc; uniform float uNight; uniform float uClock;
        float ph(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float pn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(ph(i), ph(i + vec2(1.0, 0.0)), f.x), mix(ph(i + vec2(0.0, 1.0)), ph(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fb(vec2 p) { return pn(p) * 0.55 + pn(p * 2.3 + 7.1) * 0.3 + pn(p * 5.1 - 3.7) * 0.15; }
        float seam(float x, float w, float px) { float d = abs(fract(x) - 0.5); return 1.0 - smoothstep(0.5 - w - px, 0.5 - w + px * 0.2, d); }
        float gRough = 0.88; float gMetal = 0.0; vec3 gGlow = vec3(0.0); vec2 gSlope = vec2(0.0), gDx = vec2(0.0), gDy = vec2(0.0);
        ${SURF_OK ? SURF_GLSL : 'const float uSurfOn = 0.0;'}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float id = floor(vPat.x + 0.5); vec2 uv = vPat.yz; float glow = vPat.w;
          vec2 fw = fwidth(uv); float px = max(fw.x, fw.y); float near = 1.0 - smoothstep(0.12, 0.7, px);
          vec3 c = diffuseColor.rgb; float big = fb(uv * 0.35 + vLoc.xz * 0.02);
          c *= 0.86 + 0.28 * big;                                                              // broad staining on everything
          if (uSurfOn > 0.5 && id != 9.0 && id != 10.0 && id != 16.0 && id != 17.0 && id != 12.0) {
${SURF_OK ? PHOTO : ''}
          } else if (id == 1.0) {                                                                    // planks: boards with grain, gaps and the odd knot
            float b = uv.y / 0.34, bi = floor(b); float tone = ph(vec2(bi, 3.0)); c *= 0.8 + 0.34 * tone;
            float grain = pn(vec2(uv.x * 0.9 + tone * 9.0, uv.y * 16.0)); c *= 1.0 - 0.22 * grain * near;
            c *= 1.0 - 0.7 * (1.0 - seam(b, 0.045, px / 0.34)) * mix(0.45, 1.0, near);
            c = mix(c, vec3(dot(c, vec3(0.34))) * vec3(1.08, 1.03, 0.96), 0.35 * fb(uv * vec2(0.3, 1.4)));           // sun-bleached grey
          } else if (id == 2.0) {                                                             // corrugated tin with rust running down
            float r = sin(uv.x * 9.0); c *= 1.0 + 0.2 * r * near; float ru = smoothstep(0.5, 0.78, fb(vec2(uv.x * 0.8, uv.y * 0.22) + 3.0)); ru = max(ru, 0.75 * smoothstep(0.62, 0.8, fb(uv * 0.9)));
            c = mix(c, vec3(0.36, 0.17, 0.08) * (0.75 + 0.5 * pn(uv * 5.0)), ru * 0.85); gRough = mix(0.45, 0.95, ru); gMetal = 0.35 * (1.0 - ru);
          } else if (id == 3.0) {                                                             // concrete: blotches, cracks, pour lines
            c *= 0.92 + 0.16 * pn(uv * 6.0) * near; float cr = abs(fb(uv * 0.55 + 11.0) - 0.5); c *= 1.0 - 0.45 * (1.0 - smoothstep(0.004, 0.014 + px * 0.2, cr)) * near; c *= 1.0 - 0.18 * (1.0 - seam(uv.y / 2.4, 0.01, px / 2.4));
          } else if (id == 4.0) {                                                             // canvas cloth
            c *= 0.9 + 0.12 * sin(uv.x * 60.0) * sin(uv.y * 60.0) * (1.0 - smoothstep(0.004, 0.03, px)); c *= 0.82 + 0.3 * fb(uv * 1.3); gRough = 0.97;
          } else if (id == 5.0) {                                                             // painted metal: chips showing rust, sun fade
            float ch = smoothstep(0.7, 0.74, fb(uv * 2.2 + 5.0)); float sm = smoothstep(0.56, 0.8, fb(uv * vec2(1.4, 0.5) - 4.0)); c = mix(c, c * 1.12 + 0.05, big); c = mix(c, vec3(0.3, 0.15, 0.08), max(ch * near, sm * 0.4)); gRough = mix(0.42, 0.9, max(ch, sm)); gMetal = 0.15;
          } else if (id == 6.0) {                                                             // laid stone
            vec2 s = vec2(uv.x / 1.1 + 0.5 * floor(mod(uv.y / 0.6, 2.0)), uv.y / 0.6), si = floor(s); c *= 0.75 + 0.4 * ph(si); c *= 1.0 - 0.5 * (1.0 - min(seam(s.x, 0.03, px), seam(s.y, 0.05, px * 1.6))); c *= 0.88 + 0.2 * pn(uv * 4.0);
          } else if (id == 7.0) { float f = fb(uv * 0.8 + vLoc.y * 0.4); c *= 0.62 + 0.65 * f; c *= 0.9 + 0.2 * pn(uv * 7.0) * near;
          } else if (id == 8.0) { float f = pn(vec2(uv.x * 7.0, uv.y * 0.7)); c *= 0.55 + 0.7 * f; 
          } else if (id == 9.0) {                                                             // chain-link: see-through
            vec2 q = vec2(uv.x + uv.y, uv.x - uv.y) * 3.2; vec2 a = abs(fract(q) - 0.5); float w = 0.46 - clamp(px * 1.6, 0.0, 0.2); if (max(a.x, a.y) < w && near > 0.2) discard; if (near <= 0.2 && ph(floor(gl_FragCoord.xy)) > 0.2) discard; c = mix(vec3(0.62), c, near); gRough = 0.5; gMetal = 0.5;
          } else if (id == 10.0) { gGlow = c * (glow > 0.0 ? glow : 1.0) * mix(0.35, 1.6, uNight); c *= 0.7;
          } else if (id == 11.0) { c *= 0.8 + 0.3 * pn(uv * 12.0) * near; gRough = 0.95;
          } else if (id == 12.0) { c *= 0.93 + 0.1 * pn(uv * 2.0); c = mix(c, vec3(0.72, 0.8, 0.92), 0.25 * big); gRough = 0.8;
          } else if (id == 13.0) { vec2 s = vec2(uv.x / 0.5 + 0.5 * floor(mod(uv.y / 0.2, 2.0)), uv.y / 0.2), si = floor(s); c *= 0.75 + 0.4 * ph(si); c = mix(c, vec3(0.55, 0.52, 0.47), 0.55 * near * (1.0 - min(seam(s.x, 0.04, px * 2.0), seam(s.y, 0.09, px * 5.0))));
          } else if (id == 14.0) { vec2 s = vec2(uv.x / 0.6 + 0.5 * floor(mod(uv.y / 0.45, 2.0)), uv.y / 0.45); float up = fract(s.y); c *= 0.72 + 0.4 * ph(floor(s)); c *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.25, up)) * near;
          } else if (id == 15.0) { c *= 0.86 + 0.25 * pn(uv * 9.0) * near; float cr = abs(pn(uv * 0.42 + 2.0) - 0.5); float pt = smoothstep(0.52, 0.6, fb(uv * 0.09 + 31.0)); c = mix(c, c * 0.45, pt * near * (1.0 - smoothstep(0.003, 0.012 + px * 0.2, cr))); c *= 1.0 - 0.16 * smoothstep(0.6, 0.62, pn(floor(uv * vec2(0.13, 0.5)) * 7.7)) * near; gRough = 0.94;
          } else if (id == 16.0) { gRough = 0.12; gMetal = 0.2; gGlow = vec3(1.0, 0.72, 0.34) * glow * uNight; c *= 0.8 + 0.3 * pn(uv * 0.6);
          } else if (id == 17.0) {                                                            // leaves and needles: ragged edges, light and dark clumps
            float f = pn(uv * 2.6), g = pn(uv * 7.0 + 3.0); if (f * 0.6 + g * 0.4 < 0.36 * near + 0.05) discard; c *= 0.62 + 0.95 * f * mix(0.75, 1.15, g); c = mix(c, c * vec3(1.35, 1.25, 0.7), 0.5 * smoothstep(0.6, 0.8, g)); gRough = 0.95; gGlow = c * 0.10 * (1.0 - uNight);
          } else c *= 0.95 + 0.1 * pn(uv * 4.0) * near;
          if (id != 10.0 && id != 16.0 && glow > 0.0) gGlow = c * glow;
          diffuseColor.rgb = c;
        }`)
        .replace('#include <normal_fragment_maps>', SURF_OK ? '#include <normal_fragment_maps>\nif (gDx != vec2(0.0) || gDy != vec2(0.0)) normal = surfTilt(-vViewPosition, normal, gSlope, gDx, gDy, faceDirection);' : '#include <normal_fragment_maps>')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;');
      sh.fragmentShader = '#extension GL_OES_standard_derivatives : enable\n' + sh.fragmentShader;
      if (renderer.capabilities.isWebGL2) sh.fragmentShader = sh.fragmentShader.replace('#extension GL_OES_standard_derivatives : enable\n', '');
    };
    m.customProgramCacheKey = () => 'camp-prop';
    return m;
  }
  const propMat = makePropMaterial();

  // ---- The builder ----------------------------------------------------------------------------------
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
  const UP = new THREE.Vector3(0, 1, 0);
  let seedN = 1;
  class Kit {
    constructor(o = {}) { this.P = []; this.N = []; this.C = []; this.A = []; this.stack = [new THREE.Matrix4()]; this.solids = []; this.glow = 0; this.halos = []; this.pools = []; this.fires = []; this.plumes = []; this.o = o; this.tint = 1; this.r = CAMP.rng(o.seed || seedN++ * 97); }
    get M() { return this.stack[this.stack.length - 1]; }
    at(x, y, z, yaw, fn, pitch = 0, roll = 0) { _e.set(pitch, yaw || 0, roll, 'YXZ'); _q.setFromEuler(_e); const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.clone(), _s); this.stack.push(this.M.clone().multiply(m)); fn(this); this.stack.pop(); return this; }
    pt(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.M); }
    get yaw() { const e = this.M.elements; return Math.atan2(e[8], e[10]); }
    // a triangle list from points in the current frame, with one surface frame (u along `ua`, v along `va`) for the pattern
    tri(a, b, c, col, mat, ua = [1, 0, 0], va = [0, 0, 1], shade) {
      const pa = this.pt(a[0], a[1], a[2]), pb = this.pt(b[0], b[1], b[2]), pc = this.pt(c[0], c[1], c[2]);
      const n = new THREE.Vector3().crossVectors(pb.clone().sub(pa), pc.clone().sub(pa)).normalize();
      _c.setHex(col); const j = this.tint;
      [[pa, a], [pb, b], [pc, c]].forEach(([p, l], i) => {
        const sh = (shade ? shade[i] : 1) * j; this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.C.push(_c.r * sh, _c.g * sh, _c.b * sh);
        this.A.push(mat || 0, l[0] * ua[0] + l[1] * ua[1] + l[2] * ua[2], l[0] * va[0] + l[1] * va[1] + l[2] * va[2], this.glow);
      });
    }
    quad(a, b, c, d, col, mat = 0, shade) {
      const u = _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize().toArray(), w = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]).normalize().toArray();
      this.tri(a, b, c, col, mat, u, w, shade && [shade[0], shade[1], shade[2]]); this.tri(a, c, d, col, mat, u, w, shade && [shade[0], shade[2], shade[3]]);
      return this;
    }
    // box: centre x/z, bottom y. o.ry/rx/rz turn it about its own middle; o.ao darkens the bottom edge (ground contact); o.swap turns the pattern a quarter
    box(x, y, z, w, h, d, col, mat = 0, o = {}) {
      const X = w / 2, Y = h / 2, Z = d / 2, ao = o.ao === undefined ? 0.72 : o.ao, body = () => {
        const f = (a, b, c, e, up) => { const s = up ? [ao, ao, 1, 1] : null; o.swap ? this.quadUV(a, b, c, e, col, mat, s, true) : this.quadUV(a, b, c, e, col, mat, s, false); };
        f([-X, -Y, Z], [X, -Y, Z], [X, Y, Z], [-X, Y, Z], 1); f([X, -Y, -Z], [-X, -Y, -Z], [-X, Y, -Z], [X, Y, -Z], 1);
        f([X, -Y, Z], [X, -Y, -Z], [X, Y, -Z], [X, Y, Z], 1); f([-X, -Y, -Z], [-X, -Y, Z], [-X, Y, Z], [-X, Y, -Z], 1);
        f([-X, Y, Z], [X, Y, Z], [X, Y, -Z], [-X, Y, -Z], 0); if (!o.noBottom) f([-X, -Y, -Z], [X, -Y, -Z], [X, -Y, Z], [-X, -Y, Z], 0);
      };
      this.at(x, y + Y, z, o.ry || 0, body, o.rx || 0, o.rz || 0);
      if (o.solid) this.solid(x, y, z, w, h, d, o.ry || 0, o);
      return this;
    }
    quadUV(a, b, c, d, col, mat, shade, swap) {
      const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize().toArray(), w = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]).normalize().toArray();
      const U = swap ? w : u, V = swap ? u : w;
      this.tri(a, b, c, col, mat, U, V, shade && [shade[0], shade[1], shade[2]]); this.tri(a, c, d, col, mat, U, V, shade && [shade[0], shade[2], shade[3]]);
    }
    // cylinder / cone / barrel standing on y (o.axis 'x' or 'z' lays it down through its centre)
    cyl(x, y, z, r0, r1, h, seg, col, mat = 0, o = {}) {
      const go = () => {
        const ring = (r, yy) => { const a = []; for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2 + (o.phase || 0); a.push([Math.cos(t) * r, yy, Math.sin(t) * r]); } return a; };
        const prof = o.profile || [[r0, 0], [r1, h]], ao = o.ao === undefined ? 0.75 : o.ao, along = [0]; for (let k = 1; k < prof.length; k++) along.push(along[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));      // (the way along the outline, so the pattern isn't stretched over rounded ends)
        for (let k = 0; k < prof.length - 1; k++) {
          const A = ring(prof[k][0], prof[k][1]), B = ring(prof[k + 1][0], prof[k + 1][1]), s0 = ao + (1 - ao) * Math.min(1, prof[k][1] / h * 1.6), s1 = ao + (1 - ao) * Math.min(1, prof[k + 1][1] / h * 1.6);
          for (let i = 0; i < seg; i++) {
            const a = A[i], b = A[i + 1], c = B[i + 1], d = B[i], R = Math.max(r0, r1, 0.05), u0 = i / seg * 6.283 * R, u1 = (i + 1) / seg * 6.283 * R;
            this.smoothTri(a, b, c, col, mat, [u0, u1, u1], [along[k], along[k], along[k + 1]], [s0, s0, s1], prof[k], prof[k + 1]);
            this.smoothTri(a, c, d, col, mat, [u0, u1, u0], [along[k], along[k + 1], along[k + 1]], [s0, s1, s1], prof[k], prof[k + 1]);
          }
        }
        const cap = (r, yy, up) => { if (r < 0.01 || o.open) return; const a = ring(r, yy); for (let i = 0; i < seg; i++) { const p = [0, yy, 0]; up ? this.tri(p, a[i + 1], a[i], o.capCol || col, o.capMat === undefined ? mat : o.capMat, [1, 0, 0], [0, 0, 1]) : this.tri(p, a[i], a[i + 1], o.capCol || col, mat, [1, 0, 0], [0, 0, 1]); } };
        cap(prof[prof.length - 1][0], prof[prof.length - 1][1], true); cap(prof[0][0], prof[0][1], false);
      };
      if (o.axis === 'x') this.at(x, y, z, o.ry || 0, () => this.at(-h / 2, 0, 0, 0, go, 0, -Math.PI / 2)); else if (o.axis === 'z') this.at(x, y, z, o.ry || 0, () => this.at(0, 0, -h / 2, 0, go, Math.PI / 2, 0));
      else this.at(x, y, z, o.ry || 0, go, o.rx || 0, o.rz || 0);
      if (o.solid) this.solid(x, y, z, 0, h, 0, 0, Object.assign({ r: Math.max(r0, r1) }, o));
      return this;
    }
    smoothTri(a, b, c, col, mat, us, vs, sh, p0, p1) {
      const slope = Math.atan2(p0[0] - p1[0], p1[1] - p0[1]); _c.setHex(col);
      for (const i of [0, 2, 1]) { const l = [a, b, c][i], p = this.pt(l[0], l[1], l[2]), rr = Math.hypot(l[0], l[2]) || 1, n = new THREE.Vector3(l[0] / rr * Math.cos(slope), Math.sin(slope), l[2] / rr * Math.cos(slope)); if (rr < 0.02 && slope) n.set(0, 1, 0); n.transformDirection(this.M);
        this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.C.push(_c.r * sh[i] * this.tint, _c.g * sh[i] * this.tint, _c.b * sh[i] * this.tint); this.A.push(mat || 0, us[i], vs[i], this.glow); }          // (this order faces outward)
    }
    // a bar of w x h between two points
    beam(a, b, w, h, col, mat = MAT.plank) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length(); if (len < 1e-4) return this; d.divideScalar(len);
      const side = Math.abs(d.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(UP, d).normalize(), up = new THREE.Vector3().crossVectors(d, side).normalize();
      const p = (P, i, j) => [P.x + side.x * w / 2 * i + up.x * h / 2 * j, P.y + side.y * w / 2 * i + up.y * h / 2 * j, P.z + side.z * w / 2 * i + up.z * h / 2 * j];
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) { const u = c[i], v = c[(i + 1) % 4]; this.quad(p(A, ...u), p(B, ...u), p(B, ...v), p(A, ...v), col, mat); }
      this.quad(p(A, -1, -1), p(A, -1, 1), p(A, 1, 1), p(A, 1, -1), col, mat); this.quad(p(B, -1, -1), p(B, 1, -1), p(B, 1, 1), p(B, -1, 1), col, mat);
      return this;
    }
    rod(a, b, r, col, mat = MAT.plain, seg = 6) {
      const A = new THREE.Vector3(...a), d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); if (len < 1e-4) return this;
      _q.setFromUnitVectors(UP, d.divideScalar(len)); this.stack.push(this.M.clone().multiply(new THREE.Matrix4().compose(A, _q.clone(), _s))); this.cyl(0, 0, 0, r, r, len, seg, col, mat, { ao: 1 }); this.stack.pop(); return this;
    }
    // a hanging line (wire, rope, string of flags) sagging between two points
    cable(a, b, sag, r, col, n = 8, each) { let p = a; for (let i = 1; i <= n; i++) { const t = i / n, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; this.rod(p, q, r, col, 0, 4); if (each) each(q, i, p); p = q; } return this; }
    tire(x, y, z, r, axis = 'y', col = 0x17171a) {
      const go = () => { const R = r * 0.72, t = r * 0.28, n = 14, m = 7; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const p = (I, J) => { const a = I / n * 6.2832, b = J / m * 6.2832; return [Math.cos(a) * (R + Math.cos(b) * t), Math.sin(b) * t, Math.sin(a) * (R + Math.cos(b) * t)]; }; this.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), col, MAT.rubber); } };
      if (axis === 'x') this.at(x, y, z, 0, go, 0, Math.PI / 2); else if (axis === 'z') this.at(x, y, z, 0, go, Math.PI / 2, 0); else this.at(x, y, z, 0, go); return this;
    }
    rock(x, y, z, r, col = 0x7a7066, o = {}) {
      const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, seed = this.r() * 100, sq = o.squash || 0.7;
      const f = i => { const a = [p.getX(i), p.getY(i), p.getZ(i)], n = 0.78 + 0.4 * CAMP.noise2(a[0] * 1.7 + seed, a[1] * 1.7 + a[2] * 1.3 + seed); return [a[0] * r * n * (o.sx || 1), a[1] * r * n * sq, a[2] * r * n * (o.sz || 1)]; };
      this.at(x, y, z, o.ry === undefined ? this.r() * 6 : o.ry, () => { for (let i = 0; i < p.count; i += 3) { const a = f(i), b = f(i + 1), c = f(i + 2); const s = k => 0.7 + 0.35 * Math.min(1, Math.max(0, k[1] / r + 0.5)); this.tri(a, b, c, col, o.mat || MAT.rock, [1, 0, 0.4], [0, 1, 0.5], [s(a), s(b), s(c)]); } });
      if (o.solid) this.solid(x, y - r * 0.3, z, 0, r * sq * 1.15 + r * 0.3, 0, 0, { r: r * 0.86 });
      g.dispose(); return this;
    }
    // cloth stretched over four corners with a sag in the middle
    cloth(a, b, c, d, sag, col, n = 5, mat = MAT.cloth) {
      const L = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t), P = (i, j) => { const u = i / n, v = j / n, r = L(L(a, b, u), L(d, c, u), v); r[1] -= sag * 16 * u * (1 - u) * v * (1 - v) + 0.05 * Math.sin(u * 17 + v * 5); return r; };
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) this.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), col, mat); return this;
    }
    // pitched roof on a w x d footprint: ridge runs along z
    gable(x, y, z, w, d, rise, over, col, mat = MAT.tin, o = {}) {
      const X = w / 2 + over, Z = d / 2 + over, t = o.t || 0.16;
      this.at(x, y, z, o.ry || 0, () => {
        for (const s of [-1, 1]) { const dy = -rise * over / (w / 2); this.quadUV([s * X, dy, -Z], [s * X, dy, Z], [0, rise, Z], [0, rise, -Z], col, mat, null, false); this.quadUV([s * X, dy - t, -Z], [s * X, dy - t, Z], [0, rise - t, Z], [0, rise - t, -Z], o.under || 0x4a3f33, MAT.plank, null, false); this.quad([s * X, dy - t, -Z], [s * X, dy - t, Z], [s * X, dy, Z], [s * X, dy, -Z], o.trim || col, 0); for (const e of [-1, 1]) this.quad([s * X, dy - t, e * Z], [0, rise - t, e * Z], [0, rise, e * Z], [s * X, dy, e * Z], o.trim || col, 0); }
        if (!o.open) for (const e of [-1, 1]) this.tri([-w / 2, 0, e * d / 2], [w / 2, 0, e * d / 2], [0, rise * 0.98, e * d / 2], o.wall || col, o.wallMat === undefined ? MAT.plank : o.wallMat, [0, 1, 0], [1, 0, 0]);
      });
      return this;
    }
    // ---- lights, fire and smoke that belong to this cluster
    lamp(x, y, z, r, col, o = {}) { const p = this.pt(x, y, z); this.halos.push({ p, r, c: new THREE.Color(col), day: o.day || 0, flick: o.flick || 0 }); if (o.pool) this.pools.push({ p, r: o.pool, c: new THREE.Color(col), k: o.k || 0.5 }); return this; }
    fire(x, y, z, size, o = {}) { this.fires.push({ p: this.pt(x, y, z), size, k: o.k || 1 }); this.lamp(x, y + size * 0.6, z, size * 3.4, 0xff8a30, { day: 0.12, flick: 1, pool: o.pool === undefined ? size * 7 : o.pool, k: 0.6 }); return this; }
    plume(x, y, z, h, w, col = 0x2b2724, k = 0.8) { this.plumes.push({ p: this.pt(x, y, z), h, w, c: new THREE.Color(col), k }); return this; }
    // ---- solids: boxes (any yaw) or posts (o.r). Bikes are pushed out, bullets stop. A deck can be ridden on (y at each end)
    solid(x, y, z, w, h, d, ry = 0, o = {}) { const p = this.pt(x, y, z); const s = { x: p.x, z: p.z, y0: p.y, y1: p.y + h, hx: w / 2, hz: d / 2, ry: this.yaw + ry, r: o.r || 0, thin: !!o.thin, noShot: !!o.noShot, noAi: !!o.noAi, top: o.top === undefined ? true : o.top, tag: o.tag || null }; this.solids.push(s); return s; }
    deck(x, y, z, w, d, ry = 0, o = {}) { const p = this.pt(x, y, z); const s = { deck: true, x: p.x, z: p.z, hx: w / 2, hz: d / 2, ry: this.yaw + ry, ya: p.y + (o.ya || 0), yb: p.y + (o.yb || 0), t: o.t || 0.6, tag: o.tag || null, under: !!o.under, lip: o.lip || 0 }; this.solids.push(s); return s; }
    // ---- finish
    geometry() {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aPat', new THREE.Float32BufferAttribute(this.A, 4)); g.computeBoundingSphere(); return g;
    }
    mesh(o = {}) { const m = new THREE.Mesh(this.geometry(), propMat); m.castShadow = o.cast !== false; m.receiveShadow = true; m.customDepthMaterial = undefined; return m; }
    build(world, o = {}) {
      const out = { solids: this.solids, mesh: null, kit: this };
      if (this.P.length) { out.mesh = this.mesh(o); world.group.add(out.mesh); }
      for (const s of this.solids) world.addSolid(s);
      world.addLights(this);
      this.P = this.N = this.C = this.A = null;
      return out;
    }
  }

  // ---- Little helpers everything uses ---------------------------------------------------------------
  CAMP.rng = seed => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  CAMP.noise2 = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
  CAMP.canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };

  // ---- A "world": one set of props that can be shown, hidden and thrown away together (a town, a mission's set dressing) ----------
  const CELL = 48;
  const grid = new Map(), solidsAll = new Set();
  const cellsOf = s => { const R = s.r ? s.r : Math.hypot(s.hx, s.hz), out = []; for (let i = Math.floor((s.x - R - 1) / CELL); i <= Math.floor((s.x + R + 1) / CELL); i++) for (let j = Math.floor((s.z - R - 1) / CELL); j <= Math.floor((s.z + R + 1) / CELL); j++) out.push(i + ',' + j); return out; };
  function gridAdd(s) { s.c = Math.cos(s.ry || 0); s.s = Math.sin(s.ry || 0); s.keys = cellsOf(s); solidsAll.add(s); for (const k of s.keys) { let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); } rebuildObs(); }
  function gridRemove(s) { if (!solidsAll.delete(s)) return; for (const k of s.keys) { const a = grid.get(k), i = a ? a.indexOf(s) : -1; if (i >= 0) a.splice(i, 1); } rebuildObs(); }
  let obsDirty = false; function rebuildObs() { obsDirty = true; }
  // what the riders steer round: walls become rows of circles so any angle works
  CAMP.syncObstacles = () => {
    if (!obsDirty) return; obsDirty = false; const o = [];
    for (const s of solidsAll) {
      if (s.deck || s.noAi) continue;
      if (s.r) { o.push({ r: s.r, x: s.x, z: s.z, y0: s.y0, y1: s.y1 }); continue; }
      const q = Math.abs(Math.sin(2 * s.ry)); if (q < 0.02) { const sw = Math.abs(Math.sin(s.ry)) > 0.7, X = sw ? s.hz : s.hx, Z = sw ? s.hx : s.hz; o.push({ x0: s.x - X, x1: s.x + X, z0: s.z - Z, z1: s.z + Z, y0: s.y0, y1: s.y1 }); continue; }
      const long = Math.max(s.hx, s.hz), short = Math.max(0.5, Math.min(s.hx, s.hz)), n = Math.max(1, Math.ceil(long / Math.max(short, 2))), alongX = s.hx >= s.hz;
      for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) * 2 - 1) * Math.max(0, long - short); const lx = alongX ? t : 0, lz = alongX ? 0 : t; o.push({ r: short * 1.1, x: s.x + lx * s.c + lz * s.s, z: s.z - lx * s.s + lz * s.c, y0: s.y0, y1: s.y1 }); }
    }
    CAMP.obstacles = o; CAMP.obsVersion++;
  };
  // local coordinates of a point in a solid's own frame
  const lx = (s, x, z) => (x - s.x) * s.c - (z - s.z) * s.s, lz = (s, x, z) => (x - s.x) * s.s + (z - s.z) * s.c;
  const deckY = (s, z) => s.ya + (s.yb - s.ya) * Math.min(1, Math.max(0, (z + s.hz) / (2 * s.hz)));

  CAMP.surfaceY = (x, z, refY) => {
    const a = grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); let best = -1e9; if (!a) return best;
    for (const s of a) {
      if (s.deck) { const u = lx(s, x, z); if (Math.abs(u) > s.hx) continue; const v = lz(s, x, z); if (Math.abs(v) > s.hz) continue; const y = deckY(s, v); if (refY >= y - 0.55 - (s.lip || 0) && y > best) best = y; }
      else if (s.top && !s.r && refY >= s.y1 - 0.1) { if (Math.abs(lx(s, x, z)) <= s.hx && Math.abs(lz(s, x, z)) <= s.hz && s.y1 > best) best = s.y1; }
    }
    return best;
  };
  const dyn = CAMP.dynSolids = [];         // moving solids (trucks): the same shape, tested one by one
  CAMP.collide = st => {
    const x = st.pos.x, z = st.pos.z, y0 = st.pos.y, y1 = y0 + 1.7, R = 0.85;
    const push = s => {
      if (s.deck) { const v0 = lz(s, st.pos.x, st.pos.z), u0 = lx(s, st.pos.x, st.pos.z); if (Math.abs(u0) < s.hx + 0.3 && Math.abs(v0) < s.hz + 0.3) { const y = deckY(s, v0); if (y0 < y - 0.55 - (s.lip || 0) && y1 > y - s.t && !s.under) { const du = s.hx + 0.35 - Math.abs(u0), dv = s.hz + 0.35 - Math.abs(v0); shove(s, du < dv ? Math.sign(u0) * du : 0, du < dv ? 0 : Math.sign(v0) * dv); } } return; }
      if (y1 < s.y0 || y0 > s.y1 - 0.1) return;
      if (s.r) { const dx = st.pos.x - s.x, dz = st.pos.z - s.z, d = Math.hypot(dx, dz), lim = s.r + R; if (d < lim && d > 1e-5) { const nx = dx / d, nz = dz / d; hit(s, nx, nz); st.pos.x = s.x + nx * lim; st.pos.z = s.z + nz * lim; const vn = st.vel.x * nx + st.vel.z * nz; if (vn < 0) { st.vel.x -= vn * nx; st.vel.z -= vn * nz; } } return; }
      const u = lx(s, st.pos.x, st.pos.z), v = lz(s, st.pos.x, st.pos.z); if (Math.abs(u) > s.hx + R || Math.abs(v) > s.hz + R) return;
      const du = s.hx + R - Math.abs(u), dv = s.hz + R - Math.abs(v); shove(s, du < dv ? (u < 0 ? -du : du) : 0, du < dv ? 0 : (v < 0 ? -dv : dv));
    };
    const hit = (s, nx, nz) => { if (s.onHit) { const vn = -(st.vel.x * nx + st.vel.z * nz) * bulletWorldScale; s.onHit(st, vn, s); } };
    const shove = (s, u, v) => { const nx0 = u * s.c + v * s.s, nz0 = -u * s.s + v * s.c, l = Math.hypot(nx0, nz0) || 1, nx = nx0 / l, nz = nz0 / l; hit(s, nx, nz); if (s.gone) return; st.pos.x += nx0; st.pos.z += nz0; const bx = s.vx || 0, bz = s.vz || 0, vn = (st.vel.x - bx) * nx + (st.vel.z - bz) * nz; if (vn < 0) { st.vel.x -= vn * nx; st.vel.z -= vn * nz; } };
    const a = grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); if (a) for (let i = a.length - 1; i >= 0; i--) if (a[i]) push(a[i]);
    for (const s of dyn) if (Math.abs(s.x - x) < 12 && Math.abs(s.z - z) < 12) push(s);
  };
  CAMP.solidAt = (x, y, z, m) => {
    const a = grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); if (!a) return false;
    for (const s of a) { if (s.deck) { const v = lz(s, x, z); if (Math.abs(lx(s, x, z)) < s.hx && Math.abs(v) < s.hz) { const dy = deckY(s, v); if (y < dy - 0.8 && y > dy - s.t - m) return true; } continue; } if (y < s.y0 - m || y > s.y1 - 0.1) continue; if (s.r ? Math.hypot(x - s.x, z - s.z) < s.r + m : Math.abs(lx(s, x, z)) < s.hx + m && Math.abs(lz(s, x, z)) < s.hz + m) return true; }
    return false;
  };
  // fraction along a segment where it meets a solid, or 2
  const slab = (o, d, lo, hi, T) => { if (Math.abs(d) < 1e-9) return o >= lo && o <= hi; let a = (lo - o) / d, b = (hi - o) / d; if (a > b) { const t = a; a = b; b = t; } if (a > T[0]) T[0] = a; if (b < T[1]) T[1] = b; return T[0] <= T[1]; };
  const segSolid = CAMP.segSolid = (s, x0, y0, z0, x1, y1, z1) => {
    const T = [0, 1];
    if (s.r) { const dx = x1 - x0, dz = z1 - z0, fx = x0 - s.x, fz = z0 - s.z, A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - s.r * s.r; if (A < 1e-9) { if (C > 0) return 2; } else { const D = B * B - 4 * A * C; if (D < 0) return 2; const q = Math.sqrt(D); T[0] = Math.max(0, (-B - q) / (2 * A)); T[1] = Math.min(1, (-B + q) / (2 * A)); if (T[0] > T[1]) return 2; } return slab(y0, y1 - y0, s.y0, s.y1, T) ? T[0] : 2; }
    const u0 = lx(s, x0, z0), v0 = lz(s, x0, z0), u1 = lx(s, x1, z1), v1 = lz(s, x1, z1); let lo = s.y0, hi = s.y1; if (s.deck) { hi = Math.max(s.ya, s.yb); lo = Math.min(s.ya, s.yb) - s.t; if (Math.abs(s.ya - s.yb) > 0.6) { hi = deckY(s, (v0 + v1) / 2); lo = hi - s.t; } }
    return slab(u0, u1 - u0, -s.hx, s.hx, T) && slab(v0, v1 - v0, -s.hz, s.hz, T) && slab(y0, y1 - y0, lo, hi, T) ? T[0] : 2;
  };
  CAMP.segHit = (x0, y0, z0, x1, y1, z1) => {
    if (!solidsAll.size && !dyn.length) return 2; let best = 2;
    const i0 = Math.floor(Math.min(x0, x1) / CELL), i1 = Math.floor(Math.max(x0, x1) / CELL), j0 = Math.floor(Math.min(z0, z1) / CELL), j1 = Math.floor(Math.max(z0, z1) / CELL);
    if ((i1 - i0) * (j1 - j0) > 400) return 2;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = grid.get(i + ',' + j); if (a) for (const s of a) if (!s.noShot) { const t = segSolid(s, x0, y0, z0, x1, y1, z1); if (t < best) best = t; } }
    return best;
  };

  // glow sprites round lamps, soft pools of light on the ground, flames and smoke columns ----------------------------------------
  const haloMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: NIGHT, uClock: CLOCK, uPx: { value: 700 } },
    vertexShader: `attribute vec4 hc; attribute vec2 hr; uniform float uNight; uniform float uClock; uniform float uPx; varying vec3 vC;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.z += min(hr.x * 0.4, -mv.z * 0.3); float d = max(1.0, -mv.z); float fl = hr.y > 0.0 ? 0.8 + 0.2 * sin(uClock * 11.0 + position.x * 3.0) * sin(uClock * 7.3 + position.z) : 1.0;
        vC = hc.rgb * max(uNight, hc.a) * fl; gl_PointSize = clamp(hr.x * uPx / d, 0.0, 420.0) * (max(uNight, hc.a) > 0.01 ? 1.0 : 0.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float a = pow(1.0 - d, 3.0) * 0.55 + 0.6 * pow(max(0.0, 1.0 - d * 5.0), 1.5); gl_FragColor = vec4(vC * a, 1.0); }` });
  const poolMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { uNight: NIGHT, uClock: CLOCK },
    vertexShader: `attribute vec4 pc; attribute vec2 pu; varying vec4 vC; varying vec2 vU; void main() { vC = pc; vU = pu; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uNight; uniform float uClock; varying vec4 vC; varying vec2 vU; void main() { float r = length(vU); float a = pow(max(0.0, 1.0 - r), 1.8) * vC.a * uNight; gl_FragColor = vec4(vC.rgb * a, 1.0); }` });
  const fireMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uClock: CLOCK },
    vertexShader: `attribute vec3 fp; attribute vec2 fu; attribute float fs; varying vec2 vU; varying float vS; void main() { vU = fu; vS = fs; vec3 c = fp; vec3 r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0])); vec3 p = c + r * fu.x * fs * 0.62 + vec3(0.0, (fu.y + 0.08) * fs * 1.5, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float uClock; varying vec2 vU; varying float vS;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
      void main() { vec2 u = vU; float t = uClock * 1.7 + vS * 7.0; float w = n(vec2(u.x * 2.5, u.y * 2.2 - t * 1.6)) * 0.6 + n(vec2(u.x * 5.0 + 3.0, u.y * 4.5 - t * 2.7)) * 0.4;
        float body = 1.0 - abs(u.x + (w - 0.5) * 0.55 * u.y) / max(0.05, (0.95 - u.y * 0.85)); float a = clamp(body, 0.0, 1.0) * smoothstep(1.0, 0.25, u.y + (w - 0.45) * 0.8) * smoothstep(0.0, 0.06, u.y);
        vec3 c = mix(vec3(0.9, 0.16, 0.02), vec3(1.0, 0.62, 0.14), smoothstep(0.15, 0.6, a)); c = mix(c, vec3(1.0, 0.95, 0.7), smoothstep(0.65, 1.0, a) * (1.0 - u.y)); gl_FragColor = vec4(c * a * 1.5, 1.0); }` });
  const plumeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uClock: CLOCK, uNight: NIGHT, uFog: { value: new THREE.Color() }, uDen: { value: 0 } },
    vertexShader: `attribute vec3 fp; attribute vec2 fu; attribute vec2 fs; attribute vec4 fc; varying vec2 vU; varying vec4 vC; varying float vD; void main() { vU = fu; vC = fc; vec3 r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0])); float k = 0.35 + fu.y * 1.1; vec3 p = fp + r * (fu.x * fs.y * k) + vec3(fu.y * fu.y * fs.x * 0.28, fu.y * fs.x, fu.y * fu.y * fs.x * 0.2); vec4 mv = viewMatrix * vec4(p, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uClock; uniform float uNight; uniform vec3 uFog; uniform float uDen; varying vec2 vU; varying vec4 vC; varying float vD;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
      void main() { float t = uClock * 0.35; vec2 q = vec2(vU.x * 1.6, vU.y * 7.0 - t * 3.0); float f = n(q) * 0.5 + n(q * 2.1 + 5.0) * 0.3 + n(q * 4.3) * 0.2; float edge = 1.0 - smoothstep(0.35, 1.0, abs(vU.x) + (f - 0.5) * 0.9);
        float a = edge * smoothstep(0.0, 0.04, vU.y) * (1.0 - smoothstep(0.55, 1.0, vU.y)) * smoothstep(0.2, 0.55, f + 0.2) * vC.a; vec3 c = vC.rgb * (0.7 + 0.7 * f) * mix(1.0, 0.25, uNight) + vec3(0.5, 0.2, 0.05) * uNight * (1.0 - smoothstep(0.0, 0.15, vU.y)); float fog = 1.0 - exp(-uDen * uDen * vD * vD); gl_FragColor = vec4(mix(c, uFog, fog), a); }` });

  CAMP.World = class {
    constructor(name) { this.name = name; this.group = new THREE.Group(); this.group.name = name; scene.add(this.group); this.solids = []; this.hotspots = []; this.L = { halos: [], pools: [], fires: [], plumes: [] }; this.extra = []; }
    kit(o) { return new Kit(o); }
    addSolid(s) { this.solids.push(s); gridAdd(s); return s; }
    dropSolid(s) { s.gone = true; gridRemove(s); const i = this.solids.indexOf(s); if (i >= 0) this.solids.splice(i, 1); }
    addLights(k) { this.L.halos.push(...k.halos); this.L.pools.push(...k.pools); this.L.fires.push(...k.fires); this.L.plumes.push(...k.plumes); }
    add(o) { this.group.add(o); return o; }
    // one mesh per kind of light effect, made after everything is placed
    finishLights() {
      const g = (attrs, n, idx) => { const b = new THREE.BufferGeometry(); for (const k in attrs) b.setAttribute(k, new THREE.Float32BufferAttribute(attrs[k][0], attrs[k][1])); if (idx) b.setIndex(idx); return b; };
      const put = m => { m.frustumCulled = false; this.group.add(m); this.extra.push(m); return m; };
      this.extra.forEach(m => { this.group.remove(m); m.geometry.dispose(); }); this.extra = [];
      const { halos, pools, fires, plumes } = this.L; this.hotspots = halos.filter(h => h.r > 2.5);
      if (halos.length) { const p = [], c = [], r = []; halos.forEach(h => { p.push(h.p.x, h.p.y, h.p.z); c.push(h.c.r, h.c.g, h.c.b, h.day); r.push(h.r, h.flick); }); const m = put(new THREE.Points(g({ position: [p, 3], hc: [c, 4], hr: [r, 2] }), haloMat)); m.renderOrder = 6; }
      if (pools.length) { const p = [], c = [], u = [], ix = []; pools.forEach(o => { const N = GFX_PHONE ? 6 : 9, b = p.length / 3; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const a = i / N * 2 - 1, d = j / N * 2 - 1, x = o.p.x + a * o.r, z = o.p.z + d * o.r; groundRefY = o.p.y; const y = getTerrainHeight(x, z); groundRefY = -1e9; p.push(x, y + 0.12, z); c.push(o.c.r, o.c.g, o.c.b, o.k); u.push(a, d); } for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const q = b + i * (N + 1) + j; ix.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); } }); const m = put(new THREE.Mesh(g({ position: [p, 3], pc: [c, 4], pu: [u, 2] }, 0, ix), poolMat)); m.renderOrder = 3; }
      const quads = (list, f) => { const o = {}, ix = []; list.forEach((q, n) => { for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) f(q, u, v, o); const b = n * 4; ix.push(b, b + 1, b + 2, b, b + 2, b + 3); }); return [o, ix]; };
      if (fires.length) { const [o, ix] = quads(fires, (q, u, v, o) => { (o.position = o.position || [[], 3])[0].push(q.p.x, q.p.y, q.p.z); (o.fp = o.fp || [[], 3])[0].push(q.p.x, q.p.y, q.p.z); (o.fu = o.fu || [[], 2])[0].push(u, v); (o.fs = o.fs || [[], 1])[0].push(q.size); }); put(new THREE.Mesh(g(o, 0, ix), fireMat)).renderOrder = 7; }
      if (plumes.length) { const [o, ix] = quads(plumes, (q, u, v, o) => { (o.position = o.position || [[], 3])[0].push(q.p.x, q.p.y, q.p.z); (o.fp = o.fp || [[], 3])[0].push(q.p.x, q.p.y, q.p.z); (o.fu = o.fu || [[], 2])[0].push(u, v); (o.fs = o.fs || [[], 2])[0].push(q.h, q.w); (o.fc = o.fc || [[], 4])[0].push(q.c.r, q.c.g, q.c.b, q.k); }); put(new THREE.Mesh(g(o, 0, ix), plumeMat)).renderOrder = 5; }
    }
    // a painted board: draw(ctx, w, h) paints it
    sign(x, y, z, w, h, yaw, draw, o = {}) {
      const cv = CAMP.canvas(o.res ? Math.round(w * o.res) : 512, o.res ? Math.round(h * o.res) : Math.round(512 * h / w), draw), t = new THREE.CanvasTexture(cv); t.anisotropy = 4; t.encoding = THREE.LinearEncoding;
      const mat = o.lit ? new THREE.MeshBasicMaterial({ map: t, transparent: !!o.alpha, side: o.double ? THREE.DoubleSide : THREE.FrontSide }) : new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, transparent: !!o.alpha, alphaTest: o.alpha ? 0.3 : 0, side: o.double ? THREE.DoubleSide : THREE.FrontSide });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, o.bend || o.curve ? 10 : 1, o.bend ? 5 : 1), mat); m.position.set(x, y, z); m.rotation.y = yaw; m.receiveShadow = true;
      if (o.curve) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), a = x / o.curve; p.setX(i, Math.sin(a) * o.curve); p.setZ(i, (Math.cos(a) - 1) * o.curve); } m.geometry.computeVertexNormals(); }
      if (o.bend) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, o.bend * Math.sin(p.getX(i) * 1.7 + p.getY(i))); m.geometry.computeVertexNormals(); }
      (o.parent || this.group).add(m); m.userData.redraw = f => { const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); f(c, cv.width, cv.height); t.needsUpdate = true; }; return m;
    }
    dispose() { for (const s of this.solids.slice()) this.dropSolid(s); scene.remove(this.group); this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && ![propMat, haloMat, poolMat, fireMat, plumeMat].includes(o.material) && !o.userData.keepMat) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); this.hotspots = []; this.dead = true; }
    set visible(v) { this.group.visible = v; }
  };

  CAMP.updateKit = () => {
    NIGHT.value = smoothStepJS(8, -4, sky.elevation); CLOCK.value = sky.clock % 1000;
    haloMat.uniforms.uPx.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)); plumeMat.uniforms.uFog.value.copy(scene.fog.color); plumeMat.uniforms.uDen.value = scene.fog.density;
  };
  Object.assign(CAMP, { Kit, MAT, propMat, makePropMaterial, NIGHT, CLOCK, gridAdd, gridRemove, deckY, lx, lz, fireMat });
})();
