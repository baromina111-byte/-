// three 의 Lambert 재질에 더하는 셰이더 조각:
//   1) 이웃 서랍이 솟은 만큼 생기는 은은한 그늘  2) 가린 물체가 멀수록 번지는 그림자
//   3) 유리와 쇠에 비친 창문                       4) 벽을 지나며 라벨이 붙는 상자(PARCEL)
import { Color, ShaderChunk } from 'three';
import { PAPER } from './kit.js';
import { DEPTH, LABEL_H, LABEL_W } from './layout.js';
import { BEHIND } from './lights.js';

/** 그림자 표본 수의 상한 */
export const TAPS = 28;

const glsl = ({ r, g, b }) => `vec3(${[r, g, b].map(v => v.toFixed(4))})`;
/** 빛을 정면으로 받은 빈 벽의 색: 이쪽은 종이색, 저쪽은 새벽빛을 받은 종이색 */
const WALL_NEAR = glsl(new Color(PAPER));
const WALL_FAR = glsl(new Color(PAPER).multiply(new Color().setRGB(...BEHIND)));

const VERTEX_HEAD = `
attribute vec3 aTrait;   // 칠하는 방식, 광택, 하늘이 보이는 정도
varying vec3 vTrait, vWorld, vFacing;
#ifdef LABELS
attribute vec4 aCell;    // 번호 카드 모음에서 이 번호의 자리
#endif
#ifdef GOODS
varying vec3 vTint;
#endif`;

const VERTEX_BODY = `
vTrait = aTrait;
vec4 worldPoint = vec4(transformed, 1.);
vFacing = normal;
#ifdef USE_INSTANCING
worldPoint = instanceMatrix * worldPoint;
vFacing = mat3(instanceMatrix) * normal;
#endif
vWorld = (modelMatrix * worldPoint).xyz;
#ifdef GOODS
vColor.rgb = color;
vTint = instanceColor;
#endif
#ifdef LABELS
vMapUv = (position.xy / vec2(${LABEL_W}, ${LABEL_H}) + .5) * aCell.zw + aCell.xy;
#elif defined(USE_MAP) && defined(USE_INSTANCING)
vMapUv += fract(vec2(float(gl_InstanceID) * .618, float(gl_InstanceID) * .371)); // 서랍마다 다른 나뭇결
#endif`;

/** 원 안에 고르게 흩은 점. 앞에서부터 가운데에 가깝다 */
const disk = Array.from({ length: TAPS }, (_, i) => {
  const r = Math.sqrt((i + .5) / TAPS), turn = i * 2.399963;
  return `vec2(${(Math.cos(turn) * r).toFixed(4)},${(Math.sin(turn) * r).toFixed(4)})`;
});

