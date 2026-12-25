// 그림 파일 없이 캔버스에 그리는 무늬: 나뭇결, 벽 종이, 번호 카드
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { CARD, INK, random } from './kit.js';

export const LABEL_FONT = '600 104px "Shippori Mincho"';

function canvas(width, height) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function toTexture(source, repeat) {
  const texture = new CanvasTexture(source);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** 높이마다 나이테의 짙기. 한 줄은 한쪽이 또렷하고 다른 쪽은 서서히 옅어진다 */
function growthRings(height, next) {
  const rings = new Float32Array(height);
  for (let y = 0; y < height; y += 9 + next() * 26) {
    const strength = next() < .16 ? .95 : .25 + next() * .4;
    const soft = 5 + next() * 12;
    for (let d = -2; d < soft * 3; d++) {
      const at = (Math.round(y) + d + height) % height;
      rings[at] = Math.max(rings[at], strength * (d < 0 ? .5 : Math.exp(-d / soft)));
    }
  }
  return rings;
}

/** 곧은 나뭇결 */
export function woodTexture() {
  const width = 512, height = 1024;
  const next = random(7);
  const rings = growthRings(height, next);
  const fibres = Float32Array.from({ length: 4096 }, () => next());
  const source = canvas(width, height);
  const brush = source.getContext('2d');
  const image = brush.createImageData(width, height);
  const acrossTurn = Math.PI * 2 / width, downTurn = Math.PI * 2 / height;
  let k = 0;
  for (let y = 0; y < height; y++) {
    const lean = Math.sin(y * downTurn) * 1.3;
    for (let x = 0; x < width; x++) {
      const drift = Math.sin(x * acrossTurn + lean) * 6 + Math.sin(x * acrossTurn * 2 + 1.7) * 2.6;
      const ring = rings[(Math.round(y + drift) + height) % height];
      const fibre = fibres[(y * 37 + ((x + y * 5) >> 5) * 11) & 4095] - .5;
      const dark = ring * .5 + fibre * .16;
      image.data[k++] = 252 - dark * 34;
      image.data[k++] = 251 - dark * 50;
      image.data[k++] = 249 - dark * 74;
      image.data[k++] = 255;
    }
  }
  brush.putImageData(image, 0, 0);
  return toTexture(source, true);
}

/** 벽에 바른 종이: 가까이 봐야 보이는 짧은 섬유 */
export function paperTexture() {
  const size = 512;
  const next = random(5);
  const source = canvas(size, size);
  const brush = source.getContext('2d');
  brush.fillStyle = '#fdfdfd';
  brush.fillRect(0, 0, size, size);
  brush.lineWidth = .8;
  for (let i = 0; i < 2200; i++) {
    const x = next() * size, y = next() * size;
    const length = 3 + next() * 8, turn = next() * Math.PI * 2;
    const dx = Math.cos(turn) * length, dy = Math.sin(turn) * length;
    brush.strokeStyle = next() < .55 ? `rgba(120,96,66,${.015 + next() * .03})` : `rgba(255,255,255,${.3 + next() * .5})`;
    brush.beginPath();
    brush.moveTo(x, y);
    brush.quadraticCurveTo(x + dx * .5 + next() * 4, y + dy * .5 + next() * 4, x + dx, y + dy);
    brush.stroke();
  }
  return toTexture(source, true);
}

/** 번호 카드를 한 장에 모은다. cellOf(i) 는 i 번 카드의 자리이고, 글꼴이 늦게 오면 redraw 로 다시 그린다 */
export function labelSheet(numbers) {
  const columns = 8, rows = Math.ceil(numbers.length / columns);
  const width = 256, height = 144, margin = 15;
  const source = canvas(columns * width, rows * height);
  const brush = source.getContext('2d');
  const texture = toTexture(source, false);

  function redraw() {
    brush.fillStyle = CARD;
    brush.fillRect(0, 0, source.width, source.height);
    brush.font = LABEL_FONT + ', "Times New Roman", serif';
    brush.textAlign = 'center';
    brush.textBaseline = 'alphabetic';
    brush.strokeStyle = 'rgba(133,123,107,.75)';
    brush.lineWidth = 2;
    numbers.forEach((no, i) => {
      const x = (i % columns) * width, y = Math.floor(i / columns) * height;
      brush.strokeRect(x + margin, y + margin, width - margin * 2, height - margin * 2);
      brush.fillStyle = INK;
      brush.fillText(no, x + width / 2, y + height / 2 + 37);
    });
    texture.needsUpdate = true;
  }
  redraw();

  const cellOf = i => [(i % columns) / columns, 1 - (Math.floor(i / columns) + 1) / rows, 1 / columns, 1 / rows];
  return { texture, redraw, cellOf };
}
