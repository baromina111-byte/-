// 서랍의 움직임. goal 은 지금 있어야 할 자리, pull 은 거기로 따라가는 실제 자리다.
// 양수는 만드는 쪽(+z), 음수는 여는 쪽(-z)으로 나온 길이.
import { clamp, easeInOut, mix, ramp } from './kit.js';

/** 첫 장면에서 살짝 나와 있는 서랍. 물건이 보이도록 위 칸이 닫힌 자리만 연다 */
const RELIEF = [
  0, .62, 0, 0, .34, 0,
  0, 0, 0, 1.0, 0, 0,
  .4, 0, 1.25, 0, 0, .7,
  0, 0, 0, 0, .86, 0,
  0, 1.12, 0, .36, 0, 0,
  .66, 0, 0, 0, 0, 1.2,
  0, 0, .9, 0, .42, 0,
  0, .5, 0, 0, .8,
  1.0, 0, 0, 1.15, 0,
];
const FULL = 1.74;    // 맞는 서랍이 나오는 길이
const HALF = .7;      // 고른 서랍이 밀리는 동안 나머지 맞는 서랍이 물러나 있는 자리
const PICKED = 1.5;   // 눌러서 본 서랍
const TOUCHED = .16;  // 가리킨 서랍

/** 단면이 열린 정도 0~1 */
export const cutAt = p => ramp(p, .66, .77) * (1 - ramp(p, .88, .95));
/** 카메라가 여는 쪽에 있나 */
export const behindAt = p => p > .9;

/** 품목을 골랐을 때 나오는 길이. 작은 칸은 한 칸 걸러 길게 나와 아래 칸 속이 보인다 */
function openLength({ group, row, column }) {
  if (group !== 'scent') return 1.55;
  return (row + column) % 2 ? .3 : 1.15 + row * .06;
}

export class Motion {
  constructor(count) {
    this.pull = new Float32Array(count);
    this.goal = new Float32Array(count);
    this.age = Infinity;
  }

  /** 진행값과 고른 품목에 맞춰 goal 을 채운다 */
  aim({ progress: p, group, matched, chosen, pick, hover, manual }, { cells, width, height }) {
    const byGroup = Math.max(ramp(p, .1, .25), manual), byMatch = ramp(p, .42, .54);
    const push = easeInOut(clamp((p - .765) / .105)), rest = ramp(p, .7, .8), close = ramp(p, .88, .95);
    const behind = behindAt(p);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i], isMatch = matched.includes(i);
      const wave = (cell.x / width * .6 + (1 - cell.y / height) * .4) * .3; // 왼쪽 위부터 차례로 나온다
      let z = mix(RELIEF[i % RELIEF.length], cell.group === group ? openLength(cell) : 0, ramp(byGroup, wave, wave + .7));
      z = mix(z, isMatch ? FULL : 0, byMatch);
      if (i === chosen) z = mix(z, -FULL, push);
      else if (isMatch) z = mix(mix(z, HALF, rest), 0, close);
      if (i === pick) z = behind ? -PICKED : Math.max(z, PICKED);
      else if (i === hover) z += behind ? -TOUCHED : TOUCHED;
      this.goal[i] = z;
    }
  }

  /** 한 걸음 따라간다. 움직임이 남아 있으면 true */
  step(dt) {
    this.age += dt;
    const follow = 1 - Math.exp(-dt * mix(1.7, 9, ramp(this.age, 1.4, 2.6)));
    let moving = false;
    for (let i = 0; i < this.pull.length; i++) {
      const rest = this.goal[i] - this.pull[i];
      if (rest === 0) continue;
      this.pull[i] = Math.abs(rest) < .0008 ? this.goal[i] : this.pull[i] + rest * follow;
      moving = true;
    }
    return moving;
  }

  snap() {
    this.pull.set(this.goal);
  }

  /** 모두 닫힌 채로 시작해 처음 몇 초는 천천히 나오게 한다 */
  flatten() {
    this.pull.fill(0);
    this.age = 0;
  }
}
