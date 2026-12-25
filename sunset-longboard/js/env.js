import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';

const AZ = (270 * Math.PI) / 180;
const EL = (13.2 * Math.PI) / 180;
export const SUN = new THREE.Vector3(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL));
export const SUN_COLOR = new THREE.Color(1.0, 0.79, 0.53);
export const SUN_POWER = 8.4;
/** The photo sky was shot with its sun at this azimuth; rotate it onto ours. */
const SKY_AZ = 229.39;

const v3 = (v) => `vec3(${v.x.toFixed(6)}, ${v.y.toFixed(6)}, ${v.z.toFixed(6)})`;

/** Uniform objects shared by every shader. */
export const shared = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2(1, 0.25) },
};

export const GLSL_HAZE = /* glsl */ `
const vec3 SUN_DIR = ${v3(SUN)};
vec3 hazeColor(vec3 dir) {
  float c = dot(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.6, dir.z)), normalize(vec3(SUN_DIR.x, SUN_DIR.y * 0.5, SUN_DIR.z)));
  float f = max(c, 0.0);
  vec3 col = mix(vec3(0.235, 0.300, 0.370), vec3(0.330, 0.390, 0.420), max(-c, 0.0));
  col += vec3(0.30, 0.235, 0.120) * f * f;
  col += vec3(1.20, 0.98, 0.64) * pow(f, 12.0);
  col += vec3(1.7, 1.42, 0.95) * pow(f, 80.0);
  return col;
}
vec3 applyHaze(vec3 color, vec3 camPos, vec3 ray, float dist, float density) {
  float fall = 0.0042;
  float dh = ray.y * dist * fall;
  float integ = abs(dh) < 1e-3 ? 1.0 : (1.0 - exp(-dh)) / dh;
  float tau = density * dist * exp(-max(camPos.y, 0.0) * fall) * integ;
  vec3 ext = exp(-tau * vec3(0.86, 1.0, 1.28));
  return color * ext + hazeColor(ray) * (1.0 - ext);
}
`;

export function installChunks(cascades) {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogPos;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogPos = mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor;\n uniform float fogDensity;\n varying vec3 vFogPos;\n${GLSL_HAZE}\n#endif`;
  C.fog_fragment = /* glsl */ `#ifdef USE_FOG
    float fogDist = length(vFogPos);
    vec3 fogRay = inverseTransformDirection(vFogPos / fogDist, viewMatrix);
    gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, cameraPosition, fogRay, fogDist, fogDensity);
  #endif`;
  // alpha of the HDR target tells the motion blur pass how strongly a pixel follows the camera
  C.opaque_fragment += '\n#ifdef BLUR_MASK\n gl_FragColor.a = BLUR_MASK;\n#endif\n#ifdef GHOST\n if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;\n gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.35, 1.25, 1.45), 0.42);\n#endif\n';
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('#define SUN_LIGHT_CASCADES 2', `#define SUN_LIGHT_CASCADES ${cascades}`);
}

/** Adds shader code to a built-in material. Keys of vert/frag are chunk names to replace or extend. */
export function inject(mat, { key, uniforms = {}, vPars = '', fPars = '', vert = {}, frag = {} }) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `${vPars}\n${sh.vertexShader}`;
    sh.fragmentShader = `${fPars}\n${sh.fragmentShader}`;
    for (const [src, table] of [['vertexShader', vert], ['fragmentShader', frag]]) {
      for (const [name, code] of Object.entries(table)) {
        const inc = `#include <${name}>`;
        if (!sh[src].includes(inc)) throw new Error(`missing chunk ${name} in ${key}`);
        sh[src] = sh[src].replace(inc, code.includes(inc) ? code : `${inc}\n${code}`);
      }
    }
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const _orient = new THREE.Matrix4();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Vector3();
const _o = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _inv = new THREE.Matrix4();

/** Sun shadow with hand placed cascades, tight around the rider and stable while moving. */
class CascadeShadow extends SunLightShadow {
  constructor(splits, size) {
    super();
    this.splits = splits;
    while (this._cameras.length < splits.length) {
      this._cameras.push(new THREE.OrthographicCamera());
      this._matrices.push(new THREE.Matrix4());
      this._frustums.push(new THREE.Frustum());
      this._cascadeData.push(new THREE.Vector4());
      this._viewports.push(new THREE.Vector4());
    }
    this._cameras.length = splits.length;
    this._viewportCount = splits.length;
    this._frameExtents.set(splits.length, 1);
    this.mapSize.set(size, size);
  }

