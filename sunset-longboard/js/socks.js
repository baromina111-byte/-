import * as THREE from 'three';

/** A soft 3D sock out of a photo: the outline comes from the picture, the thickness from the distance to its edge. */
export function puffy(image, n = 26, fat = 0.13) {
  const W = 96;
  const c = document.createElement('canvas');
  c.width = c.height = W;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, W, W);
  const px = g.getImageData(0, 0, W, W).data;
  let a = Float32Array.from({ length: W * W }, (_, i) => px[i * 4 + 3] / 255);
  const hard = a;
  const R = 5;
  for (let pass = 0; pass < 2; pass++) {
    for (const step of [1, W]) {
      const out = new Float32Array(W * W);
      for (let i = 0; i < W * W; i++) {
        const at = step === 1 ? i % W : Math.floor(i / W);
        let sum = 0;
        for (let k = -R; k <= R; k++) if (at + k >= 0 && at + k < W) sum += a[i + k * step];
        out[i] = sum / (2 * R + 1);
      }
      a = out;
    }
  }
  const read = (m, u, v) => {
    const x = Math.min(W - 1.001, u * (W - 1));
    const y = Math.min(W - 1.001, v * (W - 1));
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [p, q] = [x - i, y - j];
    return (m[j * W + i] * (1 - p) + m[j * W + i + 1] * p) * (1 - q) + (m[(j + 1) * W + i] * (1 - p) + m[(j + 1) * W + i + 1] * p) * q;
  };
  const pos = [];
  const uv = [];
  const idx = [];
  const row = n + 1;
  for (const side of [1, -1]) {
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const [u, v] = [i / n, j / n];
        pos.push(u - 0.5, 0.5 - v, side * fat * Math.sqrt(Math.max(0, (read(a, u, v) - 0.42) / 0.58)));
        uv.push(u, 1 - v);
      }
    }
  }
  for (const [side, o] of [[1, 0], [-1, row * row]]) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if (![[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].some(([p, q]) => read(hard, (i + p) / n, (j + q) / n) > 0.02)) continue;
        const k = o + j * row + i;
        if (side > 0) idx.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
        else idx.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export const knitted = (map) => new THREE.MeshStandardMaterial({ map, color: 0xd2d2d2, alphaTest: 0.5, roughness: 0.9, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1 });