const fragmentHead = (rows, slots) => `
#define ROWS ${rows}
#define TAPS ${TAPS}
#define DEPTH ${DEPTH.toFixed(3)}
#define WALL_NEAR ${WALL_NEAR}
#define WALL_FAR ${WALL_FAR}
varying vec3 vTrait, vWorld, vFacing;
#ifdef GOODS
varying vec3 vTint;
uniform float uParcel;
#endif
uniform vec4 uRow[ROWS];        // 줄마다 아래 y, 위 y, 왼쪽 x, 칸 너비
uniform vec2 uRowCells[ROWS];   // 줄마다 첫 칸 순서, 칸 수
uniform vec4 uPull[${Math.ceil(slots / 4)}]; // 칸마다 서랍이 앞으로 나온 길이
uniform float uShade, uOpenTop, uBlur;
uniform vec3 uVeil;             // 이 높이부터 위로 빈 벽이 된다: 시작 y, 끝 y, 정도
uniform int uSeek, uTaps;
const vec2 DISK[TAPS] = vec2[TAPS](${disk.join(',')});

float pullOf(float slot) {
  int i = int(slot + .5);
  return uPull[i >> 2][i & 3];
}

// 거리 d 에 서 있는 벽(좌우 s0~s1, 높이 h)이 하늘을 가리는 비율
float wallShade(float d, float s0, float s1, float h) {
  if (d < 0.) return 0.;
  float q = d * d + 1e-4;
  return .25 * (1. - d * inversesqrt(q + h * h)) * (s1 * inversesqrt(q + s1 * s1) - s0 * inversesqrt(q + s0 * s0));
}

// 앞이나 뒤를 보는 점을 둘러싼 칸들이 하늘을 가리는 비율
float neighbourShade(vec3 p, float side) {
  float level = side > 0. ? p.z : -DEPTH - p.z, hidden = 0.;
  for (int r = 0; r < ROWS; r++) {
    vec4 row = uRow[r];
    float y0 = row.x - p.y, y1 = row.y - p.y, near = 1. - smoothstep(.5, 1.8, max(y0, -y1));
    if (near <= 0.) continue;
    float here = clamp(floor((p.x - row.z) / row.w), -1., uRowCells[r].y);
    for (float c = here - 1.; c < here + 1.5; c++) {
      if (c < 0. || c >= uRowCells[r].y) continue;
      float h = pullOf(uRowCells[r].x + c) * side - level;
      if (h < .004) continue;
      float x0 = row.z + c * row.w - p.x, x1 = x0 + row.w;
      hidden += near * (1. - smoothstep(.2 * row.w, row.w, max(x0, -x1)))
        * (wallShade(x0, y0, y1, h) + wallShade(-x1, y0, y1, h) + wallShade(y0, x0, x1, h) + wallShade(-y1, x0, x1, h));
    }
  }
  return hidden;
}

// 그림자 지도에서 한 칸 옮길 때 이 면의 깊이가 얼마나 달라지나. 비스듬한 면이 스스로를 가리지 않게 한다
vec2 planeSlope(vec3 at) {
  vec3 dx = dFdx(at), dy = dFdy(at);
  float area = dx.x * dy.y - dx.y * dy.x;
  if (abs(area) < 1e-14) return vec2(0.);
  return clamp(vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / area, -4., 4.);
}

// 가린 물체가 멀수록 넓게 번지는 그림자
float softShadow(sampler2D map, vec2 size, float intensity, float bias, float spread, vec4 coord, vec2 slope) {
  vec3 at = coord.xyz;
  if (at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1. || at.z > 1.) return 1.;
  float gap = 0., found = 0., widen = pow(float(TAPS) / float(uSeek), .75) * uBlur;
  for (int i = 0; i < uSeek; i++) {
    vec2 shift = DISK[i] * sqrt(length(DISK[i])) * widen / size; // 가운데를 더 촘촘히 살펴야 얇은 그림자를 놓치지 않는다
    float behind = min(at.z + dot(shift, slope) + bias, 1.) - textureLod(map, at.xy + shift, 0.).r;
    if (behind > 0.) {
      gap += behind;
      found += 1.;
    }
  }
  if (found < .5) return 1.;
  float blur = clamp(gap / found * spread, 1.2, uBlur);
  if (found > float(uSeek) - .5 && blur > uBlur * .6) return 0.;
  float lit = 0.;
  blur *= sqrt(float(TAPS) / float(uTaps));
  for (int i = 0; i < uTaps; i++) {
    vec2 shift = DISK[i] * blur / size;
    lit += step(min(at.z + dot(shift, slope) + bias, 1.), textureLod(map, at.xy + shift, 0.).r);
  }
  return lit / float(uTaps);
}

// 유리와 쇠에 비친 왼쪽 창문, 비스듬히 볼 때 밝아지는 가장자리
vec3 gleam(vec3 n, float gloss) {
  vec3 eye = normalize(cameraPosition - vWorld), bounce = reflect(-eye, n);
  float side = vWorld.z > -DEPTH * .5 ? 1. : -1.;
  vec2 window = vec2(-.72 * side, .69 * side), heading = normalize(bounce.xz + 1e-5);
  float strip = smoothstep(.955, .985, dot(heading, window)) * smoothstep(-.95, -.1, bounce.y) * (1. - smoothstep(.75, .95, bounce.y));
  float sky = smoothstep(.45, .95, bounce.y) * .1;
  float rim = pow(1. - max(dot(n, eye), 0.), 4.) * .4;
  return vec3(1., .97, .92) * (strip * .5 + sky + rim) * gloss;
}`;

