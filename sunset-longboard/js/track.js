import { clamp, lerp, smooth, noise, wrapPi } from './util.js';

const RAD = Math.PI / 180;

/** Road half widths in metres. */
export const ROAD = { half: 4.3, line: 3.7, lane: 1.85 };

// [length m, turn degrees (+ right), optional section switch]
const PLAN = [
  // A: backlit oak road, heading into the sun
  ['A'],
  [150, 0], [90, 13], [60, -5], [90, -25], [60, 6], [80, 26], [70, -4], [70, -29], [42, 0], [34, 46], [46, 0], [34, -44], [50, 0],
  [90, 24], [90, -20],
  // first big left bend: down to the sea
  [44, 0], [62, -78], [60, -14], ['B'], [90, 0],
  // B: open coast, ocean ahead
  [80, -16], [70, 22], [40, 0], [40, 46], [46, 0], [40, -52], [60, 0], [90, 24], [60, -20], [60, 0], [36, -44], [50, 6], [36, 44], [70, -8],
  [90, 0],
  // chevron corner above the beach
  [52, -98], [70, 0], [70, -30], ['C'], [80, 0],
  // C: canyon
  [80, 22], [60, -28], [50, 0], [36, -41], [44, 0], [40, 50], [60, 0], [80, -10], [60, 24], [36, 0], [34, 44], [36, 0], [29, -36], [70, 18],
  [150, 0],
];

// The road back up to the summit, x and z in metres. With it the whole road is one closed loop.
const CLIMB = [
  [-130, 432], [-52, 545], [62, 640], [200, 612], [342, 716], [530, 738], [648, 610], [530, 486], [345, 452], [262, 345],
  [370, 256], [545, 246], [640, 104], [520, -36], [330, -62], [165, 30],
];

export class Track {
  constructor() {
    this.build();
  }

