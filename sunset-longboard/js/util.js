// Small math helpers shared by every module.
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const wrapPi = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint8Array(512);
const GRAD = new Float32Array(512);
{
  const rand = rng(7331);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
    GRAD[i] = (PERM[i] / 255) * Math.PI * 2;
  }
}

function corner(ix, iy, fx, fy) {
  const g = GRAD[PERM[(ix & 255) + PERM[iy & 255]]];
  return Math.cos(g) * fx + Math.sin(g) * fy;
}

/** Gradient noise, about -0.7..0.7. */
export function noise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return lerp(
    lerp(corner(ix, iy, fx, fy), corner(ix + 1, iy, fx - 1, fy), u),
    lerp(corner(ix, iy + 1, fx, fy - 1), corner(ix + 1, iy + 1, fx - 1, fy - 1), u),
    v,
  );
}

export function fbm(x, y, octaves = 4, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y) * amp;
    amp *= gain;
    x = x * 2.03 + 17.1;
    y = y * 2.03 - 9.7;
  }
  return sum;
}

export function ridged(x, y, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    const m = noise(x, y);
    const n = 1 - Math.sqrt(m * m + 0.0045) * 1.9; // rounded crests
    const r = n * n * prev;
    sum += r * amp;
    prev = clamp(r * 1.4);
    amp *= 0.5;
    x = x * 2.07 + 31.7;
    y = y * 2.07 + 11.3;
  }
  return sum;
}

/** Brand on the finish banner. The shirt, neck label and helmet carry it in the textures of rider.glb. */
export const BRAND = 'DAYMOV';

/** The real shop. The tags tell its own statistics that a visitor came out of the game, and from where in it. */
const SHOP = 'https://baromina.cafe24.com/';
export const shopLink = (place) => {
  const u = new URL(SHOP);
  for (const [k, v] of [['source', 'daymov-downhill'], ['medium', 'game'], ['campaign', place]]) u.searchParams.set(`utm_${k}`, v);
  return u.href;
};
