import { clamp } from './util.js';
import { MPH } from './sim.js';

const TEXT = {
  en: {
    tag: 'Three miles of coast road. One board. No brakes.', start: 'Drop in', again: 'Ride again', load: 'Paving the road',
    keys: [['← →', 'carve'], ['↑', 'tuck, go faster'], ['Space', 'slide, slow down']],
    thumbs: [['Drag', 'carve left and right'], ['Straight', 'tucks by itself'], ['SLIDE', 'hold to slow down']],
    done: 'Bottom of the hill', time: 'Time', score: 'Score', best: 'Best', top: 'Top speed', slide: 'Longest slide', close: 'Close passes', bails: 'Bails',
    paused: 'Paused', resume: 'Keep riding', restart: 'Restart', quality: 'Graphics', sound: 'Sound', q: ['Low', 'Medium', 'High'], on: 'On', off: 'Off', record: 'New best run',
    nogl: 'This browser cannot start WebGL 2, which the game needs. Try the latest Chrome, Safari or Samsung Internet.',
  },
  ko: {
    tag: '해질녘 해안도로 3.2km. 브레이크는 없습니다.', start: '출발', again: '다시 타기', load: '도로를 까는 중',
    keys: [['← →', '방향'], ['↑', '웅크려 가속'], ['Space', '슬라이드로 감속']],
    thumbs: [['드래그', '좌우로 방향'], ['직선', '자동으로 웅크려 가속'], ['SLIDE', '길게 눌러 감속']],
    done: '언덕 끝', time: '기록', score: '점수', best: '최고 점수', top: '최고 속도', slide: '최장 슬라이드', close: '아슬아슬 추월', bails: '넘어진 횟수',
    paused: '일시정지', resume: '계속 타기', restart: '처음부터', quality: '그래픽', sound: '소리', q: ['낮음', '보통', '높음'], on: '켜짐', off: '꺼짐', record: '최고 기록 달성',
    nogl: '이 브라우저에서는 게임에 필요한 WebGL 2를 켤 수 없습니다. 최신 크롬, 사파리, 삼성 인터넷에서 열어 주세요.',
  },
};
export const lang = (navigator.language || 'en').toLowerCase().startsWith('ko') ? 'ko' : 'en';
export const T = TEXT[lang];
export const $ = (id) => document.getElementById(id);

export const fmtTime = (t) => {
  const m = Math.floor(t / 60);
  return m > 0 ? `${m}:${(t % 60).toFixed(1).padStart(4, '0')}` : t.toFixed(1);
};

export class Hud {
  constructor(track) {
    this.track = track;
    this.map = $('map');
    this.g = this.map.getContext('2d');
    this.last = {};
    this.sayT = 0;
  }

  set(id, v) {
    if (this.last[id] === v) return;
    this.last[id] = v;
    $(id).textContent = v;
  }

  say(title, sub, kind) {
    const el = kind === 'close' ? $('pop') : $('msg');
    el.innerHTML = '';
    const a = document.createElement('b');
    a.textContent = title;
    const b = document.createElement('span');
    b.textContent = sub;
    el.append(a, b);
    el.className = `show ${kind}`;
    clearTimeout(el.timer);
    el.timer = setTimeout(() => el.classList.remove('show'), kind === 'hint' ? 2300 : 1400);
  }

  clear() {
    $('msg').classList.remove('show');
    $('pop').classList.remove('show');
  }

  update(game, dt) {
    const p = game.p;
    this.set('time', fmtTime(game.time));
    this.set('speed', String(Math.round(p.v * MPH)));
    this.set('score', Math.round(game.shown).toLocaleString('en-US').replace(/,/g, ''));
    const c = game.combo;
    const el = $('combo');
    el.classList.toggle('show', !!c && c.ft > 6);
    el.classList.toggle('bank', !!c && !c.live);
    if (c) {
      this.set('ft', `${Math.round(c.ft)} ft`);
      this.set('pts', `+${c.pts}`);
    }
    this.acc = (this.acc ?? 1) + dt;
    if (this.acc > 1 / 30) {
      this.acc = 0;
      this.drawMap(game);
    }
  }

  /** The road ahead as a bare line, red where it bites. */
  drawMap(game) {
    const { g, map, track } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = map.clientWidth;
    const h = map.clientHeight;
    if (!w) return;
    if (map.width !== Math.round(w * dpr)) {
      map.width = Math.round(w * dpr);
      map.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const p = game.p;
    const o = track.at(p.s, {});
    const c = Math.cos(-o.h);
    const s = Math.sin(-o.h);
    const k = h / 330;
    const pts = [];
    for (let q = -45; q <= 340; q += 5) {
      const a = p.s + q;
      if (a < 0 || a > track.length) continue;
      const i = Math.floor(a);
      const dx = track.x[i] - o.x;
      const dz = track.z[i] - o.z;
      pts.push([w * 0.5 + (dx * c - dz * s) * k, h * 0.84 + (dx * s + dz * c) * k, game.danger(a), q]);
    }
    g.lineCap = g.lineJoin = 'round';
    const stroke = (from, to, style, width) => {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      for (let i = from; i <= to; i++) i === from ? g.moveTo(pts[i][0], pts[i][1]) : g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    };
    stroke(0, pts.length - 1, 'rgba(0,0,0,0.38)', 5.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pts[i][2];
      const fade = clamp((340 - pts[i][3]) / 90);
      const col = d > 0.62 ? `rgba(255,72,48,${fade})` : d > 0.2 ? `rgba(255,196,64,${fade})` : `rgba(255,255,255,${0.95 * fade})`;
      stroke(i, i + 1, col, 2.6);
    }
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    const y = h * 0.84;
    g.moveTo(w * 0.5, y - 7);
    g.lineTo(w * 0.5 + 5, y + 5);
    g.lineTo(w * 0.5, y + 2);
    g.lineTo(w * 0.5 - 5, y + 5);
    g.closePath();
    g.stroke();
    g.fill();
  }
}
