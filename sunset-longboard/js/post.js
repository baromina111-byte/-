import * as THREE from 'three';
import { SUN } from './env.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const pass = (fragmentShader, uniforms, defines = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });

/** HDR frame -> glow, light shafts, camera motion blur, film grade. */
export class Post {
  constructor(renderer, quality) {
    this.r = renderer;
    this.q = quality;
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.Camera();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: quality.msaa,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    this.levels = quality.level > 0 ? 6 : 5;
    this.down = Array.from({ length: this.levels }, () => new THREE.WebGLRenderTarget(4, 4, opt));
    this.up = Array.from({ length: this.levels - 1 }, () => new THREE.WebGLRenderTarget(4, 4, opt));
    this.rays = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, opt));
    this.prev = new THREE.Matrix4();
    this.hasPrev = false;

    this.mDown = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
      vec3 tap(vec2 o) {
        vec3 c = min(texture2D(tSrc, vUv + o * uPx).rgb, vec3(60.0));
        if (uFirst > 0.5) {
          float l = max(c.r, max(c.g, c.b));
          c *= max(l - 0.85, 0.0) / max(l, 1e-4);
          c /= 1.0 + dot(c, vec3(0.05));
        }
        return c;
      }
      void main() {
        vec3 c = tap(vec2(0.0)) * 0.25;
        c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * 0.125;
        c += (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, -2)) + tap(vec2(0, 2))) * 0.0625;
        gl_FragColor = vec4(c, 1.0);
      }`,
      { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
    );
    this.mUp = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uPx; uniform float uMix;
      void main() {
        vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) c += texture2D(tSrc, vUv + vec2(x, y) * uPx).rgb * 2.0;
        c += texture2D(tSrc, vUv + vec2(uPx.x * 1.4, 0.0)).rgb + texture2D(tSrc, vUv - vec2(uPx.x * 1.4, 0.0)).rgb;
        c += texture2D(tSrc, vUv + vec2(0.0, uPx.y * 1.4)).rgb + texture2D(tSrc, vUv - vec2(0.0, uPx.y * 1.4)).rgb;
        gl_FragColor = vec4(mix(texture2D(tAdd, vUv).rgb, c / 16.0, uMix), 1.0);
      }`,
      { tSrc: { value: null }, tAdd: { value: null }, uPx: { value: new THREE.Vector2() }, uMix: { value: 0.62 } },
    );
    this.mRays = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uSun; uniform float uStep; uniform float uFirst; uniform float uAspect;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        vec2 dir = (uSun - vUv) * uStep;
        vec3 sum = vec3(0.0); float w = 1.0, tw = 0.0;
        vec2 p = vUv + dir * (ign(gl_FragCoord.xy) - 0.5) / 12.0;
        for (int i = 0; i < 12; i++) {
          vec3 c;
          if (uFirst > 0.5) {
            float sky = step(0.99995, texture2D(tDepth, p).r);
            vec2 q = (p - uSun) * vec2(uAspect, 1.0);
            c = min(texture2D(tSrc, p).rgb, vec3(14.0)) * sky * smoothstep(0.75, 0.0, length(q));
          } else c = texture2D(tSrc, p).rgb;
          sum += c * w; tw += w; w *= 0.93;
          p += dir / 12.0;
        }
        gl_FragColor = vec4(sum / tw, 1.0);
      }`,
      { tSrc: { value: null }, tDepth: { value: null }, uSun: { value: new THREE.Vector2() }, uStep: { value: 0.5 }, uFirst: { value: 1 }, uAspect: { value: 1 } },
    );
    this.mFinal = pass(
      /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tBloom; uniform sampler2D tRays;
      uniform mat4 uReproj; uniform float uBlur; uniform vec2 uRes; uniform float uTime; uniform float uExposure;
      uniform vec3 uSun; uniform float uRays; uniform float uAspect; uniform float uFade; uniform float uSat;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
      vec3 aces(vec3 v) {
        const mat3 a = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
        const mat3 b = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        v = a * v;
        v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
        return clamp(b * v, 0.0, 1.0);
      }
      void main() {
        vec2 uv = vUv;
        vec4 c0 = texture2D(tScene, uv);
        vec2 px = 1.0 / uRes;
        // motion of the closest surface around this pixel, so silhouettes smear too
        float z = texture2D(tDepth, uv).r;
        z = min(z, min(texture2D(tDepth, uv + px * vec2(4.0, 1.5)).r, texture2D(tDepth, uv - px * vec2(4.0, 1.5)).r));
        vec4 q = uReproj * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        vec2 was = (q.xy / q.w) * 0.5 + 0.5;
        vec2 vel = (uv - was) * uBlur * smoothstep(0.05, 0.5, c0.a);
        float len = length(vel * vec2(uAspect, 1.0));
        vel *= min(1.0, 0.16 / max(len, 1e-5));
        vec3 col = c0.rgb;
        if (len > 0.0012) {
          float j = ign(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0));
          vec3 sum = c0.rgb; float tw = 1.0;
          for (int i = 0; i < TAPS; i++) {
            float t = (float(i) + j) / float(TAPS) - 0.5;
            vec4 s = texture2D(tScene, uv + vel * t);
            float w = smoothstep(0.25, 0.5, s.a);
            sum += min(s.rgb, vec3(40.0)) * w; tw += w;
          }
          col = sum / tw;
        }
        vec3 bloom = texture2D(tBloom, uv).rgb;
        vec3 rays = texture2D(tRays, uv).rgb;
        col += bloom * 0.075;
        col += rays * vec3(1.0, 0.86, 0.62) * uRays;
        if (uSun.z > 0.0) {
          // small starburst around the sun when it is not hidden
          vec2 d = (uv - uSun.xy) * vec2(uAspect, 1.0);
          float r = length(d), a = atan(d.y, d.x);
          float vis = 0.0;
          vis += step(0.99995, texture2D(tDepth, uSun.xy).r) + step(0.99995, texture2D(tDepth, uSun.xy + px * 9.0).r) + step(0.99995, texture2D(tDepth, uSun.xy - px * 9.0).r) + step(0.99995, texture2D(tDepth, uSun.xy + px * vec2(-11.0, 8.0)).r);
          float spikes = pow(abs(cos(a * 3.0 + 0.35)), 60.0) + 0.6 * pow(abs(cos(a * 4.0 + 1.1)), 90.0) + 0.35 * pow(abs(cos(a * 7.0 + 0.2)), 40.0);
          col += vec3(1.0, 0.88, 0.68) * vis * 0.25 * uSun.z * (spikes * 0.055 / (r * 5.0 + 0.02) * exp(-r * 8.5) * 2.6 + 0.010 / (r * r * 26.0 + 0.035));
        }
        col *= uExposure;
        // film response
        col = aces(col * vec3(1.03, 1.0, 0.955));
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, uSat);
        col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
        col += vec3(0.012, 0.006, -0.004) * smoothstep(0.0, 0.4, l) * (1.0 - l);
        vec2 v = (uv - 0.5) * vec2(min(uAspect, 1.3), 1.0);
        col *= mix(1.0, 0.60, smoothstep(0.32, 1.0, length(v)));
        col = mix(12.92 * col, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
        col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.028;
        gl_FragColor = vec4(col * uFade, 1.0);
      }`,
      {
        tScene: { value: this.main.texture }, tDepth: { value: this.main.depthTexture }, tBloom: { value: this.up[0].texture }, tRays: { value: this.rays[1].texture },
        uReproj: { value: new THREE.Matrix4() }, uBlur: { value: 1 }, uRes: { value: new THREE.Vector2() }, uTime: { value: 0 }, uExposure: { value: 1 },
        uSun: { value: new THREE.Vector3() }, uRays: { value: 0 }, uAspect: { value: 1 }, uFade: { value: 1 }, uSat: { value: 1.08 },
      },
      { TAPS: quality.taps },
    );
  }

  setSize(w, h) {
    this.w = w;
    this.h = h;
    this.main.setSize(w, h);
    let a = Math.max(2, w >> 1);
    let b = Math.max(2, h >> 1);
    for (let i = 0; i < this.levels; i++) {
      this.down[i].setSize(a, b);
      if (i < this.levels - 1) this.up[i].setSize(a, b);
      a = Math.max(2, a >> 1);
      b = Math.max(2, b >> 1);
    }
    for (const r of this.rays) r.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.hasPrev = false;
  }

  blit(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }

  render(scene, camera, dt, time, exposure) {
    const { r } = this;
    r.setRenderTarget(this.main);
    r.render(scene, camera);

    const D = this.mDown.uniforms;
    let src = this.main;
    for (let i = 0; i < this.levels; i++) {
      D.tSrc.value = src.texture;
      D.uPx.value.set(1 / src.width, 1 / src.height);
      D.uFirst.value = i === 0 ? 1 : 0;
      this.blit(this.mDown, this.down[i]);
      src = this.down[i];
    }
    const U = this.mUp.uniforms;
    for (let i = this.levels - 2; i >= 0; i--) {
      U.tSrc.value = src.texture;
      U.uPx.value.set(1 / src.width, 1 / src.height);
      U.tAdd.value = this.down[i].texture;
      this.blit(this.mUp, this.up[i]);
      src = this.up[i];
    }

    const F = this.mFinal.uniforms;
    const sun = new THREE.Vector3().copy(SUN).multiplyScalar(1000).add(camera.position).project(camera);
    const facing = camera.getWorldDirection(new THREE.Vector3()).dot(SUN);
    const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
    const show = facing > 0 ? THREE.MathUtils.smoothstep(2.3 - off, 0, 1.2) : 0;
    F.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, facing > 0 && off < 1.05 ? 1 : 0);
    F.uRays.value = 0.105 * show;
    if (show > 0) {
      const R = this.mRays.uniforms;
      R.uSun.value.set(F.uSun.value.x, F.uSun.value.y);
      R.uAspect.value = this.w / this.h;
      R.tSrc.value = this.main.texture;
      R.tDepth.value = this.main.depthTexture;
      R.uFirst.value = 1;
      R.uStep.value = 0.85;
      this.blit(this.mRays, this.rays[0]);
      R.tSrc.value = this.rays[0].texture;
      R.uFirst.value = 0;
      R.uStep.value = 0.12;
      this.blit(this.mRays, this.rays[1]);
    }

    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.hasPrev) this.prev.copy(vp);
    F.uReproj.value.copy(vp).invert().premultiply(this.prev);
    this.prev.copy(vp);
    this.hasPrev = true;
    // constant shutter time regardless of the display rate
    F.uBlur.value = Math.min(2.2, 1 / 42 / Math.max(dt, 1 / 240)) * this.q.blur * (1 + 0.55 * (this.fire ?? 0));
    F.uRes.value.set(this.w, this.h);
    F.uTime.value = time;
    F.uExposure.value = exposure;
    F.uAspect.value = this.w / this.h;
    this.blit(this.mFinal, null);
  }
}
