import { G, burn, earn, fly, launch, pop, settle, wish } from './air.js';
import { Game, MPH, pilot } from './sim.js';
import { ridable } from './places.js';
import { ROAD } from './track.js';
import { clamp, damp, lerp, noise, wrapPi } from './util.js';

// what each ground does to the wheels: rolling loss, loss per m/s, grip, speed reached by pushing
const SURF = {
  road: { roll: 0.085, drag: 0, grip: 0.80, push: 8.5, rough: 0 },
  pad: { roll: 0.10, drag: 0, grip: 0.82, push: 8.5, rough: 0 },
  ramp: { roll: 0.10, drag: 0, grip: 0.82, push: 8.5, rough: 0 },
  deck: { roll: 0.10, drag: 0, grip: 0.84, push: 8.5, rough: 0.12 },
  trail: { roll: 0.24, drag: 0.03, grip: 0.66, push: 8, rough: 0.35 },
  grass: { roll: 0.65, drag: 0.05, grip: 0.54, push: 7, rough: 0.8 },
  sand: { roll: 1.3, drag: 0.10, grip: 0.46, push: 5.5, rough: 0.6 },
  rock: { roll: 0.9, drag: 0.06, grip: 0.52, push: 6, rough: 1 },
};
const CELL = 16;
const PIVOT = 1 / 2.4;

/** The whole hill to ride: any direction, on or off the road. */
export class Roam extends Game {
  constructor(track, terrain, places, solids, hooks, save) {
    super(track, places, hooks);
    this.roam = true;
    this.terrain = terrain;
    this.places = places;
    this.save = save;
    this.got = new Set(save.get('socks', []));
    this.medals = save.get('medals', {});
    this.hash = new Map();
    for (const s of solids) {
      const r = s.r ?? Math.hypot(s.w, s.d);
      for (let a = Math.floor((s.x - r - 1) / CELL); a <= Math.floor((s.x + r + 1) / CELL); a++) {
        for (let b = Math.floor((s.z - r - 1) / CELL); b <= Math.floor((s.z + r + 1) / CELL); b++) {
          const key = a * 65536 + b;
          if (!this.hash.has(key)) this.hash.set(key, []);
          this.hash.get(key).push(s);
        }
      }
    }
    this.o = {};
    this.f = {};
  }

  reset() {
    super.reset();
    this.quest = null;
    this.leave = null;
    this.wait = 0;
  }

  /** Begin at one of the named places. */
  start(spot) {
    this.state = 'run';
    this.pushing = 0;
    this.travel(spot);
    this.rivals.forEach((r, i) => Object.assign(r, { s: this.track.wrap(this.p.s + [16, 42, -30][i]), v: 7, d: r.want, y: 0, air: false }));
  }

  travel(spot) {
    this.quest = null;
    // arriving on top of a challenge does not start it
    this.leave = this.places.quests.map((q) => q.marks[0]).find((m) => Math.hypot(m.x - spot.x, m.z - spot.z) < 4.5) ?? null;
    this.cars = [];
    this.put(spot.x, spot.z, spot.h, 2);
    this.safe = [{ x: spot.x, z: spot.z, h: spot.h }];
    this.hooks.respawn?.();
  }

  put(x, z, h, v) {
    const { p } = this;
    Object.assign(p, this.spawn(0, 0, v, 0), { boost: p.boost, free: true, x, z, h, push: 0, pitch: 0, roll: 0, dir: 1, kind: 'road', fall: 0 });
    p.y = this.floor(x, z);
    this.locate();
  }

  /** Top of whatever is underneath: ground or a jump. */
  floor(x, z, o = this.o) {
    let y = ridable(this.terrain, this.track, x, z, o);
    o.land = y;
    o.ramp = null;
    for (const r of this.places.tops) {
      const t = r.deck(x, z);
      if (t > y) {
        y = t;
        o.ramp = r;
        o.kind = r.kind ?? 'ramp';
      }
    }
    return y;
  }

