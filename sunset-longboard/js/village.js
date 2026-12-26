import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BRAND, clamp, rng } from './util.js';
import { CREAM, INK, TERRA, box, canvas, cyl, font, part, wood } from './kit.js';
import { SQUARE } from './town.js';

const MOD = 3.2; // width of one window bay, and height of a storey
const WALLS = [0xf6ead6, 0xf0cfa4, 0xe9b48c, 0xf7f1e6, 0xe3c9a0, 0xd9a183];
const TILES = [0xffffff, 0xf2ded0, 0xffe9d8, 0xe8d2c4];
const PLAIN = [0.25, 0.985]; // a patch of bare plaster on the facade picture

/** Four window bays wide, two storeys high: shutters upstairs, doors and arches below. */
function facade() {
  const W = 2048;
  const H = 1024;
  const B = W / 4;
  const S = H / 2;
  const glow = document.createElement('canvas');
  glow.width = W / 2;
  glow.height = H / 2;
  const e = glow.getContext('2d');
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  e.scale(0.5, 0.5);
  const map = canvas(W, H, (g) => {
    const r = rng(41);
    g.fillStyle = '#efe9de';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {
      const v = r() < 0.5 ? '120,96,70' : '255,250,240';
      g.fillStyle = `rgba(${v},${0.015 + r() * 0.035})`;
      const q = 12 + r() * 90;
      g.beginPath();
      g.ellipse(r() * W, r() * H, q, q * (0.3 + r()), r() * 3, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const v = 120 + r() * 120;
      g.fillStyle = `rgba(${v},${v * 0.94},${v * 0.85},.16)`;
      g.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 2);
    }
    // rain marks from the top, damp and dust from the ground
    for (let i = 0; i < 90; i++) {
      const x = r() * W;
      const l = 40 + r() * 190;
      const k = g.createLinearGradient(0, 0, 0, l);
      k.addColorStop(0, `rgba(86,66,48,${0.05 + r() * 0.1})`);
      k.addColorStop(1, 'rgba(86,66,48,0)');
      g.fillStyle = k;
      g.fillRect(x, 0, 3 + r() * 16, l);
    }
    const foot = g.createLinearGradient(0, H - 150, 0, H);
    foot.addColorStop(0, 'rgba(96,72,50,0)');
    foot.addColorStop(1, 'rgba(96,72,50,.42)');
    g.fillStyle = foot;
    g.fillRect(0, H - 150, W, 150);
    // a course of stone under each storey
    for (const y of [S - 12, H - 40]) {
      g.fillStyle = 'rgba(150,128,102,.55)';
      g.fillRect(0, y, W, y > S ? 40 : 14);
    }
    const shade = (x, y, w, h) => {
      g.fillStyle = 'rgba(50,30,16,.30)';
      g.fillRect(x + 7, y + 9, w, h);
    };
    const pane = (x, y, w, h, lit) => {
      const k = g.createLinearGradient(x, y, x + w * 0.4, y + h);
      k.addColorStop(0, lit ? '#ffcf86' : '#6d7f8d');
      k.addColorStop(0.55, lit ? '#f0a04c' : '#3c464e');
      k.addColorStop(1, lit ? '#b96a2a' : '#c98c5c');
      g.fillStyle = k;
      g.fillRect(x, y, w, h);
      if (lit) {
        e.fillStyle = '#c9762c';
        e.fillRect(x, y, w, h);
      }
      g.fillStyle = '#f3ecdf';
      g.fillRect(x + w / 2 - 4, y, 8, h);
      g.fillRect(x, y + h * 0.36, w, 7);
      if (lit) {
        e.fillStyle = '#000';
        e.fillRect(x + w / 2 - 4, y, 8, h);
        e.fillRect(x, y + h * 0.36, w, 7);
      }
    };
    const shutter = (x, y, w, h, c) => {
      shade(x, y, w, h);
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
      for (let k = 0; k < h - 12; k += 11) {
        g.fillStyle = 'rgba(0,0,0,.28)';
        g.fillRect(x + 7, y + 8 + k, w - 14, 3.5);
        g.fillStyle = 'rgba(255,255,255,.16)';
        g.fillRect(x + 7, y + 12 + k, w - 14, 2);
      }
    };
    const paint = ['#4f7480', '#5c7258', '#8a4f35', '#4f7480'];
    const w = 150;
    const h = 236;
    for (let b = 0; b < 4; b++) {
      const cx = b * B + B / 2;
      // upstairs
      const y = 150;
      shade(cx - w / 2 - 12, y - 12, w + 24, h + 24);
      g.fillStyle = '#d9ccb6';
      g.fillRect(cx - w / 2 - 14, y - 14, w + 28, h + 28);
      pane(cx - w / 2, y, w, h, b === 1);
      shutter(cx - w / 2 - 88, y - 6, 78, h + 12, paint[b]);
      shutter(cx + w / 2 + 10, y - 6, 78, h + 12, paint[b]);
      g.fillStyle = '#c9bba4';
      g.fillRect(cx - w / 2 - 26, y + h + 12, w + 52, 16);
      if (b === 2) {
        // a small balcony
        g.fillStyle = 'rgba(40,24,12,.35)';
        g.fillRect(cx - 170, y + h + 30, 350, 40);
        g.fillStyle = '#cdbfa8';
        g.fillRect(cx - 170, y + h + 14, 340, 20);
        g.strokeStyle = '#26221f';
        g.lineWidth = 5;
        g.strokeRect(cx - 164, y + h - 82, 328, 96);
        for (let k = 0; k < 22; k++) {
          g.fillStyle = '#26221f';
          g.fillRect(cx - 162 + k * 15, y + h - 82, 4, 96);
        }
      } else {
        // flowers on the sill
        for (let k = 0; k < 60; k++) {
          g.fillStyle = ['#b5344a', '#d9567a', '#5d7a3c', '#476130', '#e88aa0'][Math.floor(r() * 5)];
          g.beginPath();
          g.arc(cx - w / 2 - 10 + r() * (w + 20), y + h + 4 + r() * 26 - 6, 5 + r() * 8, 0, 7);
          g.fill();
        }
      }
      // downstairs
      const y2 = S + 120;
      const h2 = S - 160;
      if (b % 2 === 0) {
        shade(cx - 92, y2 - 60, 184, h2 + 60);
        g.fillStyle = '#d2c4ac';
        g.beginPath();
        g.moveTo(cx - 100, H - 40);
        g.lineTo(cx - 100, y2 + 30);
        g.arc(cx, y2 + 30, 100, Math.PI, 0);
        g.lineTo(cx + 100, H - 40);
        g.fill();
        g.fillStyle = b ? '#5c7258' : '#7a4a2c';
        g.beginPath();
        g.moveTo(cx - 78, H - 40);
        g.lineTo(cx - 78, y2 + 30);
        g.arc(cx, y2 + 30, 78, Math.PI, 0);
        g.lineTo(cx + 78, H - 40);
        g.fill();
        for (let k = -3; k <= 3; k++) {
          g.fillStyle = 'rgba(0,0,0,.3)';
          g.fillRect(cx + k * 22, y2 - 40, 3, h2 + 40);
        }
        g.fillStyle = '#e0b04a';
        g.beginPath();
        g.arc(cx + 54, H - 190, 8, 0, 7);
        g.fill();
        // lantern by the door
        g.fillStyle = '#26221f';
        g.fillRect(cx + 124, y2 + 6, 26, 44);
        g.fillStyle = '#ffd890';
        g.fillRect(cx + 129, y2 + 13, 16, 30);
        e.fillStyle = '#ffc060';
        e.fillRect(cx + 126, y2 + 10, 22, 36);
      } else {
        shade(cx - w / 2 - 12, y2 - 2, w + 24, 210);
        g.fillStyle = '#d9ccb6';
        g.fillRect(cx - w / 2 - 14, y2 - 4, w + 28, 218);
        pane(cx - w / 2, y2 + 10, w, 190, b === 3);
        g.fillStyle = '#c9bba4';
        g.fillRect(cx - w / 2 - 26, y2 + 210, w + 52, 16);
      }
    }
    // the bare patch sloping tops are painted with
    g.fillStyle = '#ebe3d5';
    g.fillRect(B - 40, 0, 80, 34);
  });
  const lights = new THREE.CanvasTexture(glow);
  lights.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, lights]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, lights };
}

