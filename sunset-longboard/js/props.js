import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD } from './track.js';
import { BRAND, clamp, noise, rng } from './util.js';

const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, seg = 8) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z);

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function weather(g, w, h, seed) {
  const r = rng(seed);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(60,40,10,${r() * 0.10})` : `rgba(255,255,230,${r() * 0.07})`;
    g.fillRect(r() * w, r() * h, 2 + r() * 26, 1 + r() * 5);
  }
}

function diamond(dir, sharp) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save();
    g.translate(128, 128);
    g.rotate(Math.PI / 4);
    g.fillStyle = '#f0b20e';
    g.beginPath();
    g.roundRect(-88, -88, 176, 176, 14);
    g.fill();
    g.strokeStyle = '#17130a';
    g.lineWidth = 7;
    g.beginPath();
    g.roundRect(-78, -78, 156, 156, 10);
    g.stroke();
    g.restore();
    g.save();
    if (dir < 0) {
      g.translate(256, 0);
      g.scale(-1, 1);
    }
    g.strokeStyle = g.fillStyle = '#17130a';
    g.lineWidth = 19;
    g.lineJoin = 'miter';
    g.beginPath();
    if (sharp) {
      g.moveTo(108, 188);
      g.lineTo(108, 106);
      g.lineTo(150, 106);
    } else {
      g.moveTo(104, 190);
      g.quadraticCurveTo(100, 128, 140, 94);
    }
    g.stroke();
    g.beginPath();
    if (sharp) {
      g.moveTo(186, 106);
      g.lineTo(146, 80);
      g.lineTo(146, 132);
    } else {
      g.moveTo(166, 66);
      g.lineTo(122, 78);
      g.lineTo(156, 116);
    }
    g.fill();
    g.restore();
    weather(g, w, h, 5);
    // keep the corners of the square fully transparent
    g.globalCompositeOperation = 'destination-in';
    g.translate(128, 128);
    g.rotate(Math.PI / 4);
    g.beginPath();
    g.roundRect(-88, -88, 176, 176, 14);
    g.fill();
  });
}

function chevron(dir) {
  return canvasTexture(192, 256, (g, w, h) => {
    g.fillStyle = '#efb011';
    g.fillRect(0, 0, w, h);
    g.save();
    if (dir < 0) {
      g.translate(w, 0);
      g.scale(-1, 1);
    }
    g.fillStyle = '#15120b';
    g.beginPath();
    g.moveTo(34, 18);
    g.lineTo(92, 18);
    g.lineTo(166, 128);
    g.lineTo(92, 238);
    g.lineTo(34, 238);
    g.lineTo(108, 128);
    g.fill();
    g.restore();
    weather(g, w, h, 9);
  });
}

function plate(text, sub) {
  return canvasTexture(192, 192, (g, w, h) => {
    g.fillStyle = '#efb011';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#17130a';
    g.lineWidth = 7;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#17130a';
    g.textAlign = 'center';
    g.font = '700 92px Arial, Helvetica, sans-serif';
    g.fillText(text, w / 2, 106);
    g.font = '700 44px Arial, Helvetica, sans-serif';
    g.fillText(sub, w / 2, 160);
    weather(g, w, h, 3);
  });
}

export function buildProps(track, terrain) {
  const group = new THREE.Group();
  group.name = 'props';
  const wood = new THREE.MeshStandardMaterial({ color: 0x4d3a2a, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.6, metalness: 0.4 });
  const f = {};
  const solids = [];

  // telephone line on the right hand side
  const poles = [];
  const gapAt = (s) => 40 + 5 * noise(s * 0.05, 3);
  const open = (x, z, r) => {
    const t = terrain.trails?.near(x, z);
    return !(t && t.dist < r) && terrain.info.pad < 0.05;
  };
  for (let s = 26; s < track.length - 10; s += gapAt(s)) {
    track.at(s, f);
    const m = track.mix(s, {});
    let d = 7.6 * m.a + 7.9 * m.b + 7.0 * m.c;
    // step back on the outside of right-hand bends so the wires do not cross the road
    if (f.k > 0.006) d += 0.5;
    const x = f.x + f.rx * d;
    const z = f.z + f.rz * d;
    const y = terrain.height(x, z);
    if (!open(x, z, 3.2)) {
      s -= gapAt(s) - 7;
      continue;
    }
    poles.push({ x, y, z, h: f.h, s, d });
    solids.push({ x, z, r: 0.22, s, d });
  }
  const poleGeo = mergeGeometries([
    cyl(0.105, 0.16, 9.6, 0, -0.6, 0, 9),
    box(2.5, 0.12, 0.11, 0, 8.35, 0.12),
    box(1.7, 0.11, 0.10, 0, 7.45, 0.12),
    ...[-1.15, -0.62, 0.62, 1.15].map((x) => cyl(0.035, 0.05, 0.16, x, 8.41, 0.12, 6)),
    ...[-0.75, 0.75].map((x) => cyl(0.03, 0.045, 0.14, x, 7.5, 0.12, 6)),
    cyl(0.16, 0.16, 0.62, 0.3, 6.5, 0.05, 8),
  ].map((g) => g.toNonIndexed()));
  const im = new THREE.InstancedMesh(poleGeo, wood, poles.length);
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const P = new THREE.Vector3();
  const S = new THREE.Vector3(1, 1, 1);
  const E = new THREE.Euler();
  poles.forEach((p, i) => {
    E.set(noise(i * 3.7, 1) * 0.05, -p.h, noise(i * 5.1, 2) * 0.06);
    p.m = M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E), S).clone();
    im.setMatrixAt(i, p.m);
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.frustumCulled = false;
  group.add(im);

  const wire = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const hang = [[-1.15, 8.57], [-0.62, 8.57], [0.62, 8.57], [1.15, 8.57], [-0.75, 7.64], [0.75, 7.64], [0.12, 6.4]];
  for (let i = 0; i < poles.length - 1; i++) {
    for (const [x, y] of hang) {
      a.set(x, y, 0.12).applyMatrix4(poles[i].m);
      b.set(x, y, 0.12).applyMatrix4(poles[i + 1].m);
      const sag = 0.5 + a.distanceTo(b) * 0.013 + noise(i * 1.7, x * 9) * 0.3;
      const N = 9;
      for (let k = 0; k < N; k++) {
        for (const t of [k / N, (k + 1) / N]) wire.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), a.z + (b.z - a.z) * t);
      }
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x17130f }));
  wires.frustumCulled = false;
  group.add(wires);

  // bend signs
  const face = new THREE.PlaneGeometry(1, 1);
  const post = mergeGeometries([box(0.09, 2.75, 0.045, 0, 0.9, -0.04), box(0.045, 2.75, 0.09, 0, 0.9, -0.06)]);
  const signMat = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.05, alphaTest: 0.5, side: THREE.FrontSide });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 0.55, metalness: 0.5, side: THREE.BackSide });
  const tex = {
    bendR: signMat(diamond(1, false)), bendL: signMat(diamond(-1, false)),
    turnR: signMat(diamond(1, true)), turnL: signMat(diamond(-1, true)),
    chevR: signMat(chevron(1)), chevL: signMat(chevron(-1)), speed: signMat(plate('25', 'M.P.H.')),
  };
  const sign = (s, d, mats, w, h, y, twist = 0) => {
    track.at(s, f);
    const x = f.x + f.rx * d;
    const z = f.z + f.rz * d;
    const g = new THREE.Group();
    g.position.set(x, terrain.height(x, z), z);
    g.rotation.set(0, -f.h + twist, noise(s, 4) * 0.08);
    const p = new THREE.Mesh(post, steel);
    p.castShadow = true;
    g.add(p);
    let yy = y;
    for (const [m, sw, sh] of [[mats[0], w, h], ...(mats[1] ? [[mats[1], 0.55, 0.55]] : [])]) {
      for (const mm of [m, backMat]) {
        const q = new THREE.Mesh(face, mm);
        q.scale.set(sw, sh, 1);
        q.position.y = yy;
        if (mm === backMat && m !== tex.chevR && m !== tex.chevL && m !== tex.speed) {
          q.rotation.z = Math.PI / 4;
          q.scale.set(sw * 0.687, sh * 0.687, 1);
        }
        q.castShadow = true;
        g.add(q);
      }
      yy -= sh * 0.5 + 0.34;
    }
    g.traverse((o) => {
      o.receiveShadow = true;
    });
    group.add(g);
    solids.push({ x, z, r: 0.12, s, d });
  };
  for (const bend of track.bends) {
    // the back road is ridden downhill against its own direction, so its signs face the other way
    const back = bend.s > track.foot;
    const R = back ? bend.dir < 0 : bend.dir > 0;
    const m = bend.r < 48 ? (R ? tex.turnR : tex.turnL) : R ? tex.bendR : tex.bendL;
    sign(back ? bend.end + 46 : bend.s - 46, back ? -6.3 : 6.3, bend.r < 48 ? [m, tex.speed] : [m], 1.42, 1.42, 2.65, back ? Math.PI : 0);
    if (bend.sharp) {
      const n = clamp(Math.round((bend.end - bend.s) / 11), 3, 7);
      for (let i = 0; i < n; i++) {
        const s = bend.s + ((bend.end - bend.s) * (i + 0.6)) / n;
        sign(s, -bend.dir * 5.9, [R ? tex.chevR : tex.chevL], 0.68, 0.9, 1.75, back ? Math.PI + bend.dir * 0.35 : -bend.dir * 0.35);
      }
    }
  }

  // finish gate
  track.at(track.finish, f);
  const gate = new THREE.Group();
  gate.position.set(f.x, f.y, f.z);
  gate.rotation.y = -f.h;
  const banner = canvasTexture(1024, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#e8542a');
    gr.addColorStop(1, '#f2a32c');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 128; i++) {
      g.fillStyle = (i + (i >> 6)) % 2 ? '#15120f' : '#f6f1e6';
      g.fillRect((i % 64) * 16, i > 63 ? 112 : 0, 16, 16);
    }
    g.fillStyle = '#fff8ea';
    g.textAlign = 'center';
    g.font = '900 96px Arial, Helvetica, sans-serif';
    g.fillText(BRAND, w / 2, 98);
    g.font = '800 40px Arial, Helvetica, sans-serif';
    g.fillText('SUNSET', 160, 58);
    g.fillText('DOWNHILL', 160, 100);
    g.font = '800 62px Arial, Helvetica, sans-serif';
    g.fillText('FINISH', w - 160, 86);
  });
  const bm = new THREE.Mesh(box(11.4, 1.15, 0.06, 0, 5.1, 0), new THREE.MeshStandardMaterial({ map: banner, roughness: 0.85 }));
  const legs = new THREE.Mesh(mergeGeometries([cyl(0.07, 0.07, 6.6, -5.7, -0.9), cyl(0.07, 0.07, 6.6, 5.7, -0.9)]), steel);
  for (const m of [bm, legs]) {
    m.castShadow = m.receiveShadow = true;
    gate.add(m);
  }
  group.add(gate);
  return { group, solids };
}

/** Scanned rocks: a broken wall through the canyon, outcrops on the headland. */
export function buildRocks(track, terrain, models) {
  const group = new THREE.Group();
  group.name = 'rocks';
  const cellsOut = [];
  const rand = rng(77);
  const lists = models.map(() => []);
  const f = {};
  const mix = {};
  const put = (kind, s, d, scale, sink, yaw) => {
    track.at(s, f);
    const x = f.x + f.rx * d;
    const z = f.z + f.rz * d;
    let y = terrain.height(x, z);
    const i = terrain.info;
    if (Math.abs(i.d) < ROAD.half + 1.0 || y < 1 || i.pad > 0 || i.sand > 0) return;
    const t = terrain.trails?.near(x, z);
    if (t && t.dist < 2.6 + 1.6 * scale) return;
    // crags are deep: rest them on their lowest corner so none hangs off the slope
    if (names[kind].startsWith('crag')) for (const t of [-2.2, 2.2]) y = Math.min(y, terrain.height(x - f.rx * 2.6 * scale + f.rz * t * scale, z - f.rz * 2.6 * scale - f.rx * t * scale));
    // on the canyon wall rocks stand proud of the slope instead of drowning in it
    const out = mix.c > 0.6 && d > 8 ? 1.3 * scale : 0;
    lists[kind].push({ x: x - f.rx * out, y: y - sink, z: z - f.rz * out, scale, yaw });
  };
  const names = models.map((m) => m.name);
  const K = (n) => names.indexOf(n);
  for (let s = 10; s < track.length; s += 4.2) {
    track.mix(s, mix);
    track.at(s, f);
    if (mix.c > 0.6) {
      const h = f.h;
      const wall = noise(s * 0.012, 77.3);
      for (let r = 0; r < 2; r++) if (rand() < 0.5) put(K('namaqualand_cliff_01'), s, 8.9 + rand() * 7, 0.6 + rand() * 0.55 + wall * 0.3, 0.8 + rand(), -h - Math.PI / 2 + (rand() - 0.5) * 0.7);
      if (rand() < 0.22) put(K('namaqualand_cliff_02'), s, 12 + rand() * 9, 0.7 + rand() * 0.45, 1.2, -h - Math.PI / 2 + (rand() - 0.5) * 0.5);
      for (let r = 0; r < 2; r++) if (rand() < 0.7) put(K(rand() < 0.62 ? 'crag_01' : 'crag_02'), s, 9.6 + rand() * 10, 0.62 + rand() * 0.75, 0.6, -h - Math.PI / 2 + (rand() - 0.5) * 0.8);
      if (rand() < 0.55) put(K(rand() < 0.5 ? 'namaqualand_boulder_02' : 'namaqualand_boulder_04'), s, 6.9 + rand() * 2.4, 0.28 + rand() * 0.5, 0.12, rand() * 6.28);
      if (rand() < 0.16) put(K('namaqualand_boulder_02'), s, -(8 + rand() * 18), 0.5 + rand() * 0.9, 0.2, rand() * 6.28);
    } else if (mix.b > 0.5) {
      const knoll = Math.max(0, noise(s * 0.0105, 41.7) * 1.5 + 0.12);
      if (knoll > 0.12 && rand() < 0.75) put(K(rand() < 0.6 ? 'namaqualand_cliff_01' : 'crag_01'), s, 12 + rand() * 17, 0.6 + rand() * 0.7, 0.8, rand() * 6.28);
      if (rand() < 0.10 + knoll * 0.6) put(K(rand() < 0.5 ? 'namaqualand_boulder_02' : 'namaqualand_boulder_04'), s, (rand() < 0.8 ? 1 : -1) * (7.6 + rand() * 16), 0.4 + rand() * 1.1, 0.2, rand() * 6.28);
    } else if (rand() < 0.07) put(K('namaqualand_boulder_04'), s, (rand() < 0.5 ? 1 : -1) * (8 + rand() * 20), 0.4 + rand() * 0.9, 0.2, rand() * 6.28);
  }
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const S = new THREE.Vector3();
  const P = new THREE.Vector3();
  models.forEach((m, k) => {
    // group by stretch of road so whole batches can be culled
    const cells = new Map();
    for (const it of lists[k]) {
      const key = `${Math.floor(it.x / 28)},${Math.floor(it.z / 28)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(it);
    }
    // fine and light shape share one buffer, each draw picks its part: shadows always use the light one
    const geo = mergeGeometries([m.geometry, m.userData.lo]);
    const fine = m.geometry.index.count;
    const light = m.userData.lo.index.count;
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(geo, m.material, list.length);
      list.forEach((it, i) => im.setMatrixAt(i, M.compose(P.set(it.x, it.y, it.z), Q.setFromEuler(E.set(0, it.yaw, 0)), S.setScalar(it.scale))));
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      const part = (near) => geo.setDrawRange(near ? 0 : fine, near ? fine : light);
      im.onBeforeRender = () => part(im.userData.near);
      im.onBeforeShadow = () => part(false);
      group.add(im);
      cellsOut.push(im);
    }
  });
  const solids = lists.flatMap((l, k) => l.map((it) => ({ x: it.x, z: it.z, r: it.scale * (names[k].includes('boulder') ? 0.75 : 1.5) })));
  const update = (cam, reach) => {
    for (const im of cellsOut) im.userData.near = im.boundingSphere.center.distanceTo(cam) - im.boundingSphere.radius < reach;
  };
  return { group, update, solids };
}