  /** The same without the wooden jumps: what the camera takes for the ground. */
  base(x, z, o = (this.b ??= {})) {
    const y = this.floor(x, z, o);
    return o.ramp?.solid ? y : Math.max(o.land, 0); // the sea is a floor too, not its bed
  }

  /** Where that is along the road, for the map, the traffic and the scenery sounds. */
  locate() {
    const { p, o, track } = this;
    this.floor(p.x, p.z, o);
    p.s = o.s;
    p.d = o.d;
    p.kind = o.kind;
    const f = track.at(o.s, this.f);
    const psi = wrapPi(p.h - f.h);
    p.dir = Math.abs(psi) > Math.PI / 2 ? -1 : 1;
    p.psi = p.dir < 0 ? wrapPi(psi - Math.PI) : psi;
    p.up = p.y - f.y; // height above the road next to it
  }

  update(dt, input) {
    const { p } = this;
    this.time += dt;
    if (this.state === 'run') {
      this.ride(dt, input);
      this.pick();
      this.contest(dt);
    } else if (this.state === 'bail') {
      p.v = damp(p.v, 0, 2.4, dt);
      this.move(dt);
      const y = this.floor(p.x, p.z);
      if (p.y > y + 0.05) {
        p.vy -= G * dt;
        p.y = Math.max(y, p.y + p.vy * dt);
      } else p.y = y;
      this.locate();
      this.bailT += dt;
      if (this.bailT > 1.7) this.respawn();
    }
    this.stats.top = Math.max(this.stats.top, p.v * MPH);
    this.others(dt);
    this.traffic(dt);
    this.shown = damp(this.shown, this.score, 9, dt);
  }

  move(dt) {
    const { p } = this;
    p.x += Math.sin(p.h) * p.v * dt;
    p.z -= Math.cos(p.h) * p.v * dt;
  }

