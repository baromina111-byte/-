import { ROAD } from './track.js';
import { COLS } from './terrain.js';
import { HILL, SQUARE, layTown } from './town.js';
import { clamp, lerp, smooth } from './util.js';

/** The part of the world shown on the map, in metres. assets/tex/map.webp covers exactly this. */
export const MAP = { x0: -1560, z0: -640, x1: 880, z1: 1200 };

/** Dirt trails across the hills: x and z in metres, both ends meet a road. */
export const TRAILS = [
  { id: 'ridge', half: 1.6, pts: [[-668, -145], [-715, -75], [-785, 10], [-880, 85], [-960, 190], [-925, 310], [-945, 410], [-880, 480], [-800, 520], [-768, 531]] },
  { id: 'beach', half: 1.9, pts: [[334, 712], [322, 770], [284, 822], [225, 826], [150, 838], [75, 862], [-10, 868], [-90, 866], [-170, 877], [-235, 880], [-300, 871], [-323, 892], [-300, 913], [-255, 922], [-235, 943], [-258, 964], [-300, 980]] },
  { id: 'sky', half: 1.5, pts: [[461, -62], [440, -160], [330, -262], [190, -305], [45, -258], [-55, -165], [-68, -18]] },
  // from the road up through the village square and on to the beach trail
  { id: 'village', half: 1.9, join: 'beach', pts: [[-448, 398], [-474, 411], [-499, 438], [-514, 476], [-518, 520], [-503, 575], [-487, 630], [-458, 678], [-437, 703], [-441, 745], [-441, 800], [-417, 848], [-372, 872], [-330, 868], [-296, 871]] },
];

/** Levelled ground: built places and the beach. */
export const PADS = [
  { id: 'plaza', x: -312, z: 357, r: 37, soft: 26, y: 17.2 },
  HILL,
  SQUARE,
  { id: 'summit', x: 58, z: -30, r: 17, soft: 16, y: 361.6 },
  { id: 'light', x: 45, z: 1030, r: 11, soft: 20, y: 70 },
  { id: 'beach', x: -290, z: 996, r: 50, soft: 48, y: 3, sand: true },
];

/** Jumps: on a road (s, d), on a trail (at metres) or free standing (x, z, yaw). flip = ridden against the road's s. */
export const JUMPS = [
  ...[190, 505, 955, 1275, 1735, 2115, 2465, 2862].map((s) => ({ s, d: 3.0 })),
  ...[5830, 5640, 4230, 3722].map((s) => ({ s, d: -3.0, flip: true })),
  { trail: 'ridge', at: 170, L: 4, W: 2.6, H: 1.0 },
  { trail: 'ridge', at: 330, L: 4, W: 2.6, H: 1.1 },
  { trail: 'ridge', at: 560, L: 7, W: 3.4, H: 2.3 },
  { trail: 'ridge', at: 790, L: 4, W: 2.6, H: 1.0 },
  { trail: 'sky', at: 250, flip: true, L: 4, W: 2.6, H: 1.0 },
  { trail: 'sky', at: 560, flip: true, L: 4, W: 2.6, H: 1.0 },
  { trail: 'beach', at: 150, L: 4, W: 2.6, H: 1.0 },
  { trail: 'beach', at: 420, L: 4, W: 2.6, H: 0.9 },
  // the plaza: a table in the middle, two big kickers face to face, two small ones
  { x: -312, z: 352, yaw: Math.PI / 2, L: 9, W: 4.2, H: 1.15, table: 3.1 },
  { x: -323, z: 357.5, yaw: Math.PI / 2, L: 5, W: 3.4, H: 1.45 },
  { x: -283, z: 364.5, yaw: -Math.PI / 2, L: 5, W: 3.4, H: 1.45 },
  { x: -319.5, z: 373, yaw: Math.PI / 2, L: 3.2, W: 2.2, H: 0.8 },
  { x: -293, z: 375, yaw: -Math.PI / 2, L: 3.2, W: 2.2, H: 0.8 },
  { x: -276, z: 978, yaw: Math.PI * 0.72, L: 4, W: 2.6, H: 1.0 },
  // on top of the village and at the end of the pier
  { roof: 10, L: 4.2, W: 6, H: 0.78 },
  { pier: true, L: 8, W: 5, H: 2.5 },
];

