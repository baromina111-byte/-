// 화면에서 가리킨 자리에 어느 서랍이 있는지 찾는다
import { Vector3 } from 'three';
import { DEPTH } from './layout.js';

const ray = new Vector3();
const inside = { from: 0, to: 0 }; // 시선이 서랍 상자 안에 머무는 구간

/** 시선이 low~high 사이를 지나는 구간으로 inside 를 좁힌다 */
function narrow(eye, along, low, high) {
  const a = (low - eye) / along, b = (high - eye) / along;
  inside.from = Math.max(inside.from, Math.min(a, b));
  inside.to = Math.min(inside.to, Math.max(a, b));
}

/** 화면 점(x, y 는 -1~1)에서 나간 시선이 처음 닿는 서랍의 순번. 없으면 -1. ceiling 보다 위의 칸은 벽에 가려져 있다 */
export function drawerAt(x, y, camera, cells, pull, ceiling) {
  const eye = camera.position, behind = eye.z < -DEPTH / 2;
  let nearest = Infinity, found = -1;
  ray.set(x, y, .5).unproject(camera).sub(eye);
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.y > ceiling) continue;
    inside.from = 0;
    inside.to = Infinity;
    narrow(eye.x, ray.x, cell.x - cell.w / 2, cell.x + cell.w / 2);
    narrow(eye.y, ray.y, cell.y - cell.h / 2, cell.y + cell.h / 2);
    if (behind) narrow(eye.z, ray.z, -DEPTH + Math.min(pull[i], 0), -DEPTH + .1);
    else narrow(eye.z, ray.z, -.1, Math.max(pull[i], 0));
    if (inside.from <= inside.to && inside.from < nearest) {
      nearest = inside.from;
      found = i;
    }
  }
  return found;
}