  ride(dt, input) {
    const { p, o } = this;
    const steer = clamp(input.steer, -1, 1);
    const surf = SURF[p.kind];
    const fx = Math.sin(p.h);
    const fz = -Math.cos(p.h);
    const E = 0.7;
    const back = this.floor(p.x - fx * E, p.z - fz * E, {});
    const front = this.floor(p.x + fx * E, p.z + fz * E, {});
    const here = p.air ? this.floor(p.x, p.z, {}) : p.y;
    const under = clamp((back - here) / E, -1.6, 1.6); // slope just ridden, positive downhill
    const fall = p.kind === 'ramp' || p.kind === 'deck' ? under : clamp((back - front) / (2 * E), -1.6, 1.6);
    const left = this.floor(p.x + fz * 0.4, p.z - fx * 0.4, {});
    const right = this.floor(p.x - fz * 0.4, p.z + fx * 0.4, {});
    p.fall = damp(p.fall, fall, 9, dt);
    p.pitch = p.air ? damp(p.pitch, 0, 2, dt) : Math.atan(fall);
    p.roll = p.air ? damp(p.roll, 0, 3, dt) : -Math.atan(clamp((right - left) / 0.8, -0.6, 0.6));

    const slide = input.slide && p.v > 4 && !p.air;
    if (slide && p.slideAmt < 0.05) {
      p.slideDir = Math.abs(steer) > 0.15 ? Math.sign(steer) : p.slideDir;
      this.stats.slides++;
    }
    p.slideAmt = damp(p.slideAmt, slide ? 1 : 0, slide ? 6.5 : 5.5, dt);
    p.tuck = damp(p.tuck, input.tuck && !slide && !p.air && p.v > 9 && Math.abs(steer) < 0.75 ? 1 : 0, 3.6, dt);
    const v0 = p.v;
    if (!p.air) {
      // the steepest slopes are kind, the way they are on the coast road
      const sin = fall / Math.sqrt(1 + fall * fall);
      const g = sin < 0.105 ? sin : 0.105 + (sin - 0.105) * 0.45;
      let a = G * g * 1.12 - (slide ? 0.0045 : lerp(0.0042, 0.00185, p.tuck)) * p.v * p.v - (p.v > 0.05 || g > 0 ? surf.roll + surf.drag * p.v : 0);
      if (slide) a -= lerp(3.4, 6.2, p.slideAmt);
      else if (input.slide) a -= 6; // foot brake at walking pace
      a -= Math.abs(p.lat) * 0.035;
      const push = input.tuck && !input.slide && p.v < surf.push;
      if (push) a += 5.6 * (1 - p.v / surf.push) + Math.max(0, -G * g * 0.5);
      p.push = damp(p.push, push && p.v < surf.push * 0.92 && fall < 0.09 ? 1 : 0, 6, dt);
      p.acc = a;
      p.v = Math.max(0, p.v + a * dt);
      const grip = G * surf.grip * (slide ? 1.3 : lerp(1.06, 0.8, p.tuck));
      const v2 = Math.max(p.v * p.v, 0.5);
      const room = Math.min(PIVOT, grip / v2);
      const k = clamp(steer * room + this.guide(steer), -room, room);
      p.kappa = damp(p.kappa, k, slide ? 7 : 5.6, dt);
      p.lat = p.v * p.v * p.kappa;
      // a standing board can be picked up and turned
      p.h = wrapPi(p.h + p.v * p.kappa * dt + steer * 2.1 * Math.max(0, 1 - p.v / 3.2) * dt);
    } else {
      p.kappa = damp(p.kappa, 0, 8, dt);
      p.lat = 0;
      p.push = 0;
      p.v = Math.max(0, p.v - 0.0016 * p.v * p.v * dt);
      p.h = wrapPi(p.h + steer * 0.35 * dt); // a little say over where to come down
    }
    p.v += burn(p, input, dt) * Math.max(0, 1 - p.v / 38) * dt;
    this.shoot(dt);
    if (this.got.size === this.places.socks.length) p.boost = 1;

    const [x0, z0] = [p.x, p.z];
    this.move(dt);
    const y = this.floor(p.x, p.z, o);
    if (y > p.y + 0.55 && o.ramp) {
      // the side of a jump is a wall
      [p.x, p.z] = [x0, z0];
      this.bump(o.ramp.solid ? 'Hit a wall' : 'Hit the ramp');
    } else if (p.air) {
      const l = fly(p, dt, input, y, clamp((y - here) / Math.max(0.05, p.v * dt), -1.2, 1.2) * p.v);
      if (l) this.landed(l);
    } else {
      settle(p, dt);
      const vy = -under * v0;
      const T = 0.22;
      const ahead = this.floor(p.x + Math.sin(p.h) * p.v * T, p.z - Math.cos(p.h) * p.v * T, {});
      p.ramp = o.ramp?.solid ? null : o.ramp;
      if (wish(p, input, dt)) {
        p.y = y;
        pop(p, vy);
        this.hooks.pop?.();
      } else if (p.v > 5 && p.y + vy * dt - 0.5 * G * dt * dt > y + 0.004 && p.y + vy * T - 0.5 * G * T * T > ahead + 0.24) {
        launch(p, clamp(vy, -9, 7.6), o.ramp || p.kind === 'ramp' ? 'ramp' : 'air');
      } else {
        p.y = y;
        p.vy = vy;
      }
    }
    if (this.state !== 'run') return;
    this.locate();
    this.wobble = damp(this.wobble, p.air ? 0 : SURF[p.kind].rough * clamp(p.v / 9), 6, dt);
    this.points(dt, slide);
    this.solid(y);
    this.keep(dt);
  }

  /** A quiet hand that keeps the board on a road or a trail while nobody steers. */
  guide(steer) {
    const { p, places, track } = this;
    if (Math.abs(steer) > 0.6 || p.v < 2) return 0;
    const L = 5 + p.v * 0.55;
    let tx;
    let tz;
    if (p.kind === 'road') {
      const a = track.point(p.s + p.dir * L, clamp(p.d, -3.4, 3.4), {});
      tx = a.px;
      tz = a.pz;
    } else if (p.kind === 'deck') {
      const a = this.ahead(L);
      if (!a) return 0;
      tx = a.x;
      tz = a.z;
    } else {
      const q = places.trails.near(p.x, p.z);
      if (!q || q.dist > q.half + 2.6) return 0;
      const n = places.trails.at(q.trail, q.s);
      const dir = Math.sin(p.h) * n.fx - Math.cos(p.h) * n.fz < 0 ? -1 : 1;
      const a = places.trails.at(q.trail, q.s + dir * L);
      tx = a.x;
      tz = a.z;
    }
    const alpha = wrapPi(Math.atan2(tx - p.x, -(tz - p.z)) - p.h);
    if (Math.abs(alpha) > 0.75) return 0;
    return ((2 * Math.sin(alpha)) / L) * 0.85 * (1 - Math.abs(steer) / 0.6);
  }

