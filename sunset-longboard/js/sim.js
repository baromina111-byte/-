import { ROAD } from './track.js';
import { G, burn, earn, fly, grounded, launch, pop, settle, trick, wish } from './air.js';
import { clamp, lerp, damp, smooth, noise, rng } from './util.js';

export const MPH = 2.23694;
const PULL = 1.12; // a little extra gravity keeps the ride lively

/** Forces shared by the player and the other riders. */
function roll(r, f, dt, { steer, slide }) {
  const drag = slide ? 0.0045 : lerp(0.0042, 0.00185, r.tuck);
  const grip = G * (slide ? 1.12 : lerp(0.86, 0.60, r.tuck));
  // the steep coast section would run away without a little mercy
  const fall = f.g < 0.105 ? f.g : 0.105 + (f.g - 0.105) * 0.45;
  let a = G * fall * PULL - drag * r.v * r.v - 0.085;
  if (slide) a -= lerp(3.4, 6.2, r.slideAmt);
  a -= Math.abs(r.lat) * 0.035;
  // steering curvature on top of a helping hand from the road itself
  const v2 = Math.max(r.v * r.v, 9);
  const room = grip / v2;
  const assist = f.k * r.assist;
  const settle = -r.psi * (0.9 - 0.75 * Math.min(1, Math.abs(steer) * 1.6)) * Math.min(0.35, 4.2 / Math.max(r.v, 4));
  let k = assist + settle + steer * Math.min(1 / 6.5, room * 1.05);
  k = clamp(k, -room, room);
  r.kappa = damp(r.kappa, k, slide ? 7 : 5.2, dt);
  r.v = Math.max(0, r.v + a * dt);
  r.lat = r.v * r.v * r.kappa;
  const ds = (r.v * Math.cos(r.psi) * dt) / Math.max(0.4, 1 - r.d * f.k);
  r.d += r.v * Math.sin(r.psi) * dt;
  r.psi += r.v * r.kappa * dt - f.k * ds;
  r.psi = clamp(r.psi, -0.9, 0.9);
  r.s += ds;
  r.acc = a;
}

/** In the air the wheels have no say: the rider follows the road and drifts a little. */
function glide(r, f, dt) {
  r.kappa = damp(r.kappa, 0, 8, dt);
  r.lat = 0;
  r.acc = 0;
  r.v = Math.max(0, r.v - 0.0016 * r.v * r.v * dt);
  r.psi = damp(r.psi, 0, 1.2, dt);
  r.d += r.v * Math.sin(r.psi) * dt;
  r.s += (r.v * Math.cos(r.psi) * dt) / Math.max(0.4, 1 - r.d * f.k);
}

/** What a good rider would do here; also drives the title screen demo. */
export function pilot(track, r, want, cars, skill = 1) {
  const v = Math.max(r.v, 4);
  const look = 5 + v * 0.75;
  const f = track.at(r.s + look, {});
  let kMax = 0;
  let need = Infinity;
  for (let q = 0; q < 90; q += 4) {
    const k = Math.abs(track.k[Math.floor(track.wrap(r.s + q))]);
    kMax = Math.max(kMax, k);
    if (k > 0.008) {
      const vmax = Math.sqrt((G * 0.74 * skill) / k);
      need = Math.min(need, Math.sqrt(vmax * vmax + 2 * 3.0 * Math.max(0, q - 6)));
    }
  }
  let target = want;
  for (const c of cars) {
    const gap = c.s - r.s;
    if (gap > -4 && gap < 14 + v * 1.7 && Math.abs(c.d - target) < 1.75) target = c.d + (c.d > 0 ? -2.6 : 2.6);
  }
  target = clamp(target, -3.2, 3.2);
  // aim at a point down the road
  const here = track.at(r.s, {});
  const dx = f.x + f.rx * target - (here.x + here.rx * r.d);
  const dz = f.z + f.rz * target - (here.z + here.rz * r.d);
  const h = here.h + r.psi;
  const side = dx * Math.cos(h) + dz * Math.sin(h);
  const dist = Math.hypot(dx, dz);
  const k = (2 * side) / (dist * dist);
  const over = r.v > need + 0.4;
  const slide = over && r.v > 9;
  const room = (G * (slide ? 1.12 : 0.8)) / (v * v);
  const steer = clamp((k - here.k * r.assist) / room + r.psi * 0.2, -1, 1);
  return { steer, tuck: !slide && kMax < 0.0125 && r.v < need - 1.5, slide };
}

