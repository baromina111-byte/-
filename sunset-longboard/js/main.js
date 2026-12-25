import * as THREE from 'three';
import { Track } from './track.js';
import { Terrain } from './terrain.js';
import { buildRoad } from './road.js';
import { buildOcean } from './ocean.js';
import { buildProps, buildRocks } from './props.js';
import { Foliage } from './foliage.js';
import { Rider } from './rider.js';
import { Post } from './post.js';
import { Game, pilot } from './sim.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Hud, T, $, fmtTime, lang } from './hud.js';
import { loadAssets } from './assets.js';
import { SUN, installChunks, makeEnvironment, makeSky, makeSun, shared } from './env.js';
import { clamp, damp, lerp, noise, smooth, wrapPi } from './util.js';

const params = new URLSearchParams(location.search);
const FOG = 0.00023;

const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(`sunset.${k}`)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`sunset.${k}`, JSON.stringify(v));
    } catch {
      /* private mode: just forget */
    }
  },
};

const phone = matchMedia('(pointer: coarse)').matches;
const LEVELS = [
  { level: 0, cascades: [9, 42], shadowSize: 1024, msaa: 0, taps: 7, grass: 0.3, foliageNear: 85, pixels: 0.62e6, aniso: 2, blur: 1 },
  { level: 1, cascades: [10, 62], shadowSize: 1536, msaa: 2, taps: 8, grass: 0.55, foliageNear: 125, pixels: 1.15e6, aniso: 4, blur: 1 },
  { level: 2, cascades: [9, 34, 150], shadowSize: 2048, msaa: 4, taps: 12, grass: 1, foliageNear: 190, pixels: 2.4e6, aniso: 8, blur: 1 },
];
const level = clamp(Number(params.get('q') ?? store.get('quality', phone ? 1 : 2)), 0, 2);
const quality = { ...LEVELS[level] };

const PAINTS = [0xd9d6cc, 0x7f8f98, 0x8c2f22, 0x3f5b46, 0xc9a35a, 0x2f4259, 0x4a4541];

class App {
  async boot() {
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
    document.documentElement.lang = lang;
    this.help();
    const canvas = $('view');
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    } catch {
      $('loading').textContent = T.nogl;
      return;
    }
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    installChunks(quality.cascades.length);

    const bar = (v) => $('bar').style.setProperty('--p', v);
    this.assets = await loadAssets(quality, (v) => bar(v * 0.7));
    await this.build(bar);
    bar(1);