/** Strips that shoot a board forward: on a roof, the pier, or a trail. */
const STRIPS = [{ roof: 0, at: 9 }, { roof: 3, at: 8 }, { roof: 7, at: 8 }, { pier: 26 }, { pier: 56 }, { pier: 84 }, { trail: 'ridge', at: 500 }, { trail: 'beach', at: 330 }, { trail: 'sky', at: 470, flip: true }];

/** Works on the road to hop over or steer around. */
const BLOCKS = [345, 585, 1045, 1450, 1862, 3215];

/** Billboards beside the road; `back` ones face riders coming up it. */
export const BOARDS = [{ s: 90, d: 12.5, turn: -0.35 }, { s: 1640, d: -13, turn: 0.35 }, { s: 3150, d: -13, turn: 0.3 }, { s: 5560, d: 13, turn: -0.3, back: true }, { s: 4560, d: -13, turn: 0.3, back: true }];

export const SPOTS = [
  { id: 'summit', x: 20, z: -4, yaw: 281, en: 'Summit', ko: '정상' },
  { id: 'coast', s: 1500, en: 'Coast road', ko: '해안도로' },
  { id: 'canyon', s: 2450, en: 'Canyon', ko: '협곡' },
  { id: 'plaza', x: -312, z: 385, yaw: 0, en: 'DAYMOV Plaza', ko: '데이모브 광장' },
  { id: 'sky', s: 5742, d: -2, flip: true, en: 'Skyline', ko: '스카이라인' },
  { id: 'beach', x: -260, z: 992, yaw: 262, en: 'Beach', ko: '해변' },
  { id: 'light', x: 92, z: 1014, yaw: 268, en: 'Lighthouse', ko: '등대' },
  { id: 'village', x: -430.4, z: 701.5, yaw: 23, en: 'Sunset Village', ko: '노을 마을' },
  { id: 'pier', x: -308, z: 972, yaw: 181, en: 'Pier', ko: '부두' },
];

/** Challenges: ride into the ring to start. */
export const QUESTS = [
  { id: 'dash', trail: 'ridge', from: 14, medals: [52, 62, 80], en: 'Ridge Dash', ko: '능선 질주' },
  { id: 'sprint', road: [6090, 3470], medals: [140, 158, 185], en: 'Back Road Sprint', ko: '뒷길 스프린트' },
  { id: 'coastrun', trail: 'beach', from: 14, medals: [102, 118, 145], en: 'Beach Run', ko: '해변 질주' },
  { id: 'roofs', roofs: [1, 3, 5, 7, 9], medals: [19.5, 23, 28], en: 'Rooftop Run', ko: '지붕 질주' },
  { id: 'sea', pier: true, medals: [11.1, 12, 14], en: 'Sea Jump', ko: '바다 점프' },
  { id: 'jam', x: -312, z: 377, time: 60, medals: [10000, 5000, 2000], en: 'Plaza Jam', ko: '광장 묘기 대결' },
];

/** Forty pairs of socks. up = height above the ground, for the ones over a jump. */
const SOCKS = [
  { s: 60, d: -7 }, { s: 214, d: 3, up: 2.6 }, { s: 760, d: -3 }, { s: 978, d: 3, up: 2.8 }, { s: 1290, d: -16 }, { s: 1758, d: 3, up: 2.8 }, { s: 2020, d: 21 }, { s: 2230, d: 26 },
  { s: 2488, d: 3, up: 2.8 }, { s: 2700, d: -3 }, { s: 3060, d: -24 }, { s: 3700, d: -3, up: 2.6 }, { s: 3990, d: 18 }, { s: 4207, d: -3, up: 2.6 }, { s: 4600, d: -14 }, { s: 5010, d: 22 }, { s: 5618, d: -3, up: 2.8 }, { s: 5400, d: 24 },
  { trail: 'ridge', at: 185, up: 2.6 }, { trail: 'ridge', at: 585, up: 4.2 }, { trail: 'ridge', at: 890 }, { trail: 'beach', at: 260 }, { trail: 'beach', at: 560 }, { trail: 'sky', at: 330 }, { trail: 'sky', at: 640 },
  { x: -312, z: 352, up: 3.4 }, { x: -262, z: 992 }, { x: 45, z: 1016 }, { x: 58, z: -40 }, { x: -480, z: 760 },
  { roof: 1, up: 1.2 }, { roof: 4, up: 2.4 }, { roof: 6, up: 4 }, { roof: 9, up: 1.6 }, { over: 14, up: 5 }, { x: -441, z: 706 }, { x: -441, z: 838 }, { x: -381.5, z: 581 }, { x: -309, z: 1112, y: 9.2 }, { raft: true },
];