/** What the other riders do in the air. */
export function show(r, seed) {
  const on = r.air && r.airT > 0.1 && r.airT < 0.62;
  return { steer: on && (Math.floor(r.s / 40) + seed) % 2 ? (seed % 2 ? 1 : -1) : 0, slide: r.air && r.airT > 0.15 && r.vy > -3.5 };
}

export class Game {
  constructor(track, places, hooks) {
    this.track = track;
    this.jumps = places.ramps.filter((r) => r.s !== undefined && !r.flip);
    this.blocks = places.blocks;
    this.hooks = hooks;
    this.rand = rng(20261225);
    this.reset();
  }

  spawn(s, d, v, assist) {
    return { s, d, v, psi: 0, kappa: 0, lat: 0, acc: 0, tuck: 0, slideAmt: 0, slideDir: -1, assist, ...grounded() };
  }

  reset() {
    const t = this.track;
    this.p = this.spawn(t.start, 1.75, 0, 0.62);
    this.time = 0;
    this.score = 0;
    this.shown = 0;
    this.mult = 1;
    this.slideFt = 0;
    this.combo = null;
    this.state = 'ready';
    this.pushing = 0;
    this.wobble = 0;
    this.stats = { top: 0, slides: 0, close: 0, bails: 0, longest: 0, tricks: 0, air: 0 };
    this.warned = -1;
    this.checkpoint = t.start;
    this.rivals = [
      { ...this.spawn(t.start + 13, 0.9, 0, 0.6), want: 0.6, pace: 1.0, seed: 3, lead: 5 },
      { ...this.spawn(t.start + 23, 2.5, 0, 0.6), want: 1.8, pace: 1.02, seed: 8, lead: 24 },
      { ...this.spawn(t.start - 7, 0.3, 0, 0.6), want: -0.2, pace: 0.98, seed: 15, lead: -5 },
    ];
    this.cars = [];
    this.nextCar = t.start + 95;
    this.carId = 0;
  }

  start() {
    this.state = 'run';
    this.pushing = 1;
  }

  addCar(s, dir) {
    const r = this.rand();
    this.cars.push({
      id: this.carId, s, d: dir < 0 ? -1.95 : 1.95, dir, v: dir < 0 ? 12 + r * 4 : 8.5 + r * 2,
      kind: this.carId === 0 ? 0 : Math.floor(this.rand() * 3), color: this.carId === 0 ? 0 : Math.floor(this.rand() * 7), passed: false, psi: 0,
    });
    this.carId++;
  }

  say(title, sub, kind = 'hint') {
    this.hooks.say?.(title, sub, kind);
  }

  update(dt, input) {
    const { track, p } = this;
    const f = track.at(p.s, {});
    if (this.state === 'run' || this.state === 'demo') {
      this.time += dt;
      if (this.pushing > 0) {
        this.pushing = Math.max(0, this.pushing - dt / 2.1);
        p.v = Math.min(7.2, p.v + dt * 3.3);
      }
      const can = p.v > 4.5;
      const slide = input.slide && can && !p.air;
      const steer = clamp(input.steer, -1, 1);
      if (slide && p.slideAmt < 0.05) {
        // break the wheels loose toward the way you steer, or the way the road goes
        const next = track.bends.find((b) => b.end > p.s && b.s < p.s + 70);
        p.slideDir = Math.abs(steer) > 0.15 ? Math.sign(steer) : next ? next.dir : p.slideDir;
        this.stats.slides++;
      }
      p.slideAmt = damp(p.slideAmt, slide ? 1 : 0, slide ? 6.5 : 5.5, dt);
      p.tuck = damp(p.tuck, input.tuck && !slide && Math.abs(steer) < 0.75 ? 1 : 0, 3.6, dt);
      const from = p.s;
      if (p.air) glide(p, f, dt);
      else roll(p, f, dt, { steer, slide });
      p.v += burn(p, input, dt) * Math.max(0, 1 - p.v / 38) * dt;
      const l = this.lift(p, dt, input);
      if (l) this.landed(l);
      this.points(dt, slide, steer);
      this.works(from);
      if (!p.air) this.verge(dt);
      this.warn();
      if (p.s >= track.finish && this.state === 'run') this.done();
    } else if (this.state === 'bail') {
      p.v = damp(p.v, 0, 2.2, dt);
      p.s += p.v * dt;
      p.d = clamp(p.d + Math.sin(p.psi) * p.v * dt * 0.5, -5.2, 5.2);
      this.bailT += dt;
      if (this.bailT > 1.9) this.respawn();
    } else if (this.state === 'finish') {
      p.slideAmt = damp(p.slideAmt, 0, 4, dt);
      p.tuck = damp(p.tuck, 0, 3, dt);
      roll(p, f, dt, { steer: clamp((1.6 - p.d) * 0.08 - p.psi, -1, 1), slide: false });
      p.v = damp(p.v, p.s > track.foot - 40 ? 0 : Math.min(p.v, 9), 1.2, dt);
      p.s = Math.min(p.s, track.foot - 6);
      if (p.air) fly(p, dt, { steer: 0 }, 0, 0);
      else settle(p, dt);
    }
    this.stats.top = Math.max(this.stats.top, p.v * MPH);
    this.others(dt);
    this.traffic(dt);
    this.shown = damp(this.shown, this.score, 9, dt);
  }