    this.game = new Game(this.track, {
      say: (a, b, c) => this.hud.say(a, b, c),
      touch: () => this.input.touch,
      bail: () => this.sound.crash(),
      respawn: () => {
        this.cut = true;
        this.fade = 0;
      },
      close: () => this.sound.close(),
      finish: (s) => this.finish(s),
    });
    this.hud = new Hud(this.track);
    this.sound = new Sound();
    this.sound.on = store.get('sound', true);
    this.input = new Input(canvas, { slide: $('slide') });
    if (this.input.touch) document.body.classList.add('touch');
    this.input.onKey = (code) => this.key(code);
    this.menu();
    this.scale = 1;
    this.fade = 0;
    this.time = 0;
    this.shake = 0;
    this.mixC = {};
    this.cam = { h: 0, x: 0, y: 0, z: 0, roll: 0, pitch: 0, fov: 52, init: false };
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause(true);
    });
    this.resize();
    this.title();
    document.body.classList.remove('loading');
    if (params.has('expose') || params.has('test')) window.app = this;
    if (params.has('test')) return;
    this.lastT = performance.now();
    r.setAnimationLoop((t) => this.tick(t));
  }

  async build(bar) {
    const rest = () => new Promise((ok) => setTimeout(ok, 0));
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.FogExp2(0xffffff, FOG);
    this.track = new Track();
    this.terrain = new Terrain(this.track);
    const { tex } = this.assets;
    this.sky = makeSky(tex.sky);
    scene.environment = makeEnvironment(this.renderer, this.sky);
    scene.environmentIntensity = 1.0;
    this.sky.scale.setScalar(100);
    scene.add(this.sky);
    this.sun = makeSun(quality);
    scene.add(this.sun);
    await rest();
    scene.add(this.terrain.build(tex));
    bar(0.8);
    await rest();
    scene.add(buildRoad(this.track, tex));
    this.ocean = buildOcean(tex.sky, FOG);
    scene.add(this.ocean);
    const props = buildProps(this.track, this.terrain);
    this.rocks = buildRocks(this.track, this.terrain, this.assets.rocks);
    scene.add(props.group, this.rocks.group);
    bar(0.86);
    await rest();
    this.foliage = new Foliage(this.track, this.terrain, this.assets, quality);
    scene.add(this.foliage.group);
    bar(0.95);
    await rest();

    this.rider = new Rider(this.assets);
    scene.add(this.rider.root);
    const crew = [
      { shirt: 0x5e1b16, pants: 0xa58a5f, helmet: 0xf1efe8, wheels: 0x16a596, shoes: 0x6b5a48, plain: ['shirt', 'jeans', 'helmet'], mask: '0.12' },
      { shirt: 0x24343a, pants: 0x4a4a48, helmet: 0xe0a020, wheels: 0xe8e2d0, plain: ['shirt', 'jeans', 'helmet'], mask: '0.12' },
      { shirt: 0xc7b489, pants: 0x2b3138, helmet: 0x1f5a8a, wheels: 0xf0a030, plain: ['shirt', 'jeans', 'helmet'], mask: '0.12' },
    ];
    this.crew = crew.map((c) => {
      const r = new Rider({ rider: this.assets.riderLo, board: this.assets.board }, c);
      scene.add(r.root);
      return r;
    });
    this.carPool = [];
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.22, 26000);
    this.camera.rotation.order = 'YXZ';
    this.post = new Post(this.renderer, quality);
  }

  carMesh(kind, color) {
    const free = this.carPool.find((c) => !c.used && c.kind === kind);
    if (free) {
      free.used = true;
      free.paint.color.set(PAINTS[color]);
      return free;
    }
    const obj = this.assets.cars[kind].clone(true);
    const wheels = [];
    let paint = null;
    const cache = new Map();
    obj.traverse((o) => {
      if (o.name.startsWith('wheel_')) wheels.push(o);
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      if (!cache.has(o.material)) {
        const m = o.material.clone();
        if (m.name.startsWith('paint')) {
          paint = m;
          m.roughness = 0.34;
        }
        if (m.name.startsWith('glass')) {
          m.color.setRGB(0.02, 0.025, 0.03);
          m.roughness = 0.08;
          m.metalness = 0;
        }
        cache.set(o.material, m);
      }
      o.material = cache.get(o.material);
    });
    paint.color.set(PAINTS[color]);
    this.scene.add(obj);
    const c = { kind, obj, wheels, paint, used: true, spin: 0 };
    this.carPool.push(c);
    return c;
  }

  help() {
    const list = phone ? T.thumbs : T.keys;
    $('help').replaceChildren(
      ...list.map(([k, v]) => {
        const d = document.createElement('div');
        const b = document.createElement('kbd');
        b.textContent = k;
        d.append(b, v);
        return d;
      }),
    );
  }

  menu() {
    $('start').onclick = () => this.play();
    $('again').onclick = () => this.play();
    $('resume').onclick = () => this.pause(false);
    $('restart').onclick = () => this.play();
    $('pause').onclick = () => this.pause(!this.paused);
    const q = $('quality');
    const s = $('sound');
    const paint = () => {
      q.textContent = `${T.quality}: ${T.q[level]}`;
      s.textContent = `${T.sound}: ${this.sound.on ? T.on : T.off}`;
    };
    q.onclick = () => {
      store.set('quality', (level + 1) % 3);
      const u = new URL(location.href);
      u.searchParams.delete('q');
      location.replace(u);
    };
    s.onclick = () => {
      this.sound.mute(this.sound.on);
      store.set('sound', this.sound.on);
      paint();
    };
    paint();
  }

  key(code) {
    const m = document.body.dataset.mode;
    if (code === 'Escape' || code === 'KeyP') {
      if (m === 'ride') this.pause(!this.paused);
      return;
    }
    if (code === 'KeyR' && m === 'ride') this.play();
    if ((code === 'Space' || code === 'Enter') && (m === 'title' || m === 'done')) this.play();
  }

  mode(m) {
    document.body.dataset.mode = m;
  }

  title() {
    this.mode('title');
    this.game.reset();
    this.game.state = 'demo';
    const g = this.game;
    g.p.s = 175;
    g.p.v = 17;
    g.p.assist = 0.7;
    g.rivals.forEach((r) => {
      r.s = g.p.s + r.lead;
      r.v = 17;
    });
    g.nextCar = g.p.s + 60;
    this.cut = true;
    const best = store.get('best', 0);
    $('best').textContent = best ? `${T.best}  ${best}` : '';
  }

  play() {
    this.sound.start();
    this.paused = false;
    document.body.classList.remove('paused');
    this.game.reset();
    this.game.start();
    this.hud.clear();
    this.cut = true;
    this.fade = 0;
    this.mode('ride');
  }

  pause(v) {
    if (document.body.dataset.mode !== 'ride' || !!this.paused === v) return;
    this.paused = v;
    document.body.classList.toggle('paused', v);
    if (v) this.sound.suspend();
    else {
      this.sound.start();
      this.lastT = performance.now();
    }
  }

  finish(s) {
    this.sound.finish();
    const best = store.get('best', 0);
    const record = s.score > best;
    if (record) store.set('best', s.score);
    const rows = [[T.time, fmtTime(s.time)], [T.top, `${Math.round(s.top)} mph`], [T.slide, `${Math.round(s.longest)} ft`], [T.close, s.close], [T.bails, s.bails]];
    $('final').textContent = s.score;
    $('record').textContent = record ? T.record : `${T.best}  ${best}`;
    $('rows').replaceChildren(
      ...rows.map(([k, v]) => {
        const d = document.createElement('div');
        const a = document.createElement('span');
        const b = document.createElement('b');
        a.textContent = k;
        b.textContent = v;
        d.append(a, b);
        return d;
      }),
    );
    setTimeout(() => {
      if (this.game.state === 'finish') this.mode('done');
    }, 1500);
  }

  resize() {
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    // stay inside a pixel budget, then follow the measured frame rate
    const budget = Math.min(1, Math.sqrt(quality.pixels / (w * h * dpr * dpr)));
    const k = dpr * budget * this.scale;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), false);
    const c = this.renderer.domElement;
    this.post.setSize(c.width, c.height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  tick(t) {
    const raw = (t - this.lastT) / 1000;
    this.lastT = t;
    if (this.paused) return;
    const dt = clamp(raw, 0.001, 0.05);
    this.adapt(raw);
    this.step(dt);
  }

  /** Trade resolution for smoothness on slow devices. */
  adapt(raw) {
    if (raw > 0.4) return;
    this.avg = this.avg ? lerp(this.avg, raw, 0.05) : raw;
    this.wait = (this.wait ?? 2.5) - raw;
    if (this.wait > 0) return;
    this.wait = 1.4;
    const fps = 1 / this.avg;
    let next = this.scale;
    if (fps < 27) next *= 0.8;
    else if (fps < 45) next *= 0.9;
    else if (fps > 57) next *= 1.06;
    next = clamp(next, 0.45, 1);
    if (Math.abs(next - this.scale) > 0.03) {
      this.scale = next;
      this.resize();
    }
  }

  step(dt) {
    const g = this.game;
    this.time += dt;
    shared.uTime.value = this.time;
    let input = this.input.read(dt);
    if (g.state === 'demo') {
      input = pilot(this.track, g.p, 1.1 + 1.3 * noise(g.p.s * 0.012, 4), g.cars, 0.98);
      if (g.p.s > this.track.finish - 30) this.title();
    }
    const sub = Math.max(1, Math.ceil(dt / 0.02));
    for (let i = 0; i < sub; i++) g.update(dt / sub, input);
    this.pose(this.rider, g.p, dt, g);
    g.rivals.forEach((r, i) => this.pose(this.crew[i], r, dt));
    this.placeCars(dt);
    this.film(dt);
    this.fade = damp(this.fade, g.state === 'bail' && g.bailT > 1.45 ? 0 : 1, g.state === 'bail' ? 9 : 4, dt);
    if (document.body.dataset.mode === 'ride') this.hud.update(g, dt);
    const o = this.track.mix(g.p.s, {});
    this.sound.update(g.p, o.b + 0.25 * o.a, this.game.wobble, this.time);
    this.draw(dt);
  }

  draw(dt) {
    this.foliage.update(this.camera.position);
    this.rocks.update(this.camera.position, quality.level > 1 ? 45 : 14);
    this.sky.position.copy(this.camera.position);
    this.ocean.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.sun.target?.updateMatrixWorld?.();
    this.post.mFinal.uniforms.uFade.value = this.fade;
    const facing = this.camera.getWorldDirection(new THREE.Vector3()).dot(SUN);
    this.exposure = damp(this.exposure ?? 1, lerp(1.62, 0.80, smooth(-0.1, 0.95, facing)), 2.5, dt);
    this.renderer.info.reset();
    this.post.render(this.scene, this.camera, dt, this.time, this.exposure);
  }

  /** Simulation state -> body language. */
  pose(rider, r, dt, game) {
    const o = this.track.point(r.s, r.d, {});
    const root = rider.root;
    root.position.set(o.px, o.py, o.pz);
    root.rotation.order = 'YXZ';
    root.rotation.set(Math.atan(o.g), Math.PI - (o.h + r.psi), -Math.atan(o.bank));
    const lat = r.lat / 9.81;
    const carve = clamp(Math.abs(lat) * 1.9);
    const s = r.slideAmt;
    const w = { stand: 0, tuck: 0, left: 0, right: 0, slideL: 0, slideR: 0, push: 0 };
    w[r.slideDir < 0 ? 'slideL' : 'slideR'] = s;
    const left = 1 - s;
    const tuck = r.tuck * (1 - 0.75 * smooth(0.35, 0.7, Math.abs(lat)));
    w.tuck = left * tuck;
    w[lat < 0 ? 'left' : 'right'] = left * (1 - tuck) * carve;
    w.stand = left * (1 - tuck) * (1 - carve);
    const c = { weights: w, speed: r.v, rate: s > 0.1 ? 9 : 6.5 };
    const push = game?.pushing > 0 && game.state === 'run' ? Math.min(1, game.pushing * 6) : 0;
    c.pushing = push > 0.3;
    if (push > 0) {
      for (const k in w) w[k] *= 1 - push;
      w.push = push;
      const ph = this.time * 6.2;
      c.pushFoot = new THREE.Vector3(-0.23, 0.09 + Math.max(0, Math.sin(ph)) * 0.16, 0.02 - Math.cos(ph) * 0.34);
      c.pushTilt = Math.cos(ph) * 0.35;
    }
    c.lean = -Math.atan(lat) * 0.92 * (1 - 0.45 * s);
    c.boardYaw = -r.slideDir * s * 0.92 - clamp(r.kappa * 2, -0.12, 0.12);
    c.boardRoll = Math.atan(lat) * 0.3 * (1 - s) + r.slideDir * s * 0.1;
    c.look = clamp(-this.track.headingTo(r.s, ...this.ahead(r.s, 16)) + r.psi, -0.7, 0.7);
    if (game?.state === 'bail') {
      const t = Math.min(1, game.bailT * 2.6);
      w[r.d > 0 ? 'slideR' : 'slideL'] = 1;
      c.lean = (r.d > 0 ? -1 : 1) * t * 0.95;
      root.position.y -= t * 0.16;
      root.rotation.y += Math.sin(t * 1.6) * 1.1 * (r.d > 0 ? -1 : 1);
    }
    rider.update(dt, c);
  }

  ahead(s, d) {
    const o = this.track.at(s + d, {});
    return [o.x, o.z];
  }

  placeCars(dt) {
    for (const c of this.carPool) c.used = false;
    for (const c of this.game.cars) {
      if (!c.view || c.view.owner !== c.id) {
        c.view = this.carMesh(c.kind, c.color);
        c.view.owner = c.id;
      }
      const v = c.view;
      v.used = true;
      const o = this.track.point(c.s, c.d, {});
      v.obj.visible = true;
      v.obj.position.set(o.px, o.py, o.pz);
      v.obj.rotation.order = 'YXZ';
      v.obj.rotation.set(Math.atan(o.g) * c.dir, Math.PI - o.h + (c.dir < 0 ? Math.PI : 0), -Math.atan(o.bank) * c.dir + clamp((c.now * c.now * o.k * c.dir) / 9.81, -0.5, 0.5) * 0.07);
      v.spin += (c.now * dt) / 0.325;
      for (const w of v.wheels) w.rotation.x = v.spin;
      if (c.passed && !c.heard) {
        c.heard = true;
        this.sound.car();
      }
    }
    for (const c of this.carPool) if (!c.used) c.obj.visible = false;
  }

  /** Chase camera: low, close, leaning with the rider. */
  film(dt) {
    const { track, cam, camera } = this;
    const p = this.game.p;
    const o = track.point(p.s, p.d, {});
    const v = clamp(p.v / 22, 0, 1.1);
    const tall = camera.aspect < 1;
    // look where the road goes
    const a = track.at(p.s + 7 + p.v * 0.62, {});
    const tx = a.x + a.rx * p.d * 0.55;
    const tz = a.z + a.rz * p.d * 0.55;
    const want = Math.atan2(tx - o.px, -(tz - o.pz)) * 1;
    const travel = o.h + p.psi;
    const goal = want + wrapPi(travel - want) * 0.42;
    if (this.cut || !cam.init) {
      cam.h = goal;
      cam.y = o.py;
      cam.roll = 0;
      cam.side = 0;
      cam.low = 0;
      cam.fov = tall ? 60 : 50;
      cam.init = true;
      this.post.hasPrev = false;
      this.cut = false;
    }
    cam.h += wrapPi(goal - cam.h) * (1 - Math.exp(-4.6 * dt));
    cam.y = damp(cam.y, o.py, 16, dt);
    const lat = p.lat / 9.81;
    cam.roll = damp(cam.roll, -Math.atan(lat) * 0.20, 3.4, dt);
    cam.side = damp(cam.side, clamp(lat, -1, 1) * 0.42 + p.slideDir * p.slideAmt * 0.16, 2.6, dt);
    cam.low = damp(cam.low, p.slideAmt * 0.26 - p.tuck * 0.02 + track.mix(p.s, this.mixC).b * 0.75, 2, dt);
    const dist = (tall ? 2.6 : 2.55) + v * 0.24 - p.slideAmt * 0.14;
    const height = 1.36 + cam.low;
    const fx = Math.sin(cam.h);
    const fz = -Math.cos(cam.h);
    const shake = v * v * 0.006 + this.game.wobble * 0.02;
    const t = this.time;
    const x = o.px - fx * dist + -fz * cam.side;
    const z = o.pz - fz * dist + fx * cam.side;
    const ground = this.terrain.height(x, z);
    const y = Math.max(cam.y + height, ground + 0.7);
    camera.position.set(x + noise(t * 11, 1) * shake, y + noise(t * 13, 2) * shake, z + noise(t * 12, 3) * shake);
    const pitch = 0.074 - o.g - cam.low * 0.24 - p.slideAmt * 0.085 - (tall ? 0.05 : 0);
    cam.pitch = damp(cam.pitch, pitch, 4, dt);
    camera.rotation.set(cam.pitch + noise(t * 9, 6) * shake * 0.35, -cam.h + noise(t * 8, 7) * shake * 0.3, cam.roll);
    cam.fov = damp(cam.fov, (tall ? 58 : 49) + v * v * 11, 2.5, dt);
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
}

new App().boot().catch((e) => {
  console.error(e);
  $('loading').textContent = `${e.message}`;
});
