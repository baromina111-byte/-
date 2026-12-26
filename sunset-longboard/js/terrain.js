import * as THREE from 'three';
import { ROAD } from './track.js';
import { inject } from './env.js';
import { reach } from './pads.js';
import { clamp, lerp, smooth, noise, fbm, ridged } from './util.js';

export const COLS = [3.9, 4.4, 4.9, 5.6, 6.5, 7.6, 8.9, 10.4, 12.2, 14.4, 17, 20, 24, 29, 34, 39];
const ROW = 2;
const FINE = 5;
const CHUNK = 80;
const COARSE = 20;
const SHARE = 70; // how far the border between two roads is blended, in metres

/** The land around the road. `height` is the single source of truth for every mesh and prop. */
export class Terrain {
  constructor(track) {
    this.track = track;
    this.info = { h: 0, s: 0, d: 0, dist: 0, rock: 0, coast: 0, trail: 0, pad: 0, sand: 0 };
    this.mix = {};
    this.pads = [];
    this.levels = new Map(); // road level around each lattice point
    this.fine = new Map(); // which tiles are drawn finely
    this.verts = new Map(); // heights of drawn vertices
    this.seaX = track.min.x - 230;
    this.seaZ = track.max.z + 95;
    const pad = 1000;
    const x0 = Math.floor((track.min.x - pad) / CHUNK) * CHUNK;
    const z0 = Math.floor((track.min.z - pad) / CHUNK) * CHUNK;
    const nx = Math.ceil((track.max.x + pad - x0) / CHUNK);
    const nz = Math.ceil((track.max.z + pad - z0) / CHUNK);
    this.bounds = { x0, z0, nx, nz, x1: x0 + nx * CHUNK, z1: z0 + nz * CHUNK };
  }

  /** Distance to the sea, positive inland. */
  coast(x, z) {
    const w = x - (this.seaX + noise(z * 0.0043, 3.7) * 130 + noise(z * 0.021, 9.1) * 26);
    const s = this.seaZ + noise(x * 0.0047, 11.3) * 110 + noise(x * 0.023, 4.4) * 24 + smooth(-900, 600, x) * 260 - z;
    const north = -620 - z + noise(x * 0.0031, 21.7) * 170;
    return Math.max(Math.min(w, s), north);
  }

  /** Shape of the land beside the road, as height above the road level. */
  shoulder(side, s, e, ad, m, x, z) {
    const o = this.info;
    const rip = noise(s * 0.024, side * 5.1 + 0.4) + 0.5 * noise(s * 0.071, side * 3.3 + 8.2);
    let p = 0;
    if (side > 0) {
      if (m.a > 0) p += m.a * (0.35 * smooth(1.2, 4.5, e) + 0.085 * Math.max(0, e - 3) + 13 * smooth(26, 95, ad) + rip * 1.1 * smooth(2, 9, e));
      if (m.b > 0) {
        const knoll = Math.max(0, noise(s * 0.0105, 41.7) * 1.5 + 0.12) * smooth(3, 13, e) * (1 - smooth(22, 48, ad));
        p += m.b * (0.75 * smooth(0.9, 4.5, e) + rip * 1.0 * smooth(2, 8, e) + knoll * 11 - 26 * smooth(30, 150, ad));
        o.rock = Math.max(o.rock, m.b * smooth(0.25, 0.6, knoll));
      }
      if (m.c > 0) {
        const H = 9.5 + 9 * noise(s * 0.012, 77.3) + 4 * noise(s * 0.047, 12.9);
        const face = smooth(3.4, 4.6 + H * 0.62, e);
        const broken = ridged(x * 0.09, z * 0.09, 3) * 2.6 + ridged(x * 0.33, z * 0.33, 2) * 0.55;
        p += m.c * (0.22 * smooth(0.8, 3, e) + H * face + broken * smooth(3, 6, e) * (1 - smooth(16, 40, e)) + 0.34 * Math.max(0, e - 9) * (1 - smooth(60, 170, ad) * 0.7));
        o.rock = Math.max(o.rock, m.c * smooth(2.6, 4.4, e) * (1 - smooth(10 + H * 0.5, 22 + H * 0.6, e)));
      }
    } else {
      if (m.a > 0) p += m.a * (0.25 * smooth(1, 3, e) - 0.05 * Math.max(0, e - 3.5) - 15 * smooth(18, 100, ad) + rip * 0.8 * smooth(2, 9, e));
      if (m.b > 0) p += m.b * (0.42 * smooth(0.9, 3.6, e) + rip * 0.7 * smooth(2, 8, e) - 0.05 * Math.max(0, e - 5) - 20 * smooth(16, 120, ad));
      if (m.c > 0) p += m.c * (0.18 * smooth(0.8, 2.6, e) + rip * 0.7 * smooth(2, 8, e) - 0.10 * Math.max(0, e - 4) - 7 * smooth(14, 70, ad));
    }
    return p;
  }

