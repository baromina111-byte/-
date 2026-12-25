import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { inject, shared } from './env.js';
import { clamp, damp, noise } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
const X = V(1, 0, 0);
const Y = V(0, 1, 0);
const Z = V(0, 0, 1);

/**
 * Riding poses in the board frame: +Z travel, +X left, +Y up. Metres and degrees.
 * hip: pelvis x y z | yaw pitch roll | sp: spine pitch yaw roll | front/back foot: x z yaw
 * kf kb: knee directions | l r: hand offsets from the shoulders in chest space (x out, y up, z front)
 * el er: elbow directions in chest space | g: how much each hand reaches for the ground | b: hands behind the back
 */
const POSES = {
  stand: { hip: [0.0, 0.93, -0.03], rot: [-48, 6, 0], sp: [12, 22, 0], ff: [0.0, 0.24, -48], bf: [0.0, -0.22, -72], kf: -30, kb: -62, l: [0.27, -0.42, 0.08], r: [0.24, -0.45, 0.10], el: [0.5, -0.1, -0.9], er: [0.5, -0.1, -0.9], g: [0, 0], b: 0 },
  tuck: { hip: [0.0, 0.66, -0.27], rot: [-10, 56, 0], sp: [20, 6, 0], ff: [0.02, 0.23, -30], bf: [-0.01, -0.17, -44], kf: -10, kb: -20, l: [0.1, -0.4, -0.2], r: [0.1, -0.4, -0.2], el: [1, 0.05, 0.12], er: [1, 0.05, 0.12], g: [0, 0], b: 1 },
  left: { hip: [0.07, 0.80, -0.06], rot: [-40, 16, 0], sp: [22, 26, 0], ff: [0.0, 0.25, -48], bf: [0.0, -0.24, -74], kf: -26, kb: -56, l: [0.43, -0.24, 0.12], r: [0.44, -0.16, -0.06], el: [0.2, -0.5, -0.8], er: [0.2, -0.5, -0.8], g: [0, 0], b: 0 },
  right: { hip: [-0.07, 0.80, -0.05], rot: [-44, 18, 0], sp: [22, 24, 0], ff: [0.0, 0.25, -48], bf: [0.0, -0.24, -74], kf: -28, kb: -58, l: [0.46, -0.06, 0.02], r: [0.38, -0.32, 0.14], el: [0.2, -0.5, -0.8], er: [0.2, -0.5, -0.8], g: [0, 0], b: 0 },
  air: { hip: [0.0, 0.70, -0.06], rot: [-46, 16, 0], sp: [20, 24, 0], ff: [0.0, 0.26, -48], bf: [0.0, -0.25, -72], kf: -20, kb: -62, l: [0.50, 0.02, 0.10], r: [0.50, 0.10, -0.02], el: [0.2, -0.6, -0.7], er: [0.2, -0.6, -0.7], g: [0, 0], b: 0 },
  grab: { hip: [0.03, 0.50, -0.07], rot: [-52, 34, 0], sp: [34, 18, 0], ff: [0.0, 0.26, -46], bf: [0.0, -0.25, -74], kf: -8, kb: -80, l: [0.46, 0.30, 0.02], r: [0.24, -0.45, 0.20], el: [0.2, -0.6, -0.7], er: [0.7, -0.1, -0.5], g: [0, 0], b: 0 },
  land: { hip: [0.02, 0.56, -0.12], rot: [-44, 34, 0], sp: [26, 22, 0], ff: [0.0, 0.26, -46], bf: [0.0, -0.25, -72], kf: -22, kb: -58, l: [0.50, -0.10, 0.16], r: [0.48, -0.02, 0.02], el: [0.2, -0.5, -0.8], er: [0.2, -0.5, -0.8], g: [0, 0], b: 0 },
  slideL: { hip: [0.20, 0.41, -0.10], rot: [-30, 40, 0], sp: [22, 22, -30], ff: [0.0, 0.25, -40], bf: [0.0, -0.24, -70], kf: -22, kb: -66, l: [0.3, -0.5, 0.0], r: [0.47, 0.12, 0.06], el: [0.7, 0.1, -0.7], er: [0.3, -0.6, -0.6], g: [1, 0], b: 0 },
  slideR: { hip: [-0.20, 0.41, -0.08], rot: [-34, 40, 0], sp: [22, 20, 30], ff: [0.0, 0.25, -44], bf: [0.0, -0.24, -70], kf: -24, kb: -60, l: [0.47, 0.12, 0.04], r: [0.3, -0.5, 0.0], el: [0.3, -0.6, -0.6], er: [0.7, 0.1, -0.7], g: [0, 1], b: 0 },
  push: { hip: [0.03, 0.90, 0.06], rot: [-14, 20, 0], sp: [24, 8, 0], ff: [0.02, 0.20, -12], bf: [0.24, -0.35, -8], kf: -6, kb: 4, l: [0.24, -0.4, 0.18], r: [0.24, -0.42, -0.12], el: [0.4, -0.1, -0.9], er: [0.4, -0.1, -0.9], g: [0, 0], b: 0 },
};
const NAMES = Object.keys(POSES);
const flat = (p) => [...p.hip, ...p.rot, ...p.sp, ...p.ff, ...p.bf, p.kf, p.kb, ...p.l, ...p.r, ...p.el, ...p.er, ...p.g, p.b];
const FLAT = Object.fromEntries(NAMES.map((n) => [n, flat(POSES[n])]));
const SIZE = FLAT.stand.length;