  build() {
    let total = 0;
    for (const p of PLAN) if (p.length > 1) total += p[0];
    const lead = 60; // straight run-in behind the start line
    const n = Math.ceil(total + lead) + 1;
    const raw = new Float32Array(n);
    this.marks = {};
    let s = lead;
    for (const p of PLAN) {
      if (p.length === 1) {
        this.marks[p[0]] = s;
        continue;
      }
      const k = (p[1] * RAD) / p[0];
      for (let i = 0; i < p[0]; i++) raw[Math.round(s + i)] = k;
      s += p[0];
    }
    this.n = n;
    this.length = n - 1;
    this.start = lead;
    this.finish = n - 1 - 90;
    // easing in and out of every bend
    let k = raw;
    for (let pass = 0; pass < 3; pass++) {
      const out = new Float32Array(n);
      const r = 7;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = -r; j <= r; j++) sum += k[clamp(i + j, 0, n - 1)];
        out[i] = sum / (2 * r + 1);
      }
      k = out;
    }
    this.k = k;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.h = new Float32Array(n);
    this.g = new Float32Array(n);
    let x = 0;
    let z = 0;
    let y = 0;
    let h = 281 * RAD;
    for (let i = 0; i < n; i++) {
      this.x[i] = x;
      this.z[i] = z;
      this.y[i] = y;
      this.h[i] = h;
      const crest = 0.022 * Math.sin(i * 0.0173) + 0.012 * Math.sin(i * 0.041 + 1.3);
      const coast = smooth(this.marks.B - 90, this.marks.B + 60, i) * (1 - smooth(this.marks.C - 160, this.marks.C, i));
      let grade = 0.090 + 0.058 * coast + crest;
      grade -= clamp(Math.abs(k[i]) * 0.75, 0, 0.022);
      if (i > this.finish - 40) grade = lerp(grade, 0.012, smooth(this.finish - 40, this.finish + 60, i));
      if (i < lead + 20) grade = lerp(0.03, grade, smooth(20, lead + 20, i));
      this.g[i] = grade;
      const hm = h + k[i] * 0.5;
      x += Math.sin(hm);
      z -= Math.cos(hm);
      y -= grade;
      h += k[i];
    }
    const drop = -this.y[n - 1];
    for (let i = 0; i < n; i++) this.y[i] += drop + 16;
    this.min = { x: Math.min(...this.x), z: Math.min(...this.z) };
    this.max = { x: Math.max(...this.x), z: Math.max(...this.z) };
    this.climb();
    this.bank = this.k.map((v) => clamp(-v * 2.2, -0.075, 0.075));
    // coarse nodes used to answer "where is the closest road" quickly
    this.step = 8;
    this.cn = Math.ceil(this.n / this.step);
    this.cx = new Float32Array(this.cn);
    this.cz = new Float32Array(this.cn);
    this.cy = new Float32Array(this.cn);
    for (let i = 0; i < this.cn; i++) {
      const j = Math.min(this.n - 1, i * this.step);
      this.cx[i] = this.x[j];
      this.cz[i] = this.z[j];
      this.cy[i] = this.y[j];
    }
    this.cells = new Map();
    this.findBends();
  }

  /** Extends every array with the climb from the foot of the hill back to the start. */
  climb() {
    const n1 = this.n;
    const e = n1 - 1;
    this.foot = e;
    const ends = [e, 0].map((i) => ({ x: this.x[i], z: this.z[i], dx: Math.sin(this.h[i]), dz: -Math.cos(this.h[i]) }));
    const [A, B] = ends;
    const P = [[A.x - A.dx * 60, A.z - A.dz * 60], [A.x, A.z], ...CLIMB, [B.x, B.z], [B.x + B.dx * 60, B.z + B.dz * 60]];
    // centripetal spline through the points, finely sampled, then walked in even steps
    const fine = [];
    for (let i = 1; i < P.length - 2; i++) {
      const [a, b, c, d] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      const t = [0];
      for (const [u, v] of [[a, b], [b, c], [c, d]]) t.push(t[t.length - 1] + Math.sqrt(Math.hypot(v[0] - u[0], v[1] - u[1])));
      const mix = (p, q, t0, t1, w) => [0, 1].map((k) => (p[k] * (t1 - w) + q[k] * (w - t0)) / (t1 - t0));
      for (let j = 0; j < 200; j++) {
        const w = t[1] + ((t[2] - t[1]) * j) / 200;
        const a1 = mix(a, b, t[0], t[1], w);
        const a2 = mix(b, c, t[1], t[2], w);
        const a3 = mix(c, d, t[2], t[3], w);
        fine.push(mix(mix(a1, a2, t[0], t[2], w), mix(a2, a3, t[1], t[3], w), t[1], t[2], w));
      }
    }
    fine.push([B.x, B.z]);
    const run = [0];
    for (let i = 1; i < fine.length; i++) run.push(run[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
    const total = run[run.length - 1];
    let m = Math.round(total);
    if ((e + m) % 2) m++; // the meshes walk in steps of two and must land on the start
    const x = new Float32Array(m + 1);
    const z = new Float32Array(m + 1);
    for (let i = 0, j = 0; i <= m; i++) {
      const q = (i / m) * total;
      while (j < run.length - 2 && run[j + 1] < q) j++;
      const t = clamp((q - run[j]) / (run[j + 1] - run[j]));
      x[i] = lerp(fine[j][0], fine[j + 1][0], t);
      z[i] = lerp(fine[j][1], fine[j + 1][1], t);
    }
    const h = new Float32Array(m + 1);
    h[0] = this.h[e];
    for (let i = 1; i <= m; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(m, i + 1);
      const raw = i === m ? this.h[0] : Math.atan2(x[b] - x[a], -(z[b] - z[a]));
      h[i] = h[i - 1] + wrapPi(raw - h[i - 1]);
    }
    const bend = new Float32Array(m + 1);
    for (let i = 0; i <= m; i++) {
      const a = Math.max(0, i - 5);
      const b = Math.min(m, i + 5);
      bend[i] = (h[b] - h[a]) / (b - a);
    }
    // even climb with rollers; g is positive downhill like everywhere else
    const ends2 = (i) => smooth(0, 130, i) * (1 - smooth(m - 150, m, i));
    let sum = 0;
    let known = 0;
    const roll = (i) => 0.034 * Math.sin(i * 0.0262 + 0.6) + 0.018 * Math.sin(i * 0.057);
    for (let i = 0; i < m; i++) {
      const w = ends2(i);
      sum += w;
      known += lerp(i < m / 2 ? this.g[e] : this.g[0], roll(i), w);
    }
    const rise = (this.y[0] - this.y[e] + known) / sum;
    const join = (a, b) => {
      const o = new Float32Array(n1 + m);
      o.set(a);
      o.set(b.subarray(1), n1);
      return o;
    };
    const y = new Float32Array(m + 1);
    const g = new Float32Array(m + 1);
    y[0] = this.y[e];
    for (let i = 0; i <= m; i++) {
      g[i] = lerp(i < m / 2 ? this.g[e] : this.g[0], roll(i) - rise, ends2(i));
      if (i < m) y[i + 1] = y[i] - g[i];
    }
    this.x = join(this.x, x);
    this.z = join(this.z, z);
    this.y = join(this.y, y);
    this.h = join(this.h, h);
    this.k = join(this.k, bend);
    this.g = join(this.g, g);
    this.n = n1 + m;
    this.length = this.n - 1;
    this.marks.D = e + 230;
    this.marks.E = this.length - 820;
  }

  /** Position on the loop: past the summit the road starts over. */
  wrap(s) {
    return s - Math.floor(s / this.length) * this.length;
  }

  /** Shortest way along the loop from a to b, negative when b lies behind. */
  gap(a, b) {
    const d = this.wrap(b - a);
    return d > this.length / 2 ? d - this.length : d;
  }

  /** Bends worth warning about: {s, end, r, dir, sharp}. */
  findBends() {
    this.bends = [];
    let i = this.start;
    while (i < this.length - 8) {
      if (Math.abs(this.k[i]) < 1 / 95) {
        i++;
        continue;
      }
      const sgn = Math.sign(this.k[i]);
      const from = i;
      let peak = 0;
      while (i < this.n - 1 && this.k[i] * sgn > 1 / 140) {
        peak = Math.max(peak, Math.abs(this.k[i]));
        i++;
      }
      this.bends.push({ s: from, end: i, r: 1 / peak, dir: sgn, sharp: 1 / peak < 62 });
      i++;
    }
  }

  /** Interpolated road frame at arc length s. */
  at(s, o = {}) {
    s = this.wrap(s);
    const i = Math.min(this.n - 2, Math.floor(s));
    const t = s - i;
    const l = (a) => a[i] + (a[i + 1] - a[i]) * t;
    o.s = s;
    o.x = l(this.x);
    o.y = l(this.y);
    o.z = l(this.z);
    o.h = l(this.h);
    o.k = l(this.k);
    o.g = l(this.g);
    o.bank = l(this.bank);
    o.fx = Math.sin(o.h);
    o.fz = -Math.cos(o.h);
    o.rx = Math.cos(o.h);
    o.rz = Math.sin(o.h);
    return o;
  }

  /** World position of (s, d); d is metres to the right of the centre line. */
  point(s, d, o = {}) {
    this.at(s, o);
    o.px = o.x + o.rx * d;
    o.pz = o.z + o.rz * d;
    o.py = o.y + this.surface(o, d);
    return o;
  }

  /** Height of the asphalt relative to the centre line. */
  surface(o, d) {
    return o.bank * d - 0.012 * Math.abs(d) * (1 - Math.min(1, Math.abs(o.bank) * 14));
  }

  /** Coarse nodes that can be the closest one, or up to 70 m further than it, for any point in the same 32 m cell. */
  around(x, z) {
    const cx = Math.floor(x / 32);
    const cz = Math.floor(z / 32);
    const key = cx * 65536 + cz;
    let list = this.cells.get(key);
    if (!list) {
      const mx = cx * 32 + 16;
      const mz = cz * 32 + 16;
      let min = Infinity;
      for (let i = 0; i < this.cn; i++) min = Math.min(min, (this.cx[i] - mx) ** 2 + (this.cz[i] - mz) ** 2);
      const reach = (Math.sqrt(min) + 116) ** 2;
      list = [];
      for (let i = 0; i < this.cn; i++) if ((this.cx[i] - mx) ** 2 + (this.cz[i] - mz) ** 2 <= reach) list.push(i);
      this.cells.set(key, list);
    }
    return list;
  }

  /** Closest point on the road: returns s, signed d and squared distance. */
  nearest(x, z, o = {}, hint = -1) {
    let best = Infinity;
    let bi = 0;
    if (hint >= 0) {
      const a = Math.max(0, Math.floor(hint) - 24);
      const b = Math.min(this.n - 1, Math.floor(hint) + 24);
      for (let i = a; i <= b; i++) {
        const q = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (q < best) {
          best = q;
          bi = i;
        }
      }
    } else {
      for (const i of this.around(x, z)) {
        const q = (this.cx[i] - x) ** 2 + (this.cz[i] - z) ** 2;
        if (q < best) {
          best = q;
          bi = i;
        }
      }
      const c = Math.min(this.n - 1, bi * this.step);
      best = Infinity;
      for (let i = Math.max(0, c - 8); i <= Math.min(this.n - 1, c + 8); i++) {
        const q = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (q < best) {
          best = q;
          bi = i;
        }
      }
    }
    const h = this.h[bi];
    const dx = x - this.x[bi];
    const dz = z - this.z[bi];
    const along = dx * Math.sin(h) - dz * Math.cos(h);
    o.s = this.wrap(bi + clamp(along, -1, 1));
    const d = dx * Math.cos(h) + dz * Math.sin(h);
    o.dist = Math.sqrt(best);
    o.d = (d < 0 ? -1 : 1) * Math.max(Math.abs(d), o.dist > 20 ? o.dist : 0);
    return o;
  }

  /** Smooth weights of the three scenery sections at s. */
  mix(s, o = {}) {
    const w = 55;
    if (s > this.foot) {
      // up the back of the hill: canyon, open ridge, oaks again before the summit
      o.c = 1 - smooth(this.marks.D - w, this.marks.D + w, s);
      o.a = smooth(this.marks.E - w, this.marks.E + w, s);
      o.b = Math.max(0, 1 - o.a - o.c);
      return o;
    }
    const b = smooth(this.marks.B - w, this.marks.B + w, s);
    const c = smooth(this.marks.C - w, this.marks.C + w, s);
    o.a = 1 - b;
    o.b = b * (1 - c);
    o.c = c;
    return o;
  }

  headingTo(s, x, z) {
    const o = this.at(s);
    return wrapPi(Math.atan2(x - o.x, -(z - o.z)) - o.h);
  }

  /** Slow wobble shared by banks and foliage so they line up. */
  ripple(s, side) {
    return noise(s * 0.021, side * 7.3 + 2.1);
  }
}