  /** Inverse distance weighted road level, smooth enough to keep on a 16 m lattice. */
  level(x, z) {
    const i = Math.floor(x / 16);
    const j = Math.floor(z / 16);
    const at = (a, b) => {
      const key = a * 65536 + b;
      let v = this.levels.get(key);
      if (v === undefined) {
        const t = this.track;
        let sw = 0;
        let sy = 0;
        for (let n = 0; n < t.cn; n += 2) {
          const q = (t.cx[n] - a * 16) ** 2 + (t.cz[n] - b * 16) ** 2 + 900;
          const w = 1 / (q * Math.sqrt(q));
          sw += w;
          sy += w * t.cy[n];
        }
        this.levels.set(key, (v = sy / sw));
      }
      return v;
    };
    const u = x / 16 - i;
    const v = z / 16 - j;
    return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
  }

  /** Height of the ground, with trails and built places levelled into it. */
  height(x, z) {
    let y = this.natural(x, z);
    const o = this.info;
    o.trail = o.pad = o.sand = 0;
    for (const p of this.pads) {
      const { d, y: flat } = reach(p, x, z);
      if (d > p.soft || (p.side && p.side * o.d < 0)) continue;
      const w = (1 - smooth(0, p.soft, d)) * smooth(ROAD.half + 0.4, ROAD.half + 7, Math.abs(o.d));
      // a beach runs out into the water instead of ending level
      y = lerp(y, p.sand ? clamp(o.coast * 0.075 - 0.4, -5, p.y) : flat, w);
      o.rock *= 1 - w;
      if (p.sand) o.sand = Math.max(o.sand, w);
      else o.pad = Math.max(o.pad, w);
    }
    if (this.trails) {
      const q = this.trails.near(x, z);
      if (q) {
        const w = (1 - smooth(4.5, 17, q.dist)) * smooth(ROAD.half + 0.6, ROAD.half + 9, Math.abs(o.d));
        y = lerp(y, q.y, w);
        o.rock *= 1 - w;
        o.trail = 1 - smooth(q.half, q.half + 1.6, q.dist);
      }
    }
    o.h = y;
    return y;
  }

  /** The land as shaped by one stretch of road, given its closest coarse node. */
  beside(x, z, bi) {
    const t = this.track;
    const o = this.info;
    const c = bi * t.step;
    let best = Infinity;
    let j = 0;
    for (let n = c - 8; n <= c + 8; n++) {
      const i = n < 0 ? n + t.n - 1 : n > t.n - 1 ? n - t.n + 1 : n;
      const q = (t.x[i] - x) ** 2 + (t.z[i] - z) ** 2;
      if (q < best) {
        best = q;
        j = i;
      }
    }
    const h = t.h[j];
    const dx = x - t.x[j];
    const dz = z - t.z[j];
    const fx = Math.sin(h);
    const fz = -Math.cos(h);
    const along = clamp(dx * fx + dz * fz, -1.5, 1.5);
    const across = dx * -fz + dz * fx;
    const side = across < 0 ? -1 : 1;
    const dist = Math.sqrt(best);
    const ad = Math.abs(across) > 20 ? dist : Math.max(Math.abs(across), dist > 6 ? dist * 0.98 : 0);
    o.s = t.wrap(j + along);
    o.d = ad * side;
    o.dist = dist;
    o.rock = 0;
    const edge = Math.min(ad, ROAD.half);
    const surf = t.y[j] - along * t.g[j] + t.bank[j] * side * edge - 0.012 * edge;
    if (ad <= ROAD.half) return surf;
    const p = this.shoulder(side, o.s, ad - ROAD.half, ad, t.mix(o.s, this.mix), x, z);
    const u = smooth(18, 150, ad);
    return (u > 0 ? lerp(surf, this.level(x, z), u) : surf) + p * (1 - 0.35 * smooth(180, 420, ad));
  }

