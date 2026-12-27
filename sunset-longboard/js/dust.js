import * as THREE from 'three';

const N = 110;

/** Soft puffs: dirt under the wheels, smoke from slides, the thump of a landing. */
export class Dust {
  constructor() {
    this.pos = new Float32Array(N * 3);
    this.look = new Float32Array(N * 4); // size, alpha, warmth, turn
    this.vel = new Float32Array(N * 3);
    this.age = new Float32Array(N).fill(9);
    this.life = new Float32Array(N).fill(1);
    this.size = new Float32Array(N);
    this.alpha = new Float32Array(N);
    this.next = 0;
    this.owed = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uH: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec4 aLook; uniform float uH; varying vec4 vLook;
        void main() {
          vLook = aLook;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = min(aLook.x * uH * projectionMatrix[1][1] * 0.5 / max(0.4, -p.z), uH * 0.5);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vLook;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float c = cos(vLook.w), s = sin(vLook.w);
          q = mat2(c, -s, s, c) * q;
          float lump = 0.82 + 0.18 * sin(q.x * 5.0 + vLook.w * 3.0) * sin(q.y * 6.0 + 1.0);
          float a = smoothstep(1.0, 0.1, length(q) / lump) * vLook.y;
          vec3 col = mix(vec3(0.92, 0.86, 0.78), vec3(0.86, 0.56, 0.33), vLook.z);
          gl_FragColor = vec4(col * (0.75 + 0.35 * gl_PointCoord.x), a);
        }`,
    });
    this.mesh = new THREE.Points(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  puff(x, y, z, vx, vy, vz, size, life, warm, alpha = 0.34) {
    const i = this.next;
    this.next = (i + 1) % N;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.look.set([size, 0, warm, Math.random() * 6.28], i * 4);
    this.alpha[i] = alpha;
  }

  /** A ring of dust around a landing. */
  ring(x, y, z, k, warm) {
    const n = Math.round(6 + 12 * k);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + Math.random() * 0.4;
      const v = 1.2 + Math.random() * 1.8 * (0.5 + k);
      this.puff(x + Math.cos(a) * 0.25, y + 0.08, z + Math.sin(a) * 0.25, Math.cos(a) * v, 0.4 + Math.random() * 0.7, Math.sin(a) * v, 0.45 + 0.5 * k, 0.5 + Math.random() * 0.5, warm, 0.26 + 0.16 * k);
    }
  }

  /** Continuous trail behind the wheels; rate in puffs per second. */
  trail(dt, rate, x, y, z, fx, fz, v, warm) {
    this.owed += rate * dt;
    while (this.owed > 1) {
      this.owed--;
      const r = () => Math.random() - 0.5;
      this.puff(x - fx * 0.4 + r() * 0.3, y + 0.06, z - fz * 0.4 + r() * 0.3, fx * v * 0.22 + r(), 0.5 + Math.random() * 0.7, fz * v * 0.22 + r(), 0.42, 0.55 + Math.random() * 0.5, warm, 0.24);
    }
  }

  update(dt, height) {
    this.mesh.material.uniforms.uH.value = height;
    let alive = false;
    for (let i = 0; i < N; i++) {
      const t = (this.age[i] += dt) / this.life[i];
      if (t >= 1) {
        this.look[i * 4 + 1] = 0;
        this.look[i * 4] = 0;
        continue;
      }
      alive = true;
      const drag = Math.exp(-2.4 * dt);
      for (let a = 0; a < 3; a++) {
        this.vel[i * 3 + a] *= drag;
        this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
      }
      this.look[i * 4] = this.size[i] * (0.6 + 1.9 * Math.sqrt(t));
      this.look[i * 4 + 1] = this.alpha[i] * (1 - t) * Math.min(1, t * 9);
    }
    this.mesh.visible = alive;
    if (!alive) return;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aLook.needsUpdate = true;
  }
}