const GOODS_COLOR = `
{
  // 라벨은 저쪽으로 보내는 물건(uParcel = 1)에만, 벽 한가운데를 지난 뒤에 보인다
  bool label = vTrait.x > 1.5, crossed = uParcel > .5 && vWorld.z < -DEPTH * .5;
  if (label && !crossed) discard;
  diffuseColor.rgb = vColor.rgb * (label ? vec3(1.) : mix(vec3(1.), vTint, vTrait.x));
}`;

// 빛을 등진 면에서는 그림자를 계산하지 않는다
const LIGHTING = `
vec2 shadowSlope[2];
shadowSlope[0] = planeSlope(vDirectionalShadowCoord[0].xyz);
shadowSlope[1] = planeSlope(vDirectionalShadowCoord[1].xyz);
` + ShaderChunk.lights_fragment_begin
    .replace('( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]', '( receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) ? softShadow( directionalShadowMap[ i ]')
    .replace('vDirectionalShadowCoord[ i ] )', 'vDirectionalShadowCoord[ i ], shadowSlope[ i ] )');

const SHADE = `
{
  float ahead = vWorld.z > -DEPTH * .5 ? vWorld.z : -DEPTH - vWorld.z; // 벽면에서 앞으로 나온 거리
  float hidden = 1. - vTrait.z;
  if (uShade > .5 && vTrait.z > .995) {
    if (abs(vFacing.z) > .6) hidden = neighbourShade(vWorld, sign(vFacing.z)) * .92;
    else if (ahead > 0.) hidden = .34 * (1. - ahead * inversesqrt(ahead * ahead + .06)); // 벽과 만나는 구석
  }
  float open = 1. - clamp(hidden, 0., .9);
  // 벽 속으로 들어간 만큼 어둡다. 단면 장면에서는 위가 열려 밝아진다
  float inWall = smoothstep(0., .85, -ahead) * (1. - uOpenTop * .85);
  reflectedLight.indirectDiffuse *= pow(vec3(open), vec3(.92, 1., 1.1)) * mix(vec3(1.), vec3(.2, .17, .15), inWall);
  // 단면에서는 양쪽 해가 윗면을 함께 비추므로 그만큼 줄인다
  reflectedLight.directDiffuse *= mix(1., open, .35) * mix(1., .45, inWall) * mix(1., .62, uOpenTop * max(vFacing.y, 0.));
}`;

const FINISH = `
if (vTrait.y > .01) outgoingLight += gleam(normalize(vFacing), vTrait.y) * mix(.25, 1., vTrait.z);
if (uVeil.z > 0.) outgoingLight = mix(outgoingLight, vWorld.z > -DEPTH * .5 ? WALL_NEAR : WALL_FAR, smoothstep(uVeil.x, uVeil.y, vWorld.y) * uVeil.z);`;

/** three 가 만든 Lambert 셰이더에 위의 조각을 끼운다. kind: '' | 'GOODS' | 'LABELS' */
export function patchLambert(shader, kind, rowCount, slotCount) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>' + VERTEX_HEAD)
    .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_BODY);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>' + fragmentHead(rowCount, slotCount))
    .replace('#include <color_fragment>', kind === 'GOODS' ? GOODS_COLOR : '#include <color_fragment>')
    .replace('#include <lights_fragment_begin>', LIGHTING)
    .replace('#include <aomap_fragment>', SHADE)
    .replace('#include <opaque_fragment>', FINISH + '\n#include <opaque_fragment>');
}

export const BACKDROP_VERTEX = `
varying vec3 vAt;
void main() {
  vAt = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

// 벽에 막힌 시선에는 벽의 색을, 벽을 넘어간 시선에는 그쪽 하늘색을 칠한다. 이쪽은 하늘도 벽도 종이색이다
export const BACKDROP_FRAGMENT = `
uniform vec3 uDawn;
uniform vec4 uCut;
uniform float uEnd;
varying vec3 vAt;
void main() {
  vec3 along = vAt - cameraPosition;
  float reach = (${(-DEPTH / 2).toFixed(2)} - cameraPosition.z) / along.z;
  vec3 crossing = cameraPosition + along * reach;
  bool blocked = reach > 0. && dot(uCut.xyz, crossing) + uCut.w > 0. && crossing.x > -uEnd;
  vec3 color = ${WALL_NEAR};
  if (along.z > 0. && blocked) color = ${WALL_FAR};
  if (along.z <= 0. && !blocked) color = uDawn;
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`;
