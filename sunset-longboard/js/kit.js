import * as THREE from 'three';
import { rng } from './util.js';

// Small helpers for things built out of boxes and painted canvases.
const M4 = new THREE.Matrix4();

/** Geometry with one flat colour, ready to be merged with others. */
export function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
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
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (a, b, h, n = 14) => new THREE.CylinderGeometry(a, b, h, n);

export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const TERRA = '#d9632f';
export const CREAM = '#fff4e0';
export const INK = '#20282b';
const FONT = '900 {}px "Arial Black", Inter, Arial, Helvetica, sans-serif';
export const font = (g, px) => {
  g.font = FONT.replace('{}', px);
};

let planks = null;
/** Weathered boards, shared by the jumps and the pier. */
export function wood() {
  if (planks) return planks;
  planks = canvas(256, 256, (g, w) => {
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
  planks.wrapS = planks.wrapT = THREE.RepeatWrapping;
  return planks;
}
