import { reach } from './pads.js';
import { lerp, rng } from './util.js';

// The village above the plaza and the pier below the cliffs: where every roof and plank is. village.js draws it.

/** The hillside the village stands on, from its square down to the road: x, z, ground level. */
export const HILL = { id: 'hill', r: 25, soft: 28, side: 1, pts: [[-430, 698, 104], [-417, 672, 101], [-406.7, 640, 95.6], [-393.8, 600, 86.5], [-381, 560, 76.8], [-368, 520, 66.8], [-355.2, 480, 56], [-347.3, 450, 45], [-342, 425, 33], [-340, 408, 24]] };
export const SQUARE = { id: 'top', x: -431, z: 700, r: 14, soft: 16, y: 104 };

const ROOF = 18.2; // metres of roof
const LEAP = 6; // metres of nothing
const ROOFS = 11;

/** Something flat to ride on high above the ground: a roof, a pier, a raft. Its sides are walls. */
export class Deck {
  constructor(o) {
    Object.assign(this, { slope: 0, rise: 0, solid: true, kind: 'deck' }, o);
    this.fx = Math.sin(this.h);
    this.fz = -Math.cos(this.h);
    this.reach = Math.hypot(this.L, this.W) + 0.5;
  }

  /** Height u metres along and v metres across. */
  top(u, v = 0) {
    return this.y + this.slope * u + this.rise * (1 - Math.abs(v) / (this.W / 2));
  }

  at(u, v = 0) {
    return { x: this.x + this.fx * u - this.fz * v, z: this.z + this.fz * u + this.fx * v, y: this.top(u, v) };
  }

  deck(x, z) {
    const dx = x - this.x;
    const dz = z - this.z;
    if (Math.abs(dx) > this.reach || Math.abs(dz) > this.reach) return -Infinity;
    const u = dx * this.fx + dz * this.fz;
    if (u < 0 || u > this.L) return -Infinity;
    const v = -dx * this.fz + dz * this.fx;
    return Math.abs(v) > this.W / 2 ? -Infinity : this.top(u, v);
  }
}

/** The way over the roofs, measured from the first one. */
function line() {
  const P = HILL.pts.slice(1);
  const at = [0];
  for (let i = 1; i < P.length; i++) at.push(at[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return (u) => {
    let i = 0;
    while (i < P.length - 2 && at[i + 1] < u) i++;
    const t = (u - at[i]) / (at[i + 1] - at[i]);
    return { x: lerp(P[i][0], P[i + 1][0], t), z: lerp(P[i][1], P[i + 1][1], t), y: lerp(P[i][2], P[i + 1][2], t) };
  };
}
const facing = (a, b) => Math.atan2(b.x - a.x, a.z - b.z);

export function layTown(terrain, track) {
  const rand = rng(77);
  const at = line();
  const roofs = [];
  const span = (d) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let u = 0; u <= 4; u++) {
      for (let v = -2; v <= 2; v++) {
        const p = d.at((u / 4) * d.L, (v / 4) * d.W);
        const y = terrain.height(p.x, p.z);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    }
    return [lo, hi];
  };
  for (let i = 0; i < ROOFS; i++) {
    const a = at(i * (ROOF + LEAP));
    const b = at(i * (ROOF + LEAP) + ROOF);
    const last = i === ROOFS - 1;
    const y = a.y + (last ? 2.2 : 3);
    const d = new Deck({ x: a.x, z: a.z, h: facing(a, b), L: ROOF, W: 9.4, y, slope: last ? -0.16 : (b.y + 4.2 - y) / ROOF, type: 'roof', tint: i });
    d.base = span(d)[0] - 1;
    roofs.push(d);
  }
  // a gangway from the square onto the first roof
  const first = roofs[0].at(0.1);
  const from = { x: -426.5, z: 692 };
  const way = new Deck({ x: from.x, z: from.z, h: facing(from, first), L: Math.hypot(first.x - from.x, first.z - from.z), W: 4.4, y: SQUARE.y + 0.05, type: 'planks' });
  way.slope = (first.y - way.y) / way.L;
  way.base = way.y - 6;

  // houses along both sides of the street
  const houses = [];
  const end = ROOFS * (ROOF + LEAP);
  for (const [side, row] of [[-1, 0], [1, 0], [-1, 1], [1, 1], [1, 2]]) {
    let u = (side < 0 ? 3 : 9) + row * 5;
    while (u < end - 20 - row * 50) {
      const L = 9 + rand() * 4.5;
      const W = 8 + rand() * 2.4;
      const [a, b] = [at(u), at(u + L)];
      const h = facing(a, b);
      const off = side * (4.7 + 5.6 + W / 2 + rand() * 1.6 + row * 15.5);
      const flat = rand() < 0.42;
      const d = new Deck({ x: a.x - -Math.cos(h) * off, z: a.z + Math.sin(h) * off, h, L, W, y: 0, rise: flat ? 0 : 1.5 + rand() * 0.6, type: 'house', flat, side, tint: Math.floor(rand() * 6), seed: Math.floor(rand() * 1000) });
      const [lo, hi] = span(d);
      d.y = Math.max(hi + 2.6, lo + (rand() < 0.5 ? 6.6 : 5.2));
      d.base = lo - 1;
      u += L + 2.2 + rand() * 4;
      const mid = d.at(L / 2);
      if (track.nearest(mid.x, mid.z, {}).dist < 21 || (row && rand() < 0.22) || hi - lo > 7) continue;
      houses.push(d);
    }
  }
  // what the last leap comes down on, across the road
  const jump = roofs[ROOFS - 1];
  const over = jump.at((jump.z - 391.6) / -jump.fz);
  const slide = new Deck({ x: over.x, z: over.z, h: jump.h, L: 26, W: 10.5, y: 22.8, type: 'planks', base: 15 });
  const foot = slide.at(slide.L);
  slide.slope = (terrain.height(foot.x, foot.z) + 0.03 - slide.y) / slide.L;

  // the pier
  const px = -309;
  const shore = terrain.height(px, 981);
  const up = new Deck({ x: px, z: 981, h: Math.PI, L: 9, W: 6.4, y: shore + 0.02, slope: (2.6 - shore) / 9, type: 'planks', base: -1 });
  const pier = new Deck({ x: px, z: 989.9, h: Math.PI, L: 112, W: 6.4, y: 2.6, type: 'pier', base: 2.2 });
  const raft = new Deck({ x: px, z: 1118, h: Math.PI, L: 28, W: 13, y: 1.1, type: 'raft', base: 0.2 });
  const decks = [way, ...roofs, slide, up, pier, raft, ...houses];
  return { decks, way, roofs, houses, slide, pier, raft, end, step: ROOF + LEAP, line: at };
}

/** Is this spot inside the village, give or take r metres? */
export const inTown = (x, z, r = 0) => reach(HILL, x, z).d < r || Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r + r;
