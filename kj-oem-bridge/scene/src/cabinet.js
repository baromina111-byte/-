// 서랍장의 형태: 서랍 하나, 칸막이, 벽, 단면에 채우는 판
import { CARD, IRON, PAPER, box, lathe, plane, roundedBox, weld } from './kit.js';
import { DEPTH, FACE, GAP, LABEL_H, LABEL_W } from './layout.js';

const WOOD = '#EADDC4', WOOD_SIDE = '#DDCBAA', RAIL = '#A58F6C', BRONZE = '#6B5D47';
const LINING = { scent: '#A4532F', socks: '#66715C', wear: '#4B587A' };
/** 넓은 서랍은 속바닥을 올려 앞판 너머로 물건이 보이게 한다 */
const FLOOR = { scent: 0, socks: .24, wear: .3 };
/** 평평한 조각이 바라보는 쪽으로 돌리는 각도 */
const FRONT = [0, 0, 0], BACK = [0, Math.PI, 0], UP = [-Math.PI / 2, 0, 0], LEFT = [0, Math.PI / 2, 0], RIGHT = [0, -Math.PI / 2, 0];
export const FAR = 40;         // 벽은 화면 밖까지 이어진다
const TRIM = .1;               // 서랍장 둘레 테의 너비
const RAIL_WIDTH = GAP + .012; // 칸막이 두께
const OVER = .026;             // 단면 판이 칸막이 밖으로 나가는 길이
const LAP = .025;              // 서랍 속 종이가 널 안으로 파고드는 길이. 맞닿기만 하면 모서리로 밑판이 비친다

/** 물건이 놓이는 바닥 높이(칸 한가운데가 0) */
export const floorOf = (group, h) => -(h - GAP) / 2 + .1 + FLOOR[group];
/** 이름표가 붙는 높이(칸 한가운데가 0) */
export const labelHeight = h => (h - GAP) * .16;

/** 서랍 하나. 앞판과 뒤판이 같은 모양이라 어느 쪽에서 봐도 서랍이다 */
export function drawerShape(group, w, h) {
  const width = w - GAP, height = h - GAP, length = DEPTH - FACE * 2, middle = -DEPTH / 2;
  const sideHeight = height * .68, bottom = -height / 2 + .05, floor = floorOf(group, h);
  const parts = [];

  for (const side of [1, -1]) {
    const z = side > 0 ? 0 : -DEPTH;
    parts.push({ shape: roundedBox(width, height, FACE, .028, 1), at: [0, 0, z - side * FACE / 2], color: WOOD });
    parts.push(knob([0, -height * .23, z], side));
    parts.push(...labelFrame([0, labelHeight(h), z], side));
  }
  parts.push({ shape: box(width - .06, .04, length), at: [0, bottom, middle], color: WOOD_SIDE, shade: .99 });
  for (const side of [1, -1]) {
    parts.push({ shape: box(.045, sideHeight, length), at: [side * (width / 2 - .055), bottom + sideHeight / 2, middle], color: WOOD_SIDE });
  }
  parts.push(...lining(LINING[group], width - .17, bottom + sideHeight - .02, length, floor));
  return weld(parts);
}

/** 안쪽에 바른 종이: 바닥과 네 벽. 모서리로 갈수록 그늘진다 */
function lining(color, width, top, length, floor) {
  const wide = width + LAP * 2, height = top - floor + LAP, y = top - height / 2, middle = -DEPTH / 2;
  const onFloor = (px, py, pz) => {
    const toSide = width / 2 - Math.abs(px), toEnd = length / 2 - Math.abs(pz - middle);
    return .42 + .5 * Math.min(1, Math.min(toSide, toEnd) / .4);
  };
  const onWall = (px, py) => .42 + .5 * Math.min(1, (py - floor) / .5);
  const parts = [{ shape: plane(wide, length, 6, 10), at: [0, floor, middle], turn: UP, color, shade: onFloor }];
  for (const side of [1, -1]) {
    parts.push({ shape: plane(length, height, 10, 3), at: [side * width / 2, y, middle], turn: side > 0 ? RIGHT : LEFT, color, shade: onWall });
    parts.push({ shape: plane(wide, height, 6, 3), at: [0, y, middle + side * (length / 2 - .004)], turn: side > 0 ? BACK : FRONT, color, shade: onWall });
  }
  return parts;
}

/** 쇠 손잡이 */
function knob(at, side) {
  const profile = [[.05, 0], [.052, .008], [.024, .012], [.022, .036], [.05, .05], [.06, .07], [.052, .092], [.03, .104], [0, .107]];
  return { shape: lathe(profile, 16), at, turn: [side * Math.PI / 2, 0, 0], color: IRON, gloss: .5 };
}