const rad = (deg) => (deg * Math.PI) / 180;

/** Turns the lists above into world positions. */
export const SOCK_COUNT = SOCKS.length;

export function settlePlaces(track, terrain) {
  terrain.pads = PADS;
  const trails = (terrain.trails = new Trails(terrain, TRAILS));
  // whatever was measured while the trails were being laid is out of date
  terrain.verts.clear();
  terrain.fine.clear();
  const town = layTown(terrain, track);
  const find = (p, o = {}) => {
    if (p.roof !== undefined) {
      const d = town.roofs[p.roof];
      const a = d.at(p.H ? d.L - p.L : d.L * 0.55);
      return { ...o, ...a, h: d.h, slope: d.slope };
    }
    if (p.over) return { ...o, ...town.roofs[10].at(town.roofs[10].L + p.over), y: town.roofs[10].top(town.roofs[10].L), h: 0 };
    if (p.pier) return { ...o, ...town.pier.at(town.pier.L - (p.L ?? 0)), h: town.pier.h, slope: 0 };
    if (p.raft) return { ...o, ...town.raft.at(18), h: 0 };
    if (p.trail) {
      const t = trails.list.find((q) => q.id === p.trail);
      const a = trails.at(t, p.at ?? p.from);
      return { ...o, x: a.x, z: a.z, h: Math.atan2(a.fx, -a.fz) + (p.flip ? Math.PI : 0) };
    }
    if (p.s !== undefined) {
      const a = track.point(p.s, p.d ?? 1.8, {});
      return { ...o, x: a.px, z: a.pz, h: a.h + (p.flip ? Math.PI : 0), s: p.s, d: p.d ?? 1.8 };
    }
    return { ...o, x: p.x, z: p.z, h: p.yaw ?? 0, y: p.y };
  };
  const ramps = JUMPS.map((j) => new Ramp(find(j), j, track, terrain));
  const blocks = BLOCKS.map((s) => {
    const a = track.point(s, 2.35, {});
    return { s, d: 2.35, w: 2.5, h: 0.82, x: a.px, y: a.py, z: a.pz, yaw: a.h };
  });
  const socks = SOCKS.map((k, id) => {
    const p = find(k);
    return { id, x: p.x, z: p.z, y: (p.y ?? ridable(terrain, track, p.x, p.z)) + 0.95 + (k.up ?? 0) };
  });
  const spots = SPOTS.map((k) => {
    const p = find(k);
    return { ...k, x: p.x, z: p.z, h: k.s === undefined ? rad(k.yaw) : p.h };
  });
  const strips = STRIPS.map((k) => {
    const deck = k.pier ? town.pier : town.roofs[k.roof];
    const p = deck ? { ...deck.at(k.pier || k.at), h: deck.h, slope: deck.slope } : { ...find(k), y: undefined };
    return { L: 6, W: 2.6, ...p, y: p.y ?? ridable(terrain, track, p.x, p.z), fx: Math.sin(p.h), fz: -Math.cos(p.h), deck: !!deck };
  });
  const quests = QUESTS.map((q) => {
    const marks = [];
    if (q.trail) {
      const t = trails.list.find((k) => k.id === q.trail);
      for (let a = q.from; a < t.length - 10; a += 95) marks.push(trails.at(t, a));
      marks.push(trails.at(t, t.length - 8));
    } else if (q.road) {
      for (let s = q.road[0]; s > q.road[1]; s -= 240) marks.push(track.point(s, -1.9, {}));
      marks.push(track.point(q.road[1], -1.9, {}));
    } else if (q.roofs) marks.push({ x: -428.4, z: 696.8 }, ...q.roofs.map((i) => town.roofs[i].at(9)), town.slide.at(18), town.slide.at(46));
    else if (q.pier) marks.push({ x: -309, z: 982 }, town.pier.at(50), town.pier.at(104), town.raft.at(14));
    else marks.push({ x: q.x, z: q.z });
    return { ...q, marks: marks.map((m) => ({ x: m.px ?? m.x, z: m.pz ?? m.z, y: (q.roofs || q.pier) && m.y && m.z !== marks[marks.length - 1].z ? m.y : ridable(terrain, track, m.px ?? m.x, m.pz ?? m.z) })) };
  });
  return { trails, ramps, blocks, socks, spots, quests, strips, town, tops: [...ramps, ...town.decks] };
}

