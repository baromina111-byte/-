import { clamp, lerp } from './util.js';

/** Everything you hear is synthesised: urethane rumble, wind, slides, passing cars, surf. */
export class Sound {
  constructor() {
    this.on = true;
  }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.out = c.createGain();
    this.out.gain.value = this.on ? 0.8 : 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    this.out.connect(comp).connect(c.destination);
    const len = c.sampleRate * 3;
    const white = c.createBuffer(1, len, c.sampleRate);
    const brown = c.createBuffer(1, len, c.sampleRate);
    const w = white.getChannelData(0);
    const b = brown.getChannelData(0);
    let l = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      l = (l + 0.02 * w[i]) / 1.02;
      b[i] = l * 3.5;
    }
    // fade the loop point so it does not click
    for (let i = 0; i < 2000; i++) {
      const t = i / 2000;
      w[len - 2000 + i] = lerp(w[len - 2000 + i], w[i], t);
      b[len - 2000 + i] = lerp(b[len - 2000 + i], b[i], t);
    }
    this.white = white;
    const layer = (buf, type, freq, q) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(this.out);
      s.start(0, Math.random() * 2);
      return { s, f, g };
    };
    this.wheels = layer(brown, 'lowpass', 300, 0.7);
    this.hiss = layer(white, 'bandpass', 1800, 0.6);
    this.wind = layer(white, 'bandpass', 420, 0.5);
    this.slide = layer(white, 'bandpass', 1350, 5.5);
    this.scrape = layer(white, 'highpass', 2600, 0.7);
    this.sea = layer(brown, 'bandpass', 260, 0.4);
    this.dirt = layer(brown, 'highpass', 160, 0.5);
    this.jet = layer(white, 'bandpass', 520, 1.1);
  }

  mute(v) {
    this.on = !v;
    if (this.ctx) this.out.gain.setTargetAtTime(v ? 0 : 0.8, this.ctx.currentTime, 0.08);
  }

  suspend() {
    this.ctx?.suspend();
  }

  update(p, sea, off, time) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const v = clamp(p.v / 24, 0, 1.1);
    const set = (n, g, f) => {
      n.g.gain.setTargetAtTime(g, t, 0.06);
      if (f) n.f.frequency.setTargetAtTime(f, t, 0.08);
    };
    const down = p.air ? 0 : 1;
    set(this.wheels, 0.75 * down * Math.min(1, v * 2.2) * (1 - 0.3 * p.slideAmt), 110 + v * 520);
    set(this.jet, 0.5 * p.fire, 420 + 900 * p.fire * v);
    set(this.hiss, 0.05 * v * v, 900 + v * 1900);
    set(this.wind, 0.34 * v * v * (1 - 0.35 * p.tuck), 260 + v * 620 + 60 * Math.sin(time * 1.7));
    const sl = p.slideAmt * clamp(p.v / 12);
    set(this.slide, 0.55 * sl * (0.85 + 0.15 * Math.sin(time * 37)), 820 + v * 900 + 90 * Math.sin(time * 23));
    set(this.scrape, 0.07 * sl);
    set(this.sea, 0.20 * sea * (0.7 + 0.3 * Math.sin(time * 0.45)), 240 + 90 * Math.sin(time * 0.45));
    set(this.dirt, 0.8 * off * down * Math.min(1, v * 2));
  }

  /** Short filtered burst: a car going by, a tumble, a score. */
  burst(freq0, freq1, dur, gain, type = 'bandpass', q = 0.8) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.white;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq0, t);
    f.frequency.exponentialRampToValueAtTime(freq1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random(), dur + 0.05);
  }

  tone(freq, dur, gain, delay = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  car() {
    this.burst(760, 210, 0.75, 0.55);
  }

  close() {
    this.tone(660, 0.16, 0.10);
    this.tone(990, 0.22, 0.09, 0.07);
  }

  pop() {
    this.burst(2600, 500, 0.09, 0.85, 'bandpass', 1.2);
    this.burst(320, 90, 0.12, 0.9, 'lowpass');
  }

  land(k) {
    this.burst(260 + 200 * k, 60, 0.22, 0.45 + 0.6 * k, 'lowpass');
    this.burst(1700, 600, 0.10, 0.25 + 0.3 * k);
  }

  bump() {
    this.burst(420, 80, 0.2, 0.7, 'lowpass');
  }

  splash() {
    this.burst(500, 2600, 0.8, 0.7, 'bandpass', 0.5);
  }

  trick(big) {
    this.tone(587, 0.12, 0.08);
    this.tone(880, 0.16, 0.08, 0.05);
    if (big) this.tone(1175, 0.3, 0.09, 0.11);
  }

  sock() {
    [784, 988, 1319].forEach((f, i) => this.tone(f, 0.22, 0.10, i * 0.06));
  }

  gate() {
    this.tone(740, 0.14, 0.10);
  }

  crash() {
    this.burst(900, 90, 0.7, 0.9, 'lowpass');
    this.burst(2400, 700, 0.35, 0.3);
  }

  finish() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 0.11, i * 0.11));
  }
}
