import { G } from './air.js';
import { tidy } from './look.js';
import { clamp, damp } from './util.js';

// A race folded into a line of text that fits a chat message: one sample a second, plus the jumps.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MARK = 'SD1.';
const DS = 0.3; // metres along the road per step
const DD = 0.36; // metres across it
const put = (v, n) => {
  let s = '';
  for (let i = n - 1; i >= 0; i--) s += ABC[Math.floor(v / 64 ** i) % 64];
  return s;
};
const sum = (s) => {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 262139;
  return put(h, 3);
};

/** Writes down a race while it is ridden. */
export class Tape {
  constructor() {
    this.at = [];
    this.air = [];
    this.up = 0;
  }

  add({ p, time }) {
    const last = this.at[this.at.length - 1];
    // after a fall the board starts again further back: the tape waits there
    if (time >= this.at.length) this.at.push({ s: Math.max(p.s, last?.s ?? 0), d: p.d });
    if (p.air) this.up ||= time;
    else if (this.up) {
      if (time - this.up > 0.25 && this.air.length < 60) this.air.push([this.up, time - this.up]);
      this.up = 0;
    }
  }

  /** The finished tape as text. */
  code({ time, score, look, p }) {
    const n = Math.ceil(time) + 1;
    const at = this.at.slice(0, n);
    while (at.length < n) at.push({ s: p.s + p.v * (at.length - time), d: p.d });
    let s = put(Math.round(time * 100), 3) + put(clamp(Math.round(score), 0, 64 ** 3 - 1), 3) + look.map((v) => put(v, 1)).join('');
    s += put(Math.round(at[0].s / DS), 3) + put(this.air.length, 1);
    for (const [t, l] of this.air) s += put(Math.round(t * 10), 2) + put(clamp(Math.round(l * 20), 0, 63), 1);
    let q = Math.round(at[0].s / DS);
    for (const a of at) {
      const step = clamp(Math.round(a.s / DS) - q, 0, 127);
      q += step;
      s += put(step * 32 + clamp(Math.round(a.d / DD) + 16, 0, 31), 2);
    }
    return MARK + s + sum(s);
  }
}

/** Finds a race in any text, or returns null. Everything in it is checked: it comes from somebody else. */
export function parse(text) {
  const hit = /SD1\.([A-Za-z0-9_-]{24,2400})/.exec(String(text ?? ''));
  if (!hit) return null;
  const body = hit[1].slice(0, -3);
  if (sum(body) !== hit[1].slice(-3)) return null;
  let i = 0;
  const get = (n) => {
    let v = 0;
    while (n--) v = v * 64 + ABC.indexOf(body[i++]);
    return v;
  };
  const time = get(3) / 100;
  const score = get(3);
  const look = tidy([get(1), get(1), get(1), get(1)]);
  let q = get(3);
  const air = Array.from({ length: get(1) }, () => [get(2) / 10, get(1) / 20]);
  const n = Math.ceil(time) + 1;
  if (!(time > 20 && time < 1000) || body.length !== i + n * 2) return null;
  const at = Array.from({ length: n }, () => {
    const v = get(2);
    q += v >> 5;
    return { s: q * DS, d: ((v & 31) - 16) * DD };
  });
  return { time, score, look, air, at, code: MARK + hit[1] };
}

/** Somebody else's race, or your own best, riding along. */
export class Ghost {
  constructor(run, game) {
    this.run = run;
    this.game = game;
    this.r = game.spawn(run.at[0].s, run.at[0].d, 0, 0);
    this.t = 0;
  }

  /** Smooth curve through the samples: value and speed. */
  read(key, t) {
    const { at } = this.run;
    const i = clamp(Math.floor(t), 0, at.length - 2);
    const u = clamp(t - i);
    const [a, b] = [at[i][key], at[i + 1][key]];
    const m = (at[i + 1][key] - at[Math.max(0, i - 1)][key]) / (i ? 2 : 1);
    const n = (at[Math.min(at.length - 1, i + 2)][key] - a) / (i + 2 < at.length ? 2 : 1);
    const u2 = u * u;
    const u3 = u2 * u;
    return [
      (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m + (3 * u2 - 2 * u3) * b + (u3 - u2) * n,
      (6 * u2 - 6 * u) * (a - b) + (3 * u2 - 4 * u + 1) * m + (3 * u2 - 2 * u) * n,
    ];
  }

  update(dt, time) {
    const { r, run, game } = this;
    this.t = time;
    const last = run.at.length - 1;
    const [s, v] = this.read('s', time);
    const [d, side] = this.read('d', time);
    const over = Math.max(0, time - last);
    const speed = time > last ? 0 : Math.max(0, v);
    const acc = (speed - r.v) / Math.max(dt, 0.005);
    r.v = damp(r.v, speed, 8, dt);
    r.s = Math.min(s + over, game.track.foot - 8);
    r.d = clamp(d, -5, 5);
    r.psi = clamp(Math.atan2(side, Math.max(v, 3)), -0.5, 0.5);
    r.kappa = game.track.at(r.s, {}).k;
    r.lat = damp(r.lat, r.v * r.v * r.kappa, 6, dt);
    this.acc = damp(this.acc ?? 0, clamp(acc, -9, 9), 3, dt);
    const slide = this.acc < -2.2 && r.v > 7;
    if (slide && r.slideAmt < 0.05) r.slideDir = Math.sign(r.kappa) || 1;
    r.slideAmt = damp(r.slideAmt, slide ? 1 : 0, 6, dt);
    r.tuck = damp(r.tuck, !slide && r.v > 11 && Math.abs(r.lat) < 3.2 ? 1 : 0, 3, dt);
    const under = game.deck(r.s, r.d);
    const base = under ? under.y : 0;
    const hop = run.air.find(([a, l]) => time >= a && time < a + l);
    if (hop) {
      const [a, l] = hop;
      const t = time - a;
      if (!r.air) this.from = base;
      r.air = true;
      r.airT = t;
      r.vy = 0.5 * G * l - G * t - (this.from ?? 0) / l;
      r.y = Math.max(base, (this.from ?? 0) * (1 - t / l) + 0.5 * G * t * (l - t));
    } else {
      if (r.air) r.land = 0.6;
      r.air = false;
      r.vy = 0;
      r.y = base;
      r.land = damp(r.land, 0, 5, dt);
    }
    r.grab = damp(r.grab, r.air && r.airT > 0.15 && r.vy > -3.5 ? 1 : 0, 9, dt);
  }

  /** When the ghost was at this place on the road. */
  when(s) {
    const { at, time } = this.run;
    for (let i = 1; i < at.length; i++) if (at[i].s >= s && at[i].s > at[i - 1].s) return Math.min(time, i - 1 + clamp((s - at[i - 1].s) / (at[i].s - at[i - 1].s)));
    return time;
  }
}