  /** Height of a jump above the asphalt, and how steeply it climbs there. */
  deck(s, d) {
    for (const r of this.jumps) {
      const u = s - r.s;
      if (u < 0 || u > r.L || Math.abs(d - r.d) > r.W / 2) continue;
      const a = Math.min(u, r.L - 0.15);
      return { y: r.top(u), rise: (r.top(a + 0.15) - r.top(Math.max(0, a - 0.15))) / (a > 0.15 ? 0.3 : a + 0.15), ramp: r };
    }
    return null;
  }

  /** Rolling, leaving the ground and coming back to it. Heights are measured from the asphalt. */
  lift(r, dt, input) {
    const on = this.deck(r.s, r.d);
    const y = on ? on.y : 0;
    if (r.air) return fly(r, dt, input, y, on ? on.rise * r.v : 0);
    settle(r, dt);
    if (y < r.y - 0.05 && r.vy > 1) {
      launch(r, Math.min(r.vy, 8.8), 'ramp');
      return null;
    }
    if (y > r.y + 0.5 && r === this.p) {
      this.bail('Hit the ramp');
      return null;
    }
    r.y = y;
    r.vy = on ? on.rise * r.v : 0;
    r.ramp = on ? on.ramp : null;
    if (wish(r, input, dt)) {
      pop(r, r.vy);
      if (r === this.p) this.hooks.pop?.();
    }
    return null;
  }

  landed(l) {
    const { p } = this;
    this.hooks.land?.(l);
    if (l.bad) {
      this.bail(l.bad);
      return;
    }
    const t = trick(l);
    if (!t) return;
    const pts = t.pts * this.mult;
    this.score += pts;
    this.stats.tricks++;
    this.stats.air = Math.max(this.stats.air, l.time);
    earn(p, t.pts);
    if (t.pts > 330) this.mult = Math.min(12, this.mult + 1);
    this.hooks.trick?.(t.name, pts, l);
  }

  /** Barriers in the lane: hop them or steer around. */
  works(from) {
    const { p } = this;
    for (const b of this.blocks) {
      if (from >= b.s || p.s < b.s || Math.abs(p.d - b.d) > b.w / 2 + 0.22) continue;
      if (p.y < b.h - 0.14) this.bail('Hit a barrier');
      else {
        this.mult = Math.min(12, this.mult + 1);
        this.score += 200 * this.mult;
        earn(p, 330);
        this.hooks.trick?.('Barrier hop', 200 * this.mult);
      }
    }
  }

  points(dt, slide) {
    const { p } = this;
    if (slide) {
      const ft = p.v * dt * 3.28084;
      this.slideFt += ft;
      this.combo = { ft: this.slideFt, pts: Math.round(this.slideFt * 3.1) * this.mult, live: true, age: 0 };
    } else if (this.slideFt > 0 && p.slideAmt < 0.35) {
      if (this.slideFt > 12) {
        this.score += this.combo.pts;
        this.stats.longest = Math.max(this.stats.longest, this.slideFt);
        earn(p, this.slideFt * 3.1);
        this.combo.live = false;
      } else this.combo = null;
      this.slideFt = 0;
    }
    if (this.combo && !this.combo.live) {
      this.combo.age += dt;
      if (this.combo.age > 1.6) this.combo = null;
    }
    this.score += p.v * dt * (p.v * MPH > 40 ? 1.6 : 0.6) * (1 + (this.mult - 1) * 0.25);
  }

