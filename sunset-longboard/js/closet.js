import { KINDS, WEAR } from './look.js';
import { $, T, lang } from './hud.js';
import { clamp, damp, wrapPi } from './util.js';

// Where the camera stands for each kind: distance, height of the camera and of what it looks at, side (0 = behind).
const VIEW = {
  socks: { dist: 1.25, y: 0.52, at: 0.24, yaw: 2.25, fov: 40 },
  shirt: { dist: 1.95, y: 1.45, at: 1.16, yaw: 0.32, fov: 40 },
  helmet: { dist: 1.45, y: 1.78, at: 1.56, yaw: 0.75, fov: 38 },
  wheels: { dist: 1.35, y: 0.42, at: 0.12, yaw: 1.45, fov: 38 },
};

/** Changing clothes in front of the shop. */
export class Closet {
  constructor(app, spot) {
    this.app = app;
    this.spot = spot;
    this.tab = 'socks';
    this.turn = 0;
    this.cam = null;
    const surface = $('view');
    surface.addEventListener('pointermove', (e) => {
      if (this.on && e.buttons) this.turn -= (e.movementX || 0) * 0.011;
    });
  }

  open() {
    this.on = true;
    this.cam = null;
    this.turn = 0;
    this.draw();
  }

  /** Is this colour won yet? */
  free(kind, item) {
    const { world, places } = this.app;
    const n = kind === 'wheels' ? places.quests.filter((q) => world.medals[q.id]?.rank < 3).length : world.got.size;
    return n >= (item.need ?? 0);
  }

  draw() {
    const { app } = this;
    $('tabs').replaceChildren(...KINDS.map((k) => {
      const b = Object.assign(document.createElement('button'), { textContent: T.wear[k] });
      b.setAttribute('aria-pressed', String(k === this.tab));
      b.onclick = () => {
        this.tab = k;
        this.turn = 0;
        this.draw();
      };
      return b;
    }));
    const kind = KINDS.indexOf(this.tab);
    $('note').textContent = this.tab === 'socks' ? `${T.real} ${T.turn}` : T.turn;
    $('rack').className = this.tab === 'socks' ? 'photos' : '';
    $('rack').replaceChildren(...WEAR[this.tab].map((item, i) => {
      const b = document.createElement('button');
      const free = this.free(this.tab, item);
      if (item.id) b.append(Object.assign(new Image(), { src: `assets/tex/sock-${item.id}.webp`, alt: '' }));
      else {
        const dot = document.createElement('i');
        dot.style.background = `#${item.color.toString(16).padStart(6, '0')}`;
        b.append(dot);
      }
      b.append(Object.assign(document.createElement('b'), { textContent: item[lang] }));
      if (!free) b.append(Object.assign(document.createElement('span'), { textContent: (this.tab === 'wheels' ? T.needMedals : T.needSocks).replace('{n}', item.need) }));
      b.disabled = !free;
      b.setAttribute('aria-pressed', String(app.look[kind] === i));
      b.onclick = () => {
        app.wear(kind, i);
        this.draw();
      };
      return b;
    }));
  }

  update(dt) {
    const { app, spot } = this;
    const r = (this.body ??= { ...app.race.spawn(0, 0, 0, 0), free: true, ...spot, pitch: 0, roll: 0, push: 0, kind: 'pad' });
    app.pose(app.rider, r, dt);
    const v = VIEW[this.tab];
    const c = (this.cam ??= { ...v });
    for (const k of ['dist', 'y', 'at', 'fov']) c[k] = damp(c[k], v[k], 5, dt);
    c.yaw += wrapPi(v.yaw + this.turn - c.yaw) * (1 - Math.exp(-7 * dt));
    const { camera } = app;
    const tall = camera.aspect < 1;
    const far = c.dist * (tall ? 1.25 : 1);
    // yaw 0 stands behind the rider and looks the way they ride
    const h = spot.h + c.yaw;
    camera.position.set(spot.x - Math.sin(h) * far, spot.y + c.y, spot.z + Math.cos(h) * far);
    camera.fov = tall ? c.fov * 1.3 : c.fov;
    // the panel covers one side: keep the rider in the middle of the rest
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const aside = tall ? 0 : Math.atan(half * camera.aspect * clamp(innerWidth > 900 ? 0.34 : 0.42));
    const lower = tall ? Math.atan(half * 0.4) : 0;
    camera.rotation.set(Math.atan2(c.at - c.y, far) - lower, -h - aside, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
}
