import * as THREE from 'three';
import { ROAD } from './track.js';
import { inject, shared } from './env.js';
import { BOARDS, JUMPS } from './places.js';
import { reach } from './pads.js';
import { clamp, lerp, smooth, noise, fbm, rng } from './util.js';

const CHUNK = 48; // metres of road per foliage chunk

/** Thin translucent leaves: wrapped diffuse, glow when the sun is behind them, sky ambient. */
const GLSL_LEAF_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
uniform vec2 uLeaf;
void RE_Direct_Leaf(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r) {
  float nl = dot(n, l.direction);
  float wrap = clamp((nl + 0.30) / 1.30, 0.0, 1.0);
  float back = max(dot(v, -l.direction), 0.0);
  float glow = back * back * back * back * uLeaf.x + clamp(-nl, 0.0, 1.0) * uLeaf.y;
  vec3 through = m.diffuseColor * vec3(1.30, 1.12, 0.66);
  r.directDiffuse += l.color * (wrap * m.diffuseColor + glow * through) * RECIPROCAL_PI;
}
void RE_IndirectDiffuse_Leaf(const in vec3 irr, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r) {
  vec3 wn = inverseTransformDirection(n, viewMatrix);
  vec3 sky = mix(vec3(0.42, 0.33, 0.22), vec3(0.50, 0.60, 0.80), wn.y * 0.5 + 0.5);
  sky += vec3(0.55, 0.42, 0.24) * max(-wn.x, 0.0);
  r.indirectDiffuse += (irr + sky) * m.diffuseColor * RECIPROCAL_PI;
}
#define RE_Direct RE_Direct_Leaf
#define RE_IndirectDiffuse RE_IndirectDiffuse_Leaf
`;

const GLSL_THIN = /* glsl */ `
  {
    float lod = log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 2048.0 + 1e-6);
    float soft = clamp(lod * 0.5 - 0.4, 0.0, 1.0) * 0.75;
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    diffuseColor.a -= soft * (0.08 + 0.46 * grain - alphaTest * 0.6);
  }`;

/** Mip levels wash the alpha of small far trees out until only scraps pass the test: lift it back. */
const GLSL_KEEP = /* glsl */ `
  diffuseColor.a *= 1.0 + 0.45 * max(0.0, log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 1024.0 + 1e-6));`;

const V_PARS = /* glsl */ `
attribute vec4 iA; // xyz base, w scale
attribute vec4 iB; // yaw, tint, seed, cell or stretch
uniform float uTime; uniform vec2 uWind;
varying vec3 vTint;
vec3 yawed(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
`;

const SHADERS = {
  // crossed cards standing on the ground: grass tufts and bushes
  card: {
    vPars: `${V_PARS}\nattribute vec3 aUp; varying vec3 vCard;`,
    // the photo is a wide block of stalks: give every tuft its own ragged outline
    trim: /* glsl */ `
      #ifdef CARD_TRIM
        float across = abs(vCard.x - 0.5) * 2.0;
        float rag = sin(vCard.x * 57.0 + vCard.z * 40.0) * 0.5 + sin(vCard.x * 131.0 + vCard.z * 90.0) * 0.5;
        float top = 1.06 - pow(across, 4.0) * 0.55 - 0.30 * (0.5 + 0.5 * sin(vCard.x * 8.0 + vCard.z * 37.0)) + rag * 0.10;
        diffuseColor.a *= smoothstep(top + 0.05, top - 0.14, vCard.y) * smoothstep(1.0, 0.80, across + rag * 0.12);
      #endif`,
    normal: 'objectNormal = normalize(mix(yawed(normal, iB.x), aUp, 0.72));',
    begin: /* glsl */ `
      vec3 lp = position * vec3(1.0, 1.0 + 0.35 * (iB.z - 0.5), 1.0) * iA.w;
      vec3 transformed = iA.xyz + yawed(lp, iB.x);
      float sway = sin(uTime * 1.9 + iA.x * 0.35 + iA.z * 0.27) + 0.5 * sin(uTime * 4.3 + iB.z * 40.0);
      transformed.xz += uWind * sway * 0.035 * position.y * position.y * iA.w * CARD_SWAY;
      vTint = mix(vec3(0.80, 0.78, 0.74), vec3(1.14, 1.12, 1.08), iB.y) * mix(CARD_LOW, vec3(1.0), smoothstep(0.0, 0.42, iB.y));
      vTint *= mix(CARD_FOOT, 1.08, smoothstep(0.0, 0.62, position.y));
      vCard = vec3(uv, iB.z);`,
    uv: 'vMapUv = (vec2(mod(iB.w, 4.0), 3.0 - floor(iB.w / 4.0)) + uv) * 0.25;',
  },
  // leaf clumps of a tree: billboards around the crown
  leaf: {
    vPars: `${V_PARS}\nattribute vec4 aCen; attribute vec3 aCard;`,
    normal: 'vec3 crown = normalize(aCen.xyz - vec3(0.0, aCard.z, 0.0)); objectNormal = normalize(yawed(crown, iB.x) + vec3(0.0, 0.25, 0.0));',
    begin: /* glsl */ `
      vec3 cw = iA.xyz + yawed(aCen.xyz * vec3(1.0, iB.w, 1.0) * iA.w, iB.x);
      float sway = sin(uTime * 1.1 + cw.x * 0.21 + cw.z * 0.19) + 0.4 * sin(uTime * 3.1 + aCen.x * 7.0);
      cw.xz += uWind * sway * 0.012 * aCen.y * iA.w;
      vec3 rx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 ry = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 transformed = cw + (rx * position.x + ry * position.y) * aCen.w * iA.w;
      float inner = smoothstep(0.2, 1.0, length((aCen.xyz - vec3(0.0, aCard.z, 0.0)) / vec3(2.0, 1.35, 2.0)));
      vTint = mix(vec3(0.72, 0.78, 0.74), vec3(1.12, 1.06, 0.86), iB.y) * mix(0.36, 1.05, inner);`,
    uv: 'vMapUv = (vec2(aCard.x, 3.0 - aCard.y) + uv) * 0.25;',
  },
  // far trees: two crossed photos
  impostor: {
    vPars: V_PARS,
    normal: 'objectNormal = normalize(vec3(yawed(vec3(position.x, 0.0, position.z), iB.x)) * 0.9 + vec3(0.0, 0.35 + position.y * 0.1, 0.0));',
    begin: /* glsl */ `
      vec3 transformed = iA.xyz + yawed(position * iA.w, iB.x);
      vTint = mix(vec3(0.72, 0.78, 0.74), vec3(1.12, 1.06, 0.86), iB.y) * mix(0.55, 1.1, smoothstep(0.0, 4.0, position.y));`,
    uv: 'vMapUv = uv;',
  },
  // trunk and branches
  trunk: {
    vPars: V_PARS,
    normal: 'objectNormal = yawed(normal, iB.x);',
    begin: 'vec3 transformed = iA.xyz + yawed(position * vec3(1.0, iB.w, 1.0) * iA.w, iB.x); vTint = vec3(mix(0.55, 0.85, iB.y));',
    uv: 'vMapUv = uv;',
  },
};

