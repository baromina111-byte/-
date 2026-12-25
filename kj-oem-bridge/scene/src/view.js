// 장면마다 카메라 자리를 구한다. "보여 줄 상자가 화면의 이 자리에 꼭 맞게"만 정하면 거리는 계산으로 나오므로
// 화면 비율이 달라져도 글자 자리를 침범하지 않는다.
import { Vector3 } from 'three';
import { clamp, mix, smoother } from './kit.js';
import { DEPTH, WALL_END } from './layout.js';

export const LENS = 20; // 세로 화각(도)
const SLOPE = Math.tan(LENS * Math.PI / 360);
const OUT = 1.8; // 맞는 서랍이 나오는 길이
const NEAREST = 4; // 맞는 서랍이 몇 칸이든 이만큼은 화면에 담는다. 더 다가가면 위쪽 줄이 글자 자리로 올라온다
const TEXT = 290, HEADER = 80; // 글자가 차지하는 높이(CSS 픽셀): 세로 화면은 제목과 본문, 가로 화면은 머리글

/**
 * 장면을 비추는 방법. 세로 화면은 위쪽 clear(0~1)만큼 비운다.
 * yaw, pitch: 카메라 방향(도). yaw 0 은 만드는 쪽 정면, 180 은 여는 쪽 정면
 * see: 보여 줄 상자 [x0, y0, z0, x1, y1, z1]
 * frame: 그 상자가 들어갈 화면 자리 [왼쪽, 위, 오른쪽, 아래] (0~1)
 * lean: 자리가 남을 때 붙일 쪽 [가로, 세로]
 */
function portraitShots({ width, height, wideTop }, { low, row, span, chosen }, clear) {
  const { x, w, y0, y1 } = chosen;
  return {
    wall: {
      yaw: -10, pitch: 17, lean: [.5, 0],
      see: [-.1, -.1, 0, width + .1, height + .1, .4],
      frame: [.05, clear + .015, .95, Math.max(.985, clear + .58)],
    },
    group: low ? {
      yaw: -22, pitch: 34, lean: [.5, .2],
      see: [0, row.y0, 0, width, row.y1, 1.7],
      frame: [.03, clear + .1, .97, .86],
    } : {
      yaw: -22, pitch: 31, lean: [.5, .1],
      see: [0, wideTop, 0, width, height, 1.7],
      frame: [.03, clear + .03, .97, 1.05],
    },
    match: {
      yaw: -12, pitch: 45, lean: [.5, .2],
      see: [span[0], y0, 0, span[1], y1, OUT],
      frame: [.05, clear + .06, .95, .86],
    },
    cut: {
      yaw: 90, pitch: 62, lean: [.5, .5],
      see: [-WALL_END, y1, -DEPTH - OUT, width + .2, y1, OUT],
      frame: [-.03, clear + .03, .97, .99],
    },
    open: {
      yaw: 166, pitch: 36, lean: [.5, .3],
      see: [x - w * .95, y0 - .5, -DEPTH - OUT, x + w * .95, y1, -DEPTH],
      frame: [.04, clear + .06, .96, .95],
    },
  };
}

function landscapeShots({ width, height, smallLeft, wideTop }, { low, row, span, chosen }, clear) {
  const { x, w, y0, y1 } = chosen;
  return {
    wall: {
      yaw: -13, pitch: 20, lean: [1, .5],
      see: [-.1, -.1, 0, width + .1, height + .1, .4],
      frame: [.02, Math.max(.11, clear), .985, .97],
    },
    group: low ? {
      yaw: -24, pitch: 36, lean: [.5, .7],
      see: [0, row.y0, 0, width, row.y1, 1.7],
      frame: [.03, .5, .985, .96],
    } : {
      yaw: -27, pitch: 33, lean: [.5, .5],
      see: [smallLeft, wideTop, 0, width, height, 1.6],
      frame: [.43, Math.max(.1, clear), .98, .95],
    },
    match: low ? {
      yaw: -14, pitch: 44, lean: [.5, .3],
      see: [span[0], y0, 0, span[1], y1, OUT],
      frame: [.05, .52, .97, .84],
    } : {
      yaw: -18, pitch: 43, lean: [.5, .5],
      see: [span[0], y0, 0, span[1], y1, OUT],
      frame: [.43, .2, .975, .82],
    },
    cut: {
      yaw: 90, pitch: 62, lean: [.5, .5],
      see: [x - 2.3, y1, -DEPTH - OUT, x + 2.3, y1, OUT],
      frame: [.235, .03, .735, .97],
    },
    open: {
      yaw: 158, pitch: 38, lean: [1, .5],
      see: [low ? 0 : smallLeft, y0 - .4, -DEPTH - OUT, x + w / 2, y1, -DEPTH],
      frame: [.03, .16, low ? .47 : .56, .92],
    },
  };
}

/** 진행값에 따라 지나는 자리. drift 는 멈춘 동안 천천히 도는 각도다 */
const STOPS = [
  { p: 0, shot: 'wall' }, { p: .07, shot: 'wall' },
  { p: .26, shot: 'group' }, { p: .41, shot: 'group', drift: 3 },
  { p: .54, shot: 'match' }, { p: .67, shot: 'match', drift: 4 },
  { p: .77, shot: 'cut' }, { p: .87, shot: 'cut' },
  { p: 1, shot: 'open' },
];
/** 자리 하나를 적는 순서: 방향, 거리, 바라보는 점, 화면에서 옆·위로 민 정도(-1~1) */
const YAW = 0, PITCH = 1, DISTANCE = 2, X = 3, Y = 4, Z = 5, SHIFT_X = 6, SHIFT_Y = 7, SIZE = 8;
export const newRoute = () => new Float64Array(STOPS.length * SIZE);