/** Round clay tiles, two metres square. */
function tiles() {
  const t = canvas(512, 512, (g, w) => {
    const r = rng(23);
    g.fillStyle = '#7a4a32';
    g.fillRect(0, 0, w, w);
    const cw = w / 8;
    const rh = w / 5;
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i < 8; i++) {
        const k = 0.72 + r() * 0.4;
        const hue = r();
        const [cr, cg, cb] = [214 * k + hue * 18, (132 + hue * 26) * k, (94 + hue * 20) * k];
        const x = i * cw;
        const y = j * rh;
        const s = g.createLinearGradient(x, 0, x + cw, 0);
        const c = (m) => `rgb(${cr * m},${cg * m},${cb * m})`;
        s.addColorStop(0, c(0.58));
        s.addColorStop(0.24, c(1.02));
        s.addColorStop(0.42, c(1.2));
        s.addColorStop(0.7, c(0.86));
        s.addColorStop(1, c(0.52));
        g.fillStyle = s;
        g.fillRect(x, y, cw, rh);
        const d = g.createLinearGradient(0, y, 0, y + rh);
        d.addColorStop(0, 'rgba(24,10,4,.62)');
        d.addColorStop(0.13, 'rgba(24,10,4,0)');
        d.addColorStop(0.9, 'rgba(255,220,180,.08)');
        d.addColorStop(1, 'rgba(255,220,180,.22)');
        g.fillStyle = d;
        g.fillRect(x, y, cw, rh);
        if (r() < 0.3) {
          g.fillStyle = `rgba(214,206,170,${0.06 + r() * 0.12})`;
          g.beginPath();
          g.ellipse(x + r() * cw, y + r() * rh, 6 + r() * 20, 5 + r() * 16, 0, 0, 7);
          g.fill();
        }
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Collects quads and triangles with a picture position and a colour. */
class Faces {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.col = [];
  }

  tri(a, b, c, ua, ub, uc, k) {
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(k.r, k.g, k.b);
    }
    this.uv.push(...ua, ...ub, ...uc);
  }

  quad(a, b, c, d, ua, ub, uc, ud, k) {
    this.tri(a, b, c, ua, ub, uc, k);
    this.tri(a, c, d, ua, uc, ud, k);
  }

  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** The village on the hill, the pier under the cliffs, and the strips that throw riders forward. */
export class Village {
  constructor(places, art, paint) {
    this.group = new THREE.Group();
    this.group.name = 'village';
    this.places = places;
    this.town = places.town;
    this.art = art;
    this.paint = paint;
    this.solids = [];
    this.moving = [];
    this.houses();
    this.decks();
    this.square();
    this.lamps();
    this.sea();
    this.strips();
  }

  houses() {
    const walls = new Faces();
    const roofs = new Faces();
    const trim = [];
    const r = rng(9);
    for (const d of [...this.town.roofs, ...this.town.houses]) {
      const c = new THREE.Color(WALLS[(d.tint * 5 + (d.type === 'roof' ? 1 : 0)) % WALLS.length]).multiplyScalar(0.94);
      const w = d.W / 2;
      const e = d.type === 'roof' ? 0.35 : d.flat ? 0 : 0.45; // eaves
      const at = (u, v, y) => {
        const p = d.at(u, v);
        p.y = y;
        return p;
      };
      const eave = (u) => d.y + d.slope * u;
      const low = Math.min(eave(0), eave(d.L)) - 0.12;
      const sides = [[[0, w], [0, -w]], [[d.L, -w], [d.L, w]], [[0, -w], [d.L, -w]], [[d.L, w], [0, w]]];
      for (const [[u0, v0], [u1, v1]] of sides) {
        const l = Math.hypot(u1 - u0, v1 - v0);
        const n = Math.max(1, Math.round(l / MOD));
        const k = Math.floor(r() * 4);
        const [a, b] = [k / 4, (k + n) / 4];
        const down = 1 - (low - d.base) / (MOD * 2);
        walls.quad(at(u0, v0, d.base), at(u1, v1, d.base), at(u1, v1, low), at(u0, v0, low), [a, down], [b, down], [b, 1], [a, 1], c);
        // whatever rises above the last full storey is bare plaster
        const [ya, yb] = [eave(u0), eave(u1)];
        walls.quad(at(u0, v0, low), at(u1, v1, low), at(u1, v1, yb), at(u0, v0, ya), PLAIN, PLAIN, PLAIN, PLAIN, c);
        if (d.rise && u0 === u1) walls.tri(at(u0, v0, ya), at(u1, v1, yb), at(u0, 0, ya + d.rise), PLAIN, PLAIN, PLAIN, c);
      }
      if (d.flat) {
        const k = new THREE.Color(0xcfa588);
        walls.quad(at(0, w, d.y), at(0, -w, d.y), at(d.L, -w, d.y), at(d.L, w, d.y), PLAIN, PLAIN, PLAIN, PLAIN, k);
        // a low wall around the terrace, and life on top of it
        const mid = d.at(d.L / 2);
        const add = (g, color, u, v, y, ry = 0) => {
          const p = d.at(u, v);
          trim.push(part(g, color, p.x, d.y + y, p.z, 0, -d.h + ry, 0));
        };
        const wall = c.clone().multiplyScalar(0.96);
        for (const v of [-w + 0.12, w - 0.12]) add(box(0.24, 0.62, d.L), wall, d.L / 2, v, 0.3);
        for (const u of [0.12, d.L - 0.12]) add(box(d.W, 0.62, 0.24), wall, u, 0, 0.3);
        if (r() < 0.7) {
          add(cyl(0.05, 0.05, 2.3, 6), 0xe9e2d4, d.L * 0.35, 1.4, 1.15);
          add(new THREE.ConeGeometry(1.7, 0.6, 8), [0xd9632f, 0xfff4e0, 0xe2b458][Math.floor(r() * 3)], d.L * 0.35, 1.4, 2.3);
          add(cyl(0.55, 0.5, 0.72, 12), 0x8a5a34, d.L * 0.35, 1.4, 0.36);
        }
        for (let i = 0; i < 4; i++) {
          const [u, v] = [0.8 + r() * (d.L - 1.6), (r() < 0.5 ? -1 : 1) * (w - 0.7)];
          add(cyl(0.3, 0.2, 0.42, 10), 0xb5623a, u, v, 0.21);
          add(new THREE.IcosahedronGeometry(0.42, 1), [0x55703a, 0xa83a58, 0x6a8244][i % 3], u, v, 0.72);
        }
        if (r() < 0.5) this.washing(trim, d, mid, r);
      } else {
        const k = new THREE.Color(TILES[Math.floor(r() * TILES.length)]);
        const over = 0.4;
        for (const s of [-1, 1]) {
          const out = w + e;
          const drop = d.rise ? (d.rise / w) * e : 0;
          const y = (u, v) => eave(clamp(u, 0, d.L)) + (d.rise ? d.rise * (1 - Math.abs(v) / w) : 0) + 0.02;
          const [u0, u1] = [-over, d.L + over];
          const len = Math.hypot(out, d.rise + drop);
          roofs.quad(at(u0, 0, y(u0, 0)), at(u0, s * out, y(u0, out)), at(u1, s * out, y(u1, out)), at(u1, 0, y(u1, 0)), ...(d.rise ? [[u0 / 2, len / 2], [u0 / 2, 0], [u1 / 2, 0], [u1 / 2, len / 2]] : [[0, -u0 / 2], [(s * out) / 2, -u0 / 2], [(s * out) / 2, -u1 / 2], [0, -u1 / 2]]), k);
          // the edge of the roof, seen from the street
          const edge = new THREE.Color(0xa8583a);
          walls.quad(at(u0, s * out, y(u0, out) - 0.2), at(u1, s * out, y(u1, out) - 0.2), at(u1, s * out, y(u1, out)), at(u0, s * out, y(u0, out)), PLAIN, PLAIN, PLAIN, PLAIN, edge);
          for (const u of [u0, u1]) walls.quad(at(u, 0, y(u, 0) - 0.22), at(u, s * out, y(u, out) - 0.2), at(u, s * out, y(u, out)), at(u, 0, y(u, 0)), PLAIN, PLAIN, PLAIN, PLAIN, edge);
        }
        if (d.type === 'house' && r() < 0.6) {
          const p = d.at(d.L * (0.25 + r() * 0.5), w * 0.5);
          trim.push(part(box(0.7, 1.7, 0.7), 0xe6d8c2, p.x, p.y + 0.5, p.z, 0, -d.h, 0), part(box(0.9, 0.16, 0.9), 0xa8583a, p.x, p.y + 1.4, p.z, 0, -d.h, 0));
        }
      }
      // striped awnings over some of the street doors
      if (d.type === 'house' && r() < 0.6) {
        const v = -d.side * (w + 0.55);
        for (let i = 0; i < 6; i++) {
          const p = d.at(d.L * 0.5 - 1.5 + i * 0.6, v);
          trim.push(part(box(1.25, 0.05, 0.6), i % 2 ? 0xfff4e0 : [0xd9632f, 0x4f7480, 0xe2b458][d.tint % 3], p.x, this.street(d) + 2.55, p.z, 0, -d.h, -d.side * 0.3));
        }
      }
    }
    const f = facade();
    const wall = walls.mesh(new THREE.MeshStandardMaterial({ map: f.map, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: f.lights, emissiveIntensity: 1.1 }));
    const top = roofs.mesh(new THREE.MeshStandardMaterial({ map: tiles(), vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
    top.material.map.anisotropy = 8;
    this.group.add(wall, top, this.merge(trim));
  }

  /** Ground level at the street side of a house. */
  street(d) {
    return d.base + 1;
  }

  merge(parts) {
    const m = new THREE.Mesh(mergeGeometries(parts), this.paint);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  washing(trim, d, mid, r) {
    const y = d.y + 2.1;
    const [a, b] = [d.at(d.L * 0.5, -d.W / 2 + 0.4), d.at(d.L * 0.5, d.W / 2 - 0.4)];
    for (const p of [a, b]) trim.push(part(cyl(0.04, 0.04, 2.2, 5), 0x6b4a30, p.x, d.y + 1.1, p.z));
    trim.push(part(box(d.W - 0.8, 0.02, 0.02), 0x3a332c, mid.x, y, mid.z, 0, -d.h, 0));
    for (let i = 0; i < 6; i++) {
      const p = d.at(d.L * 0.5, -d.W / 2 + 1 + i * ((d.W - 2) / 5));
      trim.push(part(box(0.75, 0.9 + r() * 0.4, 0.03), [0xfff4e0, 0xd9632f, 0x2b2f33, 0xe2b458, 0xfff4e0, 0x7f9aa2][i], p.x, y - 0.5, p.z, r() * 0.2 - 0.1, -d.h, 0));
    }
  }

  /** Everything made of planks: the gangway, the landing across the road, the pier. */
  decks() {
    const top = new Faces();
    const side = new Faces();
    const white = new THREE.Color(1, 1, 1);
    const posts = [];
    const brown = new THREE.Color(0x6b4a30);
    const { town } = this;
    for (const d of town.decks) {
      if (!['planks', 'pier', 'raft'].includes(d.type)) continue;
      const w = d.W / 2;
      const q = (u, v, y = d.top(u) + 0.015) => ({ ...d.at(u, v), y });
      const n = Math.ceil(d.L / 12);
      for (let i = 0; i < n; i++) {
        const [a, b] = [(i / n) * d.L, ((i + 1) / n) * d.L];
        top.quad(q(a, -w), q(b, -w), q(b, w), q(a, w), [-w / 1.6, a / 1.6], [-w / 1.6, b / 1.6], [w / 1.6, b / 1.6], [w / 1.6, a / 1.6], white);
      }
      const deep = d.type === 'pier' ? 0.45 : d.type === 'raft' ? 0.9 : 0.35;
      for (const [[u0, v0], [u1, v1]] of [[[0, -w], [d.L, -w]], [[d.L, w], [0, w]], [[0, w], [0, -w]], [[d.L, -w], [d.L, w]]]) {
        side.quad(q(u0, v0, d.top(u0) - deep), q(u1, v1, d.top(u1) - deep), q(u1, v1), q(u0, v0), [0, 0], [1, 0], [1, 0.2], [0, 0.2], brown);
      }
      if (d.type === 'planks') {
        // trestles down to the ground
        for (let u = 0.6; u < d.L; u += 4.6) {
          for (const v of [-w + 0.25, w - 0.25]) {
            const p = d.at(u, v);
            const h = Math.max(0.3, Math.min(9, p.y - d.base));
            posts.push(part(box(0.24, h, 0.24), 0x5d4128, p.x, p.y - h / 2 - 0.05, p.z, 0, -d.h, 0));
          }
          const m = d.at(u);
          const h = Math.min(5, m.y - d.base);
          if (h > 1.6) posts.push(part(box(Math.hypot(d.W - 0.5, h * 0.7), 0.13, 0.1), 0x5d4128, m.x, m.y - h * 0.45, m.z, 0, -d.h, Math.atan2(h * 0.7, d.W - 0.5)));
        }
      }
      if (d.type === 'pier') {
        for (let u = 1; u < d.L; u += 7) {
          for (const v of [-w + 0.1, w - 0.1]) {
            const p = d.at(u, v);
            posts.push(part(cyl(0.2, 0.22, 13, 9), 0x4d3826, p.x, p.y - 5.9, p.z));
            if (Math.round((u - 1) / 7) % 2 === 0) posts.push(part(cyl(0.235, 0.235, 0.1, 9), 0xe9e2d4, p.x, p.y + 0.5, p.z));
          }
        }
      }
      if (d.type === 'raft') {
        for (const u of [2.5, d.L / 2, d.L - 2.5]) for (const v of [-w + 1, w - 1]) posts.push(part(cyl(0.7, 0.7, 4.4, 12).rotateX(Math.PI / 2), 0x2f6f86, d.at(u, v).x, 0.25, d.at(u, v).z));
      }
    }
    const mat = new THREE.MeshStandardMaterial({ map: wood(), vertexColors: true, roughness: 0.84, side: THREE.DoubleSide });
    this.group.add(top.mesh(mat), side.mesh(mat));
    this.merge(posts);
    // a target on the raft and the name on the landing
    const aim = canvas(512, 512, (g) => {
      [[250, '#d9632f'], [196, '#fff4e0'], [142, '#d9632f'], [88, '#fff4e0']].forEach(([q, c]) => {
        g.fillStyle = c;
        g.beginPath();
        g.arc(256, 256, q, 0, 7);
        g.fill();
      });
      g.drawImage(this.art.socks, 176, 176, 160, 160);
    });
    const name = canvas(1024, 256, (g, w) => {
      g.fillStyle = CREAM;
      font(g, 190);
      g.textAlign = 'center';
      g.fillText(BRAND, w / 2, 196);
    });
    this.decal(aim, town.raft, 17, 10.5, 10.5);
    this.decal(name, town.slide, 15, 9.4, 2.4);
    this.decal(name, town.pier, 8, 5.6, 1.4, Math.PI);
  }

  decal(map, d, u, w, h, turn = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, depthWrite: false }));
    const p = d.at(u);
    m.position.set(p.x, p.y + 0.035, p.z);
    m.rotation.order = 'YXZ';
    m.rotation.set(Math.atan(d.slope), -d.h + turn, 0);
    m.receiveShadow = true;
    this.group.add(m);
  }

  /** The square at the top: a bell tower, a fountain, café tables, the gate to the roofs. */
  square() {
    const { x, y, z } = SQUARE;
    const p = [];
    const T = [-10.5, -7.5];
    const cream = 0xefdfc4;
    p.push(part(box(5, 15, 5), cream, T[0], 7.2, T[1]), part(box(5.5, 0.5, 5.5), 0xd2c0a0, T[0], 14.8, T[1]), part(box(5.3, 0.35, 5.3), 0xd2c0a0, T[0], 5.4, T[1]));
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) p.push(part(box(1.1, 4.2, 1.1), cream, T[0] + a * 1.9, 17.1, T[1] + b * 1.9));
    p.push(part(box(5.6, 0.5, 5.6), 0xd2c0a0, T[0], 19.4, T[1]), part(new THREE.ConeGeometry(4.0, 3.4, 4).rotateY(Math.PI / 4), 0xb8623e, T[0], 21.3, T[1]), part(cyl(0.05, 0.05, 1.8, 5), 0x2b2f30, T[0], 23.6, T[1]));
    p.push(part(new THREE.SphereGeometry(0.85, 14, 10, 0, 7, 0, 1.7), 0xc79a45, T[0], 16.9, T[1]), part(cyl(0.85, 1.05, 0.5, 14, 1), 0xc79a45, T[0], 16.6, T[1]));
    for (const [dx, dz, ry] of [[2.52, 0, Math.PI / 2], [0, 2.52, 0], [0, -2.52, 0]]) p.push(part(cyl(1.15, 1.15, 0.08, 26).rotateX(Math.PI / 2), 0xfff8ea, T[0] + dx, 12.2, T[1] + dz, 0, ry, 0), part(box(0.1, 0.8, 0.12), 0x2b2f30, T[0] + dx * 1.03, 12.5, T[1] + dz * 1.03, 0, ry, 0), part(box(0.55, 0.1, 0.12), 0x2b2f30, T[0] + dx * 1.03 + (ry ? 0 : 0.22), 12.2, T[1] + dz * 1.03 - (ry ? 0.22 : 0), 0, ry, 0));
    p.push(part(box(0.1, 2.6, 1.5), 0x6a4428, T[0] + 2.52, 1.3, T[1]));
    this.solids.push({ x: x + T[0], z: z + T[1], w: 2.5, d: 2.5, yaw: 0, top: y + 20 });
    // fountain
    const F = [6, 9];
    p.push(part(cyl(2.1, 2.2, 0.65, 24), 0xcbb99c, F[0], 0.32, F[1]), part(cyl(1.85, 1.85, 0.05, 24), 0x4f8a98, F[0], 0.64, F[1]), part(cyl(0.22, 0.34, 1.6, 12), 0xcbb99c, F[0], 1, F[1]), part(cyl(0.95, 0.3, 0.35, 18), 0xcbb99c, F[0], 1.8, F[1]));
    this.solids.push({ x: x + F[0], z: z + F[1], r: 2.2 });
    for (const [a, b, c] of [[-3.5, 10.5, 0xd9632f], [0.5, 12, 0xfff4e0], [-8, 8, 0xe2b458]]) {
      p.push(part(cyl(0.04, 0.04, 2.5, 6), 0xe9e2d4, a, 1.25, b), part(cyl(0.6, 0.55, 0.06, 14), 0x8a5a34, a, 0.74, b), part(cyl(0.05, 0.3, 0.74, 8), 0x2b2f30, a, 0.37, b));
      for (let k = 0; k < 8; k++) p.push(part(new THREE.ConeGeometry(1.6, 0.6, 1, 1, true, (k * Math.PI) / 4, Math.PI / 4), k % 2 ? 0xfff4e0 : c, a, 2.55, b));
      for (const s of [-1, 1]) p.push(part(box(0.42, 0.05, 0.42), 0x4f7480, a + s * 0.95, 0.45, b), part(box(0.05, 0.5, 0.42), 0x4f7480, a + s * 1.15, 0.7, b), part(box(0.36, 0.45, 0.36), 0x2b2f30, a + s * 0.95, 0.22, b));
      this.solids.push({ x: x + a, z: z + b, r: 0.7 });
    }
    const m = this.merge(p);
    m.position.set(x, y, z);

    // the gate to the roofs
    const way = this.town.way;
    const g = new THREE.Group();
    const o = way.at(1.2);
    g.position.set(o.x, way.y, o.z);
    g.rotation.y = -way.h;
    const face = canvas(1024, 224, (c, w, h) => {
      c.fillStyle = TERRA;
      c.fillRect(0, 0, w, h);
      c.fillStyle = CREAM;
      font(c, 122);
      c.textAlign = 'center';
      c.fillText('ROOFTOPS', w / 2 + 84, 156);
      c.drawImage(this.art.socks, 18, 8, 208, 208);
    });
    const bar = new THREE.Mesh(mergeGeometries([part(cyl(0.12, 0.14, 4.6, 10), 0x6b4a30, -2.55, 2.1, 0), part(cyl(0.12, 0.14, 4.6, 10), 0x6b4a30, 2.55, 2.1, 0), part(box(5.9, 1.36, 0.14), INK, 0, 4.4, 0)]), this.paint);
    bar.castShadow = true;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 1.25), new THREE.MeshStandardMaterial({ map: face, roughness: 0.7 }));
    sign.position.set(0, 4.4, 0.09);
    g.add(bar, sign);
    this.group.add(g);
  }

  /** Strings of bulbs across the street and along the pier. */
  lamps() {
    const { roofs, pier } = this.town;
    const pts = [];
    const wire = [];
    const poles = [];
    const span = (a, b, sag, n) => {
      let last = null;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = new THREE.Vector3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), a.z + (b.z - a.z) * t);
        if (last) wire.push(last, p);
        if (i % 2 && i < n) pts.push(p.clone().setY(p.y - 0.14));
        last = p;
      }
    };
    // poles stand on both edges of every second roof, the bulbs hang from one to the next
    for (const s of [-1, 1]) {
      let prev = null;
      for (const [i, d] of roofs.entries()) {
        if (i % 2) continue;
        const a = d.at(d.L * 0.5, s * (d.W / 2 - 0.15));
        poles.push(part(cyl(0.045, 0.06, 3.8, 7), 0x3a332c, a.x, a.y + 1.8, a.z));
        const t = { x: a.x, y: a.y + 3.7, z: a.z };
        if (prev) span(prev, t, 2.2, 30);
        prev = t;
      }
    }
    for (const s of [-1, 1]) {
      let prev = null;
      for (let u = 1; u < pier.L - 6; u += 14) {
        const a = pier.at(u, s * (pier.W / 2 - 0.1));
        poles.push(part(cyl(0.05, 0.07, 3.6, 7), 0x4d3826, a.x, a.y + 1.8, a.z));
        const t = { x: a.x, y: a.y + 3.5, z: a.z };
        if (prev) span(prev, t, 0.7, 14);
        prev = t;
      }
    }
    this.merge(poles);
    const bulbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.085, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 3.3, 1.3) }), pts.length);
    pts.forEach((p, i) => bulbs.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
    this.group.add(bulbs, new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: 0x241c16 })));
  }

  /** A kiosk at the foot of the pier and boats at anchor. */
  sea() {
    const { pier } = this.town;
    const hull = (color) => {
      const g = new THREE.SphereGeometry(1, 18, 10, 0, 7, Math.PI / 2, Math.PI / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
        const bow = c > 0 ? 1 - 0.55 * c * c : 1;
        p.setXYZ(i, a * 0.95 * bow, Math.max(-0.62, b) * 0.95 + 0.28 * c * c, c * 2.9);
      }
      g.computeVertexNormals();
      return part(g, color);
    };
    const white = 0xf6f1e6;
    [[-22, 46, 0xd9632f, 0.6, true], [18, 30, 0x2f6f86, 2.4, false], [27, 74, 0xfff4e0, 4.0, true], [-30, 96, 0xe2b458, 5.3, false], [-15, 72, 0x2b2f33, 1.2, false]].forEach(([dx, u, c, yaw, sail], i) => {
      const parts = [hull(c), part(box(1.5, 0.06, 4.6), 0x8a5a34, 0, 0.02, -0.1), part(box(1.3, 0.1, 0.35), white, 0, 0.12, -0.9), part(box(1.2, 0.1, 0.35), white, 0, 0.12, 0.7)];
      if (sail) {
        parts.push(part(cyl(0.05, 0.07, 6.4, 7), 0x6b4a30, 0, 3.1, 0.5), part(cyl(0.035, 0.035, 2.9, 6).rotateX(Math.PI / 2), 0x6b4a30, 0, 0.8, -0.9));
        const s = new THREE.BufferGeometry();
        s.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.95, 0.42, 0, 6.1, 0.42, 0.3, 0.95, -2.3, 0, 0.9, 0.6, 0.18, 0.9, 2.5, 0, 5.3, 0.6], 3));
        s.computeVertexNormals();
        parts.push(part(s, white));
      } else parts.push(part(box(1.2, 1.1, 1.3), white, 0, 0.6, 0.5), part(box(1.4, 0.1, 1.6), c, 0, 1.2, 0.5));
      const m = this.merge(parts);
      m.scale.setScalar(sail ? 1.35 : 1.1);
      m.rotation.order = 'YXZ';
      const p = pier.at(u, dx);
      this.moving.push((t) => {
        m.position.set(p.x, 0.12 + Math.sin(t * 0.9 + i * 2) * 0.1, p.z);
        m.rotation.set(Math.sin(t * 0.8 + i) * 0.03, yaw + Math.sin(t * 0.13 + i) * 0.12, Math.sin(t * 1.1 + i * 3) * 0.05);
      });
    });
  }

  strips() {
    this.stripMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main() {
          float x = abs(vUv.x - 0.5) * 2.0;
          float k = fract(vUv.y * 4.0 + x * 0.8 - uTime * 2.2);
          float a = smoothstep(0.42, 0.5, k) * smoothstep(1.0, 0.92, k) * smoothstep(0.94, 0.84, x);
          float edge = smoothstep(0.90, 0.94, x) * smoothstep(1.0, 0.985, x);
          gl_FragColor = vec4(mix(vec3(0.10, 0.04, 0.02), vec3(3.2, 1.25, 0.28), max(a, edge)), 0.82);
        }`,
    });
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (const k of this.places.strips) {
      const m = new THREE.Mesh(g, this.stripMat);
      m.position.set(k.x, k.y + 0.05 + (k.deck ? 0 : 0.05), k.z);
      m.scale.set(k.W, 1, k.L);
      m.rotation.order = 'YXZ';
      m.rotation.set(Math.atan(k.slope ?? 0), -k.h, 0);
      this.group.add(m);
    }
  }

  update(t) {
    this.stripMat.uniforms.uTime.value = t;
    for (const f of this.moving) f(t);
  }
}
