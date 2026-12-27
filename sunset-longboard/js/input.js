import { clamp, damp } from './util.js';

/** Keyboard, touch and gamepad folded into {steer, tuck, slide, jump, hold, boost}. */
export class Input {
  constructor(surface, buttons) {
    this.keys = new Set();
    this.steer = 0;
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.drag = null;
    this.held = { slide: false, tuck: false, jump: false, boost: false };
    this.hit = false; // jump pressed since the last frame
    this.free = false; // free ride: thumbs push along by themselves
    this.idle = 0;
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('textarea') && e.code !== 'Escape') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey?.(e.code);
      if (!e.repeat && (e.code === 'KeyX' || e.code === 'KeyJ')) this.hit = true;
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      for (const n in this.held) this.held[n] = false;
      this.drag = null;
    });
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') this.setTouch(true);
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, v: 0 };
      surface.setPointerCapture?.(e.pointerId);
    });
    surface.addEventListener('pointermove', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const span = clamp(innerWidth * 0.17, 54, 120);
      let v = (e.clientX - this.drag.x) / span;
      // let the anchor trail the finger so a change of direction answers at once
      if (Math.abs(v) > 1) {
        this.drag.x = e.clientX - Math.sign(v) * span;
        v = Math.sign(v);
      }
      this.drag.v = v;
    });
    const end = (e) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    for (const [name, el] of Object.entries(buttons)) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.setTouch(e.pointerType !== 'mouse');
        this.held[name] = true;
        if (name === 'jump') this.hit = true;
        el.setPointerCapture?.(e.pointerId);
        el.classList.add('on');
      });
      const up = () => {
        this.held[name] = false;
        el.classList.remove('on');
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  setTouch(on) {
    if (on && !this.touch) {
      this.touch = true;
      document.body.classList.add('touch');
    }
  }

  read(dt) {
    const k = this.keys;
    let x = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let tuck = k.has('ArrowUp') || k.has('KeyW');
    let slide = k.has('Space') || k.has('ArrowDown') || k.has('KeyS');
    let boost = k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyC') || this.held.boost;
    let hold = k.has('KeyX') || k.has('KeyJ') || this.held.jump;
    if (this.drag) x = Math.sign(this.drag.v) * Math.pow(Math.abs(this.drag.v), 1.25);
    const pad = navigator.getGamepads?.()[0];
    if (pad) {
      if (Math.abs(pad.axes[0]) > 0.12) x = pad.axes[0];
      const on = (i) => !!pad.buttons[i]?.pressed;
      slide ||= on(1) || on(7);
      tuck ||= on(5) || on(6) || on(12);
      boost ||= on(2);
      if (on(0) && !this.padJump) this.hit = true;
      this.padJump = on(0);
      hold ||= on(0);
    }
    slide ||= this.held.slide;
    // with thumbs, tucking happens by itself on the straights
    this.idle = Math.abs(x) < 0.22 && !slide ? this.idle + dt : 0;
    if (this.touch) tuck ||= this.held.tuck || this.idle > 0.45 || (this.free && !slide && Math.abs(x) < 0.8);
    this.steer = damp(this.steer, x, Math.abs(x) > Math.abs(this.steer) ? 8 : 11, dt);
    const jump = this.hit;
    this.hit = false;
    return { steer: this.steer, tuck, slide, jump, hold, boost };
  }
}
