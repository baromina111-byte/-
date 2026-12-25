// 서랍 속 견본. 상표 없는 일반 물건이며 어느 회사 제품도 본뜨지 않는다.
// 바닥 한가운데가 원점이고, 키는 서랍 안에 들어가도록 .68 을 넘지 않는다.
import { CARD, GLASS, INK, LABEL, TINTED, box, cylinder, lathe, plane, random, roundedBox, tile, tube, weld } from './kit.js';

const CAP = '#1C1916', BRASS = '#B8A179';
/** 평평한 조각을 위를 보게 눕힌다. FLIPPED 는 앞뒤를 뒤집어 눕힌다 */
const FLAT = [-Math.PI / 2, 0, 0], FLIPPED = [-Math.PI / 2, 0, Math.PI];

/** 아래로 갈수록 그늘이 진다 */
const standing = height => (x, y) => .5 + .5 * Math.min(1, y / height * 1.25);

/** 위를 보고 누운 라벨과 세로쓰기 글줄. 저쪽(-z)에서 볼 때 바로 읽히고, 첫 줄이 오른쪽에 온다 */
function labelOnTop(w, d, [x, y, z], lines) {
  const step = w * .72 / lines;
  const parts = [{ shape: plane(w, d), at: [x, y, z], turn: FLAT, color: CARD, paint: LABEL, shade: .98 }];
  for (let i = 0; i < lines; i++) {
    const thick = w * (i ? .035 : .075), long = d * (i ? .5 : .66);
    const dx = i * step + step / 2 - w * .36, dz = (d * .8 - long) / 2;
    parts.push({ shape: plane(thick, long), at: [x + dx, y + .003, z + dz], turn: FLAT, color: INK, paint: LABEL, shade: .98 });
  }
  return parts;
}

/** 눕혀 둔 둥근 어깨의 향수병. 유리 속에 향수가 비치고, 동그란 뚜껑은 앞(+z)을 향한다 */
export function flacon() {
  const glass = [[-.33, .002, .002], [-.328, .15, .055], [-.315, .18, .075], [-.29, .188, .083]]; // 바닥에서 어깨로 [z, 반너비, 반두께]
  for (let i = 0; i <= 7; i++) {
    const turn = i / 7 * 1.3;
    glass.push([-.07 + Math.sin(turn) * .188, Math.cos(turn) * .188, .083 - i * .003]);
  }
  const ball = Array.from({ length: 9 }, (_, i) => [Math.sin(i / 8 * Math.PI) * .078, -Math.cos(i / 8 * Math.PI) * .07]);
  const glowing = (x, y, z) => (Math.hypot(x, z + .1) < .01 ? .98 : .5); // 한가운데가 밝다
  return weld([
    { shape: tube(glass.map(([z, w, t]) => ({ at: [0, .085, z], w, t })), 20, .32), color: '#EEF1EA', paint: GLASS, gloss: 1, shade: standing(.17) },
    { shape: tile(.3, .37, .03, .15), at: [0, .1688, -.1], turn: FLIPPED, paint: TINTED, gloss: .6, shade: glowing },
    { shape: plane(.011, .19), at: [-.166, .1655, -.17], turn: FLAT, color: '#F1EEE4', shade: .98 },
    { shape: cylinder(.052, .052, .05, 16), at: [0, .087, .128], turn: [Math.PI / 2, 0, 0], color: BRASS, gloss: .8, shade: .9 },
    { shape: lathe(ball, 16), at: [0, .087, .215], turn: [Math.PI / 2, 0, 0], color: CAP, gloss: .6, shade: .9 },
    ...labelOnTop(.19, .2, [0, .171, -.14], 4),
  ]);
}

/** 분무 용기 (헤어·바디·룸 미스트, 섬유 향수) */
export const mist = () => weld([
  { shape: lathe([[0, 0], [.1, 0], [.122, .015], [.126, .04], [.126, .38], [.118, .415], [.08, .44], [.055, .45]], 18), paint: TINTED, gloss: .55, shade: standing(.4) },
  { shape: cylinder(.128, .128, .15, 18, true), at: [0, .2, 0], color: CARD, shade: standing(.4) },
  { shape: cylinder(.062, .062, .05, 14), at: [0, .47, 0], color: BRASS, gloss: .7 },
  { shape: cylinder(.07, .078, .13, 14), at: [0, .56, 0], color: CAP, gloss: .5 },
]);

/** 유리잔에 담긴 초 */
export const candle = () => weld([
  { shape: lathe([[0, 0], [.165, 0], [.19, .015], [.197, .05], [.197, .31], [.186, .32], [.176, .31], [.176, .25]], 22), paint: TINTED, gloss: .5, shade: standing(.32) },
  { shape: cylinder(.177, .177, .01, 22), at: [0, .25, 0], color: '#F4ECD9', shade: .85 },
  { shape: cylinder(.007, .009, .07, 6), at: [.004, .285, 0], turn: [.12, 0, .1], color: INK },
]);

/** 막대를 꽂은 방향제 */
export function diffuser() {
  const reeds = [[.2, .1], [-.24, .05], [.05, -.24], [-.09, .25], [.27, -.13]];
  return weld([
    { shape: lathe([[0, 0], [.15, 0], [.176, .018], [.182, .055], [.17, .17], [.115, .235], [.066, .258], [.062, .3]], 18), paint: TINTED, gloss: .9, shade: standing(.3) },
    { shape: cylinder(.076, .076, .045, 14), at: [0, .31, 0], color: '#C9B594', gloss: .3 },
    ...reeds.map(([a, b], i) => ({ shape: cylinder(.009, .009, .4, 5), at: [Math.sin(a) * .2, .46, Math.sin(b) * .2], turn: [b, 0, -a], color: i % 2 ? '#7A6547' : '#9C8459' })),
  ]);
}

