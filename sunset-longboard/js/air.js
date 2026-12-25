import { clamp, damp } from './util.js';

// Leaving the ground, tricks and landing. Shared by the race, the free ride and every other rider.
export const G = 9.81;
const POP = 4.5; // m/s of an ollie
const HARD = 13.5; // hitting the ground faster than this hurts

export const grounded = () => ({ y: 0, vy: 0, air: false, airT: 0, top: 0, spin: 0, spinV: 0, grab: 0, grabT: 0, land: 0, ramp: null, hold: 0, wish: 0, boost: 0.4, fire: 0 });

/** Jump now, or within the next tenth of a second if the board is still in the air. */
export function wish(r, input, dt) {
  r.wish = input.jump ? 0.13 : Math.max(0, r.wish - dt);
  return r.wish > 0 && !r.air;
}

export function launch(r, vy, how = 'ollie') {
  r.air = true;
  r.airT = 0;
  r.vy = vy;
  r.from = r.y;
  r.top = r.y;
  r.how = how;
  r.spin = 0;
  r.spinV = 0;
  r.grabT = 0;
  r.hold = 0.32;
  r.wish = 0;
}

export const pop = (r, slope) => launch(r, Math.min(10.2, Math.max(slope, slope * 0.6) + POP + (r.ramp ? 1.6 : 0)), r.ramp ? 'ramp' : 'ollie');

/** One step of flight. Returns null, or how the landing went. */
export function fly(r, dt, input, ground, slope) {
  r.airT += dt;
  r.wish = input.jump ? 0.13 : Math.max(0, r.wish - dt); // pressed just before touching down
  // holding the key floats a little longer
  const float = input.hold && r.hold > 0 && r.vy > 0;
  if (float) r.hold -= dt;
  const g = G * (float ? 0.45 : 1.04);
  r.y += r.vy * dt - 0.5 * g * dt * dt;
  r.vy -= g * dt;
  r.top = Math.max(r.top, r.y);
  // a short hop leaves no time to spin, and near the ground the board straightens by itself
  const left = (r.vy + Math.sqrt(r.vy * r.vy + 2 * G * Math.max(0, r.y - ground))) / G;
  const turn = Math.abs(input.steer) > 0.35 && left > 0.24 && (r.spinV || left > 0.5) ? Math.sign(input.steer) : 0;
  if (turn && r.airT > 0.08) r.spinV = damp(r.spinV, turn * 8.2, 7, dt);
  else {
    // let go and the board looks for the nearest way to land straight
    const to = Math.round((r.spin + r.spinV * 0.12) / Math.PI) * Math.PI;
    r.spinV = damp(r.spinV, clamp((to - r.spin) * 11, -11, 11), 16, dt);
  }
  r.spin += r.spinV * dt;
  const grab = input.slide && r.airT > 0.12;
  r.grab = damp(r.grab, grab ? 1 : 0, 10, dt);
  if (grab) r.grabT += dt;
  if (r.y > ground) return null;
  const impact = Math.min(slope, 3) - r.vy; // running into a bank is no harder than a hard landing
  const turns = Math.round(r.spin / Math.PI);
  const off = Math.abs(r.spin - turns * Math.PI);
  const out = { impact, turns: Math.abs(turns), off, time: r.airT, grab: r.grabT, height: r.top - Math.max(r.from, ground), how: r.how, bad: '' };
  if (impact > HARD) out.bad = 'Too hard';
  else if (off > 1.1 && r.airT > 0.45) out.bad = 'Sideways landing';
  r.air = false;
  r.y = ground;
  r.vy = slope;
  r.land = clamp(impact / 9, 0.15, 1);
  // half turns land riding backwards and swing round again
  r.spin -= Math.round(r.spin / (2 * Math.PI)) * 2 * Math.PI;
  r.spinV = 0;
  r.ramp = null;
  return out;
}

/** Things that fade out on the ground. */
export function settle(r, dt) {
  r.land = damp(r.land, 0, 5, dt);
  r.spin = damp(r.spin, 0, 6.5, dt);
  r.grab = damp(r.grab, 0, 9, dt);
}

/** Name and worth of a jump. */
export function trick(l) {
  if (l.time < 0.42) return null;
  const parts = [];
  if (l.turns) parts.push(String(l.turns * 180));
  if (l.grab > 0.22) parts.push('Grab');
  if (!parts.length) parts.push(l.time > 1.5 ? 'Big Air' : l.how === 'ollie' ? 'Ollie' : 'Air');
  const pts = 40 + l.time * 130 + l.turns * 170 + l.grab * 220 + (l.time > 1.5 ? 200 : 0);
  return { name: parts.join(' + '), pts: Math.round(pts / 10) * 10, air: l.time };
}

/** Earned by tricks, burnt for speed. Returns the extra push in m/s². */
export function burn(r, input, dt) {
  const on = input.boost && r.boost > 0.02 && !r.air;
  if (on) r.boost = Math.max(0, r.boost - dt * 0.30);
  r.fire = damp(r.fire, on || (input.boost && r.air && r.fire > 0.3) ? 1 : 0, on ? 9 : 3, dt);
  return on ? 7.5 : 0;
}
export const earn = (r, pts) => {
  r.boost = Math.min(1, r.boost + pts / 2200);
};