/** 이름표를 끼우는 얇은 놋쇠 틀 */
function labelFrame([x, y, z], side) {
  const rim = .024, proud = .02;
  const bar = (w, h, dx, dy) => ({ shape: box(w, h, proud), at: [x + dx, y + dy, z + side * proud / 2], color: BRONZE, gloss: .35 });
  return [1, -1].flatMap(way => [
    bar(LABEL_W + rim * 2, rim, 0, way * (LABEL_H + rim) / 2),
    bar(rim, LABEL_H, way * (LABEL_W + rim) / 2, 0),
  ]);
}

/** 이름표에 붙는 종이 카드 한 장 */
export const labelShape = () => weld([{ shape: plane(LABEL_W, LABEL_H), color: CARD }]);

/** 칸막이와 서랍장 둘레의 테 */
export function frameShape({ rows, width, height, smallLeft, wideTop }) {
  const parts = [], half = RAIL_WIDTH / 2, length = DEPTH - .06;

  const rail = (x0, x1, y0, y1) => {
    parts.push({ shape: box(x1 - x0, y1 - y0, length), at: [(x0 + x1) / 2, (y0 + y1) / 2, -DEPTH / 2], color: RAIL, shade: .7 });
  };
  for (const { x0, x1, y0, y1, w, count } of rows) {
    rail(x0 - half, x1 + half, y0 - half, y0 + half);
    rail(x0 - half, x1 + half, y1 - half, y1 + half);
    for (let i = 0; i <= count; i++) rail(x0 + i * w - half, x0 + i * w + half, y0, y1);
  }

  const inner = GAP / 2;
  for (const z of [0, -DEPTH]) {
    const trim = (x0, x1, y0, y1) => {
      parts.push({ shape: roundedBox(x1 - x0, y1 - y0, .1, .015, 1), at: [(x0 + x1) / 2, (y0 + y1) / 2, z], color: WOOD_SIDE });
    };
    trim(smallLeft - TRIM, width + TRIM, height + inner, height + TRIM);
    trim(width + inner, width + TRIM, -TRIM, height + inner);
    trim(-TRIM, width + inner, -TRIM, -inner);
    trim(smallLeft - TRIM, smallLeft - inner, smallLeft > 0 ? wideTop + inner : -inner, height + inner);
    if (smallLeft > 0) {
      trim(-TRIM, smallLeft - TRIM, wideTop + inner, wideTop + TRIM);
      trim(-TRIM, -inner, -inner, wideTop + inner);
    }
  }
  return weld(parts);
}

/**
 * 종이를 바른 벽. 서랍장이 끼워질 ㄴ 자 자리는 비우고, 그 가장자리는 테 밑으로 들어간다.
 * 바둑판처럼 나눈 조각이 꼭짓점을 함께 쓰므로 이음매가 벌어져 보이지 않는다.
 */
export function wallShape({ width, height, smallLeft, wideTop }, top) {
  const parts = [], edge = TRIM / 2;
  const xs = [-FAR, -edge, ...(smallLeft > 0 ? [smallLeft - edge] : []), width + edge, width + FAR];
  const ys = [-FAR, -edge, wideTop + edge, height + edge, top];
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < ys.length; j++) {
      const x = (xs[i - 1] + xs[i]) / 2, y = (ys[j - 1] + ys[j]) / 2;
      const inCabinet = x > 0 && x < width && y > 0 && y < height && (y < wideTop || x > smallLeft);
      if (inCabinet) continue;
      const shape = plane(xs[i] - xs[i - 1], ys[j] - ys[j - 1]);
      parts.push({ shape, at: [x, y, 0], color: PAPER });
      parts.push({ shape, at: [x, y, -DEPTH], turn: BACK, color: PAPER });
    }
  }
  return weld(parts);
}

/**
 * 벽을 row 의 윗선에서 자른 면. 칸이 있는 자리는 비우고, 벽면과 겹쳐 보이지 않게 앞뒤를 조금 들인다.
 * 이 면은 잘린 칸막이보다 살짝 떠 있으므로, 오른쪽에서 비스듬히 봐도 칸막이가 가려지게 오른쪽으로 OVER 만큼 넓힌다.
 */
export function sectionShape({ x0, x1, w, count }) {
  const parts = [], half = RAIL_WIDTH / 2;
  const slab = (from, to) => parts.push({ shape: plane(to - from, DEPTH - .012), at: [(from + to) / 2, 0, -DEPTH / 2], turn: UP });
  slab(x0 - FAR, x0 + half + OVER);
  for (let i = 1; i < count; i++) slab(x0 + i * w - half, x0 + i * w + half + OVER);
  slab(x1 - half, x1 + FAR);
  return weld(parts);
}

/** 잘려 내려오는 벽의 윗면. 오른쪽 끝이 원점이다 */
export function lidShape(width) {
  const long = width + FAR * 3;
  return weld([{ shape: plane(long, DEPTH), at: [-long / 2, 0, -DEPTH / 2], turn: UP }]);
}
