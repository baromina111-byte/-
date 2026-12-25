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
    this.bank = k.map((v) => clamp(-v * 2.2, -0.075, 0.075));
    // coarse nodes used to answer "where is the closest road" quickly
    this.step = 8;
    this.cn = Math.ceil(n / this.step);
    this.cx = new Float32Array(this.cn);
    this.cz = new Float32Array(this.cn);
    this.cy = new Float32Array(this.cn);
    for (let i = 0; i < this.cn; i++) {
      const j = Math.min(n - 1, i * this.step);
      this.cx[i] = this.x[j];
      this.cz[i] = this.z[j];
      this.cy[i] = this.y[j];
    }
    this.min = { x: Math.min(...this.x), z: Math.min(...this.z) };
    this.max = { x: Math.max(...this.x), z: Math.max(...this.z) };
    this.findBends();
  }

  /** Bends worth warning about: {s, end, r, dir, sharp}. */
  findBends() {
    this.bends = [];
    let i = this.start;
    while (i < this.finish) {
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
    s = clamp(s, 0, this.n - 1.001);
    const i = Math.floor(s);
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
      for (let i = 0; i < this.cn; i++) {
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
    o.s = clamp(bi + clamp(along, -1, 1), 0, this.n - 1.001);
    const d = dx * Math.cos(h) + dz * Math.sin(h);
    o.dist = Math.sqrt(best);
    o.d = (d < 0 ? -1 : 1) * Math.max(Math.abs(d), o.dist > 20 ? o.dist : 0);
    return o;
  }

  /** Smooth weights of the three scenery sections at s. */
  mix(s, o = {}) {
    const w = 55;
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