/** 화장품 크림 단지 */
export const jar = () => weld([
  { shape: lathe([[0, 0], [.17, 0], [.192, .014], [.196, .04], [.196, .13], [.18, .14]], 22), paint: TINTED, gloss: .5, shade: standing(.2) },
  { shape: lathe([[.2, .142], [.204, .155], [.204, .225], [.196, .24], [0, .242]], 22), color: '#EFE7D6', gloss: .45 },
]);

/** 끈으로 묶은 향주머니 */
export const sachet = () => weld([
  { shape: roundedBox(.36, .13, .36, .06, 2), at: [0, .068, -.06], paint: TINTED, shade: standing(.13) },
  { shape: roundedBox(.27, .06, .12, .028, 1), at: [0, .066, .2], paint: TINTED, shade: .85 },
  { shape: roundedBox(.2, .075, .035, .015, 1), at: [0, .066, .13], color: '#8C3F24', shade: .9 },
]);

/** 종이띠로 묶은 선향 */
export function incense() {
  const sticks = [];
  for (let i = 0; i < 11; i++) {
    const row = i < 6 ? 0 : 1;
    sticks.push({ shape: cylinder(.014, .014, .62, 6), at: [(row ? i - 8 : i - 2.5) * .034, .02 + row * .028, 0], turn: [Math.PI / 2, 0, 0], paint: TINTED, shade: row ? 1 : .8 });
  }
  return weld([...sticks, { shape: box(.225, .075, .14), at: [0, .036, 0], color: CARD, shade: .95 }]);
}

/** 종이띠로 묶은 방향제 막대. 길이와 방향이 조금씩 다르다 */
export function reeds() {
  const next = random(11), sticks = [];
  for (let i = 0; i < 13; i++) {
    const row = i < 7 ? 0 : 1, across = row ? i - 9.5 : i - 3;
    sticks.push({
      shape: cylinder(.0085, .0085, .56 + next() * .05, 6),
      at: [across * .023, .012 + row * .016, 0],
      turn: [Math.PI / 2, 0, across * .012 + (next() - .5) * .03],
      paint: TINTED,
      shade: row ? .96 : .78,
    });
  }
  return weld([...sticks, { shape: box(.175, .05, .085), at: [0, .024, -.02], color: CARD, shade: .95 }]);
}

/** 양말 한 짝의 길: 고무단 → 발목 → 뒤꿈치 → 발끝 [x, z, 반너비, 반두께, 배색인가] */
function sockPath() {
  const path = [];
  for (let i = 0; i <= 5; i++) {
    const rib = i % 2;
    path.push([0, -.6 + i * .045, .15 + rib * .006, .052 + rib * .004, rib]);
  }
  path.push([0, -.36, .145, .05], [0, -.1, .143, .05], [.005, .1, .145, .054]);
  for (let i = 0; i <= 6; i++) {
    const turn = i / 6 * 1.28;
    path.push([.2 - Math.cos(turn) * .195, .1 + Math.sin(turn) * .225, .147 + Math.sin(i / 6 * Math.PI) * .02, .056, i > 1 && i < 5]);
  }
  path.push([.29, .375, .14, .052], [.42, .413, .135, .05]);
  path.push([.5, .434, .13, .048, true], [.575, .455, .11, .043, true], [.625, .469, .068, .03, true], [.645, .474, .01, .008, true]);
  return path;
}

/** 눕힌 양말 한 켤레. 위에서 보면 ㄴ 자이고, 종이띠가 라벨이다 */
export function socks() {
  const path = sockPath();
  const sock = (dx, dy, dz, shade) => ({
    shape: tube(path.map(([x, z, w, t, trim]) => ({ at: [x + dx, .06 + dy, z + dz], w, t, color: trim ? '#EDE4D2' : '#fff' })), 14, .72),
    paint: TINTED,
    shade,
  });
  return weld([
    sock(0, 0, 0, .8), sock(-.06, .1, -.05, 1),
    { shape: roundedBox(.33, .24, .2, .05, 1), at: [-.03, .116, -.2], color: CARD, paint: LABEL, shade: .98 },
    ...labelOnTop(.26, .16, [-.03, .238, -.2], 3),
  ]);
}

/** 개어 놓은 셔츠 한 벌 */
export function shirt() {
  const w = .94, d = .8, collar = [];
  for (let i = 0; i <= 16; i++) {
    const turn = Math.PI * 2 * i / 16;
    collar.push({ at: [Math.cos(turn) * .16, .125 + Math.max(0, -Math.sin(turn)) * .03, -d * .3 + Math.sin(turn) * .11], w: .022, t: .026 });
  }
  const seam = x => ({ shape: box(.008, .003, d * .6), at: [x, .111, d * .16], color: '#B9AB94' });
  return weld([
    { shape: roundedBox(w, .11, d, .05, 2), at: [0, .055, 0], paint: TINTED, shade: standing(.11) },
    { shape: tube(collar, 8, 1), paint: TINTED, color: '#F4EEE2' },
    { shape: cylinder(.146, .146, .012, 20), at: [0, .112, -d * .3], scale: [1, 1, .7], color: '#4A4236', shade: .7 },
    seam(-w * .24), seam(w * .24),
    ...labelOnTop(.2, .2, [w * .1, .1125, d * .12], 3),
  ]);
}

/** 개어 쌓은 옷감 한 겹 */
export const cloth = () => weld([{ shape: roundedBox(.93, .12, .78, .05, 1), at: [0, .06, 0], paint: TINTED, shade: .85 }]);