function leafMaterial(kind, map, { alphaTest = 0.4, leaf = [1.1, 0.35], sway = 1, tint = [1, 1, 1] } = {}) {
  const S = SHADERS[kind];
  const mat = new THREE.MeshLambertMaterial({ map, alphaTest, side: kind === 'trunk' ? THREE.FrontSide : THREE.DoubleSide });
  mat.alphaToCoverage = kind !== 'trunk';
  mat.color.setRGB(...tint);
  const common = {
    uniforms: { ...shared, uLeaf: { value: new THREE.Vector2(...leaf) } },
    vPars: `${kind === 'card' && sway === 1 ? '#define CARD_TRIM\n' : ''}#define CARD_FOOT ${sway === 1 ? '0.50' : '0.62'}\n#define CARD_SWAY ${sway.toFixed(2)}\n#define CARD_LOW ${sway === 1 ? 'vec3(0.62, 0.80, 0.52)' : 'vec3(1.0)'}\n${S.vPars}`,
  };
  inject(mat, {
    ...common,
    key: `leaf-${kind}-${sway}`,
    fPars: `varying vec3 vTint;${S.trim ? '\nvarying vec3 vCard;' : ''}${S.trim && sway === 1 ? '\n#define CARD_TRIM' : ''}`,
    vert: {
      uv_vertex: `/* #include <uv_vertex> */ ${S.uv}`,
      beginnormal_vertex: S.normal,
      begin_vertex: `/* #include <begin_vertex> */ ${S.begin}`,
    },
    frag: {
      lights_lambert_pars_fragment: `/* #include <lights_lambert_pars_fragment> */ ${GLSL_LEAF_LIGHT}`,
      map_fragment: `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.34))) * vec3(1.10, 1.0, 0.80), diffuseColor.rgb, ${kind === 'card' ? '0.85' : '0.9'}) * vTint; ${S.trim ?? ''}`,
      // small on screen the blades melt into a solid block: thin them out with a fine dither instead
      alphatest_fragment: `${{ card: GLSL_THIN, impostor: GLSL_KEEP }[kind] ?? ''}\n#include <alphatest_fragment>`,
      // both faces of a card share one normal so it does not flicker when it turns
      normal_fragment_begin: '/* #include <normal_fragment_begin> */ float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
    },
  });
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: Math.min(alphaTest, 0.35), side: THREE.DoubleSide });
  inject(depth, {
    ...common,
    key: `leafdepth-${kind}-${sway}`,
    vert: {
      uv_vertex: `/* #include <uv_vertex> */ ${S.uv}`,
      begin_vertex: `/* #include <begin_vertex> */ ${S.begin}`,
    },
  });
  return { mat, depth };
}

