import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BRAND, clamp, rng } from './util.js';
import { BOARDS, ridable } from './places.js';

const M4 = new THREE.Matrix4();

/** Geometry with one flat colour, ready to be merged with others. */
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.applyMatrix4(M4.makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (a, b, h, n = 14) => new THREE.CylinderGeometry(a, b, h, n);

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const TERRA = '#d9632f';
const CREAM = '#fff4e0';
const INK = '#20282b';
const FONT = '900 {}px "Arial Black", Inter, Arial, Helvetica, sans-serif';
const font = (g, px) => {
  g.font = FONT.replace('{}', px);
};

/** Everything built on the land: the shop, jumps, road works, wind turbines, a lighthouse, a balloon, the beach. */
export class Landmarks {
  constructor(track, terrain, places, art) {
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    this.solids = []; // {x, z, r} round, or {x, z, w, d, yaw, top} boxes
    this.moving = [];
    this.track = track;
    this.terrain = terrain;
    this.places = places;
    this.art = art;
    this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.ramps();
    this.blocks();
    this.trails();
    this.plaza();
    this.turbines();
    this.lighthouse();
    this.balloon();
    this.beach();
    this.billboards();
    this.socks();
    this.rings();
  }

  add(parts, x, y, z, yaw = 0, mat = this.paint) {
    const m = new THREE.Mesh(parts.length > 1 ? mergeGeometries(parts) : parts[0], mat);
    m.position.set(x, y, z);
    m.rotation.y = -yaw;
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  sign(map, w, h, at, y, z = 0, both = false) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.75, side: both ? THREE.DoubleSide : THREE.FrontSide, transparent: false }));
    m.position.set(0, y, z);
    m.receiveShadow = true;
    at.add(m);
    return m;
  }

  height(x, z) {
    return ridable(this.terrain, this.track, x, z);
  }

  ramps() {
    const wood = canvas(256, 256, (g, w) => {
      const r = rng(12);
      for (let i = 0; i < 8; i++) {
        const v = 150 + r() * 50;
        g.fillStyle = `rgb(${v},${v * 0.74},${v * 0.48})`;
        g.fillRect(0, i * 32, w, 32);
        for (let k = 0; k < 26; k++) {
          g.fillStyle = `rgba(60,34,12,${r() * 0.16})`;
          g.fillRect(r() * w, i * 32 + r() * 32, 30 + r() * 120, 1 + r() * 1.5);
        }
        g.fillStyle = 'rgba(30,16,6,.8)';
        g.fillRect(0, i * 32, w, 2.5);
      }
    });
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
    const deck = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.82, side: THREE.DoubleSide });
    const side = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.9, side: THREE.DoubleSide });
    const mark = new THREE.MeshStandardMaterial({ color: 0xe8602c, roughness: 0.7, side: THREE.DoubleSide });
    const tops = [];
    const sides = [];
    const lips = [];
    const quad = (list, a, b, c, d, uv) => list.push({ p: [a, b, c, b, d, c], uv: uv && [uv[0], uv[1], uv[2], uv[1], uv[3], uv[2]] });
    for (const r of this.places.ramps) {
      const n = r.table ? 6 : 8;
      const at = (u, v, y) => [r.x + r.fx * u - r.fz * v, r.y + r.slope * u + y, r.z + r.fz * u + r.fx * v];
      const us = Array.from({ length: n + 1 }, (_, i) => (r.table ? [0, r.table * 0.5, r.table, r.L / 2, r.L - r.table, r.L - r.table * 0.5, r.L][i] : (i / n) * r.L));
      const w = r.W / 2;
      for (let i = 0; i < n; i++) {
        const [a, b] = [us[i], us[i + 1]];
        const [ya, yb] = [r.top(a) + 0.015, r.top(b) + 0.015];
        quad(tops, at(a, -w, ya), at(a, w, ya), at(b, -w, yb), at(b, w, yb), [[-w / 1.6, a / 1.6], [w / 1.6, a / 1.6], [-w / 1.6, b / 1.6], [w / 1.6, b / 1.6]]);
        for (const v of [-w, w]) quad(sides, at(a, v, -0.6), at(b, v, -0.6), at(a, v, ya), at(b, v, yb));
      }
      if (!r.table) {
        const y = r.top(r.L) + 0.015;
        quad(sides, at(r.L, -w, -0.6), at(r.L, w, -0.6), at(r.L, -w, y), at(r.L, w, y));
        const q = r.L - 0.28;
        quad(lips, at(q, -w, r.top(q) + 0.03), at(q, w, r.top(q) + 0.03), at(r.L, -w, y + 0.012), at(r.L, w, y + 0.012));
      }
    }
    for (const [list, mat] of [[tops, deck], [sides, side], [lips, mark]]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((q) => q.p.flat()), 3));
      if (list[0].uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(list.flatMap((q) => q.uv.flat()), 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  blocks() {
    const board = canvas(256, 64, (g, w, h) => {
      g.fillStyle = '#f4efe2';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#e4532a';
      for (let i = -1; i < 6; i++) {
        g.beginPath();
        g.moveTo(i * 52, h);
        g.lineTo(i * 52 + 26, h);
        g.lineTo(i * 52 + 74, 0);
        g.lineTo(i * 52 + 48, 0);
        g.fill();
      }
    });
    const plank = new THREE.InstancedMesh(box(2.5, 0.24, 0.035), new THREE.MeshStandardMaterial({ map: board, roughness: 0.6 }), this.places.blocks.length * 2);
    const legs = [];
    for (const x of [-1, 1]) for (const a of [-0.32, 0.32]) legs.push(part(box(0.05, 0.92, 0.05), 0xd8d2c4, x, 0.42, a * 0.62, a));
    const cone = [part(cyl(0.03, 0.15, 0.5, 12), 0xe4532a, 0, 0.27, 0), part(cyl(0.078, 0.103, 0.12, 12), 0xf6f1e6, 0, 0.3, 0), part(box(0.36, 0.035, 0.36), 0x2a2a28, 0, 0.018, 0)];
    const rest = [...legs];
    for (const x of [-1.75, 1.75]) rest.push(...cone.map((g) => g.clone().translate(x, 0, -0.5)));
    const kit = mergeGeometries(rest);
    const frames = new THREE.InstancedMesh(kit, this.paint, this.places.blocks.length);
    this.places.blocks.forEach((b, i) => {
      M4.makeRotationY(-b.yaw).setPosition(b.x, b.y, b.z);
      frames.setMatrixAt(i, M4);
      [0.68, 0.34].forEach((y, k) => plank.setMatrixAt(i * 2 + k, new THREE.Matrix4().makeTranslation(0, y, 0.19 - y * 0.1).premultiply(M4)));
    });
    for (const m of [plank, frames]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  /** Strips of beaten earth draped over the ground. */
  trails() {
    const tex = this.art.dirt;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, vertexColors: true });
    const cols = [-1.55, -1.05, -0.55, 0, 0.55, 1.05, 1.55];
    const fade = [0, 0.85, 1, 0.9, 1, 0.85, 0];
    for (const t of this.places.trails.list) {
      const per = 40;
      for (let from = 0; from < t.nodes.length - 1; from += per) {
        const to = Math.min(t.nodes.length - 1, from + per);
        const pos = [];
        const uv = [];
        const col = [];
        const idx = [];
        for (let i = from; i <= to; i++) {
          const n = t.nodes[i];
          cols.forEach((c, k) => {
            const v = c * t.half;
            const x = n.x - n.fz * v;
            const z = n.z + n.fx * v;
            pos.push(x, this.height(x, z) + 0.05, z);
            uv.push(x * 0.3, z * 0.3);
            const shade = k === 2 || k === 4 ? 1.28 : 1.1;
            col.push(shade, shade * 0.93, shade * 0.84, fade[k]);
          });
        }
        const w = cols.length;
        for (let r = 0; r < to - from; r++) for (let c = 0; c < w - 1; c++) idx.push(r * w + c, r * w + c + 1, r * w + c + w, r * w + c + 1, r * w + c + w + 1, r * w + c + w);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
        g.setIndex(idx);
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true;
        this.group.add(m);
      }
    }
  }

  /** The concrete square with the shop. */
  plaza() {
    const p = this.terrain.pads.find((q) => q.id === 'plaza');
    const slab = canvas(512, 512, (g, w) => {
      const r = rng(5);
      g.fillStyle = '#a39a8c';
      g.fillRect(0, 0, w, w);
      for (let i = 0; i < 5200; i++) {
        const v = 110 + r() * 90;
        g.fillStyle = `rgba(${v},${v * 0.95},${v * 0.86},.22)`;
        g.fillRect(r() * w, r() * w, 1 + r() * 4, 1 + r() * 4);
      }
      g.strokeStyle = 'rgba(50,42,34,.75)';
      g.lineWidth = 2.5;
      for (let i = 0; i <= 4; i++) {
        g.strokeRect(i * 128, 0, 0.1, w);
        g.strokeRect(0, i * 128, w, 0.1);
      }
    });
    slab.wrapS = slab.wrapT = THREE.RepeatWrapping;
    const floor = new THREE.CircleGeometry(p.r - 2, 56).rotateX(-Math.PI / 2);
    const uv = floor.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, floor.attributes.position.getX(i) / 12, floor.attributes.position.getZ(i) / 12);
    const ground = new THREE.Mesh(floor, new THREE.MeshStandardMaterial({ map: slab, roughness: 0.85 }));
    ground.position.set(p.x, p.y + 0.03, p.z);
    ground.receiveShadow = true;
    this.group.add(ground);
    // big mark painted on the square
    const logo = canvas(512, 512, (g) => {
      g.clearRect(0, 0, 512, 512);
      g.globalAlpha = 0.82;
      g.drawImage(this.art.socks, 46, 0, 420, 420);
      g.fillStyle = TERRA;
      g.textAlign = 'center';
      font(g, 88);
      g.fillText(BRAND, 256, 498);
    });
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    mark.position.set(p.x - 14, p.y + 0.05, p.z + 25);
    mark.receiveShadow = true;
    this.group.add(mark);

    // the shop faces south, toward the road
    const shop = new THREE.Group();
    const sx = p.x + 6;
    const sz = p.z - 26;
    shop.position.set(sx, p.y, sz);
    this.group.add(shop);
    const W = 19;
    const D = 9;
    const parts = [
      part(box(W, 4.6, D), 0xe9dfcb, 0, 2.3, 0), part(box(W + 0.7, 0.5, D + 0.7), 0x2b2f30, 0, 4.85, 0), part(box(W + 0.2, 0.35, D + 0.2), 0x6b5a48, 0, 0.17, 0),
      part(box(0.35, 4.6, 0.3), 0x6b4a30, -W / 2 + 0.1, 2.3, D / 2 + 0.05), part(box(0.35, 4.6, 0.3), 0x6b4a30, W / 2 - 0.1, 2.3, D / 2 + 0.05),
      part(box(3.4, 0.09, 1.2), 0x7a573a, 6.9, 0.5, D / 2 + 1.7), part(box(0.12, 0.5, 1), 0x2b2f30, 5.5, 0.25, D / 2 + 1.7), part(box(0.12, 0.5, 1), 0x2b2f30, 8.3, 0.25, D / 2 + 1.7),
    ];
    for (let i = 0; i < 19; i++) parts.push(part(box(1, 0.06, 2), i % 2 ? 0xfff4e0 : 0xd9632f, -9 + i, 3.25, D / 2 + 0.95, 0.32));
    const body = new THREE.Mesh(mergeGeometries(parts), this.paint);
    body.castShadow = body.receiveShadow = true;
    shop.add(body);
    this.solids.push({ x: sx, z: sz, w: W / 2, d: D / 2, yaw: 0, top: p.y + 5 });
    const glass = canvas(1024, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#5b3a20');
      gr.addColorStop(1, '#c98a48');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      const colors = ['#d9632f', '#fff4e0', '#2b2f33', '#e2b458', '#8fa7a0', '#d9632f', '#fff4e0', '#2b2f33'];
      for (let i = 0; i < 8; i++) {
        if (i === 3 || i === 4) continue;
        g.fillStyle = 'rgba(20,10,4,.45)';
        g.fillRect(20 + i * 128, 206, 100, 7);
        const x = 34 + i * 128;
        sock(g, x, 96, 0.2, colors[i]);
        sock(g, x + 26, 90, 0.2, colors[(i + 3) % 8]);
      }
      g.fillStyle = INK;
      g.fillRect(400, 20, 224, 236);
      g.fillStyle = '#e9b272';
      g.fillRect(412, 32, 96, 224);
      g.fillRect(516, 32, 96, 224);
      g.strokeStyle = INK;
      g.lineWidth = 9;
      for (let i = 0; i <= 8; i++) if (i !== 4) g.strokeRect(i * 128, 0, 0.1, h);
      g.strokeRect(0, 0, w, h);
    });
    const front = this.sign(glass, W - 1.4, 2.7, shop, 1.62, D / 2 + 0.03);
    front.material.roughness = 0.25;
    front.material.emissive = new THREE.Color(0xffb36a);
    front.material.emissiveMap = glass;
    front.material.emissiveIntensity = 0.55;
    const name = canvas(1024, 200, (g, w, h) => {
      g.fillStyle = TERRA;
      g.fillRect(0, 0, w, h);
      g.fillStyle = CREAM;
      g.textAlign = 'center';
      font(g, 150);
      g.fillText(BRAND, w / 2 + 96, 154);
      g.drawImage(this.art.socks, 26, 4, 192, 192);
    });
    const board = this.sign(name, 12, 2.34, shop, 6.15, D / 2 - 0.4, true);
    board.castShadow = true;
    // flags along the square
    const poles = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.62 + i * 0.152);
      const x = p.x + Math.cos(a) * (p.r - 4);
      const z = p.z + Math.sin(a) * (p.r - 4);
      if (Math.abs(z - p.z) > 27) continue;
      poles.push(part(cyl(0.05, 0.07, 6.4, 8), 0xd8d2c4, x - p.x, 3.2, z - p.z), part(box(0.05, 3.4, 1.05), i % 2 ? 0xd9632f : 0xfff4e0, x - p.x, 4.5, z - p.z + 0.55));
      this.solids.push({ x, z, r: 0.2 });
    }
    if (poles.length) this.add(poles, p.x, p.y, p.z);
  }

  turbines() {
    const at = [[-25, -345], [125, -395], [285, -365], [440, -325], [590, -245]];
    const tower = [part(cyl(0.9, 1.9, 62, 18), 0xf2efe8, 0, 31, 0), part(box(2.6, 2.6, 7), 0xf2efe8, 0, 62.6, -0.6)];
    const blade = () => {
      const s = new THREE.BufferGeometry();
      const L = 30;
      const v = [-0.7, 1, 0, 0.75, 1, 0.18, -1.15, 6, 0, 1.0, 6, 0.3, -0.45, L * 0.7, 0, 0.5, L * 0.7, 0.12, -0.08, L, 0, 0.12, L, 0];
      s.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      s.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6]);
      const g = s.toNonIndexed();
      g.computeVertexNormals();
      return g;
    };
    const white = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    for (const [i, [x, z]] of at.entries()) {
      const y = this.terrain.ground(x, z) - 1;
      const yaw = Math.PI * 1.5 + (i - 2) * 0.05;
      this.add(tower.map((g) => g.clone()), x, y, z, yaw);
      const rotor = new THREE.Mesh(mergeGeometries([0, 1, 2].map((k) => part(blade(), 0xf6f3ec, 0, 0, 0, 0, 0, (k * Math.PI * 2) / 3)).concat(part(new THREE.SphereGeometry(1.35, 14, 10), 0xe9e4da))), white);
      rotor.position.set(x + Math.sin(yaw) * 4.6, y + 62.6, z - Math.cos(yaw) * 4.6);
      rotor.rotation.order = 'YXZ';
      rotor.rotation.y = -yaw;
      rotor.castShadow = true;
      this.group.add(rotor);
      this.moving.push((t) => {
        rotor.rotation.z = -t * 0.75 - i * 1.3;
      });
      this.solids.push({ x, z, r: 2.2 });
    }
  }

  lighthouse() {
    const p = this.terrain.pads.find((q) => q.id === 'light');
    const parts = [part(cyl(4.4, 4.9, 1.1, 28), 0xb9ad9a, 0, 0.5, 0), part(cyl(2.5, 2.7, 0.5, 24), 0x2b2f30, 0, 22.1, 0), part(cyl(1.35, 1.35, 2.2, 18), 0xffe3a8, 0, 23.4, 0), part(new THREE.ConeGeometry(2.0, 1.7, 24), 0xc7462a, 0, 25.3, 0), part(cyl(0.06, 0.06, 1.4, 6), 0x2b2f30, 0, 26.7, 0), part(box(1.3, 2.3, 0.3), 0x5a3a24, 0, 2.1, 3.15)];
    for (let i = 0; i < 6; i++) {
      const a = 3.2 - i * 0.21;
      parts.push(part(cyl(a - 0.21, a, 3.5, 28), i % 2 ? 0xc7462a : 0xf4efe4, 0, 1 + 1.75 + i * 3.5, 0));
    }
    for (let i = 0; i < 12; i++) parts.push(part(cyl(0.035, 0.035, 1, 5), 0x2b2f30, Math.cos(i * 0.5236) * 2.45, 22.8, Math.sin(i * 0.5236) * 2.45));
    parts.push(part(box(6.4, 2.8, 4.6), 0xf4efe4, 8.2, 1.4, -1.5), part(box(6.9, 0.3, 5.1), 0x8a3a26, 8.2, 2.95, -1.5), part(box(1, 1.9, 0.1), 0x5a3a24, 7, 0.95, 0.85), part(box(1.2, 1, 0.1), 0x9fc0c8, 9.6, 1.6, 0.85));
    this.add(parts, p.x, p.y, p.z);
    this.solids.push({ x: p.x, z: p.z, r: 4.6 }, { x: p.x + 8.2, z: p.z - 1.5, w: 3.3, d: 2.4, yaw: 0, top: p.y + 3 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.8) }));
    lamp.position.set(p.x, p.y + 23.5, p.z);
    this.group.add(lamp);
  }

  balloon() {
    const cloth = canvas(1024, 512, (g, w, h) => {
      const stripes = ['#fbb62c', '#f67a22', '#ef5a27', '#fff4e0', '#d9432a', '#f99a22', '#fbb62c', '#fff4e0'];
      for (let i = 0; i < 16; i++) {
        g.fillStyle = stripes[i % 8];
        g.fillRect((i * w) / 16, 0, w / 16 + 1, h);
      }
      g.fillStyle = INK;
      g.fillRect(0, 168, w, 132);
      g.fillStyle = CREAM;
      font(g, 104);
      g.textAlign = 'center';
      for (const x of [w * 0.25, w * 0.75]) g.fillText(BRAND, x, 272);
    });
    const pts = [];
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI;
      const s = Math.sin(a);
      pts.push(new THREE.Vector2(Math.max(0.01, 8.6 * s * (a > 1.75 ? 1 - 0.38 * Math.pow((a - 1.75) / 1.39, 1.3) : 1) + (i === 22 ? 1.1 : 0)), 9.6 * Math.cos(a) * (a > 1.57 ? 1.18 : 1)));
    }
    const env = new THREE.LatheGeometry(pts.reverse(), 40);
    const basket = [part(box(1.9, 1.35, 1.9), 0x7a4f2a, 0, -15.2, 0), part(box(2.05, 0.16, 2.05), 0x4a2f1a, 0, -14.5, 0)];
    for (const x of [-0.9, 0.9]) for (const z of [-0.9, 0.9]) basket.push(part(cyl(0.03, 0.03, 3.6, 5), 0x2b2f30, x, -12.8, z));
    const mat = new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.7, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: cloth, emissiveIntensity: 0.12 });
    [[-560, 225, 250, 0.3, 1.5], [330, 640, 238, 2.4, 1.3], [-1420, 420, 215, 4.1, 1.6]].forEach(([x, z, y, a, k]) => {
      const g = new THREE.Group();
      const e = new THREE.Mesh(env, mat);
      const b = new THREE.Mesh(mergeGeometries(basket.map((q) => q.clone())), this.paint);
      g.add(e, b);
      g.scale.setScalar(k);
      this.group.add(g);
      this.moving.push((t) => {
        g.position.set(x + Math.sin(t * 0.021 + a) * 45, y + Math.sin(t * 0.05 + a * 3) * 9, z + Math.cos(t * 0.017 + a) * 35);
        g.rotation.y = t * 0.03 + a;
      });
    });
  }

  beach() {
    const p = this.terrain.pads.find((q) => q.id === 'beach');
    const r = rng(8);
    const parts = [];
    const cols = [0xd9632f, 0xfff4e0, 0x2f7f86, 0xe2b458];
    let n = 0;
    for (let i = 0; i < 90 && n < 9; i++) {
      const x = p.x + (r() - 0.5) * 84;
      const z = p.z - 14 + (r() - 0.5) * 46;
      const y = this.height(x, z);
      const o = this.terrain.info;
      if (!(o.sand > 0.9) || o.trail > 0 || y < 1.1 || this.solids.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
      n++;
      this.solids.push({ x, z, r: 0.25 });
      const c = cols[n % 4];
      const [dx, dz] = [x - p.x, z - p.z];
      parts.push(part(cyl(0.035, 0.035, 2.4, 6), 0xe9e2d4, dx, y - p.y + 1.1, dz));
      for (let k = 0; k < 8; k++) parts.push(part(new THREE.ConeGeometry(1.55, 0.6, 1, 1, true, (k * Math.PI) / 4, Math.PI / 4), k % 2 ? 0xfff4e0 : c, dx, y - p.y + 2.35, dz));
      parts.push(part(box(0.85, 0.03, 1.8), cols[(n + 2) % 4], dx + 0.9, y - p.y + 0.05, dz + 0.4, 0, r()));
      if (n % 3 === 0) parts.push(part(new THREE.SphereGeometry(1, 12, 8).scale(0.28, 1.15, 0.05), cols[(n + 1) % 4], dx - 1.2, y - p.y + 1, dz, 0.16, r() * 3, 0));
    }
    this.add(parts, p.x, p.y, p.z);
    this.paint.side = THREE.DoubleSide;
  }

  billboards() {
    const face = canvas(1024, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#fdc04a');
      gr.addColorStop(1, '#ef5a27');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.drawImage(this.art.socks, 28, 22, 468, 468);
      g.fillStyle = INK;
      font(g, 104);
      g.fillText(BRAND, 520, 270);
      g.fillStyle = CREAM;
      font(g, 64);
      g.fillText('SOCKS', 524, 350);
    });
    for (const { s, d, turn, back: flip } of BOARDS) {
      const a = this.track.point(s, d, {});
      const y = Math.max(this.height(a.px, a.pz), a.y - 3.5);
      const g = new THREE.Group();
      g.position.set(a.px, y, a.pz);
      g.rotation.y = -a.h - turn - (flip ? Math.PI : 0);
      const back = new THREE.Mesh(mergeGeometries([part(box(9.3, 4.8, 0.16), 0x3a3029, 0, 5.4, -0.1), part(box(0.24, 6.6, 0.24), 0x4d3a2a, -3.1, 2.2, -0.3), part(box(0.24, 6.6, 0.24), 0x4d3a2a, 3.1, 2.2, -0.3)]), this.paint);
      back.castShadow = back.receiveShadow = true;
      g.add(back);
      this.sign(face, 9, 4.5, g, 5.4, 0.01);
      this.group.add(g);
      for (const x of [-3.1, 3.1]) this.solids.push({ x: a.px + Math.cos(g.rotation.y) * x, z: a.pz - Math.sin(g.rotation.y) * x, r: 0.25 });
    }
  }

  /** Pairs to collect, spinning in a beam of light. */
  socks() {
    const s = new THREE.Shape();
    const f = (x, y) => [(x - 230) / 540, (270 - y) / 540];
    s.moveTo(...f(44, 4));
    s.bezierCurveTo(...f(90, -4), ...f(160, -4), ...f(206, 4));
    s.lineTo(...f(212, 232));
    s.bezierCurveTo(...f(214, 292), ...f(250, 322), ...f(306, 344));
    s.lineTo(...f(386, 376));
    s.bezierCurveTo(...f(452, 402), ...f(470, 470), ...f(428, 506));
    s.bezierCurveTo(...f(404, 528), ...f(356, 530), ...f(316, 528));
    s.lineTo(...f(132, 528));
    s.bezierCurveTo(...f(62, 528), ...f(26, 486), ...f(34, 412));
    s.lineTo(...f(48, 262));
    const one = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.045, bevelSegments: 3, curveSegments: 8 });
    const pos = one.attributes.position;
    const uv = one.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, clamp((pos.getX(i) * 540 + 230) / 480, 0.02, 0.98), clamp(1 - (270 - pos.getY(i) * 540) / 540, 0.02, 0.98));
    const two = one.clone().rotateZ(-0.2).translate(0.2, 0.08, -0.26);
    const pair = mergeGeometries([one, two]).scale(1.05, 1.05, 1.05);
    const skin = canvas(480, 540, (g) => sock(g, 0, 0, 1, TERRA, true));
    const mat = new THREE.MeshStandardMaterial({ map: skin, roughness: 0.8, emissive: 0xffffff, emissiveMap: skin, emissiveIntensity: 0.45 });
    const n = this.places.socks.length;
    this.sockMesh = new THREE.InstancedMesh(pair, mat, n);
    this.sockMesh.castShadow = true;
    this.sockMesh.frustumCulled = false;
    const beam = new THREE.CylinderGeometry(0.34, 0.5, 26, 14, 1, true).translate(0, 12, 0);
    const glow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying float vY; varying float vF; void main() { vY = uv.y; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * normal); vF = abs(n.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying float vY; varying float vF; void main() { float a = pow(1.0 - vY, 2.2) * vF * vF * 0.55; gl_FragColor = vec4(vec3(2.2, 1.05, 0.32) * a, 0.0); }',
    });
    this.beams = new THREE.InstancedMesh(beam, glow, n);
    this.beams.frustumCulled = false;
    this.group.add(this.sockMesh, this.beams);
  }

  rings() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
    this.ringMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uTint: { value: new THREE.Color(0.4, 1.5, 1.7) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uTime; uniform vec3 uTint; varying vec2 vUv; void main() { float a = pow(1.0 - vUv.y, 1.8) * (0.55 + 0.45 * step(0.5, fract(vUv.x * 16.0 + uTime * 0.6))); gl_FragColor = vec4(uTint * a * 1.1, 0.0); }',
    });
    this.gateMat = this.ringMat.clone();
    this.gateMat.uniforms.uTint.value = new THREE.Color(2.4, 1.1, 0.25);
    this.questRings = this.places.quests.map((q) => {
      const m = new THREE.Mesh(g, this.ringMat);
      m.position.set(q.marks[0].x, q.marks[0].y - 0.5, q.marks[0].z);
      m.scale.set(3, 3.4, 3);
      this.group.add(m);
      return m;
    });
    this.gate = new THREE.Mesh(g, this.gateMat);
    this.gate.visible = false;
    this.group.add(this.gate);
    this.gate2 = this.gate.clone();
    this.gate2.material = this.ringMat;
    this.group.add(this.gate2);
  }

  /** `ride` is the free ride with its collected socks and running challenge, or null during a race. */
  update(t, cam, ride) {
    for (const f of this.moving) f(t);
    this.ringMat.uniforms.uTime.value = this.gateMat.uniforms.uTime.value = t;
    const E = new THREE.Euler();
    const Q = new THREE.Quaternion();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();
    this.sockMesh.visible = this.beams.visible = !!ride;
    this.gate.visible = this.gate2.visible = false;
    this.questRings.forEach((m, i) => {
      m.visible = !!ride && !ride.quest && ride.leave !== this.places.quests[i].marks[0];
    });
    if (ride) {
      const { got, quest } = ride;
      if (quest && !quest.q.time) {
        [this.gate, this.gate2].forEach((m, k) => {
          const n = quest.q.marks[quest.i + k];
          if (!n) return;
          m.visible = true;
          m.position.set(n.x, n.y - 0.6, n.z);
          m.scale.set(quest.q.road ? 7 : 6, k ? 5 : 11, quest.q.road ? 7 : 6);
        });
      }
      this.places.socks.forEach((k, i) => {
        const d = Math.hypot(k.x - cam.x, k.z - cam.z);
        const on = !got.has(k.id) && d < 420;
        P.set(k.x, k.y + Math.sin(t * 2 + i) * 0.1, k.z);
        this.sockMesh.setMatrixAt(i, M4.compose(P, Q.setFromEuler(E.set(0, t * 1.7 + i, 0.12)), S.setScalar(on && d < 160 ? 1 : 0)));
        this.beams.setMatrixAt(i, M4.compose(P, Q.identity(), S.set(on ? 1 : 0, on ? 1 : 0, on ? 1 : 0)));
      });
      this.sockMesh.instanceMatrix.needsUpdate = this.beams.instanceMatrix.needsUpdate = true;
    }
  }
}