/** Height of whatever is drawn at a point, without ramps. */
export function ridable(terrain, track, x, z, o = {}) {
  const y = terrain.height(x, z);
  const i = terrain.info;
  const ad = Math.abs(i.d);
  o.s = i.s;
  o.d = i.d;
  o.coast = i.coast;
  if (ad <= ROAD.half) {
    o.kind = 'road';
    return y + 0.06;
  }
  o.kind = i.pad > 0.55 ? 'pad' : i.sand > 0.45 ? 'sand' : i.trail > 0.45 ? 'trail' : i.rock > 0.6 ? 'rock' : 'grass';
  if (ad < COLS[0]) return y;
  // beside the road the land is drawn as a strip of columns, further out as a grid
  let strip = y;
  if (ad < 38) {
    let c = 0;
    while (c < COLS.length - 2 && COLS[c + 1] < ad) c++;
    if (COLS[c + 1] - COLS[c] > 1.4) {
      const side = Math.sign(i.d);
      const f = track.at(i.s, {});
      const at = (d) => terrain.height(f.x + f.rx * d * side, f.z + f.rz * d * side);
      const [a, b] = [at(COLS[c]), at(COLS[c + 1])];
      strip = a + ((b - a) * (ad - COLS[c])) / (COLS[c + 1] - COLS[c]);
    }
  }
  if (ad < 30) return strip;
  const w = smooth(30, 38, ad);
  return strip + (terrain.ground(x, z) - strip) * w;
}

/** A wooden kicker, or a table with a way up and a way down. */
export class Ramp {
  constructor(at, o, track, terrain) {
    Object.assign(this, { L: 3.4, W: 2.2, H: 0.85, table: 0 }, o, at);
    this.fx = Math.sin(this.h);
    this.fz = -Math.cos(this.h);
    this.reach = Math.hypot(this.L, this.W) + 0.5;
    const y = (u) => ridable(terrain, track, this.x + this.fx * u, this.z + this.fz * u);
    if (at.y !== undefined) return; // stands on a roof
    this.y = y(0);
    this.slope = (y(this.L) - this.y) / this.L;
  }

  top(u) {
    if (!this.table) return this.H * Math.pow(clamp(u / this.L), 1.55);
    return this.H * clamp(Math.min(u, this.L - u) / this.table);
  }

  /** Height of the deck, or -Infinity beside it. */
  deck(x, z) {
    const dx = x - this.x;
    const dz = z - this.z;
    if (Math.abs(dx) > this.reach || Math.abs(dz) > this.reach) return -Infinity;
    const u = dx * this.fx + dz * this.fz;
    if (u < 0 || u > this.L) return -Infinity;
    if (Math.abs(-dx * this.fz + dz * this.fx) > this.W / 2) return -Infinity;
    return this.y + this.slope * u + this.top(u);
  }
}

const STEP = 2;
const STEEP = 0.36;

/** Trails laid over the land. Finds the closest trail point quickly. */
export class Trails {
  constructor(terrain, list) {
    this.cells = new Map();
    this.list = [];
    for (const t of list) this.list.push(this.lay(terrain, t));
    this.hit = { dist: 0, y: 0, half: 0, s: 0, id: '' };
    for (const t of this.list) {
      t.nodes.forEach((n, i) => {
        // each node is filed under every 16 m cell it can matter to
        for (let a = Math.floor((n.x - 20) / 16); a <= Math.floor((n.x + 20) / 16); a++) {
          for (let b = Math.floor((n.z - 20) / 16); b <= Math.floor((n.z + 20) / 16); b++) {
            const key = a * 65536 + b;
            if (!this.cells.has(key)) this.cells.set(key, []);
            this.cells.get(key).push([t, i]);
          }
        }
      });
    }
  }

