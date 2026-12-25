// 빛: 이쪽은 왼쪽 위 창에서 드는 낮 햇빛, 저쪽은 낮게 비치는 새벽빛, 그리고 둘레의 은은한 빛.
// 정면을 보는 흰 면의 밝기가 정확히 1 이 되게 맞춰, 벽이 페이지의 종이색과 이어진다.
import { Color, DirectionalLight, HemisphereLight, Vector3 } from 'three';
import { DEPTH } from './layout.js';

const SUN = .5;                     // 정면 밝기에서 햇빛이 차지하는 몫
const NOON = [.955, 1, 1.055];      // 햇빛은 살짝 차게, 둘레 빛은 그만큼 따뜻하게: 그림자에 온기가 남는다
const MORNING = [1.08, .82, .57];
const SOFTNESS = .085;              // 해의 크기: 가린 물체와의 거리 1 마다 그림자 가장자리가 번지는 길이
const REACH = 2.3;                  // 서랍이 나오는 최대 길이까지 그림자를 담는다

const around = NOON.map(v => (1 - v * SUN) / (1 - SUN));
const color = (rgb, scale = 1) => new Color().setRGB(...rgb.map(v => v * scale));
/** 저쪽 벽이 받는 빛의 색 */
export const BEHIND = MORNING.map((v, i) => v * SUN + around[i] * (1 - SUN));

function sun(scene, tone, direction) {
  const facing = Math.abs(direction.z) / direction.length();
  const light = new DirectionalLight(tone, Math.PI * SUN / facing);
  light.castShadow = true;
  light.shadow.autoUpdate = false;
  light.shadow.normalBias = .012;
  light.userData.direction = direction.normalize();
  scene.add(light, light.target);
  return light;
}

const corner = new Vector3();
/** 그림자 카메라를 서랍장에 꼭 맞춘다 */
function fitShadow(light, { width, height }) {
  const { camera } = light.shadow;
  light.target.position.set(width / 2, height / 2, -DEPTH / 2);
  light.position.copy(light.target.position).addScaledVector(light.userData.direction, 40);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  camera.position.copy(light.position);
  camera.lookAt(light.target.position);
  camera.updateMatrixWorld();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, near = Infinity, far = -Infinity;
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? width + 2.2 : -2.2, i & 2 ? height + 1 : -2.6, i & 4 ? REACH : -DEPTH - REACH);
    corner.applyMatrix4(camera.matrixWorldInverse);
    left = Math.min(left, corner.x);
    right = Math.max(right, corner.x);
    bottom = Math.min(bottom, corner.y);
    top = Math.max(top, corner.y);
    near = Math.min(near, -corner.z);
    far = Math.max(far, -corner.z);
  }
  // 앞은 서랍장 위로 이어지는 벽까지 담도록 넉넉히 둔다
  Object.assign(camera, { left, right, bottom, top, near: near - 12, far: far + 1 });
  camera.updateProjectionMatrix();
}

/** 화소가 정사각형이 되도록 가로세로를 맞추고, 번짐 정도를 화소 단위로 바꾼다 */
function resizeShadow({ shadow }, width) {
  const { left, right, bottom, top, near, far } = shadow.camera;
  shadow.mapSize.set(width, Math.round(width * (top - bottom) / (right - left)));
  shadow.radius = (far - near) * SOFTNESS * width / (right - left);
  shadow.map?.dispose();
  shadow.map = null;
  shadow.needsUpdate = true;
}

export function createLights(scene) {
  const front = sun(scene, color(NOON), new Vector3(-.62, .74, .58));
  const back = sun(scene, color(MORNING), new Vector3(.8, .5, -.62));
  const suns = [front, back];
  let mapWidth = 2048;
  scene.add(new HemisphereLight(color(around, 1.12), color(around, .88), Math.PI * (1 - SUN)));

  return {
    fitTo(layout) {
      for (const light of suns) {
        fitShadow(light, layout);
        resizeShadow(light, mapWidth);
      }
    },
    setShadowSize(size) {
      mapWidth = size;
      for (const light of suns) resizeShadow(light, mapWidth);
    },
    /** 다음 그리기에서 그림자를 다시 만든다. 저쪽 해는 저쪽이나 단면이 보일 때만 */
    refresh(withBack) {
      front.shadow.needsUpdate = true;
      if (withBack) back.shadow.needsUpdate = true;
    },
    dispose() {
      for (const light of suns) light.dispose();
    },
  };
}