  /** Strips that throw the board forward, whichever way it crosses them. */
  shoot(dt) {
    const { p } = this;
    if (p.air || p.v < 1) return;
    for (const k of this.places.strips) {
      const dx = p.x - k.x;
      const dz = p.z - k.z;
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5 || Math.abs(dx * k.fx + dz * k.fz) > k.L / 2 || Math.abs(dz * k.fx - dx * k.fz) > k.W / 2 || Math.abs(p.y - k.y) > 2) continue;
      if (Math.sin(p.h) * k.fx - Math.cos(p.h) * k.fz < 0.5) continue;
      p.v += Math.max(0, 20 - p.v) * 3.6 * dt;
      p.fire = damp(p.fire, 1, 12, dt);
      if (this.shot !== k) this.hooks.shoot?.();
      this.shot = k;
      return;
    }
    this.shot = null;
  }

  /** The middle of the way L metres on, over the roofs or down the pier. */
  ahead(L) {
    const { p, places: { town } } = this;
    const d = this.o.ramp;
    if (!d || d.type === 'house' || d.type === 'raft') return null;
    const u = (p.x - d.x) * d.fx + (p.z - d.z) * d.fz;
    const dir = Math.sin(p.h) * d.fx - Math.cos(p.h) * d.fz < 0 ? -1 : 1;
    const i = town.roofs.indexOf(d);
    if (i >= 0 && dir > 0 && (i < town.roofs.length - 1 || u + L < d.L)) return town.line(i * town.step + u + L);
    return d.at(u + dir * L);
  }

  bump(why) {
    const { p } = this;
    if (p.v > 7.5) this.bail(why);
    else {
      p.v = 0;
      if (this.time - (this.bumped ?? -1) > 0.6) this.hooks.bump?.(); // leaning on a wall is one bump
      this.bumped = this.time;
    }
  }

  solid(y) {
    const { p } = this;
    const list = this.hash.get(Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL));
    if (list) {
      for (const s of list) {
        let nx = p.x - s.x;
        let nz = p.z - s.z;
        let out;
        if (s.r !== undefined) {
          const d = Math.hypot(nx, nz) || 0.01;
          out = s.r + 0.3 - d;
          if (out <= 0 || p.y > y + 3.4) continue;
          nx /= d;
          nz /= d;
        } else {
          if (p.y > s.top) continue;
          const ox = s.w + 0.35 - Math.abs(nx);
          const oz = s.d + 0.35 - Math.abs(nz);
          if (ox <= 0 || oz <= 0) continue;
          out = Math.min(ox, oz);
          [nx, nz] = ox < oz ? [Math.sign(nx), 0] : [0, Math.sign(nz)];
        }
        p.x += nx * out;
        p.z += nz * out;
        // a glancing touch only costs speed
        const into = -(Math.sin(p.h) * nx - Math.cos(p.h) * nz);
        if (into < 0.35) p.v *= 0.92;
        else this.bump('Ouch');
        return;
      }
    }
    for (const b of this.blocks) {
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      if (Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
      const u = dx * Math.sin(b.yaw) - dz * Math.cos(b.yaw);
      const w = dx * Math.cos(b.yaw) + dz * Math.sin(b.yaw);
      if (Math.abs(w) > b.w / 2 + 0.22 || Math.abs(u) > 0.35) continue;
      if (p.y < b.y + b.h - 0.14) {
        p.x -= Math.sin(p.h) * 0.5;
        p.z += Math.cos(p.h) * 0.5;
        this.bump('Hit a barrier');
      } else if (b.at !== Math.floor(this.time / 3)) {
        b.at = Math.floor(this.time / 3);
        this.landTrick('Barrier hop', 200, 330);
      }
      return;
    }
  }

  landTrick(name, pts, worth) {
    this.mult = Math.min(12, this.mult + 1);
    this.score += pts * this.mult;
    earn(this.p, worth);
    this.hooks.trick?.(name, pts * this.mult);
  }

  /** Remembers good places to come back to, and fetches riders out of the sea. */
  keep(dt) {
    const { p, o, terrain } = this;
    const b = terrain.bounds;
    if (o.coast < -1 && p.y < 0.5) {
      this.say('Splash', '', 'bad');
      this.hooks.splash?.();
      this.respawn();
      return;
    }
    if (p.x < b.x0 + 120 || p.x > b.x1 - 120 || p.z < b.z0 + 120 || p.z > b.z1 - 120) {
      this.say('End of the map', '', 'bad');
      this.respawn();
      return;
    }
    this.wait -= dt;
    const roof = o.ramp?.type === 'roof' ? o.ramp : null;
    if (this.wait > 0 || p.air || p.v < 1.5 || !(roof || ['road', 'trail', 'pad'].includes(p.kind))) return;
    this.wait = 0.8;
    // back on a roof: in its middle, and quick enough for the next gap
    this.safe.push(roof ? { ...roof.at(clamp((p.x - roof.x) * roof.fx + (p.z - roof.z) * roof.fz, 1, roof.L * 0.4)), h: roof.h, v: 12 } : { x: p.x, z: p.z, h: p.h });
    if (this.safe.length > 4) this.safe.shift();
  }

  respawn() {
    const q = this.safe[0];
    this.put(q.x, q.z, q.h, q.v ?? 3);
    this.cars = this.cars.filter((c) => Math.abs(this.track.gap(this.p.s, c.s)) > 50);
    this.safe = [q];
    this.state = 'run';
    this.hooks.respawn?.();
  }

  points(dt, slide) {
    const score = this.score;
    super.points(dt, slide);
    // free riding pays for tricks and slides, not for distance
    if (this.score - score < 6) this.score = score;
  }

  pick() {
    const { p } = this;
    for (const k of this.places.socks) {
      if (this.got.has(k.id) || Math.abs(k.x - p.x) > 1.9 || Math.abs(k.z - p.z) > 1.9 || Math.abs(k.y - p.y - 0.9) > 1.9) continue;
      this.got.add(k.id);
      this.save.set('socks', [...this.got]);
      p.boost = Math.min(1, p.boost + 0.35);
      this.score += 500;
      this.hooks.sock?.(this.got.size, this.places.socks.length);
    }
  }

  contest(dt) {
    const { p, places } = this;
    const q = this.quest;
    if (!q) {
      if (this.leave && Math.hypot(p.x - this.leave.x, p.z - this.leave.z) > 26) this.leave = null;
      if (this.leave) return;
      const hit = places.quests.find((k) => Math.hypot(p.x - k.marks[0].x, p.z - k.marks[0].z) < 3.2 && Math.abs(p.y - k.marks[0].y) < 3);
      if (!hit) return;
      this.quest = { q: hit, i: 1, t: 0, from: this.score };
      this.mult = 1;
      this.hooks.quest?.('start', hit);
      return;
    }
    q.t += dt;
    const m = q.q.marks;
    if (q.q.time) {
      if (q.t >= q.q.time) this.settleQuest(this.score - q.from);
      else if (Math.hypot(p.x - m[0].x, p.z - m[0].z) > 75) this.drop();
      return;
    }
    const n = m[q.i];
    const d = Math.hypot(p.x - n.x, p.z - n.z);
    if (d < (q.q.road ? 7.5 : 6.5)) {
      q.i++;
      if (q.i >= m.length) this.settleQuest(q.t);
      else this.hooks.quest?.('gate', q.q);
    } else if (d > 420 || q.t > q.q.medals[2] * 2) this.drop();
  }

  drop() {
    const { q } = this.quest;
    this.quest = null;
    this.leave = q.marks[0];
    this.hooks.quest?.('drop', q);
  }

  settleQuest(value) {
    const { q } = this.quest;
    const more = !!q.time; // points: more is better, seconds: less is better
    const rank = q.medals.findIndex((m) => (more ? value >= m : value <= m));
    const old = this.medals[q.id];
    const best = !old || (more ? value > old.value : value < old.value);
    if (best) {
      this.medals[q.id] = { value, rank: rank < 0 ? 3 : rank };
      this.save.set('medals', this.medals);
    }
    this.quest = null;
    this.leave = q.marks[q.marks.length - 1];
    this.p.boost = 1;
    this.hooks.quest?.('done', q, { value, rank, best });
  }

  others(dt) {
    const { p, track } = this;
    if (this.state === 'ready') return;
    const avoid = [...this.cars, ...this.blocks];
    for (const r of this.rivals) {
      const f = track.at(r.s, {});
      const jump = this.jumps.find((j) => j.s > r.s && j.s < r.s + 75);
      const cmd = pilot(track, r, jump ? jump.d : clamp(r.want + 1.2 * noise(r.s * 0.011, r.seed), -0.4, 2.9), avoid, 0.92);
      this.along(r, f, dt, cmd);
      r.push = damp(r.push ?? 0, f.g < 0.01 && r.v < 8 ? 1 : 0, 4, dt);
      if (r.v < 6.5) r.v += 3.4 * dt;
      r.v = Math.min(r.v, 19);
      r.d = clamp(r.d, -3.5, 3.6);
      r.psi = clamp(r.psi, -0.5, 0.5);
      r.s = track.wrap(r.s);
      const gap = track.gap(p.s, r.s);
      if (Math.abs(gap) > 320 && Math.abs(p.d) < 60) {
        r.s = track.wrap(p.s + (r.seed % 2 ? 1 : -1) * 190);
        r.y = 0;
        r.air = false;
      }
    }
  }

  traffic(dt) {
    const { p, track } = this;
    this.nextIn = (this.nextIn ?? 1) - dt;
    if (this.nextIn < 0 && this.cars.length < 6) {
      this.nextIn = 2.2 + this.rand() * 4;
      const side = this.rand() < 0.75 ? p.dir : -p.dir;
      const s = track.wrap(p.s + side * (190 + this.rand() * 60));
      const dir = this.rand() < 0.5 ? 1 : -1;
      if (!this.cars.some((c) => Math.abs(track.gap(c.s, s)) < 45)) this.addCar(s, dir);
    }
    for (const c of this.cars) {
      const f = track.at(c.s, {});
      const slow = Math.min(c.v, Math.sqrt(5.5 / Math.max(0.0015, Math.abs(f.k))));
      c.now = damp(c.now ?? slow, slow, 2, dt);
      c.s = track.wrap(c.s + c.dir * c.now * dt);
      this.lane(c, dt);
      if (this.state !== 'run') continue;
      const gap = track.gap(p.s, c.s);
      const lat = Math.abs(c.d - p.d);
      if (Math.abs(gap) < 2.45 && lat < 1.16 && Math.abs(p.d) < ROAD.half + 2) {
        if (p.up < 1.2) this.bail('Hit a car');
        else if (!c.jumped) {
          c.jumped = true;
          this.landTrick('Car jump', 500, 700);
        }
      }
      const was = c.gap ?? gap;
      c.gap = gap;
      if (was * gap < 0 && Math.abs(gap) < 5 && lat > 1.16 && lat < 2.6 && Math.abs(p.v * p.dir - c.now * c.dir) > 11 && this.state === 'run') {
        this.mult = Math.min(12, this.mult + 1);
        this.stats.close++;
        this.score += 120 * this.mult;
        earn(p, 260);
        c.passed = true;
        this.say(`+${this.mult}x`, 'Close pass', 'close');
        this.hooks.close?.();
      }
    }
    this.cars = this.cars.filter((c) => Math.abs(track.gap(p.s, c.s)) < 330);
  }
}
