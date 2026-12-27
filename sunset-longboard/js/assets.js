import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { inject } from './env.js';
import { WEAR } from './look.js';

const base = new URL('../assets/', import.meta.url).href;

function texture(name, { srgb = true, repeat = true, aniso = 4 } = {}) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      `${base}tex/${name}.webp`,
      (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = aniso;
        resolve(t);
      },
      undefined,
      () => reject(new Error(`texture ${name}`)),
    );
  });
}

const gltf = new GLTFLoader();
// read the packed images through <img>, a strict page policy may refuse fetch() on blob: addresses
gltf.register((parser) => {
  parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
  return { name: 'images-by-element' };
});
const model = (name) => gltf.loadAsync(`${base}models/${name}.glb`).then((g) => g.scene);

function bakeUv(g, matrix) {
  const uv = g.attributes.uv.clone();
  const out = new Float32Array(uv.count * 2);
  const v = new THREE.Vector2();
  for (let i = 0; i < uv.count; i++) {
    v.fromBufferAttribute(uv, i).applyMatrix3(matrix);
    out[i * 2] = v.x;
    out[i * 2 + 1] = v.y;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(out, 2));
}

/** Pull the meshes out of a GLB with their node transform and texture offset baked in, paired with their low poly twins. */
function meshes(scene, low) {
  const twins = new Map();
  low.updateMatrixWorld(true);
  low.traverse((o) => {
    if (o.isMesh) twins.set(o.material.name, o.geometry.clone().applyMatrix4(o.matrixWorld));
  });
  scene.updateMatrixWorld(true);
  const out = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const lo = twins.get(o.material.name);
    if (!lo) throw new Error(`no low poly twin for ${o.name}`);
    const map = o.material.map;
    if (map && (map.offset.x || map.offset.y || map.repeat.x !== 1 || map.repeat.y !== 1 || map.rotation)) {
      map.updateMatrix();
      bakeUv(g, map.matrix);
      bakeUv(lo, map.matrix);
      map.offset.set(0, 0);
      map.repeat.set(1, 1);
      map.rotation = 0;
      map.updateMatrix();
    }
    const m = new THREE.Mesh(g, o.material);
    m.name = o.name;
    m.userData.lo = lo;
    out.push(m);
  });
  return out;
}

const ROCKS = ['namaqualand_cliff_01', 'namaqualand_cliff_02', 'crag_01', 'crag_02', 'namaqualand_boulder_02', 'namaqualand_boulder_04'];

export async function loadAssets(quality, onProgress) {
  const jobs = {
    sky: texture('sky', { srgb: false, repeat: false }),
    grass: texture('grass', { aniso: quality.aniso }),
    dirt: texture('dirt', { aniso: quality.aniso }),
    dirtN: texture('dirt_n', { srgb: false }),
    rock: texture('rock', { aniso: quality.aniso }),
    rockN: texture('rock_n', { srgb: false }),
    hills: texture('hills', { aniso: quality.aniso }),
    ridges: texture('ridges', { repeat: false }),
    asphalt: texture('asphalt', { aniso: quality.aniso }),
    asphaltN: texture('asphalt_n', { srgb: false, aniso: quality.aniso }),
    asphaltMacro: texture('asphalt_macro', { aniso: quality.aniso }),
    foliage: texture('foliage', { repeat: false }),
    impostor: texture('impostor', { repeat: false }),
    socks: texture('socks', { repeat: false }),
    ...Object.fromEntries(WEAR.socks.map((k) => [`sock-${k.id}`, texture(`sock-${k.id}`, { repeat: false })])),
    map: texture('map', { repeat: false }),
    rider: model('rider'),
    riderLo: model('rider_lo'),
    board: model('board'),
    wagon: model('car_wagon'),
    sedan: model('car_sedan'),
    pickup: model('car_pickup'),
    trunk1: model('island_tree_01_trunk'),
    trunk2: model('island_tree_02_trunk'),
    trunk1Lo: model('island_tree_01_trunk_lo'),
    trunk2Lo: model('island_tree_02_trunk_lo'),
    trees: fetch(`${base}models/trees.json`).then((r) => r.json()),
    ...Object.fromEntries(ROCKS.flatMap((n) => [[n, model(n)], [`${n}_lo`, model(`${n}_lo`)]])),
  };
  const names = Object.keys(jobs);
  let done = 0;
  const got = {};
  await Promise.all(
    names.map(async (n) => {
      got[n] = await jobs[n];
      onProgress?.(++done / names.length);
    }),
  );
  const rocks = ROCKS.map((n) => {
    const m = meshes(got[n], got[`${n}_lo`])[0];
    m.name = n;
    const mat = m.material;
    // pale, sun bleached sandstone: bring every scan to the colour of the canyon wall
    const [gain, keep] = { crag_01: [0.78, 0.5], crag_02: [1.15, 0.35] }[n] ?? [1.2, 0.25];
    inject(mat, { key: `rock${gain}`, frag: { map_fragment: `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.34))) * vec3(1.16, 1.0, 0.78), diffuseColor.rgb, ${keep.toFixed(2)}) * ${gain.toFixed(2)};` } });
    mat.roughness = 0.95;
    mat.metalness = 0;
    return m;
  });
  // the light rider wears the same materials as the detailed one
  const wear = {};
  got.rider.traverse((o) => {
    if (o.isMesh) wear[o.material.name] = o.material;
  });
  got.riderLo.traverse((o) => {
    if (o.isMesh) o.material = wear[o.material.name] ?? o.material;
  });
  return {
    tex: got,
    rider: got.rider,
    riderLo: got.riderLo,
    board: got.board,
    cars: [got.wagon, got.sedan, got.pickup],
    trunks: [meshes(got.trunk1, got.trunk1Lo), meshes(got.trunk2, got.trunk2Lo)],
    trees: got.trees,
    rocks,
  };
}