/** The house sock on a canvas: 460 by 540 units, toe to the right. */
function sock(g, x, y, k, color, fill = false) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  if (fill) {
    g.fillStyle = color;
    g.fillRect(-10, -10, 500, 560);
  }
  const p = new Path2D('M44 4 C90 -4 160 -4 206 4 L212 232 C214 292 250 322 306 344 L386 376 C452 402 470 470 428 506 C404 528 356 530 316 528 L132 528 C62 528 26 486 34 412 L48 262 Z');
  g.fillStyle = color;
  g.fill(p);
  if (!fill) g.clip(p);
  g.strokeStyle = 'rgba(32,28,24,.55)';
  g.lineWidth = 5;
  for (let i = 1; i < 12; i++) {
    g.beginPath();
    g.moveTo(44 + i * 13.6, 0);
    g.lineTo(47 + i * 13.6 + (i - 6) * 0.6, 236);
    g.stroke();
  }
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(20, 238);
  g.quadraticCurveTo(120, 256, 226, 236);
  g.moveTo(34, 372);
  g.quadraticCurveTo(134, 380, 146, 474);
  g.stroke();
  g.fillStyle = color === TERRA ? '#ffd9a0' : TERRA;
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 18; i++) {
      g.beginPath();
      g.arc(52 + i * 25 + (r % 2) * 12.5, 446 + r * 24, 9, 0, 6.3);
      g.fill();
    }
  }
  g.restore();
}
