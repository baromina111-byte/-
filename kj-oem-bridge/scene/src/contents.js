// 서랍마다 무엇을 어디에 놓을지 정한다. 공장의 취급 품목(tags)에 있는 물건만 넣는다.
import { floorOf } from './cabinet.js';
import { random } from './kit.js';
import { GAP } from './layout.js';

const TINTS = {
  flacon: ['#D9A05A', '#A9B79E', '#DDA08A', '#E2CC94', '#A5B3B6'],
  mist: ['#ECE5D6', '#5F6B58', '#D9C3A0', '#8E4A2D'],
  candle: ['#E9E1D0', '#8C4A2E', '#4E5748', '#CDB692'],
  diffuser: ['#C98F5C', '#DCC9A6', '#6E7A66', '#A9603C'],
  jar: ['#F1EBDD', '#D9CDB8', '#A9B3A2'],
  sachet: ['#EDE3D0', '#B9A27C', '#97A08D'],
  incense: ['#5E6A4F', '#8A5A3A', '#46413A'],
};
const CLOTH = ['#EFE8D9', '#B0623F', '#8A957F', '#D3C4A6'];
const YARN = ['#D3BE98', '#B0623F', '#EFE8D9', '#66769A'];
/** 저쪽으로 보내는 한 벌의 색 */
const SENT = { bottle: '#DDAE6B', reeds: '#C9A877', socks: '#EFE8D9', shirt: '#8A957F' };
/** 취급 품목 → 견본. 앞에 적은 것부터 서랍 앞줄에 놓인다 */
const SAMPLES = [
  ['perfume', 'flacon'], ['candle', 'candle'], ['diffuser', 'diffuser'], ['skincare', 'jar'], ['incense', 'incense'], ['sachet', 'sachet'],
  ['hair', 'mist'], ['body', 'mist'], ['roomspray', 'mist'], ['fabric', 'mist'], ['pillow', 'mist'], ['deodorant', 'mist'],
];
/** 서랍 안에서 차지하는 앞뒤 길이 */
const LENGTH = { flacon: .64, mist: .3, candle: .42, diffuser: .44, jar: .42, sachet: .52, incense: .68 };
const LYING = ['flacon', 'incense', 'sachet'];
const FRONT = -.15, BACK = -2.27; // 물건을 놓을 수 있는 앞뒤 끝

/** put(종류, 물건)으로 담은 것을 종류별로 모은다 */
function pile() {
  const kinds = new Map();
  const put = (kind, item) => {
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(item);
  };
  return { kinds, put };
}

/**
 * 견본(samples)과 저쪽으로 보내는 한 벌(parcels)을 Map(종류 → [{ drawer, x, y, z, turn, scale, tint }])으로 돌려준다.
 * z 는 서랍 앞면에서 잰 자리다. sent 에 든 서랍은 한 벌로 채운다.
 */
export function fillDrawers({ list }, { cells, portrait }, sent) {
  const samples = pile(), parcels = pile(), next = random(29);
  list.forEach((maker, drawer) => {
    const cell = cells[drawer], parcel = sent.has(drawer);
    const spot = { drawer, y: floorOf(cell.group, cell.h) };
    const { put } = parcel ? parcels : samples;
    if (cell.group === 'socks') fillSocks(spot, portrait, parcel, put);
    else if (cell.group === 'wear') fillWear(spot, portrait, parcel, next, put);
    else {
      const spread = (cell.w - GAP - .17) / 4, size = { spread, scale: Math.min(1, spread / .25) };
      if (parcel) packDiffusers(spot, size, put);
      else fillScent(maker, spot, size, next, put);
    }
  });
  return { samples: samples.kinds, parcels: parcels.kinds };
}

/** 취급하는 물건을 두 개씩 앞에서부터 줄 세운다 */
function fillScent({ tags }, spot, { spread, scale }, next, put) {
  const handled = SAMPLES.filter(([tag]) => tags.includes(tag)).map(([, kind]) => kind);
  const kinds = handled.length ? [...new Set(handled)] : ['mist'];
  let z = FRONT;
  for (let row = 0; ; row++) {
    const kind = kinds[row % kinds.length], length = LENGTH[kind] * scale, tints = TINTS[kind];
    if (z - length < BACK) return;
    const tint = Math.floor(next() * tints.length);
    for (const column of [0, 1]) {
      put(kind, {
        ...spot,
        x: (column ? spread : -spread) + (next() - .5) * .03,
        z: z - length / 2,
        turn: LYING.includes(kind) ? (next() - .5) * .05 : next() * 6,
        scale,
        tint: tints[(tint + column) % tints.length],
      });
    }
    z -= length + .05;
  }
}

/** 디퓨저 한 벌: 눕힌 병과, 그 옆에 묶어 둔 나무 막대. 양쪽에서 열리는 서랍이라 네 벌을 앞뒤로 고르게 놓는다 */
function packDiffusers(spot, { spread }, put) {
  const rows = 4, step = (FRONT - BACK) / rows, scale = .76;
  for (let row = 0; row < rows; row++) {
    const z = FRONT - step * (row + .5);
    put('flacon', { ...spot, x: -spread, z, turn: 0, scale, tint: SENT.bottle });
    put('reeds', { ...spot, x: spread * .55, z, turn: 0, scale, tint: SENT.reeds });
  }
}

function fillSocks(spot, portrait, parcel, put) {
  const count = portrait ? 2 : 4, step = portrait ? .54 : .72, scale = portrait ? .74 : .92;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * step + (parcel ? .11 : -.11);
    const tint = parcel ? SENT.socks : YARN[(i + spot.drawer) % YARN.length];
    for (const z of [-.72, -1.7]) put('socks', { ...spot, x, z, turn: parcel ? Math.PI : 0, scale, tint });
  }
}

/** 셔츠 한 벌 아래에 옷감 두 겹을 괸다 */
function fillWear(spot, portrait, parcel, next, put) {
  const piles = portrait ? 1 : 3;
  for (let i = 0; i < piles; i++) {
    const x = (i - (piles - 1) / 2) * 1.02;
    for (const z of [-.66, -1.62]) {
      ['cloth', 'cloth', 'shirt'].forEach((kind, layer) => {
        const tint = parcel ? SENT.shirt : CLOTH[(i + layer + spot.drawer) % CLOTH.length];
        const turn = (parcel ? Math.PI : 0) + (next() - .5) * .04;
        put(kind, { ...spot, y: spot.y + layer * .122, x, z, turn, scale: 1, tint });
      });
    }
  }
}