  verge(dt) {
    const { p } = this;
    const out = Math.abs(p.d) - ROAD.half;
    const off = out > -0.12;
    this.wobble = damp(this.wobble, off ? 1 : 0, off ? 9 : 3, dt);
    if (off) {
      p.v = Math.max(3.5, p.v - (4 + Math.max(0, out) * 7) * dt);
      // the dirt drags the board, nudge it back to the asphalt
      p.psi = damp(p.psi, -Math.sign(p.d) * 0.10, 2.2, dt);
      this.mult = 1;
    }
    if (out > 1.05) this.bail('Off the road');
    if (p.v > 4 && Math.abs(p.psi) > 0.82) this.bail('Lost it');
  }

  warn() {
    const { track, p } = this;
    if (!this.taught && this.state === 'run' && p.s > this.jumps[0].s - 70) {
      this.taught = true;
      this.say('Ramp ahead', this.hooks.touch?.() ? 'tap JUMP at the edge for more air' : 'press X at the edge for more air', 'hint');
    }
    const i = track.bends.findIndex((b) => b.s > p.s && b.sharp);
    if (i < 0 || i === this.warned) return;
    const b = track.bends[i];
    const gap = b.s - p.s;
    const vmax = Math.sqrt((G * 0.80) * b.r);
    if (gap < 26 + p.v * 2.3 && p.v > vmax - 2.5) {
      this.warned = i;
      this.say('Sharp bend', this.hooks.touch?.() ? 'hold SLIDE early to slow down' : 'hold space early to slow down', 'hint');
    }
  }

  bail(why) {
    if (this.state !== 'run' && this.state !== 'demo') return;
    if (this.state === 'demo') {
      this.p.psi = 0;
      this.p.d = clamp(this.p.d, -3, 3);
      this.p.spin = 0;
      return;
    }
    this.state = 'bail';
    this.bailT = 0;
    this.stats.bails++;
    this.mult = 1;
    this.slideFt = 0;
    this.combo = null;
    this.say(why, 'back on the board…', 'bad');
    this.hooks.bail?.();
  }

  respawn() {
    const { p, track } = this;
    // somewhere straight just behind the mistake
    let s = Math.max(track.start, p.s - 14);
    while (s > track.start && Math.abs(track.k[Math.floor(s)]) > 0.004) s -= 2;
    const busy = this.blocks.some((b) => b.s > s && b.s < s + 48) || this.jumps.some((b) => b.s > s - 4 && b.s < s + 20);
    Object.assign(p, this.spawn(s, busy ? -0.6 : 1.7, 5.5, p.assist), { boost: p.boost });
    this.cars = this.cars.filter((c) => Math.abs(c.s - s) > 70);
    this.state = 'run';
    this.pushing = 0.45;
    this.hooks.respawn?.();
  }

  done() {
    this.state = 'finish';
    if (this.combo?.live) this.score += this.combo.pts;
    this.combo = null;
    this.score += Math.max(0, Math.round((240 - this.time) * 25));
    this.hooks.finish?.({ time: this.time, score: Math.round(this.score), ...this.stats });
  }

