import * as THREE from 'three';
import { batch, straw } from './foliage.js';
import { clamp, fbm, noise, rng } from './util.js';

const CELL = 14;
const POOL = 36;

/** Plants that follow a rider who leaves the road: grass underfoot, real trees in place of far cards. */
export class Meadow {
  constructor(foliage, terrain, quality) {
    this.foliage = foliage;
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'meadow';
    this.R = [26, 40, 54][quality.level];
    this.per = Math.round(CELL * CELL * 1.7 * quality.grass);
    this.cells = new Map();
    this.wide = [42, 60, 85][quality.level];
    this.up = new Set();
    this.wait = 0;
    const blank = Array.from({ length: POOL }, () => ({ x: 0, y: 0, z: 0, scale: 1, yaw: 0, tint: 0, seed: 0, w: 1 }));
    this.pool = [0, 1].map((k) => {
      const parts = [batch(foliage.geo.leaf[k], foliage.mats.leaf, blank, 3, true), ...foliage.geo.trunk[k].map((g, i) => batch(g.userData.lo, foliage.trunkMats[k][i], blank, 3, true))];
      for (const m of parts) {
        m.frustumCulled = false;
        m.visible = false;
        this.group.add(m);
      }
      return parts;
    });
  }

  grow(cx, cz) {
    const { terrain: T } = this;
    const rand = rng(cx * 7919 + cz * 104729 + 17);
    const items = [];
    for (let i = 0; i < this.per; i++) {
      const x = (cx + rand()) * CELL;
      const z = (cz + rand()) * CELL;
      const [a, b, c, d] = [rand(), rand(), rand(), rand()];
      T.height(x, z);
      const o = T.info;
      const ad = Math.abs(o.d);
      // the verge of the road has its own grass
      if (ad < 19 || o.coast < 6 || o.trail > 0.05 || o.pad > 0.4 || o.sand > 0.25 || (o.rock > 0.3 && a < o.rock * 1.1)) continue;
      const clump = fbm(x * 0.09, z * 0.09, 3);
      if (b > 0.62 + clump * 1.5) continue;
      const y = T.ground(x, z);
      const gx = T.ground(x + 1, z) - y;
      const gz = T.ground(x, z + 1) - y;
      const l = Math.hypot(gx, 1, gz);
      if (1 / l < 0.72) continue;
      const green = noise(x * 0.05 + 9, z * 0.05) > 0.28;
      items.push({ x, y: y - 0.06, z, scale: (0.5 + 0.5 * c) * (1 + clump * 0.5), yaw: d * 6.28, tint: clamp(0.5 + clump * 0.8 + (c - 0.5) * 0.7 - (green ? 0.35 : 0)), seed: a, w: straw(rand, green), up: [-gx / l, 1 / l, -gz / l] });
    }
    if (!items.length) return null;
    const m = batch(this.foliage.geo.grassFar, this.foliage.mats.grass, items, 0.9, false);
    this.group.add(m);
    return m;
  }

  /** `all` fills the whole circle at once, after a jump to another place. */
  update(cam, dt, on, all) {
    if (!on) {
      if (this.cells.size || this.up.size) this.clear();
      return;
    }
    const cx = Math.floor(cam.x / CELL);
    const cz = Math.floor(cam.z / CELL);
    const r = Math.ceil(this.R / CELL);
    const far = (key, i, j) => Math.hypot((i + 0.5) * CELL - cam.x, (j + 0.5) * CELL - cam.z);
    for (const [key, c] of this.cells) {
      if (far(key, c.i, c.j) < this.R + CELL * 1.6) continue;
      if (c.m) {
        this.group.remove(c.m);
        c.m.geometry.dispose();
      }
      this.cells.delete(key);
    }
    const todo = [];
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        const key = i * 65536 + j;
        const d = far(key, i, j);
        if (d < this.R && !this.cells.has(key)) todo.push([d, key, i, j]);
      }
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, key, i, j] of all ? todo : todo.slice(0, 1)) this.cells.set(key, { i, j, m: this.grow(i, j) });
    this.wait -= dt;
    if (this.wait > 0 && !all) return;
    this.wait = 0.25;
    this.trees(cam);
  }

  trees(cam) {
    const near = [];
    const C = 32;
    const n = Math.ceil(this.wide / C);
    const [cx, cz] = [Math.floor(cam.x / C), Math.floor(cam.z / C)];
    for (let i = cx - n; i <= cx + n; i++) {
      for (let j = cz - n; j <= cz + n; j++) {
        for (const t of this.foliage.cards.get(i * 65536 + j) ?? []) {
          const d = Math.hypot(t.it.x - cam.x, t.it.z - cam.z);
          if (d < this.wide) near.push([d, t]);
        }
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    const pick = [[], []];
    for (const [, t] of near) if (pick[t.kind].length < POOL) pick[t.kind].push(t);
    const next = new Set([...pick[0], ...pick[1]]);
    let same = next.size === this.up.size;
    for (const t of next) same &&= this.up.has(t);
    if (same) return;
    for (const t of this.up) if (!next.has(t)) this.card(t, true);
    for (const t of next) if (!this.up.has(t)) this.card(t, false);
    this.up = next;
    this.pool.forEach((parts, k) => {
      for (const m of parts) {
        const { iA, iB } = m.geometry.attributes;
        pick[k].forEach(({ it }, i) => {
          iA.array.set([it.x, it.y, it.z, it.scale], i * 4);
          iB.array.set([it.yaw, it.tint, it.seed, it.w], i * 4);
        });
        iA.needsUpdate = iB.needsUpdate = true;
        m.geometry.instanceCount = pick[k].length;
        m.visible = pick[k].length > 0;
      }
    });
  }

  card(t, show) {
    const a = t.mesh.geometry.attributes.iA;
    a.array[t.i * 4 + 3] = show ? t.it.scale : 0;
    a.needsUpdate = true;
  }

  clear() {
    for (const c of this.cells.values()) {
      if (!c.m) continue;
      this.group.remove(c.m);
      c.m.geometry.dispose();
    }
    this.cells.clear();
    for (const t of this.up) this.card(t, true);
    this.up.clear();
    for (const parts of this.pool) for (const m of parts) m.visible = false;
  }
}
