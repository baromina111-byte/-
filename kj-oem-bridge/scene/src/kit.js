// 장면 코드가 함께 쓰는 도구: 수학, 형태 만들기, 여러 부품을 한 덩어리로 합치기
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, LatheGeometry,
  Matrix3, Matrix4, PlaneGeometry, Quaternion, Vector2, Vector3,
} from 'three';

export const PAPER = '#ECE6DA', CARD = '#F6F2E9', INK = '#191714', IRON = '#2B2722';
export const RUST = '#9B4A2B', SAGE = '#56614F', NAVY = '#3F4A63';

/* ---------- 수학 ---------- */
export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
export const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
/** x 가 from 에서 to 로 가는 동안 0 에서 1 로 부드럽게 바뀐다 */
export const ramp = (x, from, to) => smooth(clamp((x - from) / (to - from)));
export const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** 늘 같은 순서로 나오는 난수. 새로 고쳐도 그림이 달라지지 않는다 */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- 형태 ---------- */
export const box = (w, h, d) => new BoxGeometry(w, h, d);
export const plane = (w, h, cols = 1, rows = 1) => new PlaneGeometry(w, h, cols, rows);
export const cylinder = (top, bottom, h, sides = 20, open = false) => new CylinderGeometry(top, bottom, h, sides, 1, open);
export const lathe = (profile, sides = 24) => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides);