  natural(x, z) {
    const t = this.track;
    const o = this.info;
    let best = Infinity;
    let bi = 0;
    const list = t.around(x, z);
    for (const i of list) {
      const q = (t.cx[i] - x) ** 2 + (t.cz[i] - z) ** 2;
      if (q < best) {
        best = q;
        bi = i;
      }
    }
    // another stretch of road about as close: the land between the two belongs to both
    let next = Infinity;
    let ni = -1;
    for (const i of list) {
      const apart = Math.abs(i - bi);
      if (Math.min(apart, t.cn - apart) < 20) continue;
      const q = (t.cx[i] - x) ** 2 + (t.cz[i] - z) ** 2;
      if (q < next) {
        next = q;
        ni = i;
      }
    }
    let share = 0;
    let other = 0;
    let otherRock = 0;
    if (ni >= 0) {
      share = 0.5 * (1 - smooth(0, SHARE, Math.sqrt(next) - Math.sqrt(best)));
      if (share > 0) {
        other = this.beside(x, z, ni);
        otherRock = o.rock;
      }
    }
    let y = this.beside(x, z, bi);
    const ad = Math.abs(o.d);
    if (ad <= ROAD.half) {
      o.h = y - 0.06;
      return o.h;
    }
    if (share > 0) {
      y = lerp(y, other, share);
      o.rock = lerp(o.rock, otherRock, share);
    }
    const far = smooth(8, 90, ad);
    y += fbm(x * 0.018, z * 0.018, 4) * 5.5 * far + noise(x * 0.16, z * 0.16) * 0.28 * smooth(5, 14, ad);
    // hills behind, growing with distance from the road
    const co = this.coast(x, z);
    o.coast = co;
    const inland = clamp(smooth(-140, -900, z) + smooth(-520, 500, x) * 0.95 + smooth(120, 700, co) * 0.25);
    const hill = smooth(90, 1250, ad) * inland;
    if (hill > 0) y += hill * (ridged(x * 0.00095 + 4.2, z * 0.00095, 4) * 330 + ridged(x * 0.0038 + 1.7, z * 0.0038, 4) * 78 + fbm(x * 0.009, z * 0.009, 4) * 30);
    y += smooth(60, 260, ad) * (ridged(x * 0.0052, z * 0.0052, 4) - 0.35) * 34 * (0.35 + 0.65 * inland);
    // folds and gullies on the slopes just behind the road
    const fold = smooth(26, 150, ad) * inland;
    if (fold > 0) y += fold * ((ridged(x * 0.0092 + 2.1, z * 0.0092, 3) - 0.42) * 30 + (ridged(x * 0.021, z * 0.021 + 6.4, 2) - 0.4) * 9);
    // sea cliffs
    const cl = co + noise(x * 0.05, z * 0.05) * 9;
    const land = smooth(-3, 46, cl) * 0.62 + smooth(10, 210, cl) * 0.38;
    if (land < 1) {
      const floor = -4 + Math.max(-26, Math.min(0, cl * 0.12));
      const yy = lerp(floor, y, land);
      if (cl < 70 && cl > -14) o.rock = Math.max(o.rock, smooth(70, 30, cl));
      y = yy + (cl > -25 && cl < 26 ? ridged(x * 0.045, z * 0.045, 3) * 7 * smooth(-25, 0, cl) * smooth(26, 4, cl) : 0);
    }
    o.h = y;
    return y;
  }

  build(textures, onProgress) {
    this.material = terrainMaterial(textures);
    const group = new THREE.Group();
    group.name = 'terrain';
    this.ribbon(group);
    onProgress?.(0.5);
    this.grid(group);
    this.horizon(group);
    group.add(this.ranges(textures.ridges));
    group.traverse((m) => {
      if (m.isMesh) {
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
      }
    });
    return group;
  }

  /** Strip of dense ground that follows both road edges. */
  ribbon(group) {
    const t = this.track;
    const rows = Math.floor((t.n - 1) / ROW) + 1;
    const nc = COLS.length;
    const f = {};
    for (const side of [-1, 1]) {
      const pos = new Float32Array(rows * nc * 3);
      const mixA = new Float32Array(rows * nc * 3);
      for (let r = 0; r < rows; r++) {
        t.at(r * ROW, f);
        // keep the strip from folding over itself on the inside of tight bends
        let kmax = 0;
        for (let q = -12; q <= 12; q += 3) kmax = Math.max(kmax, t.k[clamp(r * ROW + q, 0, t.n - 1)] * side);
        const lim = kmax > 0.004 ? 0.93 / kmax : 1e9;
        for (let c = 0; c < nc; c++) {
          const d = Math.min(COLS[c], lim) * side;
          const i = (r * nc + c) * 3;
          const x = f.x + f.rx * d;
          const z = f.z + f.rz * d;
          let y = this.height(x, z);
          if (c === nc - 1) y -= 2.2;
          pos[i] = x;
          pos[i + 1] = y;
          pos[i + 2] = z;
          mixA[i] = this.info.rock;
          mixA[i + 1] = this.dirt(this.info);
          mixA[i + 2] = this.green(x, z, this.info);
        }
      }
      const nor = gridNormals(pos, nc, rows);
      const A = new THREE.BufferAttribute(pos, 3);
      const N = new THREE.BufferAttribute(nor, 3);
      const M = new THREE.BufferAttribute(mixA, 3);
      const per = 40;
      for (let r0 = 0; r0 < rows - 1; r0 += per) {
        const r1 = Math.min(rows - 1, r0 + per);
        const idx = [];
        for (let r = r0; r < r1; r++) {
          for (let c = 0; c < nc - 1; c++) {
            const a = r * nc + c;
            const b = a + 1;
            const d = a + nc;
            const e = d + 1;
            if (side > 0) idx.push(a, b, d, b, e, d);
            else idx.push(a, d, b, b, d, e);
          }
        }
        this.addChunk(group, A, N, M, idx, true);
      }
    }
  }

