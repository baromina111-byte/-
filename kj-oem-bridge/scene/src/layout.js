// 서랍 칸 배치. 작은 칸(향·화장품)은 번호 순서대로 왼쪽 위에서 오른쪽 아래로, 넓은 칸(양말, 의류)은 그 아래 한 줄씩 놓는다.
// 좌표: x 오른쪽, y 위, z 앞(만드는 쪽). 벽 앞면은 z = 0, 뒷면(여는 쪽)은 z = -DEPTH.

export const DEPTH = 2.4;  // 벽 두께이자 서랍 길이
export const GAP = .036;   // 서랍과 서랍 사이 틈
export const FACE = .09;   // 앞판 두께
export const LABEL_W = .54, LABEL_H = .305; // 이름표
/** 세로 화면의 단면에서는 서랍장 바로 옆에서 벽을 끊어 글자 자리를 비운다 */
export const WALL_END = .55;

const COLUMNS = 6;
const LANDSCAPE = { width: 16, smallWidth: 7.8, smallHeight: 6.3, socks: .94, wear: 1.16 };
const PORTRAIT = { width: 6.3, smallWidth: 6.3, smallHeight: 6.02, socks: .86, wear: 1.02 };

/**
 * cells[i] = i 번 공장의 칸 { x, y, w, h, group, row, column, slot }
 * rows = 위에서부터 줄마다 { group, y0, y1, x0, x1, w, first, count }, topRow = 품목마다 맨 윗줄
 */
export function arrange(portrait, { list, byGroup }) {
  const size = portrait ? PORTRAIT : LANDSCAPE;
  const smallRows = Math.ceil(byGroup.scent.length / COLUMNS);
  const smallLeft = size.width - size.smallWidth;
  const height = size.smallHeight + size.socks + size.wear;
  const cells = new Array(list.length), rows = [], topRow = {};
  let slot = 0, top = height;

  function addRow(group, makers, x0, w, h) {
    const row = { group, y0: top - h, y1: top, x0, x1: x0 + w * makers.length, w, first: slot, count: makers.length };
    makers.forEach((i, column) => {
      cells[i] = { x: x0 + (column + .5) * w, y: top - h / 2, w, h, group, row: rows.length, column, slot };
      slot++;
    });
    topRow[group] ??= row;
    rows.push(row);
    top -= h;
  }

  for (let r = 0; r < smallRows; r++) {
    const makers = byGroup.scent.slice(r * COLUMNS, (r + 1) * COLUMNS);
    addRow('scent', makers, smallLeft, size.smallWidth / COLUMNS, size.smallHeight / smallRows);
  }
  addRow('socks', byGroup.socks, 0, size.width / byGroup.socks.length, size.socks);
  addRow('wear', byGroup.wear, 0, size.width / byGroup.wear.length, size.wear);

  return { cells, rows, topRow, portrait, width: size.width, height, smallLeft, wideTop: size.socks + size.wear };
}