const away = new Vector3(), across = new Vector3(), upward = new Vector3(); // 카메라 쪽, 화면 오른쪽, 화면 위쪽
const center = new Vector3(), corner = new Vector3();
const seen = { left: 0, right: 0, bottom: 0, top: 0 };

function face(yaw, pitch) {
  const turn = yaw * Math.PI / 180, tilt = pitch * Math.PI / 180;
  away.set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt));
  across.set(Math.cos(turn), 0, -Math.sin(turn));
  upward.crossVectors(away, across);
}

/** 상자를 distance 만큼 떨어져서 볼 때 화면에서 차지하는 자리(-1~1)를 seen 에 적는다 */
function look(see, distance, aspect) {
  seen.left = seen.bottom = Infinity;
  seen.right = seen.top = -Infinity;
  for (let i = 0; i < 8; i++) {
    corner.set(see[i & 1 ? 3 : 0], see[i & 2 ? 4 : 1], see[i & 4 ? 5 : 2]).sub(center);
    const reach = Math.max(1, distance - corner.dot(away)) * SLOPE;
    const x = corner.dot(across) / (reach * aspect), y = corner.dot(upward) / reach;
    seen.left = Math.min(seen.left, x);
    seen.right = Math.max(seen.right, x);
    seen.bottom = Math.min(seen.bottom, y);
    seen.top = Math.max(seen.top, y);
  }
}

/** 상자가 자리에 꼭 맞는 거리와 화면 이동을 구해 out 의 at 번째부터 적는다 */
function fit({ yaw, pitch, see, frame, lean }, aspect, out, at) {
  const left = frame[0] * 2 - 1, right = frame[2] * 2 - 1;
  const top = 1 - frame[1] * 2, bottom = 1 - frame[3] * 2;
  let distance = 30;
  face(yaw, pitch);
  center.set((see[0] + see[3]) / 2, (see[1] + see[4]) / 2, (see[2] + see[5]) / 2);
  for (let turn = 0; turn < 24; turn++) {
    look(see, distance, aspect);
    const filled = Math.max((seen.right - seen.left) / (right - left), (seen.top - seen.bottom) / (top - bottom));
    distance *= mix(1, filled, .8);
  }
  const restX = right - left - (seen.right - seen.left), restY = top - bottom - (seen.top - seen.bottom);
  const shiftX = left + restX * lean[0] - seen.left, shiftY = bottom + restY * (1 - lean[1]) - seen.bottom;
  out.set([yaw, pitch, distance, center.x, center.y, center.z, shiftX, shiftY], at);
}

/** 맞는 서랍들이 놓인 [왼쪽 끝, 오른쪽 끝]. 없으면 그 줄 전체 */
function spanOf(matched, { x0, x1, w }) {
  if (!matched.length) return [x0, x1];
  const centers = matched.map(cell => cell.x), first = Math.min(...centers) - w / 2, last = Math.max(...centers) + w / 2;
  const right = Math.max(last, Math.min(x1, first + NEAREST * w));
  return [Math.min(first, Math.max(x0, right - NEAREST * w)), right];
}

/** 이 품목·화면 크기에서 지나는 자리를 모두 계산해 out 에 적는다. focus 는 가운데 놓을 칸, frames 는 장면마다 따로 정한 화면 자리다 */
export function planRoute(layout, { group, matched, focus }, { width, height }, frames, out) {
  const row = layout.topRow[group];
  const target = {
    low: group !== 'scent',
    row,
    span: spanOf(matched, row),
    chosen: { x: focus.x, w: focus.w, y0: focus.y - focus.h / 2, y1: focus.y + focus.h / 2 },
  };
  const shots = layout.portrait
    ? portraitShots(layout, target, Math.max(.38, TEXT / height))
    : landscapeShots(layout, target, HEADER / height);
  STOPS.forEach(({ shot, drift = 0 }, i) => {
    fit({ ...shots[shot], ...(frames[shot] && { frame: frames[shot] }) }, width / height, out, i * SIZE);
    out[i * SIZE + YAW] += drift;
  });
}

/** 카메라가 지나는 길을 새 길 쪽으로 follow(0~1)만큼 옮긴다. 남은 거리가 있었으면 true */
export function glide(route, goal, follow) {
  let moving = false;
  for (let i = 0; i < route.length; i++) {
    const gap = goal[i] - route[i];
    if (gap === 0) continue;
    route[i] = Math.abs(gap) < 1e-3 ? goal[i] : route[i] + gap * follow;
    moving = true;
  }
  return moving;
}

const now = new Float64Array(SIZE);
/** 진행값 p 의 자리로 카메라를 옮긴다 */
export function moveCamera(camera, route, p, aspect) {
  let i = 1;
  while (i < STOPS.length - 1 && p > STOPS[i].p) i++;
  const t = smoother(clamp((p - STOPS[i - 1].p) / (STOPS[i].p - STOPS[i - 1].p)));
  for (let k = 0; k < SIZE; k++) now[k] = mix(route[(i - 1) * SIZE + k], route[i * SIZE + k], t);
  face(now[YAW], now[PITCH]);
  camera.position.set(now[X], now[Y], now[Z]).addScaledVector(away, now[DISTANCE]);
  camera.lookAt(now[X], now[Y], now[Z]);
  camera.setViewOffset(aspect, 1, -now[SHIFT_X] / 2 * aspect, now[SHIFT_Y] / 2, aspect, 1);
  camera.updateMatrixWorld();
}
