import * as THREE from 'three';
import { GLSL_HAZE, GLSL_SKY, SUN_COLOR, SUN_POWER, shared } from './env.js';
import { rng } from './util.js';

/** Tileable wave normals built from periodic sine waves. rgb = normal, a = height. */
function waveTexture(size = 256) {
  const rand = rng(17);
  const waves = [];
  for (let i = 0; i < 46; i++) {
    const f = 1 + Math.floor(Math.pow(rand(), 1.7) * 22);
    const a = (rand() - 0.5) * 2.1;
    const kx = Math.round(Math.cos(a) * f);
    const ky = Math.round(Math.sin(a) * f);
    if (!kx && !ky) continue;
    const k = Math.hypot(kx, ky);
    waves.push([kx, ky, 1 / Math.pow(k, 1.25), rand() * 6.28]);
  }
  const data = new Uint8Array(size * size * 4);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0;
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, a, p] of waves) {
        const t = ((kx * x + ky * y) / size) * Math.PI * 2 + p;
        const e = Math.exp(Math.sin(t) - 1);
        h += e * a;
        const de = e * Math.cos(t) * a;
        dx += de * kx;
        dy += de * ky;
      }
      const i = (y * size + x) * 4;
      const nx = -dx * 0.19;
      const ny = -dy * 0.19;
      const m = Math.hypot(nx, ny, 1);
      data[i] = (nx / m) * 127 + 128;
      data[i + 1] = (ny / m) * 127 + 128;
      data[i + 2] = (1 / m) * 127 + 128;
      H[y * size + x] = h;
    }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of H) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  for (let i = 0; i < H.length; i++) data[i * 4 + 3] = ((H[i] - lo) / (hi - lo)) * 255;
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function buildOcean(skyTex, fogDensity) {
  const geo = new THREE.RingGeometry(1, 30000, 64, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tSky: { value: skyTex },
      tWave: { value: waveTexture() },
      uTime: shared.uTime,
      uFog: { value: fogDensity },
      uSun: { value: new THREE.Vector3(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b).multiplyScalar(SUN_POWER) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW;
      uniform sampler2D tWave; uniform float uTime; uniform float uFog; uniform vec3 uSun;
      ${GLSL_HAZE}
      ${GLSL_SKY}
      void main() {
        vec3 ray = vW - cameraPosition;
        float dist = length(ray);
        ray /= dist;
        vec2 p = vW.xz;
        float t = uTime;
        vec4 a = texture2D(tWave, p / 310.0 + vec2(t * 0.0060, t * 0.0011));
        vec4 b = texture2D(tWave, p.yx / 97.0 + vec2(-t * 0.004, t * 0.016));
        vec4 c = texture2D(tWave, (p + p.yx * vec2(0.3, -0.3)) / 29.0 + vec2(t * 0.045, -t * 0.018));
        vec4 g = texture2D(tWave, p / 1900.0 + t * 0.0007);
        float f1 = 1.0 - smoothstep(300.0, 2600.0, dist);
        float f2 = 1.0 - smoothstep(120.0, 900.0, dist);
        vec2 n = (a.xy - 0.5) * 0.62 + (b.xy - 0.5) * mix(0.18, 0.62, f1) + (c.xy - 0.5) * 0.6 * f2;
        n *= mix(0.55, 1.0, smoothstep(0.3, 0.7, g.w));
        vec3 N = normalize(vec3(n.x, 1.0, n.y));
        float nv = max(dot(N, -ray), 0.02);
        // grazing rows of waves hide each other: lift the mean slope with distance
        float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        F = min(F, 0.62);
        vec3 R = reflect(ray, N);
        R.y = abs(R.y) + 0.16;
        vec3 sky = skyTexture(normalize(R), 6.0);
        sky = mix(sky, hazeColor(normalize(R)), 0.25);
        float up = smoothstep(0.35, 0.85, a.w * 0.6 + b.w * 0.4);
        vec3 deep = mix(vec3(0.006, 0.030, 0.062), vec3(0.020, 0.085, 0.130), up);
        vec3 col = mix(deep, sky * vec3(0.82, 0.95, 1.12), F);
        // sun glitter, widening with distance
        vec3 H = normalize(SUN_DIR - ray);
        float nh = max(dot(N, H), 0.0);
        float rough = mix(0.10, 0.23, smoothstep(60.0, 2500.0, dist));
        float al = rough * rough;
        float den = nh * nh * (al * al - 1.0) + 1.0;
        float D = al * al / (3.14159 * den * den);
        float sp = min(D * (0.02 + 0.98 * pow(1.0 - max(dot(H, -ray), 0.0), 5.0)) * 0.25 / max(nv, 0.12), 26.0);
        col += uSun * sp * max(dot(N, SUN_DIR), 0.0);
        // scattered white caps
        float cap = smoothstep(0.83, 0.97, b.w * 0.55 + c.w * 0.25 + a.w * 0.33) * smoothstep(0.42, 0.65, g.w);
        col = mix(col, vec3(0.55, 0.52, 0.48), cap * 0.75 * (1.0 - smoothstep(900.0, 4000.0, dist)));
        gl_FragColor = vec4(applyHaze(col, cameraPosition, ray, dist, uFog), 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.name = 'ocean';
  return m;
}