  others(dt) {
    const { p, track } = this;
    const moving = this.state !== 'ready';
    const avoid = [...this.cars, ...this.blocks];
    for (const r of this.rivals) {
      const f = track.at(r.s, {});
      if (!moving) continue;
      const want = r.want + 1.25 * noise(r.s * 0.011, r.seed) + (Math.abs(p.s - r.s) < 6 && Math.abs(p.d - r.want) < 1.2 ? Math.sign(r.want - p.d || 1) * 1.1 : 0);
      const jump = this.jumps.find((j) => j.s > r.s && j.s < r.s + 75);
      const cmd = pilot(track, r, jump && (jump.s + r.seed * 7) % 3 < 1.7 ? jump.d : clamp(want, -2.6, 2.9), avoid, 0.97);
      this.along(r, f, dt, cmd);
      if (r.v < 6) r.v += 3.2 * dt;
      // stay around the player so there is always someone to chase
      const gap = r.s - (p.s + r.lead + 8 * noise(this.time * 0.05, r.seed));
      const pull = clamp(-gap * 0.05, -1.6, 2.2) * r.pace;
      r.v = clamp(r.v + pull * dt, 2, 27);
      if (gap < -60 || gap > 120) {
        r.s = clamp(p.s + (gap < 0 ? -26 : 95), track.start, track.foot - 8);
        r.v = p.v;
        r.d = r.want;
        r.psi = 0;
      }
      r.d = clamp(r.d, -3.5, 3.6);
      r.psi = clamp(r.psi, -0.5, 0.5);
      r.s = Math.min(r.s, track.foot - 5 - r.seed * 0.3);
      if (r.s > track.finish + 20) r.v = damp(r.v, 0, 1, dt);
    }
  }

  /** One step of another rider: slides, tucks and jumps like the player. */
  along(r, f, dt, cmd) {
    if (cmd.slide && r.slideAmt < 0.05) r.slideDir = Math.sign(f.k + cmd.steer * 0.02) || 1;
    r.slideAmt = damp(r.slideAmt, cmd.slide && !r.air ? 1 : 0, 6, dt);
    r.tuck = damp(r.tuck, cmd.tuck && !r.air ? 1 : 0, 3, dt);
    if (r.air) glide(r, f, dt);
    else roll(r, f, dt, { steer: cmd.steer, slide: cmd.slide });
    this.lift(r, dt, show(r, r.seed));
  }

  traffic(dt) {
    const { p, track } = this;
    if (this.state === 'run' || this.state === 'demo') {
      if (p.s + 210 > this.nextCar && this.nextCar < track.finish - 60) {
        this.addCar(Math.min(track.foot - 10, this.nextCar + 170), -1);
        this.nextCar += 105 + this.rand() * 130;
        if (this.rand() < 0.22 && p.s > track.start + 250) this.addCar(p.s + 150, 1);
      }
    }
    for (const c of this.cars) {
      const f = track.at(c.s, {});
      const slow = Math.min(c.v, Math.sqrt(5.5 / Math.max(0.0015, Math.abs(f.k))));
      c.now = damp(c.now ?? slow, slow, 2, dt);
      c.s += c.dir * c.now * dt;
      this.lane(c, dt);
      if (this.state !== 'run' && this.state !== 'demo') continue;
      const gap = c.s - p.s;
      const lat = Math.abs(c.d - p.d);
      if (Math.abs(gap) < 2.45 && lat < 1.16) {
        if (p.y < 1.2) this.bail('Hit a car');
        else if (!c.passed) {
          this.mult = Math.min(12, this.mult + 2);
          this.score += 500 * this.mult;
          earn(p, 700);
          this.hooks.trick?.('Car jump', 500 * this.mult);
        }
        c.passed = true;
      }
      if (!c.passed && (c.dir < 0 ? gap < 0 : gap < -1)) {
        c.passed = true;
        if (lat < 2.55 && p.v > 8 && this.state !== 'bail') {
          this.mult = Math.min(12, this.mult + 1);
          this.stats.close++;
          this.score += 120 * this.mult;
          earn(p, 260);
          this.say(`+${this.mult}x`, 'Close pass', 'close');
          this.hooks.close?.();
        }
      }
    }
    this.cars = this.cars.filter((c) => c.s > p.s - 60 && c.s < p.s + 420 && c.s > 8 && c.s < track.foot - 6);
  }

  /** Cars swing around whatever stands in their lane. */
  lane(c, dt) {
    const near = (o) => {
      const g = (o.s - c.s) * c.dir;
      return g > -9 && g < 34 && o.d * c.dir > 0;
    };
    c.d = damp(c.d, c.dir * (this.blocks.some(near) || this.jumps.some(near) ? -0.15 : 1.95), 1.6, dt);
  }

  /** Curvature ahead as 0..1 danger for a given stretch, used by the minimap. */
  danger(s) {
    const k = Math.abs(this.track.k[Math.floor(this.track.wrap(s))]);
    return smooth(1 / 120, 1 / 42, k);
  }
}
