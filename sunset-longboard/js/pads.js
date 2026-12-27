// Levelled ground. A pad is round, or follows a line of [x, z, y] points.
const hit = { d: 0, y: 0 };

/** Distance to the edge of a pad, negative inside, and the level it is brought to. */
export function reach(p, x, z) {
  if (!p.pts) {
    hit.d = Math.hypot(x - p.x, z - p.z) - p.r;
    hit.y = p.y;
    return hit;
  }
  if (!p.box) {
    const xs = p.pts.map((q) => q[0]);
    const zs = p.pts.map((q) => q[1]);
    p.box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  }
  const out = Math.max(p.box[0] - x, x - p.box[2], p.box[1] - z, z - p.box[3]) - p.r;
  if (out > 100) {
    hit.d = out;
    return hit;
  }
  let best = Infinity;
  for (let i = 0; i < p.pts.length - 1; i++) {
    const [ax, az, ay] = p.pts[i];
    const [bx, bz, by] = p.pts[i + 1];
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const q = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (q < best) {
      best = q;
      hit.y = ay + (by - ay) * t;
    }
  }
  hit.d = Math.sqrt(best) - p.r;
  return hit;
}
