import * as THREE from 'three';
import { ROAD } from './track.js';
import { inject } from './env.js';

const COLS = [-4.55, -4.3, -3.0, -1.5, 0, 1.5, 3.0, 4.3, 4.55];
const ROW = 2;

export function buildRoad(track, tex) {
  const group = new THREE.Group();
  group.name = 'road';
  const mat = roadMaterial(tex);
  const rows = Math.floor((track.n - 1) / ROW) + 1;
  const nc = COLS.length;
  const pos = new Float32Array(rows * nc * 3);
  const nor = new Float32Array(rows * nc * 3);
  const uv = new Float32Array(rows * nc * 2);
  const f = {};
  for (let r = 0; r < rows; r++) {
    track.at(r * ROW, f);
    for (let c = 0; c < nc; c++) {
      const d = COLS[c];
      const i = r * nc + c;
      const edge = Math.abs(d) > ROAD.half;
      pos[i * 3] = f.x + f.rx * d;
      pos[i * 3 + 1] = f.y + track.surface(f, d) - (edge ? 0.12 : 0);
      pos[i * 3 + 2] = f.z + f.rz * d;
      // up = right x forward, tilted by grade and banking
      const n = new THREE.Vector3(f.rx, f.bank, f.rz).cross(new THREE.Vector3(f.fx, -f.g, f.fz)).normalize();
      if (n.y < 0) n.negate();
      nor.set([n.x, n.y, n.z], i * 3);
      uv[i * 2] = d;
      uv[i * 2 + 1] = r * ROW;
    }
  }
  const A = new THREE.BufferAttribute(pos, 3);
  const N = new THREE.BufferAttribute(nor, 3);
  const U = new THREE.BufferAttribute(uv, 2);
  const v = new THREE.Vector3();
  const per = 36;
  for (let r0 = 0; r0 < rows - 1; r0 += per) {
    const r1 = Math.min(rows - 1, r0 + per);
    const idx = [];
    for (let r = r0; r < r1; r++) {
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c;
        idx.push(a, a + 1, a + nc, a + 1, a + nc + 1, a + nc);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', A);
    g.setAttribute('normal', N);
    g.setAttribute('uv', U);
    g.setIndex(idx);
    const box = new THREE.Box3();
    for (const i of idx) box.expandByPoint(v.fromBufferAttribute(A, i));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return group;
}

function roadMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ map: tex.asphalt, roughness: 0.62, metalness: 0 });
  return inject(mat, {
    key: 'road',
    uniforms: { tAsphaltN: { value: tex.asphaltN }, tMacro: { value: tex.asphaltMacro }, tDirt: { value: tex.dirt } },
    vPars: 'varying vec2 vRd;',
    vert: { begin_vertex: 'vRd = uv;' },
    fPars: /* glsl */ `
      uniform sampler2D tMacro; uniform sampler2D tAsphaltN; uniform sampler2D tDirt; varying vec2 vRd;
      float rh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float rn(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y);
      }
      float stripe(float x, float c, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(x - c)); }
      float rPaint; float rGloss; float rDust;`,
    frag: {
      map_fragment: `/* #include <map_fragment> */
        float rd = vRd.x, rs = vRd.y;
        float aa = max(fwidth(rd), 0.004) * 0.9;
        float ds = max(fwidth(rs), 0.004);
        float camD = length(vFogPos);
        vec2 uvA = vec2(rd, rs) * 0.42;
        vec3 fine = texture2D(map, uvA).rgb;
        vec3 macro = texture2D(tMacro, vec2(rd, rs) * 0.088 + 0.13).rgb;
        float lum = dot(fine, vec3(0.333));
        float mac = dot(macro, vec3(0.333));
        float n1 = rn(vec2(rd * 0.55, rs * 0.07)), n2 = rn(vec2(rd * 2.3, rs * 0.9)), n3 = rn(vec2(rs * 0.031, 4.0));
        vec3 col = vec3(0.295, 0.238, 0.186) * mix(1.0, lum * 6.5, 0.55 * (1.0 - smoothstep(12.0, 45.0, camD)) + 0.12);
        col *= mix(0.66, 1.42, smoothstep(0.10, 0.45, mac));
        col *= mix(0.80, 1.18, n1) * 1.75;
        // tyre polished tracks and the oily middle of each lane
        float lane = abs(abs(rd) - 1.9);
        float track = exp(-pow((lane - 0.82) / 0.36, 2.0));
        float oil = exp(-pow(lane / 0.30, 2.0));
        col *= 1.0 + 0.16 * track - 0.20 * oil * (0.5 + 0.6 * n3);
        rGloss = track * 0.10 + oil * 0.05;
        // resurfaced patches
        vec2 cell = vec2(floor((rd + 4.3) / 4.3), floor(rs / 23.0));
        float pr = rh(cell + 3.7);
        vec2 pc = vec2(fract((rd + 4.3) / 4.3), fract(rs / 23.0));
        float patchM = step(pr, 0.20) * smoothstep(0.09, 0.10, pc.x) * smoothstep(0.95, 0.94, pc.x) * smoothstep(0.1, 0.103, pc.y) * smoothstep(0.35 + pr * 2.2, 0.347 + pr * 2.2, pc.y);
        col *= mix(1.0, 0.66, patchM);
        // cracks and tar snakes
        float w1 = rs + (rn(vec2(rd * 1.3, rs * 0.05)) - 0.5) * 2.6 + rd * (rh(vec2(floor(rs / 13.0), 1.0)) - 0.5) * 0.7;
        float cr = abs(fract(w1 / 13.0) - 0.5) * 13.0;
        float seam = 1.0 - smoothstep(0.020, 0.035 + ds * 0.8, cr);
        float w2 = rd - 1.95 + (rn(vec2(rs * 0.16, 2.0)) - 0.5) * 1.5 + (rn(vec2(rs * 0.9, 7.0)) - 0.5) * 0.25;
        float snake = (1.0 - smoothstep(0.022, 0.034 + aa, abs(w2))) * smoothstep(0.45, 0.60, rn(vec2(rs * 0.024, 13.0)));
        float w3 = rd + 2.3 + (rn(vec2(rs * 0.13, 22.0)) - 0.5) * 1.9 + (rn(vec2(rs * 1.1, 27.0)) - 0.5) * 0.22;
        snake = max(snake, (1.0 - smoothstep(0.016, 0.028 + aa, abs(w3))) * smoothstep(0.42, 0.58, rn(vec2(rs * 0.021, 33.0))));
        float crack = max(seam * step(0.35, rh(vec2(floor(w1 / 13.0 + 0.5), 5.0))), snake);
        col *= 1.0 - 0.62 * crack;
        // paint
        float wear = smoothstep(0.18, 0.62, n2 * 0.55 + rn(vec2(rd * 9.0, rs * 3.1)) * 0.45 + 0.16);
        float chip = smoothstep(0.03, 0.10, lum) * 0.6 + 0.4;
        float white = stripe(abs(rd), 3.72, 0.062, aa);
        float yel = max(stripe(rd, 0.115, 0.055, aa), stripe(rd, -0.115, 0.055, aa));
        rPaint = max(white, yel) * mix(0.42, 0.94, wear) * chip * (1.0 - 0.6 * crack);
        vec3 paint = mix(vec3(0.74, 0.71, 0.64), vec3(0.70, 0.42, 0.075), step(abs(rd), 1.0));
        col = mix(col, paint, rPaint);
        // dust and gravel creeping in from the verge
        float e = abs(rd) - 4.12 + (rn(vec2(rs * 0.55, sign(rd) * 9.0)) - 0.5) * 0.42 + (rn(vec2(rs * 2.7, rd * 3.0)) - 0.5) * 0.22;
        rDust = smoothstep(-0.10, 0.14, e);
        vec3 dirt = texture2D(tDirt, vec2(rd, rs) * 0.4).rgb * vec3(1.2, 1.08, 0.95);
        col = mix(col, dirt, rDust);
        col = mix(col, vec3(0.30, 0.245, 0.18), 0.26 * smoothstep(3.0, 4.3, abs(rd)) * n2);
        diffuseColor.rgb = col;`,
      lights_fragment_end: 'reflectedLight.directSpecular *= 0.5;',
      roughnessmap_fragment: 'roughnessFactor = clamp(mix(0.67 - rGloss + (n1 - 0.5) * 0.14 - patchM * 0.05, 0.95, rDust), 0.3, 1.0); roughnessFactor = mix(roughnessFactor, 0.56, rPaint);',
      normal_fragment_maps: `
        {
          float nf = 1.0 - smoothstep(6.0, 40.0, camD);
          vec3 tnm = texture2D(tAsphaltN, uvA).xyz * 2.0 - 1.0;
          vec3 q1 = dFdx(vFogPos), q2 = dFdy(vFogPos);
          vec2 t1 = dFdx(vRd), t2 = dFdy(vRd);
          vec3 T = normalize(q1 * t2.y - q2 * t1.y + 1e-7);
          vec3 B = normalize(q2 * t1.x - q1 * t2.x + 1e-7);
          normal = normalize(normalize(vNormal) + (tnm.x * T + tnm.y * B) * (0.55 * nf + 0.05) * (1.0 - 0.5 * rPaint));
        }`,
    },
  });
}