  updateMatrices(light, view) {
    if (!view) return;
    const inset = (Math.ceil(this.radius) + 1) / this.mapSize.x;
    const res = this.mapSize.x * (1 - 2 * inset);
    _dir.setFromMatrixPosition(light.matrixWorld).negate().normalize();
    _orient.lookAt(_o.set(0, 0, 0), _dir, _up);
    _inv.copy(_orient).transpose();
    const tan = Math.tan((view.fov * Math.PI) / 360);
    const kk = tan * tan * (1 + view.aspect * view.aspect);
    view.getWorldDirection(_fwd);
    let near = view.near;
    for (let i = 0; i < this.splits.length; i++) {
      const far = this.splits[i];
      const begin = i === 0 ? near : this._cascadeData[i - 1].z;
      this._cascadeData[i].set(i === 0 ? -1e10 : begin, far, far - 0.14 * (far - near), 0);
      // smallest sphere around the frustum slice
      const a = begin;
      const b = far;
      let mid = 0.5 * (a + b) * (1 + kk);
      let r;
      if (mid > b) {
        mid = b;
        r = b * Math.sqrt(kk);
      } else r = Math.sqrt((b - mid) ** 2 + b * b * kk);
      r /= 1 - 2 / res;
      _c.setFromMatrixPosition(view.matrixWorld).addScaledVector(_fwd, mid).applyMatrix4(_inv);
      const texel = (2 * r) / res;
      _c.x = Math.round(_c.x / texel) * texel;
      _c.y = Math.round(_c.y / texel) * texel;
      const back = Math.max(160, r + 60);
      _c.z += r + back;
      _c.applyMatrix4(_orient);
      const cam = this._cameras[i];
      cam.position.copy(_c);
      cam.quaternion.setFromRotationMatrix(_orient);
      cam.left = -r;
      cam.right = r;
      cam.top = r;
      cam.bottom = -r;
      cam.near = 0.5;
      cam.far = 2 * r + back + 10;
      cam.coordinateSystem = this.camera.coordinateSystem;
      cam._reversedDepth = this.camera.reversedDepth;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      this._viewports[i].set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset);
      this._updateMatrix(cam, this._matrices[i], this._frustums[i], this._viewports[i]);
      near = far;
    }
  }
}

export function makeSun(quality) {
  const sun = new SunLight(SUN_COLOR.clone(), SUN_POWER);
  sun.position.copy(SUN);
  sun.shadow.dispose();
  sun.shadow = new CascadeShadow(quality.cascades, quality.shadowSize);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 1.6;
  sun.castShadow = true;
  return sun;
}

export const GLSL_SKY = /* glsl */ `
uniform sampler2D tSky;
vec3 skyTexture(vec3 dir, float bias) {
  float az = atan(dir.x, -dir.z) / 6.28318530718;
  float u = fract(az + ${((SKY_AZ - 270) / 360).toFixed(6)});
  float el = asin(clamp(dir.y, -1.0, 1.0)) / 1.57079632679;
  vec2 uv = vec2(u, clamp(el, 0.004, 0.998));
  vec2 du = dFdx(uv); vec2 dv = dFdy(uv);
  du.x -= floor(du.x + 0.5); dv.x -= floor(dv.x + 0.5);
  vec3 c = textureGrad(tSky, uv, du * bias, dv * bias).rgb;
  c = c * c * 4.0;
  // clear patches read as proper blue, clouds stay warm white
  float blue = clamp((c.b - c.r) / max(c.b, 1e-3) * 2.2, 0.0, 1.0);
  return c * mix(vec3(2.05, 1.98, 1.92), vec3(1.30, 1.60, 1.96), blue);
}
`;

export function makeSky(tex) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { tSky: { value: tex }, uEnv: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        gl_Position = p.xyww;
        gl_Position.z = p.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uEnv;
      varying vec3 vDir;
      ${GLSL_HAZE}
      ${GLSL_SKY}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyTexture(vec3(dir.x, max(dir.y, 0.0), dir.z), 1.0);
        float c = max(dot(dir, SUN_DIR), 0.0);
        // haze thickens toward the horizon
        float h = exp(-max(dir.y, 0.0) * 14.0);
        col = mix(col, hazeColor(dir), h * 0.72);
        if (uEnv < 0.5) {
          col += vec3(1.0, 0.80, 0.52) * (pow(c, 18.0) * 0.95 + pow(c, 110.0) * 3.2 + pow(c, 900.0) * 18.0);
          col += vec3(1.0, 0.86, 0.62) * smoothstep(0.99985, 0.99994, c) * 160.0;
          col = mix(col, hazeColor(dir), smoothstep(0.0, -0.01, dir.y));
        } else {
          col = min(col, vec3(3.0)) * vec3(1.52, 1.21, 0.96);
          vec3 ground = vec3(0.50, 0.36, 0.215) * mix(1.0, 0.65, max(dir.x * SUN_DIR.x, 0.0));
          col = mix(col, ground, smoothstep(0.02, -0.06, dir.y));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

/** Image based light from the sky plus a warm ground bounce. */
export function makeEnvironment(renderer, sky) {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(sky.geometry, sky.material);
  dome.frustumCulled = false;
  dome.scale.setScalar(50);
  scene.add(dome);
  sky.material.uniforms.uEnv.value = 1;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose();
  sky.material.uniforms.uEnv.value = 0;
  return rt.texture;
}