/** Ribbed cuff of a sock, drawn around each leg in the rest pose, where the legs stand upright. */
const KNIT = /* glsl */ `
  varying vec3 vRest; uniform vec3 uSock;
  vec3 knit(vec3 p, vec3 c) { return c * (0.76 + 0.24 * sin(atan(p.z - 0.003, abs(p.x) - 0.191) * 32.0)) * mix(1.0, 0.8, smoothstep(0.212, 0.230, p.y)); }`;

const DECK = 0.108; // top of the deck
const ANKLE = 0.082; // ankle joint above the sole

/** Rotation that carries the frame (dir, pole) at rest onto the wanted one. */
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _x = V();
const _y = V();
const _z = V();
function frame(m, dir, pole) {
  _y.copy(dir).normalize();
  _x.crossVectors(pole, _y);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _z.crossVectors(_x, _y);
  return m.makeBasis(_x, _y, _z);
}
function aim(out, restDir, restPole, dir, pole) {
  frame(_m1, restDir, restPole).transpose();
  frame(_m2, dir, pole).multiply(_m1);
  return out.setFromRotationMatrix(_m2);
}

/** Irons out normals so cloth folds stay soft when the body twists. */
function relax(geo) {
  if (geo.userData.relaxed) return;
  geo.userData.relaxed = true;
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const ids = new Map();
  const id = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 4000)},${Math.round(p.getY(i) * 4000)},${Math.round(p.getZ(i) * 4000)}`;
    if (!ids.has(k)) ids.set(k, ids.size);
    id[i] = ids.get(k);
  }
  let cur = new Float32Array(ids.size * 3);
  for (let i = 0; i < p.count; i++) cur.set([n.getX(i), n.getY(i), n.getZ(i)], id[i] * 3);
  const ix = geo.index.array;
  for (let pass = 0; pass < 7; pass++) {
    const out = cur.slice();
    for (let i = 0; i < ix.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const u = id[ix[i + a]] * 3;
        const v = id[ix[i + ((a + 1) % 3)]] * 3;
        for (let k = 0; k < 3; k++) {
          out[u + k] += cur[v + k];
          out[v + k] += cur[u + k];
        }
      }
    }
    for (let i = 0; i < out.length; i += 3) {
      const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
      out[i] /= l;
      out[i + 1] /= l;
      out[i + 2] /= l;
    }
    cur = out;
  }
  for (let i = 0; i < p.count; i++) n.setXYZ(i, cur[id[i] * 3], cur[id[i] * 3 + 1], cur[id[i] * 3 + 2]);
}

const CHAIN = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
const PARENT = { spine_01: 'pelvis', spine_02: 'spine_01', spine_03: 'spine_02', neck_01: 'spine_03', head: 'neck_01', clavicle_l: 'spine_03', clavicle_r: 'spine_03', upperarm_l: 'clavicle_l', upperarm_r: 'clavicle_r', lowerarm_l: 'upperarm_l', lowerarm_r: 'upperarm_r', hand_l: 'lowerarm_l', hand_r: 'lowerarm_r', thigh_l: 'pelvis', thigh_r: 'pelvis', calf_l: 'thigh_l', calf_r: 'thigh_r', foot_l: 'calf_l', foot_r: 'calf_r', ball_l: 'foot_l', ball_r: 'foot_r' };

export class Rider {
  constructor(assets, look = {}) {
    this.root = new THREE.Group(); // origin on the road under the board, +Z = travel
    this.body = clone(assets.rider);
    this.board = clone(assets.board);
    this.board.rotation.order = 'YXZ';
    this.root.add(this.body, this.board);
    this.wheels = [];
    this.board.traverse((o) => {
      if (o.name.startsWith('wheel_')) this.wheels.push(o);
    });
    this.flap = { value: 0 };
    this.hem = { value: 0 };
    this.dress(look);

    this.bones = {};
    this.rest = {};
    this.body.updateMatrixWorld(true);
    const inv = this.body.matrixWorld.clone().invert();
    this.body.traverse((o) => {
      if (!o.isBone) return;
      const m = inv.clone().multiply(o.matrixWorld);
      const p = V();
      const q = new THREE.Quaternion();
      m.decompose(p, q, V());
      this.rest[o.name] = { p, q };
      this.bones[o.name] = o;
    });
    // delta rotations (away from the rest pose) and joint positions in model space
    this.d = Object.fromEntries(CHAIN.map((n) => [n, new THREE.Quaternion()]));
    this.p = Object.fromEntries(CHAIN.map((n) => [n, V()]));
    this.parentQ = this.bones.pelvis.parent.isBone ? this.rest[this.bones.pelvis.parent.name].q : new THREE.Quaternion();
    this.parentM = new THREE.Matrix4();
    if (this.bones.pelvis.parent.isBone) {
      const r = this.rest[this.bones.pelvis.parent.name];
      this.parentM.compose(r.p, r.q, V(1, 1, 1));
    }
    this.parentInv = this.parentM.clone().invert();
    this.curl();

    this.state = Float32Array.from(FLAT.stand);
    this.weights = Object.fromEntries(NAMES.map((n) => [n, n === 'stand' ? 1 : 0]));
    this.lean = 0;
    this.boardYaw = 0;
    this.boardRoll = 0;
    this.look = 0;
    this.spin = 0;
    this.t = Math.random() * 50;
  }

  dress(look) {
    const tint = { shirt: look.shirt, jeans: look.pants, helmet: look.helmet, shoes: look.shoes, gloves: look.gloves, wheel: look.wheels };
    const sock = (this.sock = { value: new THREE.Color(look.socks ?? 0xd9632f) });
    const cloth = (this.cloth = { value: new THREE.Color(0xffffff) });
    this.mats = {};
    const cache = new Map();
    for (const part of [this.body, this.board]) {
      part.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = !look.ghost;
        o.receiveShadow = true;
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const next = mats.map((src) => {
          if (cache.has(src)) return cache.get(src);
          const m = src.clone();
          const id = src.name.split('.')[0];
          m.defines = { ...m.defines, BLUR_MASK: look.mask ?? '0.0', ...(look.ghost ? { GHOST: 1 } : {}) };
          if (tint[id] !== undefined) {
            m.color.set(tint[id]);
            if (look.plain?.includes(id)) m.map = null;
          }
          if (id === 'skin') {
            m.roughness = 0.6;
            m.color.setRGB(0.70, 0.84, 0.95);
          }
          if (id === 'gloves') {
            m.color.setRGB(0.018, 0.018, 0.02);
            m.roughness = 0.72;
          }
          if (id === 'jeans') {
            m.roughness = 0.9;
            if (!look.pants) m.color.setRGB(2.1, 2.2, 2.45);
            // keep the waistband inside the shirt
            // and let the ribbed socks show between the turned up hem and the shoes
            inject(m, {
              key: `jeans${look.mask ?? ''}${look.plain ? 'p' : ''}`,
              uniforms: { uSock: sock },
              vPars: 'varying vec3 vRest;',
              vert: { begin_vertex: 'vRest = position; transformed -= normal * (0.034 * smoothstep(0.80, 0.88, position.y) + 0.020 * smoothstep(0.250, 0.225, position.y) - 0.006 * smoothstep(0.225, 0.250, position.y) * smoothstep(0.30, 0.27, position.y));' },
              fPars: KNIT,
              frag: { map_fragment: 'diffuseColor.rgb = mix(diffuseColor.rgb, knit(vRest, uSock), smoothstep(0.240, 0.234, vRest.y));' },
            });
          }
          if (id === 'shoes') {
            // the shoe model comes with a sock, it has the lower right corner of the texture to itself
            inject(m, {
              key: `shoes${look.mask ?? ''}`,
              uniforms: { uSock: sock },
              vPars: 'varying vec3 vRest;',
              vert: { begin_vertex: 'vRest = position;' },
              fPars: KNIT,
              frag: {
                // its foot is cut away, a bent ankle would push it out through the shoe
                map_fragment: `
                  float knitted = step(0.77, vMapUv.x) * step(0.853, vMapUv.y);
                  if (knitted > 0.5 && (vRest.z > 0.064 || vRest.y < 0.055)) discard;
                  diffuseColor.rgb = mix(diffuseColor.rgb, knit(vRest, uSock), knitted);`,
                roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.9, knitted);',
              },
            });
          }
          if (id === 'helmet') m.roughness = 0.26;
          m.envMapIntensity = 1;
          if (id === 'shirt') {
            relax(o.geometry);
            m.roughness = 0.88;
            m.side = THREE.DoubleSide;
            inject(m, {
              key: `shirt${look.mask ?? ''}${look.plain ? 'p' : ''}`,
              uniforms: { ...shared, uFlap: this.flap, uHem: this.hem, uCloth: cloth },
              fPars: 'uniform vec3 uCloth;',
              // the alpha of the tee is a mask: full on cloth, half on the print and the label
              frag: { map_fragment: 'diffuseColor.rgb *= mix(vec3(1.0), uCloth, smoothstep(0.55, 0.95, diffuseColor.a));' },
              vPars: 'uniform float uTime; uniform float uFlap; uniform float uHem;',
              vert: {
                begin_vertex: /* glsl */ `
                  {
                    // the shirt rides up over a bent back
                    transformed.y += uHem * mix(0.12, 0.20, smoothstep(-0.02, 0.08, position.z)) * smoothstep(1.18, 0.90, position.y);
                    float low = smoothstep(1.42, 0.98, position.y);
                    float back = smoothstep(0.05, -0.12, position.z);
                    float w = sin(position.y * 23.0 - uTime * 31.0 + position.x * 7.0) + 0.5 * sin(position.x * 13.0 + uTime * 23.0 + position.y * 17.0);
                    transformed += normal * uFlap * (0.006 * w * (0.2 + low) + 0.016 * low * back);
                  }`,
              },
            });
          }
          m.userData.base = m.color.clone();
          (this.mats[id] ??= []).push(m);
          cache.set(src, m);
          return m;
        });
        o.material = Array.isArray(o.material) ? next : next[0];
      });
    }
  }

  /** New colours from the wardrobe on the clothes already worn. */
  paint({ socks, shirt, helmet, wheels }) {
    this.sock.value.set(socks);
    this.cloth.value.set(shirt);
    for (const m of this.mats.helmet) m.color.copy(m.userData.base).multiply(new THREE.Color(helmet));
    for (const m of this.mats.wheel) m.color.set(wheels);
  }

  /** Relaxed, slightly curled fingers. */
  curl() {
    for (const s of ['l', 'r']) {
      const palm = this.rest[`hand_${s}`];
      const mid = this.rest[`middle_01_${s}`];
      const idx = this.rest[`index_01_${s}`];
      const pin = this.rest[`pinky_01_${s}`];
      if (!mid || !idx || !pin) continue;
      const dir = mid.p.clone().sub(palm.p).normalize();
      const across = idx.p.clone().sub(pin.p).normalize();
      // fingers fold toward the palm; pick the sign that moves the tips toward the body
      const axis = across.clone();
      const test = dir.clone().applyAxisAngle(axis, 0.5);
      const side = s === 'l' ? 1 : -1;
      if ((test.x - dir.x) * side > 0) axis.negate();
      for (const f of ['index', 'middle', 'ring', 'pinky']) {
        for (let k = 1; k <= 3; k++) {
          const b = this.bones[`${f}_0${k}_${s}`];
          const r = this.rest[`${f}_0${k}_${s}`];
          if (!b) continue;
          const local = axis.clone().applyQuaternion(r.q.clone().invert());
          b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(local, (k === 1 ? 0.35 : 0.6) + (f === 'pinky' ? 0.12 : 0)));
        }
      }
    }
  }

  /**
   * c: {weights, lean (rad, + = left), boardYaw, boardRoll, look (rad), speed, ground: fn}
   */
  update(dt, c) {
    this.t += dt;
    const S = this.state;
    // blend pose tables, then ease every channel
    let sum = 0;
    for (const n of NAMES) sum += c.weights[n] ?? 0;
    const rate = c.rate ?? 7.5;
    for (let i = 0; i < SIZE; i++) {
      let v = 0;
      for (const n of NAMES) if (c.weights[n]) v += FLAT[n][i] * c.weights[n];
      S[i] = damp(S[i], v / (sum || 1), rate, dt);
    }
    this.lean = damp(this.lean, c.lean, 9, dt);
    this.boardYaw = damp(this.boardYaw, c.boardYaw, 9, dt);
    this.boardRoll = damp(this.boardRoll, c.boardRoll, 10, dt);
    this.look = damp(this.look, c.look ?? 0, 5, dt);
    this.reach = damp(this.reach ?? 0, c.grab ?? 0, 12, dt);
    this.flap.value = clamp(c.speed / 22, 0, 1.15);
    this.hem.value = Math.max(S[31], 0.75 * (S[29] + S[30]));
    this.spin += (c.speed * dt) / 0.036;
    this.solve(c);
  }

  solve(c) {
    const S = this.state;
    const t = this.t;
    const v = clamp(c.speed / 20);
    const D = this.d;
    const P = this.p;
    const buzz = v * 0.0035;
    const wob = (k, a) => noise(t * k, a) * 1.0;

    // board
    this.board.rotation.set(0, this.boardYaw, this.boardRoll);
    this.board.position.set(0, noise(t * 21, 3) * 0.004 * v, 0);
    for (const w of this.wheels) w.rotation.x = this.spin;
    this.board.updateMatrix();
    const boardQ = this.board.quaternion;

    const leanQ = new THREE.Quaternion().setFromAxisAngle(Z, -this.lean);
    const q = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');

    // pelvis: leaned about the wheels, following part of the board's yaw in slides
    const yaw = S[3] * DEG + this.boardYaw * 0.55;
    const sideLean = this.lean;
    P.pelvis.set(S[0], S[1] - 0.05 + wob(1.3, 9) * 0.012 + noise(t * 17, 5) * buzz, S[2]).applyQuaternion(leanQ);
    euler.set((S[4] + wob(0.7, 1) * 2) * DEG, yaw, S[5] * DEG);
    D.pelvis.setFromEuler(euler).premultiply(q.setFromAxisAngle(Z, -sideLean * 0.8));
    // spine shares pitch, twist and counter lean over three joints
    let prev = 'pelvis';
    const share = [0.26, 0.34, 0.40];
    ['spine_01', 'spine_02', 'spine_03'].forEach((n, i) => {
      this.place(n, prev);
      const pitchAxis = X.clone().applyQuaternion(D[prev]);
      const twistAxis = Y.clone().applyQuaternion(D[prev]);
      D[n].copy(D[prev]);
      D[n].premultiply(q.setFromAxisAngle(pitchAxis, (S[6] + wob(0.9, 2) * 3) * DEG * share[i]));
      D[n].premultiply(q.setFromAxisAngle(twistAxis, S[7] * DEG * share[i]));
      D[n].premultiply(q.setFromAxisAngle(Z, (sideLean * 0.42 + S[8] * DEG) * share[i]));
      prev = n;
    });
    // head keeps level and looks down the road
    euler.set((9 + 4 * v) * DEG + (S[6] > 36 ? -0.05 : 0), this.look + this.boardYaw * 0.08, 0);
    const headQ = new THREE.Quaternion().setFromEuler(euler).premultiply(q.setFromAxisAngle(Z, -sideLean * 0.35));
    this.place('neck_01', 'spine_03');
    D.neck_01.copy(D.spine_03).slerp(headQ, 0.45);
    this.place('head', 'neck_01');
    D.head.copy(D.neck_01).slerp(headQ, 0.92);

    // legs
    const footL = this.foot('l', S[9], S[10], S[11], boardQ, c);
    const footR = this.foot('r', S[12], S[13], S[14], boardQ, c);
    this.leg('l', footL, S[15] * DEG + this.boardYaw * 0.6, sideLean);
    this.leg('r', footR, S[16] * DEG + this.boardYaw * 0.6, sideLean);

    // arms
    this.arm('l', 1, S.subarray(17, 20), S.subarray(23, 26), S[29], S[31], c, v);
    this.arm('r', -1, S.subarray(20, 23), S.subarray(26, 29), S[30], S[31], c, v);

    this.write();
  }

  /** Joint position from its parent's delta rotation. */
  place(n, parent) {
    this.p[n].copy(this.rest[n].p).sub(this.rest[parent].p).applyQuaternion(this.d[parent]).add(this.p[parent]);
  }

  foot(s, x, z, yaw, boardQ, c) {
    const R = this.rest;
    const onBoard = s === 'r' && c.pushing ? 0 : 1;
    const target = V(x, DECK + ANKLE, z);
    // tail and nose kick up slightly
    if (onBoard) target.applyQuaternion(boardQ).add(this.board.position);
    else target.copy(c.pushFoot);
    const n = `foot_${s}`;
    const toe = V().copy(R[`ball_${s}`].p).sub(R[n].p).setY(0);
    const restYaw = Math.atan2(toe.x, toe.z);
    this.d[n].setFromAxisAngle(Y, yaw * DEG - restYaw * 0.85);
    if (onBoard) this.d[n].premultiply(boardQ);
    else this.d[n].premultiply(new THREE.Quaternion().setFromAxisAngle(X, c.pushTilt));
    this.p[n].copy(target);
    return target;
  }

  leg(s, target, kneeYaw, lean) {
    const { rest: R, d: D, p: P } = this;
    const th = `thigh_${s}`;
    const ca = `calf_${s}`;
    const fo = `foot_${s}`;
    this.place(th, 'pelvis');
    const a = R[ca].p.distanceTo(R[th].p);
    const b = R[fo].p.distanceTo(R[ca].p);
    const hip = P[th];
    const dir = V().subVectors(target, hip);
    let L = dir.length();
    const max = (a + b) * 0.996;
    if (L > max) {
      // hips drop instead of the foot leaving the deck
      const over = L - max;
      dir.normalize();
      P.pelvis.addScaledVector(dir, over);
      hip.addScaledVector(dir, over);
      L = max;
    } else dir.normalize();
    const pole = V(Math.sin(kneeYaw), 0.15, Math.cos(kneeYaw)).applyAxisAngle(Z, -lean * 0.5);
    const cos = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1);
    const ang = Math.acos(cos);
    const axis = V().crossVectors(dir, pole).normalize();
    const up = dir.clone().applyAxisAngle(axis, ang);
    const knee = V().copy(hip).addScaledVector(up, a);
    P[ca].copy(knee);
    const low = V().subVectors(target, knee).normalize();
    const ru = V().subVectors(R[ca].p, R[th].p);
    const rl = V().subVectors(R[fo].p, R[ca].p);
    aim(D[th], ru, Z, up, pole);
    aim(D[ca], rl, Z, low, pole);
    D[`ball_${s}`].copy(D[fo]);
    this.place(`ball_${s}`, fo);
  }

  arm(s, side, off, elbow, ground, behind, c, v) {
    const { rest: R, d: D, p: P } = this;
    const cl = `clavicle_${s}`;
    const ua = `upperarm_${s}`;
    const la = `lowerarm_${s}`;
    const ha = `hand_${s}`;
    const t = this.t;
    this.place(cl, 'spine_03');
    D[cl].copy(D.spine_03);
    const lift = clamp(off[1] + 0.35, 0, 0.6) * 0.45;
    const fwd = clamp(off[2], -0.3, 0.4) * 0.5;
    D[cl].premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1).applyQuaternion(D.spine_03), side * lift));
    D[cl].premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0).applyQuaternion(D.spine_03), -side * fwd));
    this.place(ua, cl);
    const S0 = P[ua];
    const a = R[la].p.distanceTo(R[ua].p);
    const b = R[ha].p.distanceTo(R[la].p);
    const k = (1 - behind) * (1 - ground);
    const T = V(
      side * (off[0] + noise(t * 0.8, side * 3) * 0.05 * k),
      off[1] + noise(t * 1.1, side * 7 + 1) * 0.07 * k + noise(t * 9, side) * 0.006 * v,
      off[2] + noise(t * 0.9, side * 5 + 2) * 0.06 * k,
    ).applyQuaternion(D.spine_03).add(S0);
    if (behind > 0.001) {
      // hands folded over the lower back
      const B = V(side * 0.036, -0.030 + (side > 0 ? 0.022 : -0.018), -0.205).applyQuaternion(D.pelvis).add(P.pelvis);
      T.lerp(B, behind);
    }
    if (ground > 0.001) {
      const G = V(side * 0.68, 0.075, 0.04 + 0.05 * noise(t * 2, 8));
      T.lerp(G, ground);
    }
    if (side < 0 && this.reach > 0.001) {
      // the back hand holds the edge of the deck between the feet
      T.lerp(V(-0.13, DECK + 0.015, 0.02).applyQuaternion(this.board.quaternion).add(this.board.position), this.reach);
    }
    const dir = V().subVectors(T, S0);
    const L = clamp(dir.length(), 0.12, (a + b) * 0.992);
    dir.normalize();
    const pole = V(side * elbow[0], elbow[1], elbow[2]).applyQuaternion(D.spine_03).normalize();
    const cos = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1);
    const axis = V().crossVectors(dir, pole).normalize();
    const up = dir.clone().applyAxisAngle(axis, Math.acos(cos));
    P[la].copy(S0).addScaledVector(up, a);
    const hand = V().copy(S0).addScaledVector(dir, L);
    const low = V().subVectors(hand, P[la]).normalize();
    P[ha].copy(hand);
    const ru = V().subVectors(R[la].p, R[ua].p);
    const rl = V().subVectors(R[ha].p, R[la].p);
    const restPole = V(side * 0.25, -0.35, -1).normalize();
    aim(D[ua], ru, restPole, up, pole);
    aim(D[la], rl, restPole, low, pole);
    D[ha].copy(D[la]);
    if (behind > 0.4) D[ha].premultiply(new THREE.Quaternion().setFromAxisAngle(low, side * 0.7 * behind));
    if (ground > 0.3) {
      // palm down, wrist bent back
      const flat = V(0, 1, 0);
      const cur = V().subVectors(R[`middle_01_${s}`].p, R[ha].p).normalize().applyQuaternion(D[ha]);
      const want = cur.clone().addScaledVector(flat, -cur.dot(flat) * 0.85).normalize();
      D[ha].premultiply(new THREE.Quaternion().setFromUnitVectors(cur, want));
    }
  }

  /** Model space deltas -> local bone transforms. */
  write() {
    const { rest: R, d: D, p: P, bones: B } = this;
    const q = new THREE.Quaternion();
    const pq = new THREE.Quaternion();
    for (const n of CHAIN) {
      const b = B[n];
      q.copy(D[n]).multiply(R[n].q);
      const parent = PARENT[n];
      if (parent) {
        pq.copy(D[parent]).multiply(R[parent].q).invert();
        b.quaternion.copy(pq.multiply(q));
      } else {
        b.quaternion.copy(pq.copy(this.parentQ).invert().multiply(q));
        b.position.copy(P[n]).applyMatrix4(this.parentInv);
      }
    }
  }
}
