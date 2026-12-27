import * as THREE from 'three';
import { Track } from './track.js';
import { Terrain } from './terrain.js';
import { buildRoad } from './road.js';
import { buildOcean } from './ocean.js';
import { buildProps, buildRocks } from './props.js';
import { Foliage } from './foliage.js';
import { Rider } from './rider.js';
import { Post } from './post.js';
import { settlePlaces } from './places.js';
import { Landmarks } from './landmarks.js';
import { Game, pilot, show } from './sim.js';
import { Roam } from './roam.js';
import { Dust } from './dust.js';
import { Meadow } from './meadow.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Hud, T, $, fmtTime, lang } from './hud.js';
import { loadAssets } from './assets.js';
import { Closet } from './closet.js';
import { Ghost, Tape, parse } from './ghost.js';
import { canvas } from './kit.js';
import { WEAR, colours, tidy } from './look.js';
import { SUN, installChunks, makeEnvironment, makeSky, makeSun, shared } from './env.js';
import { arrive, every, first } from './count.js';
import { clamp, damp, lerp, noise, shopLink, smooth, wrapPi } from './util.js';

const params = new URLSearchParams(location.search);
const FOG = 0.00033;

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
    arrive(store);
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
    document.documentElement.lang = lang;
    $('letter').placeholder = T.letter;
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

    const hooks = {
      say: (a, b, c) => this.hud.say(a, b, c),
      touch: () => this.input.touch,
      bail: () => this.sound.crash(),
      respawn: () => {
        this.cut = true;
        this.fade = 0;
      },
      close: () => this.sound.close(),
      finish: (s) => this.finish(s),
      pop: () => {
        this.sound.pop();
        this.puff(0.25);
      },
      land: (l) => {
        const k = clamp((l.impact - 2.5) / 8);
        this.sound.land(k);
        this.thud = Math.max(this.thud, k);
        this.puff(0.2 + k);
      },
      trick: (name, pts, l) => {
        this.sound.trick(pts > 500);
        this.hud.trick(name, pts, l);
      },
      bump: () => this.sound.bump(),
      splash: () => this.sound.splash(),
      sock: (n, all) => {
        this.sound.sock();
        this.hud.sock(n, all);
      },
      shoot: () => this.sound.trick(true),
      quest: (what, q, r) => {
        if (what === 'gate') this.sound.gate();
        else if (what === 'done') this.sound.finish();
        else if (what === 'start') this.sound.trick(true);
        this.hud.quest(what, q, r);
      },
    };
    this.race = new Game(this.track, this.places, hooks);
    this.world = new Roam(this.track, this.terrain, this.places, [...this.solids, ...this.foliage.solids(), ...this.landmarks.solids], hooks, store);
    this.game = this.race;
    this.hud = new Hud(this.track, this.places, this.assets.tex.map.image);
    this.sound = new Sound();
    this.sound.on = store.get('sound', true);
    this.input = new Input(canvas, { slide: $('slide'), jump: $('jump'), boost: $('burn') });
    if (this.input.touch) document.body.classList.add('touch');
    this.input.onKey = (code) => this.key(code);
    const p = this.places.spots.find((s) => s.id === 'plaza');
    const door = this.terrain.pads.find((q) => q.id === 'plaza');
    this.closet = new Closet(this, { x: door.x + 4.6, y: this.world.floor(door.x + 4.6, door.z - 17, {}), z: door.z - 17, h: p.h + Math.PI });
    this.wear();
    this.friend = parse(location.hash);
    this.menu();
    this.scale = 1;
    this.fade = 0;
    this.time = 0;
    this.thud = 0;
    this.rise = 0;
    this.mixC = {};
    this.cam = { h: 0, x: 0, y: 0, z: 0, roll: 0, pitch: 0, fov: 52, init: false };
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause(true);
    });
    this.resize();
    this.title();
    if (this.friend) this.duel();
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
    this.places = settlePlaces(this.track, this.terrain);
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
    this.landmarks = new Landmarks(this.track, this.terrain, this.places, { socks: tex.socks.image, dirt: tex.dirt, ...Object.fromEntries(WEAR.socks.map((k) => [k.id, tex[`sock-${k.id}`]])) });
    scene.add(props.group, this.rocks.group, this.landmarks.group);
    bar(0.86);
    await rest();
    this.foliage = new Foliage(this.track, this.terrain, this.assets, quality);
    this.solids = [...props.solids, ...this.rocks.solids];
    this.meadow = new Meadow(this.foliage, this.terrain, quality);
    this.dust = new Dust();
    scene.add(this.foliage.group, this.meadow.group, this.dust.mesh);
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
    this.shade = new Rider({ rider: this.assets.riderLo, board: this.assets.board }, { ghost: true, mask: '0.12' });
    this.shade.root.visible = false;
    // an arrow over the ghost, which is only a few pixels tall a long way ahead
    const arrow = canvas(64, 64, (g) => {
      g.beginPath();
      g.moveTo(8, 14);
      g.lineTo(32, 26);
      g.lineTo(56, 14);
      g.lineTo(32, 54);
      g.closePath();
      g.fillStyle = '#5fe6ff';
      g.strokeStyle = '#0b3a46';
      g.lineWidth = 5;
      g.lineJoin = 'round';
      g.stroke();
      g.fill();
    });
    this.arrow = new THREE.Sprite(new THREE.SpriteMaterial({ map: arrow, depthWrite: false, fog: false }));
    this.arrow.visible = false;
    scene.add(this.shade.root, this.arrow);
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
    $('roam').onclick = () => this.explore();
    $('again').onclick = () => this.play();
    $('home').onclick = () => this.title();
    $('resume').onclick = () => this.pause(false);
    $('restart').onclick = () => (this.game.roam ? this.explore() : this.play());
    $('leave').onclick = () => {
      this.pause(false);
      this.title();
    };
    for (const id of ['dress', 'dress2']) $(id).onclick = () => this.fitting(true);
    $('worn').onclick = () => this.fitting(false);
    for (const id of ['rival', 'dare']) $(id).onclick = () => this.duel();
    $('fight').onclick = () => this.play();
    $('send').onclick = () => this.send();
    $('back').onclick = () => this.title();
    $('letter').oninput = () => {
      this.friend = parse($('letter').value);
      this.letter();
    };
    $('map').onclick = () => this.atlas(true);
    $('shut').onclick = () => this.atlas(false);
    for (const [id, place] of [['door', 'plaza'], ['till', 'closet']]) {
      $(id).href = shopLink(place);
      $(id).onclick = () => every(`shop-${place}`);
    }
    $('atlas').onclick = (e) => {
      const spot = this.hud.spotAt(e);
      if (!spot) return;
      this.atlas(false);
      this.world.travel(spot);
    };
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
    if (code === 'KeyM' && m === 'ride' && this.game.roam && (!this.paused || this.open)) {
      this.atlas(!this.open);
      return;
    }
    if (code === 'Escape' && m === 'closet') return void this.fitting(false);
    if (code === 'Escape' && m === 'duel') return void this.title();
    if (code === 'Escape' || code === 'KeyP') {
      if (this.open) this.atlas(false);
      else if (m === 'ride') this.pause(!this.paused);
      return;
    }
    if (code === 'KeyB' && m === 'ride' && !this.paused && this.near) $('door').click();
    if (code === 'KeyR' && m === 'ride' && !this.paused) {
      if (this.game.roam) this.world.respawn();
      else this.play();
    }
    if (code === 'Enter' && m === 'title') this.explore();
    if (code === 'Space' && m === 'title') this.play();
    if ((code === 'Space' || code === 'Enter') && m === 'done') this.play();
  }

  mode(m) {
    document.body.dataset.mode = m;
  }

  title() {
    this.mode('title');
    document.body.classList.remove('roam');
    this.input.free = false;
    this.tape = this.ghost = null;
    this.paused = false;
    const g = (this.game = this.race);
    g.reset();
    g.state = 'demo';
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
    $('best').textContent = [best ? `${T.best}  ${best}` : '', this.world.got.size ? `${T.socks}  ${this.world.got.size}/${this.places.socks.length}` : ''].filter(Boolean).join('   ');
  }

  play() {
    first('race');
    this.begin(this.race);
    this.race.start();
    this.tape = new Tape();
    // a friend's race if there is one, otherwise your own best
    const run = this.friend ?? parse(store.get('run', ''));
    this.ghost = run && new Ghost(run, this.race);
    if (run) {
      this.shade.paint(colours(run.look));
      this.hud.say(this.friend ? T.friend : T.own, fmtTime(run.time), 'hint');
    }
  }

  /** Put something on, or dress in what was worn last time. */
  wear(kind, i) {
    this.look = tidy(store.get('look', []));
    if (kind !== undefined) {
      this.look[kind] = i;
      store.set('look', this.look);
    }
    this.rider.paint(colours(this.look));
  }

  /** The wardrobe, from the title or in the middle of a ride. */
  fitting(v) {
    if (v) {
      this.from = { mode: document.body.dataset.mode, paused: this.paused };
      document.body.classList.remove('paused');
      this.mode('closet');
      this.closet.open();
      this.fade = 0;
      this.lastT = performance.now();
      return;
    }
    this.closet.on = false;
    this.cut = true;
    this.mode(this.from.mode);
    if (this.from.paused) {
      this.step(0.001);
      this.fade = 1;
      this.step(0.001);
      document.body.classList.add('paused');
    } else this.title();
  }

  /** Race against somebody's record: paste theirs, send yours. */
  duel() {
    this.title();
    this.mode('duel');
    $('letter').value = this.friend?.code ?? '';
    this.letter();
  }

  letter(note) {
    const own = parse(store.get('run', ''));
    const text = $('letter').value.trim();
    const run = this.friend ?? own;
    $('odds').textContent = note ?? (text && !this.friend ? T.badLetter : this.friend ? `${T.friend}  ${fmtTime(run.time)}   ${run.score}` : own ? `${T.own}  ${fmtTime(own.time)}   ${own.score}` : T.noRun);
    $('send').disabled = !own;
  }

  async send() {
    const own = parse(store.get('run', ''));
    if (!own) return;
    every('dare');
    // a link only helps where the game has an address of its own
    const open = window.top === window && location.protocol.startsWith('http');
    const text = `${T.dareText.replace('{t}', fmtTime(own.time))}\n${open ? `${location.origin}${location.pathname}#` : ''}${own.code}`;
    try {
      if (navigator.share && phone) {
        await navigator.share({ text });
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.letter(T.copied);
    } catch {
      const box = $('letter');
      this.friend = null;
      box.value = text;
      box.focus();
      box.select();
      this.letter(T.copyIt);
    }
  }

  /** Free ride over the whole map. */
  explore(at = 'summit') {
    first('roam');
    this.begin(this.world);
    this.world.start(this.places.spots.find((s) => s.id === at));
    this.hud.say(T.free, this.input.touch ? T.freeTouch : T.freeKeys, 'hint');
  }

  begin(game) {
    this.sound.start();
    this.paused = false;
    document.body.classList.remove('paused');
    document.body.classList.toggle('roam', !!game.roam);
    this.input.free = !!game.roam;
    this.game = game;
    this.tape = this.ghost = null;
    game.reset();
    this.hud.clear();
    this.cut = true;
    this.fade = 0;
    this.mode('ride');
  }

  /** The big map; the ride waits meanwhile. */
  atlas(v) {
    if (!this.game.roam || document.body.dataset.mode !== 'ride' || !!this.open === v || (v && this.paused)) return;
    this.open = v;
    this.paused = v;
    document.body.classList.toggle('atlas', v);
    if (v) {
      this.sound.suspend();
      this.hud.drawAtlas(this.world);
    } else {
      this.sound.start();
      this.lastT = performance.now();
    }
  }

  /** Dust around the wheels, coloured by the ground. */
  puff(k) {
    const o = this.where(this.game.p);
    const warm = { trail: 1, grass: 0.55, sand: 0.35, rock: 0.4 }[this.game.p.kind] ?? 0.1;
    this.dust.ring(o.x, o.y, o.z, k, warm);
  }

  pause(v) {
    if (document.body.dataset.mode !== 'ride' || !!this.paused === v || this.open) return;
    this.paused = v;
    document.body.classList.toggle('paused', v);
    if (v) this.sound.suspend();
    else {
      this.sound.start();
      this.lastT = performance.now();
    }
  }

  finish(s) {
    first('finish');
    this.sound.finish();
    const best = store.get('best', 0);
    const record = s.score > best;
    const own = parse(store.get('run', ''));
    const code = this.tape.code({ time: s.time, score: s.score, look: this.look, p: this.race.p });
    if (!own || s.time < own.time) store.set('run', code);
    const gap = this.ghost ? this.ghost.run.time - s.time : 0;
    $('versus').textContent = this.ghost ? (gap >= 0 ? (this.friend ? T.won : T.wonOwn) : this.friend ? T.lost : T.lostOwn).replace('{t}', Math.abs(gap).toFixed(1)) : '';
    if (record) store.set('best', s.score);
    const rows = [[T.time, fmtTime(s.time)], [T.top, `${Math.round(s.top)} mph`], [T.slide, `${Math.round(s.longest)} ft`], [T.air, `${s.air.toFixed(1)} s`], [T.tricks, s.tricks], [T.close, s.close], [T.bails, s.bails]];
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
      if (this.game.state === 'finish' && !this.game.roam) this.mode('done');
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
    if (this.paused && !this.closet.on) return;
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
    this.rider.root.visible = true;
    for (const c of this.crew) c.root.visible = !this.closet.on;
    this.shade.root.visible = !!this.ghost && !this.closet.on;
    this.arrow.visible = false;
    if (this.closet.on) {
      for (const c of this.carPool) c.obj.visible = false;
      this.closet.update(dt);
      this.fade = damp(this.fade, 1, 5, dt);
      this.draw(dt);
      return;
    }
    let input = this.input.read(dt);
    if (g.state === 'demo') {
      const jump = g.jumps.find((j) => j.s > g.p.s && j.s < g.p.s + 75);
      input = { ...pilot(this.track, g.p, jump ? jump.d : 1.1 + 1.3 * noise(g.p.s * 0.012, 4), [...g.cars, ...g.blocks], 0.98), ...(g.p.air ? show(g.p, 1) : {}) };
      if (g.p.s > this.track.finish - 30) this.title();
    }
    const sub = Math.max(1, Math.ceil(dt / 0.02));
    for (let i = 0; i < sub; i++) {
      g.update(dt / sub, input);
      if (this.tape && (g.state === 'run' || g.state === 'bail')) this.tape.add(g);
    }
    if (this.ghost) {
      const { run, r } = this.ghost;
      this.after = g.state === 'finish' ? this.after + dt : 0;
      this.ghost.update(dt, g.time + this.after);
      this.pose(this.shade, r, dt);
      this.shade.root.visible = Math.abs(r.s - g.p.s) > 1.1 && g.time + this.after < run.time + 2;
      const far = r.s - g.p.s;
      this.arrow.visible = this.shade.root.visible && far > 4;
      const big = 0.35 + clamp(far, 0, 160) * 0.036;
      this.arrow.scale.setScalar(big);
      this.arrow.position.copy(this.shade.root.position);
      this.arrow.position.y += 2.1 + big * 0.5 + Math.sin(this.time * 4) * 0.06;
      this.hud.gap(g.state === 'finish' ? null : g.time - this.ghost.when(g.p.s), r.s);
    } else this.hud.gap(null);
    this.smoke(dt, g);
    this.pose(this.rider, g.p, dt, g);
    g.rivals.forEach((r, i) => this.pose(this.crew[i], r, dt));
    this.placeCars(dt);
    this.film(dt);
    this.fade = damp(this.fade, g.state === 'bail' && g.bailT > 1.45 ? 0 : 1, g.state === 'bail' ? 9 : 4, dt);
    if (document.body.dataset.mode === 'ride') this.hud.update(g, dt);
    // in front of the shop on the plaza, slow enough to look at it
    const near = !!g.roam && g.state === 'run' && !g.quest && !g.p.air && this.landmarks.atShop(g.p) && g.p.v < (this.near ? 12 : 9);
    if (near !== this.near) {
      this.near = near;
      $('door').classList.toggle('near', near);
      $('door').tabIndex = near ? 0 : -1;
    }
    const o = this.track.mix(g.p.s, {});
    this.sound.update(g.p, g.roam ? 1 - smooth(20, 260, g.o.coast) : o.b + 0.25 * o.a, this.game.wobble, this.time);
    this.draw(dt);
  }

  draw(dt) {
    this.landmarks.update(this.time, this.camera.position, this.game.roam ? this.world : null);
    this.foliage.update(this.camera.position);
    this.meadow.update(this.camera.position, dt, !!this.game.roam, this.jumped);
    this.jumped = false;
    this.dust.update(dt, this.renderer.domElement.height);
    this.rocks.update(this.camera.position, [2, 10, 45][quality.level]);
    this.sky.position.copy(this.camera.position);
    this.ocean.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.sun.target?.updateMatrixWorld?.();
    this.post.mFinal.uniforms.uFade.value = this.fade;
    this.post.fire = this.game.p.fire;
    const facing = this.camera.getWorldDirection(new THREE.Vector3()).dot(SUN);
    this.exposure = damp(this.exposure ?? 1, lerp(1.62, 0.80, smooth(-0.1, 0.95, facing)), 2.5, dt);
    this.renderer.info.reset();
    this.post.render(this.scene, this.camera, dt, this.time, this.exposure);
  }

  /** Simulation state -> body language. */
  pose(rider, r, dt, game) {
    const o = this.where(r);
    const root = rider.root;
    root.position.set(o.x, o.y, o.z);
    root.rotation.order = 'YXZ';
    // nose up off the lip, level at the top, down again to meet the slope
    rider.nose = damp(rider.nose ?? 0, r.air ? Math.atan2(r.vy, Math.max(7, r.v)) * 0.62 : r.free ? 0 : Math.atan(r.ramp ? r.vy / Math.max(r.v, 1) : 0), r.air ? 7 : 16, dt);
    root.rotation.set(o.pitch - rider.nose, Math.PI - (o.h + r.spin), o.roll);
    const lat = r.lat / 9.81;
    const carve = clamp(Math.abs(lat) * 1.9);
    const s = r.slideAmt;
    const w = { stand: 0, tuck: 0, left: 0, right: 0, slideL: 0, slideR: 0, push: 0, air: 0, grab: 0, land: 0 };
    w[r.slideDir < 0 ? 'slideL' : 'slideR'] = s;
    const left = 1 - s;
    const tuck = r.tuck * (1 - 0.75 * smooth(0.35, 0.7, Math.abs(lat)));
    w.tuck = left * tuck;
    w[lat < 0 ? 'left' : 'right'] = left * (1 - tuck) * carve;
    w.stand = left * (1 - tuck) * (1 - carve);
    const c = { weights: w, speed: r.v, rate: s > 0.1 ? 9 : 6.5 };
    const push = r.push > 0.02 && !r.air ? r.push : game?.pushing > 0 && game.state === 'run' ? Math.min(1, game.pushing * 6) : 0;
    c.pushing = push > 0.3;
    if (push > 0) {
      for (const k in w) w[k] *= 1 - push;
      w.push = push;
      const ph = this.time * 6.2;
      c.pushFoot = new THREE.Vector3(-0.23, 0.09 + Math.max(0, Math.sin(ph)) * 0.16, 0.02 - Math.cos(ph) * 0.34);
      c.pushTilt = Math.cos(ph) * 0.35;
    }
    // off the ground, and the soft knees after it
    rider.up = damp(rider.up ?? 0, r.air && r.airT > 0.02 ? 1 : 0, r.air ? 14 : 10, dt);
    const soft = r.air ? 0 : clamp(r.land * 1.2);
    for (const k in w) w[k] *= (1 - rider.up) * (1 - soft);
    w.air = rider.up * (1 - r.grab);
    w.grab = rider.up * r.grab;
    w.land = (1 - rider.up) * soft;
    c.grab = rider.up * smooth(0.35, 0.9, r.grab);
    if (rider.up > 0.05 || soft > 0.05) c.rate = 11;
    c.lean = -Math.atan(lat) * 0.92 * (1 - 0.45 * s) - clamp(r.spinV * 0.03, -0.25, 0.25) * rider.up;
    c.boardYaw = -r.slideDir * s * 0.92 - clamp(r.kappa * 2, -0.12, 0.12);
    c.boardRoll = Math.atan(lat) * 0.3 * (1 - s) + r.slideDir * s * 0.1;
    c.look = r.free ? clamp(-r.kappa * 7, -0.7, 0.7) : clamp(-this.track.headingTo(r.s, ...this.ahead(r.s, 16)) + r.psi, -0.7, 0.7);
    c.look = clamp(c.look - r.spinV * 0.12 * rider.up, -1, 1);
    if (game?.state === 'bail') {
      const t = Math.min(1, game.bailT * 2.6);
      w[r.d > 0 ? 'slideR' : 'slideL'] = 1;
      c.lean = (r.d > 0 ? -1 : 1) * t * 0.95;
      root.position.y -= t * 0.16;
      root.rotation.y += Math.sin(t * 1.6) * 1.1 * (r.d > 0 ? -1 : 1);
    }
    rider.update(dt, c);
  }

  /** World position and tilt of a rider, on the road or anywhere else. */
  where(r) {
    if (r.free) return { x: r.x, y: r.y, z: r.z, h: r.h, pitch: r.pitch, roll: r.roll };
    const o = this.track.point(r.s, r.d, {});
    return { x: o.px, y: o.py + r.y, z: o.pz, h: o.h + r.psi, pitch: Math.atan(o.g), roll: -Math.atan(o.bank) };
  }

  /** Smoke of sliding wheels, dirt off the road. */
  smoke(dt, g) {
    this.thud = damp(this.thud, 0, 6, dt);
    const p = g.p;
    if (p.air || g.state === 'bail') return;
    const rough = p.free ? { trail: 0.7, grass: 0.45, sand: 1, rock: 0.4 }[p.kind] ?? 0 : g.wobble;
    const rate = p.slideAmt * clamp(p.v / 14) * 26 + rough * clamp((p.v - 3) / 14) * 22;
    if (rate < 1) return;
    const o = this.where(p);
    this.dust.trail(dt, rate, o.x, o.y, o.z, Math.sin(o.h), -Math.cos(o.h), p.v, clamp(rough + 0.05));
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
    if (p.free) {
      // the same view of the same rider, only the road is wherever they go
      o.px = p.x;
      o.pz = p.z;
      const under = this.world.base(p.x, p.z);
      // between two roofs the camera does not dive for the street, and high over a road it stays with the rider
      this.under = this.cut || !p.air ? under : Math.min(p.y, Math.max(under, this.under - 8 * dt, p.y - 3.4));
      o.py = this.under;
    }
    const high = p.free ? p.y - o.py : p.y;
    this.rise = damp(this.rise, Math.min(high, 9), high > this.rise ? 7 : 11, dt);
    const v = clamp(p.v / 22, 0, 1.1);
    const tall = camera.aspect < 1;
    // look where the road goes
    const a = track.at(p.s + 7 + p.v * 0.62, {});
    const tx = a.x + a.rx * p.d * 0.55;
    const tz = a.z + a.rz * p.d * 0.55;
    const want = Math.atan2(tx - o.px, -(tz - o.pz));
    const travel = o.h + p.psi;
    const goal = p.free ? p.h + clamp(p.kappa * (5 + p.v * 0.3), -0.45, 0.45) : want + wrapPi(travel - want) * 0.42;
    if (p.free) {
      const D = 4 + p.v * 0.35;
      // uphill the feet would drop out of the picture, looking down from high up the head
      const steep = p.air ? clamp(0.5 - (p.y - this.world.base(p.x, p.z)) * 0.03, 0.12, 0.5) : 0.5;
      const f = clamp((o.py - this.world.base(p.x + Math.sin(p.h) * D, p.z - Math.cos(p.h) * D)) / D, -0.1, steep);
      cam.fall = this.cut ? f : damp(cam.fall ?? f, f, 4, dt);
      o.g = cam.fall;
    }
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
      this.jumped = true;
      this.rise = 0;
      cam.pitch = 0.074 - o.g;
    }
    cam.h += wrapPi(goal - cam.h) * (1 - Math.exp(-4.6 * dt));
    cam.y = damp(cam.y, o.py, 16, dt);
    const lat = p.lat / 9.81;
    cam.roll = damp(cam.roll, -Math.atan(lat) * 0.20, 3.4, dt);
    cam.side = damp(cam.side, clamp(lat, -1, 1) * 0.42 + p.slideDir * p.slideAmt * 0.16, 2.6, dt);
    cam.low = damp(cam.low, p.slideAmt * 0.26 - p.tuck * 0.02 + (p.free ? 0.45 : track.mix(p.s, this.mixC).b * 0.75), 2, dt);
    const dist = (tall ? 2.6 : 2.55) + v * 0.24 + (p.free ? 1.15 * (1 - v) : 0) - p.slideAmt * 0.45 + Math.min(2.6, this.rise * 0.62) + p.fire * 0.35;
    const height = 1.36 + cam.low;
    const fx = Math.sin(cam.h);
    const fz = -Math.cos(cam.h);
    const shake = v * v * 0.006 + this.game.wobble * 0.02 * clamp(p.v / 8) + this.thud * 0.05 + p.fire * 0.006;
    const t = this.time;
    let y = cam.y + height + this.rise * 0.86 - this.thud * 0.16;
    let x;
    let z;
    for (const k of [1, 0.7, 0.45, 0.25]) {
      x = o.px - fx * dist * k - fz * cam.side;
      z = o.pz - fz * dist * k + fx * cam.side;
      const ground = p.free ? this.world.base(x, z) : this.terrain.height(x, z);
      // a house in the way: come closer instead of climbing onto it
      if (p.free && this.world.b.ramp && ground > y + 1.6 && k > 0.3) continue;
      y = Math.max(y, ground + 0.7);
      break;
    }
    camera.position.set(x + noise(t * 11, 1) * shake, y + noise(t * 13, 2) * shake, z + noise(t * 12, 3) * shake);
    const pitch = 0.074 - o.g - cam.low * 0.24 - p.slideAmt * 0.13 - (tall ? 0.05 : 0) - Math.min(0.08, this.rise * 0.018);
    cam.pitch = damp(cam.pitch, pitch, 4, dt);
    camera.rotation.set(cam.pitch + noise(t * 9, 6) * shake * 0.35, -cam.h + noise(t * 8, 7) * shake * 0.3, cam.roll);
    cam.fov = damp(cam.fov, (tall ? 58 : 49) + v * v * 11 + p.fire * 11 + Math.min(6, this.rise * 1.6), p.fire > 0.5 ? 5 : 2.5, dt);
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
}

new App().boot().catch((e) => {
  console.error(e);
  $('loading').textContent = `${e.message}`;
});