/** 모서리가 둥근 납작한 조각. 위쪽 모서리는 shoulder 만큼 굴린다. 첫 꼭짓점이 한가운데라 밝기를 달리 줄 수 있다 */
export function tile(w, h, radius, shoulder = radius) {
  const position = [0, 0, 0], index = [], turns = 7;
  const corners = [[1, 1, shoulder], [-1, 1, shoulder], [-1, -1, radius], [1, -1, radius]];
  corners.forEach(([sx, sy, r], quarter) => {
    for (let i = 0; i < turns; i++) {
      const angle = (quarter + i / (turns - 1)) * Math.PI / 2;
      position.push(sx * (w / 2 - r) + Math.cos(angle) * r, sy * (h / 2 - r) + Math.sin(angle) * r, 0);
    }
  });
  const rim = corners.length * turns;
  for (let i = 0; i < rim; i++) index.push(0, i + 1, (i + 1) % rim + 1);
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/** 모서리를 굴린 상자. soft 가 클수록 모서리가 매끈하다 */
export function roundedBox(w, h, d, radius = .02, soft = 1) {
  const cells = soft * 2 + 1, shape = new BoxGeometry(1, 1, 1, cells, cells, cells), half = .5 / cells;
  const { position, normal } = shape.attributes, corner = new Vector3(), out = new Vector3();
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  for (let i = 0; i < position.count; i++) {
    corner.fromBufferAttribute(position, i);
    const sx = Math.sign(corner.x), sy = Math.sign(corner.y), sz = Math.sign(corner.z);
    out.set(corner.x - sx * half, corner.y - sy * half, corner.z - sz * half).normalize();
    position.setXYZ(i, (w / 2 - r) * sx + out.x * r, (h / 2 - r) * sy + out.y * r, (d / 2 - r) * sz + out.z * r);
    normal.setXYZ(i, out.x, out.y, out.z);
  }
  return shape;
}

/** 길을 따라 납작한 관을 만든다. path: [{ at: [x, y, z], w: 반너비, t: 반두께, color }] */
export function tube(path, sides = 12, squareness = .8) {
  const position = [], color = [], index = [];
  const up = new Vector3(0, 1, 0), along = new Vector3(), across = new Vector3(), lift = new Vector3(), a = new Vector3(), b = new Vector3(), tone = new Color();
  path.forEach((ring, i) => {
    a.fromArray(path[Math.max(0, i - 1)].at);
    b.fromArray(path[Math.min(path.length - 1, i + 1)].at);
    along.subVectors(b, a).normalize();
    across.crossVectors(along, up).normalize();
    lift.crossVectors(across, along).normalize();
    tone.set(ring.color || '#fff');
    for (let j = 0; j < sides; j++) {
      const turn = j / sides * Math.PI * 2, c = Math.cos(turn), s = Math.sin(turn);
      const x = Math.sign(c) * Math.pow(Math.abs(c), squareness) * ring.w, y = Math.sign(s) * Math.pow(Math.abs(s), squareness) * ring.t;
      position.push(ring.at[0] + across.x * x + lift.x * y, ring.at[1] + across.y * x + lift.y * y, ring.at[2] + across.z * x + lift.z * y);
      color.push(tone.r, tone.g, tone.b);
      if (!i) continue;
      const next = (j + 1) % sides, prev = (i - 1) * sides, here = i * sides;
      index.push(prev + j, prev + next, here + j, prev + next, here + next, here + j);
    }
  });
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  shape.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/* ---------- 합치기 ---------- */
const WHOLE = [1, 1, 1], ZERO = [0, 0, 0];
/** 부품의 색칠 방식. 셰이더가 aTrait.x 로 읽는다. 0~1 은 물건 색이 배어드는 정도이고, 유리는 옅게 밴다 */
export const FIXED = 0, GLASS = .42, TINTED = 1, LABEL = 2;

/**
 * 부품 여러 개를 한 덩어리로 합친다. 그리기 호출을 줄이는 핵심이다.
 * part: { shape, color, at: 이동, turn: 회전, scale: 배율, grain: 무늬 배율, paint: FIXED|GLASS|TINTED|LABEL,
 *         gloss: 0~1 광택, shade: 0~1 또는 (x, y, z) => 0~1 하늘이 보이는 정도 }
 */
export function weld(parts) {
  const total = parts.reduce((n, part) => n + part.shape.attributes.position.count, 0);
  const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), color = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2), trait = new Float32Array(total * 3), index = [];
  const matrix = new Matrix4(), normalMatrix = new Matrix3(), spin = new Quaternion(), euler = new Euler();
  const p = new Vector3(), n = new Vector3(), move = new Vector3(), size = new Vector3(), tone = new Color();
  let base = 0;
  for (const { shape, at = ZERO, turn = ZERO, scale = WHOLE, grain = .25, paint = FIXED, gloss = 0, shade = 1, color: hue = '#fff' } of parts) {
    const { position: from, normal: facing, color: painted } = shape.attributes;
    matrix.compose(move.fromArray(at), spin.setFromEuler(euler.fromArray(turn)), size.fromArray(scale));
    normalMatrix.getNormalMatrix(matrix);
    tone.set(hue);
    for (let i = 0; i < from.count; i++) {
      const k = base + i;
      p.fromBufferAttribute(from, i).applyMatrix4(matrix).toArray(position, k * 3);
      n.fromBufferAttribute(facing, i).applyMatrix3(normalMatrix).normalize().toArray(normal, k * 3);
      color[k * 3] = tone.r * (painted ? painted.getX(i) : 1);
      color[k * 3 + 1] = tone.g * (painted ? painted.getY(i) : 1);
      color[k * 3 + 2] = tone.b * (painted ? painted.getZ(i) : 1);
      trait[k * 3] = paint;
      trait[k * 3 + 1] = gloss;
      trait[k * 3 + 2] = typeof shade === 'function' ? shade(p.x, p.y, p.z) : shade;
      // 무늬는 면이 바라보는 쪽에서 곧게 입힌다. 나뭇결은 늘 가로로 흐른다
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      uv[k * 2] = (az >= ax && az >= ay ? p.x : ay >= ax ? p.x : p.z) * grain;
      uv[k * 2 + 1] = (ay > az && ay >= ax ? p.z : p.y) * grain;
    }
    const order = shape.index, corners = order ? order.count : from.count;
    for (let i = 0; i < corners; i++) index.push(base + (order ? order.getX(i) : i));
    base += from.count;
  }
  const whole = new BufferGeometry();
  whole.setAttribute('position', new BufferAttribute(position, 3));
  whole.setAttribute('normal', new BufferAttribute(normal, 3));
  whole.setAttribute('uv', new BufferAttribute(uv, 2));
  whole.setAttribute('color', new BufferAttribute(color, 3));
  whole.setAttribute('aTrait', new BufferAttribute(trait, 3));
  whole.setIndex(index);
  whole.computeBoundingSphere();
  return whole;
}