  addChunk(group, A, N, M, idx, cast) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', A);
    g.setAttribute('normal', N);
    g.setAttribute('aMix', M);
    g.setIndex(idx);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const i of idx) box.expandByPoint(v.fromBufferAttribute(A, i));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, this.material);
    m.castShadow = cast;
    group.add(m);
    return m;
  }

  dirt(o) {
    if (o.sand > 0.02) return 1 + clamp(o.sand * 1.4 - 0.2) * (1 - 0.3 * o.trail);
    const e = Math.abs(o.d) - ROAD.half;
    const w = 1.1 + 0.8 * noise(o.s * 0.09, o.d > 0 ? 3 : 9) + 0.5 * noise(o.s * 0.37, 5);
    const m = this.track.mix(o.s, this.mix);
    return clamp((1 - smooth(w * 0.6, w + 1.4, e)) + m.c * (o.d > 0 ? 0.75 * (1 - smooth(5, 16, e)) : 0.15) + o.rock * 0.2 + smooth(0.55, 0.95, o.pad));
  }

  green(x, z, o) {
    const m = this.track.mix(o.s, this.mix);
    const ad = Math.abs(o.d);
    return clamp(0.32 + fbm(x * 0.012 + 40, z * 0.012, 3) * 1.1 + m.a * 0.12 + m.c * 0.20 - smooth(30, 0, ad) * 0.35);
  }

  /** Fine tiles close to the road, coarse tiles further out. */
  grid(group) {
    const { x0, z0, nx, nz } = this.bounds;
    const block = 5; // coarse tiles are merged into 5x5 groups
    const buckets = new Map();
    for (let cz = 0; cz < nz; cz++) {
      for (let cx = 0; cx < nx; cx++) {
        const x = x0 + cx * CHUNK;
        const z = z0 + cz * CHUNK;
        const fine = (i, j) => this.isFine(cx + i, cz + j);
        if (fine(0, 0)) this.tile(group, x, z, FINE, true, [!fine(-1, 0), !fine(1, 0), !fine(0, -1), !fine(0, 1)]);
        else {
          const co = this.coast(x + CHUNK / 2, z + CHUNK / 2);
          if (co < -260) continue;
          const key = `${Math.floor(cx / block)},${Math.floor(cz / block)}`;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push([x, z]);
        }
      }
    }
    for (const list of buckets.values()) this.coarse(group, list);
  }

  /** Tiles near a road, a trail or a built place are drawn finely. */
  isFine(cx, cz) {
    const key = cx * 4096 + cz;
    let v = this.fine.get(key);
    if (v === undefined) {
      const x = this.bounds.x0 + (cx + 0.5) * CHUNK;
      const z = this.bounds.z0 + (cz + 0.5) * CHUNK;
      v = this.track.nearest(x, z, (this.near ??= {})).dist < 150 || !!this.trails?.close(x, z, 75) || this.pads.some((p) => reach(p, x, z).d < 90);
      this.fine.set(key, v);
    }
    return v;
  }

  /** Height of the drawn mesh. Far tiles are coarse, so whatever stands out there must stand on the facets, not on the formula. */
  ground(x, z) {
    const { x0, z0 } = this.bounds;
    const fine = this.isFine(Math.floor((x - x0) / CHUNK), Math.floor((z - z0) / CHUNK));
    const step = fine ? FINE : COARSE;
    const i = Math.floor((x - x0) / step);
    const j = Math.floor((z - z0) / step);
    const u = (x - x0) / step - i;
    const v = (z - z0) / step - j;
    const h = (a, b) => {
      const key = ((i + a) * 4096 + j + b) * 2 + (fine ? 1 : 0);
      let y = this.verts.get(key);
      if (y === undefined) this.verts.set(key, (y = this.height(x0 + (i + a) * step, z0 + (j + b) * step)));
      return y;
    };
    // the two triangles of a cell share the edge from its far left to its near right corner
    if (u + v <= 1) return h(0, 0) + (h(1, 0) - h(0, 0)) * u + (h(0, 1) - h(0, 0)) * v;
    return h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - u) + (h(1, 0) - h(1, 1)) * (1 - v);
  }

  /** `seams` marks the west, east, north and south edges that meet a coarse tile. */
  tile(group, x0, z0, step, sink, seams) {
    const n = CHUNK / step + 1;
    const w = n + 2;
    const pos = new Float32Array(w * w * 3);
    const mix = new Float32Array(w * w * 3);
    let minAd = 1e9;
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 3;
        // the outer ring is folded down into a skirt after normals are known
        const x = x0 + (i - 1) * step;
        const z = z0 + (j - 1) * step;
        let y = this.height(x, z);
        const ad = Math.abs(this.info.d);
        minAd = Math.min(minAd, this.info.dist);
        if (sink) y -= smooth(35, 25, ad) * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
        mix[k] = this.info.rock;
        const e = this.dirt(this.info);
        mix[k + 1] = e > 1 ? e : Math.max(e * 0.5, this.info.pad > 0.55 ? e * 0.6 : 0);
        mix[k + 2] = this.green(x, z, this.info);
      }
    }
    // follow the straight edges of a coarse neighbour, or the sky shows through the seam
    const r = COARSE / step;
    const stitch = (at) => {
      for (let i = 0; i < n - 1; i++) {
        const o = Math.floor(i / r) * r;
        if (i !== o) pos[at(i)] = lerp(pos[at(o)], pos[at(o + r)], (i - o) / r);
      }
    };
    if (seams[0]) stitch((i) => ((i + 1) * w + 1) * 3 + 1);
    if (seams[1]) stitch((i) => ((i + 1) * w + n) * 3 + 1);
    if (seams[2]) stitch((i) => (w + i + 1) * 3 + 1);
    if (seams[3]) stitch((i) => (n * w + i + 1) * 3 + 1);
    const nor = gridNormals(pos, w, w);
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        if (i > 0 && j > 0 && i < w - 1 && j < w - 1) continue;
        const k = (j * w + i) * 3;
        const ii = clamp(i, 1, w - 2);
        const jj = clamp(j, 1, w - 2);
        const s = (jj * w + ii) * 3;
        pos[k] = pos[s];
        pos[k + 1] = pos[s + 1] - 9;
        pos[k + 2] = pos[s + 2];
        for (let a = 0; a < 3; a++) nor[k + a] = nor[s + a];
      }
    }
    const idx = [];
    for (let j = 0; j < w - 1; j++) {
      for (let i = 0; i < w - 1; i++) {
        const a = j * w + i;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    }
    this.addChunk(group, new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(nor, 3), new THREE.BufferAttribute(mix, 3), idx, false);
  }

  coarse(group, list) {
    const pos = [];
    const nor = [];
    const mix = [];
    const idx = [];
    const n = CHUNK / COARSE + 1;
    const w = n + 2;
    for (const [x0, z0] of list) {
      const p = new Float32Array(w * w * 3);
      const base = pos.length / 3;
      for (let j = 0; j < w; j++) {
        for (let i = 0; i < w; i++) {
          const k = (j * w + i) * 3;
          p[k] = x0 + (i - 1) * COARSE;
          p[k + 2] = z0 + (j - 1) * COARSE;
          p[k + 1] = this.height(p[k], p[k + 2]);
          if (i > 0 && j > 0 && i < w - 1 && j < w - 1) {
            pos.push(p[k], p[k + 1], p[k + 2]);
            mix.push(this.info.rock, 0, this.green(p[k], p[k + 2], this.info));
          }
        }
      }
      const N = gridNormals(p, w, w);
      for (let j = 1; j < w - 1; j++) for (let i = 1; i < w - 1; i++) for (let a = 0; a < 3; a++) nor.push(N[(j * w + i) * 3 + a]);
      for (let j = 0; j < n - 1; j++) {
        for (let i = 0; i < n - 1; i++) {
          const a = base + j * n + i;
          idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
        }
      }
    }
    const B = (a) => new THREE.BufferAttribute(new Float32Array(a), 3);
    this.addChunk(group, B(pos), B(nor), B(mix), idx, false);
  }

  /** Photo of hazy coastal ranges, bright toward the sun, standing behind the modelled hills. */
  ranges(map) {
    const cx = (this.bounds.x0 + this.bounds.x1) / 2;
    const cz = (this.bounds.z0 + this.bounds.z1) / 2;
    const R = 9400;
    const seg = 48;
    const pos = [];
    const uv = [];
    const idx = [];
    // two spans, the second mirrored so they join without a seam
    for (const [from, to, flip] of [[272, 366, 0], [366, 460, 1]]) {
      const b = pos.length / 3;
      for (let i = 0; i <= seg; i++) {
        const u = i / seg;
        const a = (lerp(from, to, u) * Math.PI) / 180;
        for (const v of [0, 1]) {
          pos.push(cx + Math.sin(a) * R, -420 + v * 2450, cz - Math.cos(a) * R);
          uv.push(flip ? 1 - u : u, v);
        }
        if (i) idx.push(b + i * 2 - 2, b + i * 2, b + i * 2 - 1, b + i * 2, b + i * 2 + 1, b + i * 2 - 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.color.setRGB(1.25, 1.22, 1.22);
    inject(mat, {
      key: 'ranges',
      vPars: 'varying float vSpan;',
      fPars: 'varying float vSpan;',
      vert: { begin_vertex: 'vSpan = uv.x;' },
      // the photo brings its own haze, only a little of ours on top
      frag: {
        map_fragment: 'diffuseColor.a *= smoothstep(0.0, 0.16, vSpan);',
        fog_fragment: `/* #include <fog_fragment> */
          vec3 fogRay = inverseTransformDirection(normalize(vFogPos), viewMatrix);
          gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, cameraPosition, fogRay, 1500.0, fogDensity);`,
      },
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.name = 'ranges';
    return m;
  }

  /** Mountain ranges out to the horizon. */
  horizon(group) {
    const cx = (this.bounds.x0 + this.bounds.x1) / 2;
    const cz = (this.bounds.z0 + this.bounds.z1) / 2;
    const A = 420;
    const R = [820, 950, 1100, 1270, 1470, 1700, 1960, 2140, 2350, 2750, 3200, 3700, 4300, 5000, 5800, 6700, 7800, 9200, 11000, 13500];
    const pos = new Float32Array(A * R.length * 3);
    const mix = new Float32Array(A * R.length * 3);
    for (let r = 0; r < R.length; r++) {
      for (let a = 0; a < A; a++) {
        const th = (a / A) * Math.PI * 2;
        const x = cx + Math.sin(th) * R[r];
        const z = cz - Math.cos(th) * R[r];
        const deg = (a / A) * 360;
        // land from west-north-west clockwise round to south-east; open sea elsewhere
        const land = Math.max(smooth(266, 290, deg), 1 - smooth(92, 118, deg));
        const lift = smooth(1400, 4400, R[r]);
        // the big range that closes the view of the oak road, north of the setting sun
        const wall = smooth(268, 288, deg) * (1 - smooth(338, 360, deg)) * smooth(1500, 2700, R[r]) * (1 - smooth(4200, 7000, R[r]));
        const peaks = Math.pow(ridged(x * 0.00021, z * 0.00021 + 7.7, 5), 1.25) * 1150 + fbm(x * 0.0011, z * 0.0011, 3) * 130;
        let y = -30 + land * (90 + (lift * (peaks * 0.42 + 40) + 0.2 * wall * (300 + 420 * smooth(272, 322, deg) + 250 * ridged(x * 0.0011, z * 0.0011, 5) + 120 * noise(x * 0.0009, z * 0.0009))) * (1 - 0.35 * smooth(7000, 13500, R[r])));
        // near rings repeat the detailed land just underneath it, then hand over to the ranges
        const out = smooth(1700, 3200, R[r]);
        // well inside the drawn tiles they stay deep below, or they would show in the valleys
        const { x0, z0, x1, z1 } = this.bounds;
        const deep = 90 * smooth(60, 260, Math.min(x - x0, x1 - x, z - z0, z1 - z));
        if (out < 1) y = lerp(this.height(x, z) - deep - 14 * (1 - smooth(1300, 2000, R[r])), y, out);
        const i = (r * A + a) * 3;
        pos[i] = x;
        pos[i + 1] = y;
        pos[i + 2] = z;
        mix[i + 2] = clamp(0.4 + noise(x * 0.001, z * 0.001));
      }
    }
    const idx = [];
    const nor = new Float32Array(pos.length);
    const g = new THREE.BufferGeometry();
    for (let r = 0; r < R.length - 1; r++) {
      for (let a = 0; a < A; a++) {
        const p = r * A + a;
        const q = r * A + ((a + 1) % A);
        const hi = Math.max(pos[p * 3 + 1], pos[q * 3 + 1], pos[(p + A) * 3 + 1], pos[(q + A) * 3 + 1]);
        if (hi < -20) continue;
        idx.push(p, q, p + A, q, q + A, p + A);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aMix', new THREE.BufferAttribute(mix, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.material);
    m.frustumCulled = false;
    m.name = 'horizon';
    group.add(m);
  }
}

/** Smooth normals of a regular vertex grid, w columns per row. */
function gridNormals(pos, w, rows) {
  const nor = new Float32Array(pos.length);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < w; i++) {
      const l = (j * w + Math.max(0, i - 1)) * 3;
      const r = (j * w + Math.min(w - 1, i + 1)) * 3;
      const u = (Math.max(0, j - 1) * w + i) * 3;
      const d = (Math.min(rows - 1, j + 1) * w + i) * 3;
      const ax = pos[r] - pos[l];
      const ay = pos[r + 1] - pos[l + 1];
      const az = pos[r + 2] - pos[l + 2];
      const bx = pos[d] - pos[u];
      const by = pos[d + 1] - pos[u + 1];
      const bz = pos[d + 2] - pos[u + 2];
      let nx = by * az - bz * ay;
      let ny = bz * ax - bx * az;
      let nz = bx * ay - by * ax;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const m = Math.hypot(nx, ny, nz) || 1;
      const k = (j * w + i) * 3;
      nor[k] = nx / m;
      nor[k + 1] = ny / m;
      nor[k + 2] = nz / m;
    }
  }
  return nor;
}

function terrainMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, map: tex.grass });
  return inject(mat, {
    key: 'terrain',
    uniforms: { tDirt: { value: tex.dirt }, tRock: { value: tex.rock }, tRockN: { value: tex.rockN }, tDirtN: { value: tex.dirtN }, tHills: { value: tex.hills } },
    vPars: 'attribute vec3 aMix;\nvarying vec3 vMix;\nvarying vec3 vWp;\nvarying vec3 vWn;',
    vert: {
      begin_vertex: 'vMix = aMix; vWp = position; vWn = normal;',
    },
    fPars: /* glsl */ `
      uniform sampler2D tDirt; uniform sampler2D tRock; uniform sampler2D tRockN; uniform sampler2D tDirtN; uniform sampler2D tHills;
      vec2 tCrown;
      varying vec3 vMix; varying vec3 vWp; varying vec3 vWn;
      float th21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float tn(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(th21(i), th21(i + vec2(1, 0)), f.x), mix(th21(i + vec2(0, 1)), th21(i + vec2(1, 1)), f.x), f.y);
      }
      // plant height of the hillside photo, 0 bare ground to 1 tree tops
      float plants(vec2 uv) { return clamp((texture2D(tHills, uv).a - 0.36) / 0.6, 0.0, 1.0); }
      // the photo from above, turned and shifted from patch to patch so it never shows its tiles
      vec2 hillUv(vec2 p, float k) { return k > 0.5 ? vec2(-p.y, p.x) * 0.87 + 0.37 : p; }
      vec4 hillside(vec2 p, float k) {
        vec2 uv = hillUv(p, k);
        vec4 c = texture2D(tHills, uv);
        // relief and shade of the crowns, lit from the low sun in the west
        vec2 ex = hillUv(p + vec2(0.010, 0.0), k), ez = hillUv(p + vec2(0.0, 0.010), k);
        float h = plants(uv);
        tCrown = vec2(h - plants(ex), h - plants(ez));
        float occ = max(0.0, plants(hillUv(p - vec2(0.030, 0.0), k)) - h);
        // ground right beside a bush lies in its shade: no bright rims
        float around = clamp((texture2D(tHills, uv, 3.0).a - 0.36) / 0.6, 0.0, 1.0);
        c.rgb *= (1.0 - 0.45 * occ) * (1.0 - 0.45 * smoothstep(0.05, 0.55, around) * (1.0 - h));
        return vec4(c.rgb, h);
      }
      float tRockAmt; float tDirtAmt; float tSandAmt; vec2 tUvR; float tHillAmt;`,
    frag: {
      map_fragment: `/* #include <map_fragment> */
        float camD = length(vFogPos);
        vec3 wn = normalize(vWn);
        float slope = 1.0 - wn.y;
        float nA = tn(vWp.xz * 0.11), nB = tn(vWp.xz * 0.9 + 40.0), nC = tn(vWp.xz * 0.013 + 9.0);
        tRockAmt = clamp(smoothstep(0.35, 0.65, vMix.x + (nB - 0.5) * 0.7) * smoothstep(0.02, 0.10, slope) + smoothstep(0.42, 0.60, slope + (nA - 0.5) * 0.16 - 0.26 * smoothstep(120.0, 420.0, camD)), 0.0, 1.0);
        tDirtAmt = smoothstep(0.32, 0.66, vMix.y + (nB - 0.5) * 0.55 + (nA - 0.5) * 0.35);
        vec2 uvG = vWp.xz * 0.31;
        vec3 cg = texture2D(map, uvG).rgb;
        vec3 cg2 = texture2D(map, vWp.zx * 0.057 + 0.3).rgb;
        float fade = smoothstep(18.0, 90.0, camD);
        vec3 straw = mix(vec3(0.60, 0.43, 0.205), vec3(0.72, 0.555, 0.30), nA);
        straw = mix(straw, vec3(0.44, 0.35, 0.17), smoothstep(0.45, 0.85, nC) * 0.75);
        float lum = mix(dot(cg, vec3(0.33)), dot(cg2, vec3(0.33)), 0.35 + 0.35 * fade);
        vec3 grass = straw * (0.30 + lum * 2.7) * 0.62;
        grass *= mix(vec3(1.0), vec3(0.98, 0.76, 0.46), smoothstep(60.0, 260.0, camD));
        grass = mix(grass, vec3(0.115, 0.118, 0.045) * (0.6 + lum * 2.0), smoothstep(0.55, 0.95, vMix.z + (nB - 0.5) * 0.5) * 0.65);
        vec3 dirt = texture2D(tDirt, vWp.xz * 0.36).rgb * vec3(1.25, 1.12, 0.98);
        dirt *= mix(vec3(1.0), 0.45 + 2.4 * texture2D(tDirt, vWp.zx * 0.047 + 0.3).ggg, 0.6 * smoothstep(8.0, 40.0, camD));
        tSandAmt = smoothstep(1.05, 1.75, vMix.y + (nB - 0.5) * 0.3);
        vec3 sand = mix(vec3(0.70, 0.555, 0.375), vec3(0.79, 0.65, 0.46), nA) * (0.97 + 0.22 * dot(dirt, vec3(0.5)));
        sand *= mix(0.52, 1.0, smoothstep(0.35, 1.3, vWp.y + (nA - 0.5) * 0.5));
        dirt = mix(dirt, sand, tSandAmt);
        tRockAmt *= 1.0 - tSandAmt;
        vec3 aw = abs(wn);
        tUvR = (aw.x > aw.z ? vWp.zy : vWp.xy) * 0.145;
        if (aw.y > 0.78) tUvR = vWp.xz * 0.145;
        vec3 tw = aw * aw * aw * aw;
        tw /= tw.x + tw.y + tw.z;
        // far away a small tile reads as woven cloth, so grow it with distance
        float grow = smoothstep(45.0, 130.0, camD);
        vec3 wq = vWp * 0.145;
        vec3 rk = texture2D(tRock, wq.zy).rgb * tw.x + texture2D(tRock, wq.xz).rgb * tw.y + texture2D(tRock, wq.xy).rgb * tw.z;
        wq = vWp.zyx * vec3(0.041, 0.027, 0.036) + 0.7;
        rk = mix(rk, texture2D(tRock, wq.zy).rgb * tw.z + texture2D(tRock, wq.xz).rgb * tw.y + texture2D(tRock, wq.xy).rgb * tw.x, grow);
        wq = vWp * 0.0113 + 0.4;
        vec3 rl = texture2D(tRock, wq.zy).rgb * tw.x + texture2D(tRock, wq.xz).rgb * tw.y + texture2D(tRock, wq.xy).rgb * tw.z;
        rk *= mix(0.74, 1.22, smoothstep(0.28, 0.62, rl.g));
        rk = mix(vec3(dot(rk, vec3(0.34))), rk, 0.86) * vec3(1.02, 0.98, 0.90) * 0.98;
        rk *= mix(0.72, 1.08, smoothstep(0.2, 0.75, tn(vec2(vWp.y * 1.1 + nA * 2.0, vWp.x * 0.05 + vWp.z * 0.05) * 1.7)));
        vec3 alb = mix(grass, dirt, tDirtAmt);
        alb = mix(alb, rk, tRockAmt);
        tCrown = vec2(0.0);
        tHillAmt = smoothstep(38.0, 110.0, camD) * (1.0 - tRockAmt) * (1.0 - tSandAmt);
        if (tHillAmt > 0.0) {
          float big = smoothstep(900.0, 2200.0, camD);
          vec2 p = vWp.xz * mix(0.0060, 0.0021, step(0.5, big));
          float pick = smoothstep(0.44, 0.56, tn(vWp.xz * mix(0.011, 0.0035, step(0.5, big)) + 3.0));
          vec4 h = hillside(p, step(0.5, pick));
          vec3 hill = mix(vec3(dot(h.rgb, vec3(0.34))), h.rgb, 0.92) * vec3(1.06, 0.98, 0.78);
          hill += h.w * vec3(0.040, 0.032, 0.010);
          hill *= mix(0.86, 1.12, nC);
          alb = mix(alb, hill, tHillAmt);
        }
        // the far ranges lose their straw colour to brush and shade
        alb = mix(alb, vec3(dot(alb, vec3(0.34))) * vec3(0.98, 0.88, 0.74), smoothstep(900.0, 2600.0, camD) * 0.6);
        diffuseColor.rgb = alb;`,
      roughnessmap_fragment: 'roughnessFactor = mix(0.97, 0.86, tRockAmt);',
      normal_fragment_maps: `
        {
          float nf = 1.0 - smoothstep(25.0, 160.0, camD);
          vec3 nd = texture2D(tDirtN, vWp.xz * 0.36).xyz * 2.0 - 1.0;
          vec3 nr = texture2D(tRockN, tUvR).xyz * 2.0 - 1.0;
          vec2 g = mix(nd.xy * (0.35 + tDirtAmt * 0.6) * nf, nr.xy * mix(0.9, 1.35, nf), tRockAmt);
          vec3 T = aw.y > 0.78 ? vec3(1, 0, 0) : (aw.x > aw.z ? vec3(0, 0, 1) : vec3(1, 0, 0));
          vec3 B = aw.y > 0.78 ? vec3(0, 0, -1) : vec3(0, 1, 0);
          // folds too small for the mesh keep far slopes from looking smooth
          float ff = smoothstep(70.0, 260.0, camD) * 0.42 * (1.0 - 0.8 * smoothstep(700.0, 2200.0, camD));
          vec2 fp = vWp.xz * 0.030;
          float f0 = tn(fp) + 0.5 * tn(fp * 2.3);
          vec3 fold = vec3(f0 - tn(fp + vec2(0.35, 0.0)) - 0.5 * tn((fp + vec2(0.35, 0.0)) * 2.3), 0.0, f0 - tn(fp + vec2(0.0, 0.35)) - 0.5 * tn((fp + vec2(0.0, 0.35)) * 2.3));
          vec3 crown = vec3(tCrown.x, 0.0, tCrown.y) * 0.38 * tHillAmt;
          vec3 wnn = normalize(wn + (T * g.x + B * g.y) + fold * ff + crown);
          normal = normalize((viewMatrix * vec4(wnn, 0.0)).xyz);
        }`,
    },
  });
}