  lay(terrain, t) {
    const P = [t.pts[0], ...t.pts, t.pts[t.pts.length - 1]];
    const fine = [];
    for (let i = 1; i < P.length - 2; i++) {
      const [a, b, c, d] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      for (let j = 0; j < 60; j++) {
        const u = j / 60;
        const h = (k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u);
        fine.push([h(0), h(1)]);
      }
    }
    fine.push(P[P.length - 1]);
    const nodes = [{ x: fine[0][0], z: fine[0][1] }];
    let rest = STEP;
    for (let i = 1; i < fine.length; i++) {
      let [x, z] = fine[i - 1];
      let len = Math.hypot(fine[i][0] - x, fine[i][1] - z);
      while (len >= rest) {
        x += ((fine[i][0] - x) * rest) / len;
        z += ((fine[i][1] - z) * rest) / len;
        len -= rest;
        rest = STEP;
        nodes.push({ x, z });
      }
      rest -= len;
    }
    // follow the land, but iron out what no board could ride
    const raw = nodes.map((n) => terrain.height(n.x, n.z));
    if (t.join) {
      // ends on another trail, not on a road
      const e = nodes[nodes.length - 1];
      const n = this.list.find((q) => q.id === t.join).nodes.reduce((a, b) => (Math.hypot(b.x - e.x, b.z - e.z) < Math.hypot(a.x - e.x, a.z - e.z) ? b : a));
      raw[raw.length - 1] = n.y;
    }
    let y = raw;
    for (let pass = 0; pass < 3; pass++) {
      const r = 9;
      y = y.map((_, i) => {
        const w = Math.min(r, i, y.length - 1 - i); // both ends stay where they meet the road
        let sum = 0;
        for (let k = -w; k <= w; k++) sum += y[i + k];
        return sum / (2 * w + 1);
      });
    }
    // cut and fill until nothing is steeper than a board can take
    for (let pass = 0; pass < 260; pass++) {
      for (let i = 0; i < y.length - 1; i++) {
        const d = y[i + 1] - y[i];
        const over = (Math.abs(d) - STEEP * STEP) * Math.sign(d) * 0.5;
        if (over * d <= 0) continue;
        const a = i === 0 ? 0 : 1;
        const b = i === y.length - 2 ? 0 : 1;
        y[i] += over * a;
        y[i + 1] -= over * b;
      }
    }
    // no sharp crests where a steep part begins
    for (let pass = 0; pass < 2; pass++) {
      y = y.map((_, i) => {
        const w = Math.min(4, i, y.length - 1 - i);
        let sum = 0;
        for (let k = -w; k <= w; k++) sum += y[i + k];
        return sum / (2 * w + 1);
      });
    }
    nodes.forEach((n, i) => {
      n.y = y[i];
      const a = nodes[Math.max(0, i - 1)];
      const b = nodes[Math.min(nodes.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      n.fx = (b.x - a.x) / l;
      n.fz = (b.z - a.z) / l;
    });
    return { ...t, nodes, length: (nodes.length - 1) * STEP };
  }

  /** Closest trail within about 20 m, or null. */
  near(x, z) {
    const cell = this.cells.get(Math.floor(x / 16) * 65536 + Math.floor(z / 16));
    if (!cell) return null;
    let best = 400;
    let bt = null;
    let bi = 0;
    for (const [t, i] of cell) {
      const n = t.nodes[i];
      const q = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (q < best) {
        best = q;
        bt = t;
        bi = i;
      }
    }
    if (!bt) return null;
    const n = bt.nodes[bi];
    const along = (x - n.x) * n.fx + (z - n.z) * n.fz;
    const m = bt.nodes[clamp(bi + Math.sign(along), 0, bt.nodes.length - 1)];
    const o = this.hit;
    o.y = lerp(n.y, m.y, clamp(Math.abs(along) / STEP));
    const ax = clamp(along, -STEP / 2, STEP / 2);
    o.dist = Math.hypot(x - n.x - n.fx * ax, z - n.z - n.fz * ax);
    o.half = bt.half;
    o.s = bi * STEP + along;
    o.trail = bt;
    return o;
  }

  close(x, z, r) {
    return this.list.some((t) => t.nodes.some((n, i) => i % 8 === 0 && Math.hypot(n.x - x, n.z - z) < r));
  }

  /** Point at s metres along a trail. */
  at(t, s) {
    const i = clamp(Math.floor(s / STEP), 0, t.nodes.length - 2);
    const u = clamp(s / STEP - i);
    const a = t.nodes[i];
    const b = t.nodes[i + 1];
    return { x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u), y: lerp(a.y, b.y, u), fx: a.fx, fz: a.fz };
  }
}
