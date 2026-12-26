// 장면의 재질. 화면 비율이 바뀌어 서랍장을 다시 만들어도 이것은 그대로 쓴다.
import { BackSide, Color, Mesh, MeshBasicMaterial, MeshLambertMaterial, Plane, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from 'three';
import { IRON } from './kit.js';
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX, TAPS, patchLambert } from './shaders.js';
import { labelSheet, paperTexture, woodTexture } from './textures.js';

const DAWN = '#DDB596';     // 여는 쪽의 새벽빛
const CUT_EDGE = '#D9D2C4'; // 자르며 내려오는 벽의 윗면
const ENDLESS = 1e6;        // 자르지 않을 때 자르는 면이 있는 곳

/** kind: '' | 'GOODS' | 'LABELS'. parcel 이 1 이면 벽을 지나며 라벨이 붙는다. bright 는 색에 곱하는 밝기 */
function surface({ uniforms, clippingPlanes, rowCount, slotCount }, { map = null, kind = '', parcel = 0, bright = 1 }) {
  const material = new MeshLambertMaterial({
    map,
    color: new Color().setScalar(bright),
    vertexColors: true,
    clippingPlanes,
    clipShadows: true,
    // 거의 옆으로 선 얇은 면이 다른 면 위로 비쳐 점선처럼 보이는 것을 막는다
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  if (kind) material.defines = { [kind]: '' };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, { uParcel: { value: parcel } });
    patchLambert(shader, kind, rowCount, slotCount);
  };
  return material;
}

function backdrop(limits) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { uDawn: { value: new Color(DAWN) }, ...limits },
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: BACKDROP_FRAGMENT,
  });
  const sky = new Mesh(new SphereGeometry(80, 24, 12), material);
  sky.renderOrder = -1;
  return sky;
}

export function createPaint(numbers, rowCount) {
  const wood = woodTexture(), paper = paperTexture(), sheet = labelSheet(numbers);
  const cutPlane = new Plane(new Vector3(0, -1, 0), ENDLESS); // 벽을 위에서부터 자른다
  const endPlane = new Plane(new Vector3(1, 0, 0), ENDLESS);  // 벽의 왼쪽 끝을 자른다
  const limits = { uCut: { value: new Vector4(0, -1, 0, ENDLESS) }, uEnd: { value: ENDLESS } };
  const sky = backdrop(limits);
  const uniforms = {
    uRow: { value: [] },
    uRowCells: { value: [] },
    uPull: { value: new Float32Array(Math.ceil(numbers.length / 4) * 4) },
    uVeil: { value: new Vector3(0, 1, 0) },
    uOpenTop: { value: 0 },
    uShade: { value: 1 },
    uSeek: { value: 16 },
    uTaps: { value: TAPS },
    uBlur: { value: 14 },
  };
  const shared = { uniforms, clippingPlanes: [cutPlane, endPlane], rowCount, slotCount: numbers.length };
  const materials = {
    wood: surface(shared, { map: wood }),
    wall: surface(shared, { map: paper, bright: 1.02 }), // 무늬가 어두운 만큼 밝혀 페이지의 종이색과 똑같이 맞춘다
    label: surface(shared, { map: sheet.texture, kind: 'LABELS' }),
    goods: surface(shared, { kind: 'GOODS' }),
    parcel: surface(shared, { kind: 'GOODS', parcel: 1 }),
    // 벽을 자른 면은 빛의 영향을 받지 않는 한 가지 색이다
    section: new MeshBasicMaterial({ color: IRON, clippingPlanes: [endPlane] }),
    lid: new MeshBasicMaterial({ color: CUT_EDGE, clippingPlanes: [endPlane] }),
  };

  return {
    materials, uniforms, sheet, sky,
    /** 벽에서 y > height - slope * x 인 곳을 잘라 낸다 */
    setCut(slope, height) {
      cutPlane.setComponents(-slope, -1, 0, height).normalize();
      limits.uCut.value.set(-slope, -1, 0, height);
    },
    /** 벽에서 x < -reach 인 곳을 잘라 낸다 */
    setEnd(reach) {
      endPlane.constant = reach;
      limits.uEnd.value = reach;
    },
    /** 자르지 않은 온전한 벽 */
    setWhole() {
      this.setCut(0, ENDLESS);
      this.setEnd(ENDLESS);
    },
    setRows(rows) {
      uniforms.uRow.value = rows.flatMap(row => [row.y0, row.y1, row.x0, row.w]);
      uniforms.uRowCells.value = rows.flatMap(row => [row.first, row.count]);
    },
    dispose() {
      const used = [...Object.values(materials), wood, paper, sheet.texture, sky.geometry, sky.material];
      used.forEach(item => item.dispose());
    },
  };
}