function cardGeometry(planes, w, h, lean = 0) {
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < planes; i++) {
    const a = (i / planes) * Math.PI + 0.2;
    const c = Math.cos(a) * w * 0.5;
    const s = Math.sin(a) * w * 0.5;
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    const b = pos.length / 3;
    const off = (i % 2 ? 1 : -1) * lean;
    pos.push(-c, -0.03, -s, c, -0.03, s, -c + nx * off, h, -s + nz * off, c + nx * off, h, s + nz * off);
    for (let k = 0; k < 4; k++) nor.push(nx, 0, nz);
    uv.push(0.02, 0.01, 0.98, 0.01, 0.02, 0.98, 0.98, 0.98);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function leafGeometry(list, row, size, rand, keep = 1) {
  const n = Math.floor(list.length * keep);
  const pos = [];
  const uv = [];
  const cen = [];
  const card = [];
  const idx = [];
  let midY = 0;
  for (const p of list) midY += p[1] / list.length;
  for (let i = 0; i < n; i++) {
    const p = list[Math.floor((i * list.length) / n)];
    const roll = (rand() - 0.5) * 1.6;
    const c = Math.cos(roll) * 0.5;
    const s = Math.sin(roll) * 0.5;
    const sz = size * (0.74 + 0.42 * rand()) * clamp(p[3] / 0.16, 0.8, 1.35) * (keep < 0.6 ? 1.25 : 1);
    const cell = Math.floor(rand() * 4);
    const flip = rand() < 0.5;
    const b = pos.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(x * c - y * s, x * s + y * c, 0);
      uv.push((flip ? -x : x) * 0.485 + 0.5, y * 0.485 + 0.5);
      cen.push(p[0], p[1], p[2], sz);
      card.push(cell, row, midY);
    }
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCen', new THREE.Float32BufferAttribute(cen, 4));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setIndex(idx);
  return g;
}

function impostorGeometry(row, size) {
  const g = cardGeometry(2, size, size);
  const uv = g.attributes.uv;
  for (let p = 0; p < 2; p++) {
    for (let k = 0; k < 4; k++) {
      const u = k & 1 ? 0.995 : 0.005;
      const v = k > 1 ? 0.995 : 0.005;
      uv.setXY(p * 4 + k, (p + u) / 2, (1 - row + v) / 2);
    }
  }
  return g;
}

/** Atlas cell of a tuft: mostly tall oats, lower wind-combed grass between, green stalks where it is moist. */
export function straw(rand, green) {
  const u = rand();
  if (u < (green ? 0.55 : 0.07)) return 11;
  return u < 0.72 ? 8 + (rand() < 0.5 ? 0 : 1) : 10;
}

/** A batch of instances of one geometry inside one chunk. */
export function batch(geo, mats, items, radius, cast) {
  const n = items.length;
  const a = new Float32Array(n * 4);
  const b = new Float32Array(n * 4);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  items.forEach((it, i) => {
    a.set([it.x, it.y, it.z, it.scale], i * 4);
    b.set([it.yaw, it.tint, it.seed, it.w], i * 4);
    box.expandByPoint(v.set(it.x - radius * it.scale, it.y - 0.5, it.z - radius * it.scale));
    box.expandByPoint(v.set(it.x + radius * it.scale, it.y + radius * 1.6 * it.scale, it.z + radius * it.scale));
  });
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const [k, at] of Object.entries(geo.attributes)) g.setAttribute(k, at);
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
  if (items[0].up) {
    const u = new Float32Array(n * 3);
    items.forEach((it, i) => u.set(it.up, i * 3));
    g.setAttribute('aUp', new THREE.InstancedBufferAttribute(u, 3));
  }
  g.instanceCount = n;
  g.boundingBox = box;
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  const m = new THREE.Mesh(g, mats.mat);
  m.customDepthMaterial = mats.depth;
  m.castShadow = cast;
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

export class Foliage {
  constructor(track, terrain, assets, quality) {
    this.track = track;
    this.terrain = terrain;
    this.q = quality;
    this.group = new THREE.Group();
    this.group.name = 'foliage';
    this.chunks = [];
    this.trees = [];
    this.cards = new Map(); // trees drawn as photo cards, by 32 m cell
    const rand = rng(99);
    const { foliage, impostor } = assets.tex;
    this.mats = {
      grass: leafMaterial('card', foliage, { alphaTest: 0.36, leaf: [0.95, 0.36], tint: [0.90, 0.84, 0.70] }),
      bush: leafMaterial('card', foliage, { alphaTest: 0.42, leaf: [0.9, 0.3], sway: 0.25, tint: [1.0, 0.94, 0.72] }),
      leaf: leafMaterial('leaf', foliage, { alphaTest: 0.5, leaf: [0.30, 0.10], tint: [0.86, 0.82, 0.62] }),
      far: leafMaterial('impostor', impostor, { alphaTest: 0.38, leaf: [0.30, 0.12], tint: [0.98, 0.78, 0.66] }),
    };
    this.geo = {
      grass: cardGeometry(quality.level > 1 ? 3 : 2, 1.45, 1.0, 0.16),
      grassFar: cardGeometry(2, 1.7, 0.9, 0.1),
      bush: cardGeometry(3, 1.0, 1.0, 0.05),
      leaf: ['island_tree_01', 'island_tree_02'].map((n, i) => leafGeometry(assets.trees[n], i, i ? 0.66 : 0.70, rand, quality.level > 0 ? 0.62 : 0.5)),
      far: [impostorGeometry(0, 5.27), impostorGeometry(1, 6.03)],
      trunk: assets.trunks,
    };
    this.trunkMats = assets.trunks.map((parts) => parts.map((g) => leafMaterial('trunk', g.material.map, { alphaTest: 0, leaf: [0, 0] })));
    this.plant();
  }

  /** Ground position helper: skips the asphalt, the sea and steep rock. */
  spot(s, d, minD = ROAD.half + 0.35) {
    const p = this.track.at(s, {});
    const x = p.x + p.rx * d;
    const z = p.z + p.rz * d;
    const y = this.terrain.height(x, z);
    const i = this.terrain.info;
    if (Math.abs(i.d) < minD || i.coast < 6 || y < 1.2 || i.trail > 0.1 || i.pad > 0.12 || i.sand > 0.2) return null;
    return { x, y, z, s: i.s, d: i.d, rock: i.rock };
  }

  /** A trail or a built place within r metres. */
  path(x, z, r) {
    const t = this.terrain.trails?.near(x, z);
    return (t && t.dist < r + t.half) || this.terrain.pads.some((p) => reach(p, x, z).d < r);
  }

  /** Remembers where each photo card tree lives so it can be swapped for a real one. */
  file(kind, list, mesh) {
    list.forEach((it, i) => {
      const key = Math.floor(it.x / 32) * 65536 + Math.floor(it.z / 32);
      if (!this.cards.has(key)) this.cards.set(key, []);
      this.cards.get(key).push({ kind, it, mesh, i });
    });
    return mesh;
  }

  /** Trunks to run into. */
  solids() {
    return [...this.trees.filter((t) => Math.abs(t.d) < 70).map((t) => ({ x: t.x, z: t.z, r: t.r * 0.8 })), ...[...this.cards.values()].flat().filter((t) => t.it.scale > 0.7).map((t) => ({ x: t.it.x, z: t.it.z, r: t.it.scale * 0.17 }))];
  }

  slope(x, z) {
    const e = 0.8;
    const hx = this.terrain.height(x + e, z) - this.terrain.height(x - e, z);
    const hz = this.terrain.height(x, z + e) - this.terrain.height(x, z - e);
    const n = new THREE.Vector3(-hx, 2 * e, -hz).normalize();
    return n;
  }

  plant() {
    const { track, q } = this;
    const rand = rng(4242);
    const n = Math.ceil(track.length / CHUNK);
    const mix = {};
    for (let c = 0; c < n; c++) {
      const s0 = c * CHUNK;
      const mid = track.at(Math.min(track.length, s0 + CHUNK / 2), {});
      const chunk = { s: s0 + CHUNK / 2, x: mid.x, y: mid.y, z: mid.z, near: [], mid: [], far: [], hi: [], lo: [], hill: [] };
      const add = (list, mesh) => {
        mesh.visible = false;
        list.push(mesh);
        this.group.add(mesh);
      };
      track.mix(chunk.s, mix);

      // tall golden grass along the verge
      const near = [];
      const mid2 = [];
      const count = Math.round(CHUNK * 66 * q.grass);
      for (let i = 0; i < count; i++) {
        const side = rand() < 0.5 ? -1 : 1;
        const u = rand();
        const d = ROAD.half + 0.35 + (u * u * 0.75 + u * 0.25) * 15.5;
        const s = s0 + rand() * CHUNK;
        const clump = fbm(s * 0.16, side * 11 + d * 0.22, 3);
        const e = d - ROAD.half;
        const thin = smooth(0.2, 1.5, e + clump * 1.1) * clamp(0.86 + clump * 1.2);
        if (rand() > thin) continue;
        const p = this.spot(s, d * side);
        if (!p) continue;
        if (p.rock > 0.25 && rand() < p.rock * 1.05) continue;
        const up = this.slope(p.x, p.z);
        if (up.y < 0.72) continue;
        const green = noise(p.x * 0.05 + 9, p.z * 0.05) > 0.28;
        const tall = lerp(0.42, 0.86, smooth(0.3, 2.6, e)) * lerp(0.7, 1.35, rand()) * (1 + clump * 0.45) * (mix.a > 0.5 ? 0.86 : 1);
        near.push({ ...p, y: p.y - 0.05, scale: tall, yaw: rand() * 6.28, tint: clamp(0.5 + clump * 0.8 + (rand() - 0.5) * 0.7 - (green ? 0.35 : 0)), seed: rand(), w: straw(rand, green), up: [up.x, up.y, up.z] });
      }
      const farCount = Math.round(CHUNK * 11 * q.grass);
      for (let i = 0; i < farCount; i++) {
        const side = rand() < 0.5 ? -1 : 1;
        const d = 17 + Math.pow(rand(), 1.4) * 44;
        const p = this.spot(s0 + rand() * CHUNK, d * side, 15);
        if (!p || (p.rock > 0.3 && rand() < 0.95)) continue;
        const up = this.slope(p.x, p.z);
        if (up.y < 0.7) continue;
        const green = noise(p.x * 0.05 + 9, p.z * 0.05) > 0.28;
        mid2.push({ ...p, scale: 1.05 + rand() * 1.1, yaw: rand() * 6.28, tint: 0.3 + rand() * 0.6, seed: rand(), w: straw(rand, green), up: [up.x, up.y, up.z] });
      }
      if (near.length) add(chunk.near, batch(this.geo.grass, this.mats.grass, near, 0.8, q.level > 1));
      if (mid2.length) add(chunk.mid, batch(this.geo.grassFar, this.mats.grass, mid2, 0.8, false));

      // bushes: green ones in the shade, dry ones on the slopes
      const bush = [];
      const bushN = Math.round(CHUNK * (1.1 * mix.a + 0.8 * mix.b + 2.4 * mix.c) * (0.5 + 0.5 * q.grass));
      for (let i = 0; i < bushN; i++) {
        const side = rand() < 0.5 ? -1 : 1;
        const d = 7.4 + Math.pow(rand(), 1.6) * 60;
        const p = this.spot(s0 + rand() * CHUNK, d * side, 6.8);
        if (!p) continue;
        const cl = noise(p.x * 0.045, p.z * 0.045 + 3);
        if (rand() > 0.45 + cl * 1.3) continue;
        const up = this.slope(p.x, p.z);
        if (up.y < 0.55) continue;
        const dry = rand() < 0.42;
        bush.push({ ...p, y: p.y - 0.12, scale: (dry ? 0.8 : 1.15) * (0.7 + rand() * 1.2), yaw: rand() * 6.28, tint: rand(), seed: rand(), w: 12 + (dry ? 2 : 0) + (rand() < 0.5 ? 0 : 1), up: [up.x * 0.5, up.y, up.z * 0.5] });
      }
      // thickets on the slopes behind the canyon
      const hillN = Math.round((230 * mix.c + 30 * mix.a) * (0.4 + 0.6 * q.grass));
      for (let i = 0; i < hillN; i++) {
        const p = this.spot(s0 + rand() * CHUNK, (rand() < 0.6 ? 1 : -1) * (24 + Math.pow(rand(), 1.3) * 230), 20);
        if (!p || noise(p.x * 0.021, p.z * 0.021 + 8) < -0.06) continue;
        const up = this.slope(p.x, p.z);
        bush.push({ ...p, y: (Math.abs(p.d) > 40 ? this.terrain.ground(p.x, p.z) : p.y) - 0.3, scale: 1.8 + rand() * 2.6, yaw: rand() * 6.28, tint: rand(), seed: rand(), w: 12 + (rand() < 0.12 ? 2 : 0) + (rand() < 0.5 ? 0 : 1), up: [up.x * 0.6, up.y, up.z * 0.6] });
      }
      if (bush.length) add(chunk.mid, batch(this.geo.bush, this.mats.bush, bush, 0.8, true));

      this.plantTrees(chunk, s0, mix, rand, add);
      this.chunks.push(chunk);
    }
  }

  plantTrees(chunk, s0, mix, rand, add) {
    const items = [[], []];
    const edge = [[], []];
    const place = (d, scale, kind, minD) => {
      const p = this.spot(s0 + rand() * CHUNK, d, minD);
      if (!p || p.rock > 0.55 || this.path(p.x, p.z, 1.2 + scale)) return;
      for (const t of this.trees) if ((t.x - p.x) ** 2 + (t.z - p.z) ** 2 < (scale * 1.5) ** 2) return;
      const it = { ...p, y: Math.abs(p.d) < 70 ? p.y - 0.1 : this.terrain.ground(p.x, p.z) - 0.35, scale, yaw: rand() * 6.28, tint: rand(), seed: rand(), w: 0.95 + rand() * 0.3 };
      this.trees.push({ x: p.x, z: p.z, r: scale * 0.22, s: p.s, d: p.d });
      items[kind].push(it);
      if (Math.abs(p.d) < 70) edge[kind].push(it);
    };
    const pick = () => (rand() < 0.66 ? 0 : 1);
    // A: oaks shoulder to shoulder, some leaning over the road
    const rowN = Math.round(11 * mix.a + 0.4 * mix.b + 2.6 * mix.c);
    for (let i = 0; i < rowN; i++) {
      const side = mix.c > 0.5 ? (rand() < 0.86 ? -1 : 1) : rand() < 0.5 ? -1 : 1;
      // the seaward oaks stand in groves, the gaps let the low sun reach the asphalt
      if (mix.a > 0.5 && side < 0 && noise(s0 * 0.019, 4.2) > 0.12) continue;
      place(side * (7.6 + 3.2 * mix.c + rand() * 7), 1.5 + rand() * 0.95, pick(), 7.2);
    }
    const backN = Math.round(15 * mix.a + 2.5 * mix.b + 17 * mix.c);
    for (let i = 0; i < backN; i++) {
      const side = mix.b > 0.5 ? (rand() < 0.45 ? 1 : -1) : rand() < 0.5 ? -1 : 1;
      place(side * (15 + Math.pow(rand(), 1.5) * 95), 1.15 + rand() * 1.0, pick(), 13);
    }
    // whole hillsides of oaks and scrub, seen from the canyon road
    const hill = [[], []];
    const hillN = Math.round((210 * mix.c + 60 * mix.a + 14 * mix.b) * (0.55 + 0.45 * this.q.grass));
    for (let i = 0; i < hillN; i++) {
      const p = this.spot(s0 + rand() * CHUNK, (rand() < 0.62 ? -1 : 1) * (58 + Math.pow(rand(), 1.25) * 430), 50);
      if (!p || p.rock > 0.5 || noise(p.x * 0.013, p.z * 0.013 + 5) + 0.5 * noise(p.x * 0.05, p.z * 0.05) < -0.02 + rand() * 0.25) continue;
      if (this.path(p.x, p.z, 3)) continue;
      hill[pick()].push({ ...p, y: this.terrain.ground(p.x, p.z) - 0.4, scale: 0.55 + rand() * rand() * 1.5, yaw: rand() * 6.28, tint: rand(), seed: rand(), w: 1 });
    }
    // nothing in front of a billboard, no branches where riders fly
    const open = (t) => !BOARDS.some((b) => {
      const gap = (b.s - t.s) * (b.back ? -1 : 1);
      return t.d * b.d > 0 && gap > -5 && gap < 46 && Math.abs(t.d) < Math.abs(b.d) + 4;
    }) && !JUMPS.some((j) => {
      const gap = (t.s - j.s) * (j.flip ? -1 : 1);
      return j.s && t.d * j.d > 0 && gap > -10 && gap < 40 && Math.abs(t.d) < 13;
    });
    this.trees = this.trees.filter(open);
    for (const k of [0, 1]) {
      edge[k] = edge[k].filter(open);
      if (hill[k].length) add(chunk.hill, this.file(k, hill[k], batch(this.geo.far[k], this.mats.far, hill[k], 3.2, false)));
      if (edge[k].length) {
        add(chunk.near, batch(this.geo.leaf[k], this.mats.leaf, edge[k], 3.0, true));
        this.geo.trunk[k].forEach((g, i) => {
          add(chunk.hi, batch(g.geometry, this.trunkMats[k][i], edge[k], 3.0, true));
          add(chunk.lo, batch(g.userData.lo, this.trunkMats[k][i], edge[k], 3.0, true));
        });
      }
      const away = items[k].filter((t) => Math.abs(t.d) >= 70);
      if (away.length) add(chunk.mid, this.file(k, away, batch(this.geo.far[k], this.mats.far, away, 3.2, false)));
      if (edge[k].length) add(chunk.far, batch(this.geo.far[k], this.mats.far, edge[k], 3.2, false));
    }
  }

  /** Swap detailed plants for photo cards with distance. */
  update(cam) {
    const near = this.q.foliageNear;
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z) - CHUNK * 0.5;
      const isNear = d < near;
      const close = d < (this.q.level > 1 ? 26 : 4);
      for (const m of c.near) m.visible = isNear;
      for (const m of c.hi) m.visible = close;
      for (const m of c.lo) m.visible = isNear && !close;
      for (const m of c.far) m.visible = !isNear && d < 2600;
      for (const m of c.mid) m.visible = d < near * 2.6;
      for (const m of c.hill) m.visible = d < 1500;
    }
  }
}
