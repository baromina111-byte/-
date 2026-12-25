import { MAP, SOCK_COUNT } from './places.js';
import { MPH } from './sim.js';
import { clamp } from './util.js';

const TEXT = {
  en: {
    tag: 'One hill by the sea. Race down it, or ride wherever you like.', start: 'Downhill run', roam: 'Open world', again: 'Ride again', load: 'Paving the road',
    keys: [['← →', 'carve, spin in the air'], ['↑', 'push, tuck'], ['Space', 'slide, grab in the air'], ['X', 'jump'], ['Shift', 'boost'], ['M', 'map']],
    thumbs: [['Drag', 'carve, spin in the air'], ['SLIDE', 'slow down, grab in the air'], ['JUMP', 'hold to go higher'], ['BOOST', 'fills up with tricks']],
    free: 'Open world', freeKeys: 'find {n} pairs of socks. M opens the map', freeTouch: 'find {n} pairs of socks. Tap the map to travel',
    socks: 'Socks', air: 'Longest air', tricks: 'Tricks', menu: 'Main menu', map: 'Map', mapTip: 'Tap a place to ride there', shut: 'Close', gone: 'Challenge left', points: 'pts', sec: ' s', gates: 'gates',
    allSocks: 'All {n} pairs found', allSub: 'your boost never runs out now', medal: ['Gold', 'Silver', 'Bronze', 'Finished'], bestRun: 'new best',
    done: 'Bottom of the hill', time: 'Time', score: 'Score', best: 'Best', top: 'Top speed', slide: 'Longest slide', close: 'Close passes', bails: 'Bails',
    paused: 'Paused', resume: 'Keep riding', restart: 'Restart', quality: 'Graphics', sound: 'Sound', q: ['Low', 'Medium', 'High'], on: 'On', off: 'Off', record: 'New best run',
    shop: 'DAVID & JONATHAN shop', closet: 'Wardrobe', wear: { socks: 'Socks', shirt: 'T-shirt', helmet: 'Helmet', wheels: 'Wheels' }, needSocks: '{n} pairs', needMedals: 'medals: {n}', real: 'The real DAYMOV grip socks.', turn: 'Drag to turn around.',
    duel: 'Race a friend', duelTip: 'Paste a challenge from a friend and their run rides along as a ghost. Or send yours.', fight: 'Start the race', send: 'Send my run', dare: 'Challenge a friend', letter: 'Paste the message here',
    friend: "Friend's run", own: 'My best run', noRun: 'No run saved yet. Finish the downhill once to have one.', badLetter: 'No challenge found in this text. Copy the whole message.',
    copied: 'Copied. Paste it into a chat.', copyIt: 'Copy this text and send it.', dareText: 'DAYMOV Downhill: beat my {t}! In the game, open "Race a friend" and paste this message.',
    won: 'You beat your friend by {t} s', lost: 'Your friend was {t} s faster', wonOwn: '{t} s faster than your best', lostOwn: '{t} s behind your best',
    nogl: 'This browser cannot start WebGL 2, which the game needs. Try the latest Chrome, Safari or Samsung Internet.',
  },
  ko: {
    tag: '바닷가 언덕 하나를 통째로. 내리막을 달리거나, 어디든 자유롭게.', start: '내리막 레이스', roam: '오픈월드', again: '다시 타기', load: '도로를 까는 중',
    keys: [['← →', '방향, 공중 회전'], ['↑', '밀기, 웅크려 가속'], ['Space', '슬라이드, 공중 그랩'], ['X', '점프'], ['Shift', '부스트'], ['M', '지도']],
    thumbs: [['드래그', '방향, 공중 회전'], ['SLIDE', '감속, 공중 그랩'], ['JUMP', '길게 누르면 더 높이'], ['BOOST', '묘기로 충전']],
    free: '오픈월드', freeKeys: '양말 {n}켤레를 찾아보세요. M 키로 지도를 엽니다', freeTouch: '양말 {n}켤레를 찾아보세요. 지도를 누르면 이동할 수 있습니다',
    socks: '양말', air: '최장 체공', tricks: '묘기', menu: '첫 화면', map: '지도', mapTip: '장소를 누르면 그곳으로 이동합니다', shut: '닫기', gone: '도전 중단', points: '점', sec: '초', gates: '관문',
    allSocks: '양말 {n}켤레를 모두 찾았습니다', allSub: '이제 부스트가 줄지 않습니다', medal: ['금메달', '은메달', '동메달', '완주'], bestRun: '최고 기록',
    done: '언덕 끝', time: '기록', score: '점수', best: '최고 점수', top: '최고 속도', slide: '최장 슬라이드', close: '아슬아슬 추월', bails: '넘어진 횟수',
    paused: '일시정지', resume: '계속 타기', restart: '처음부터', quality: '그래픽', sound: '소리', q: ['낮음', '보통', '높음'], on: '켜짐', off: '꺼짐', record: '최고 기록 달성',
    shop: 'DAVID & JONATHAN 쇼핑몰', closet: '옷장', wear: { socks: '양말', shirt: '티셔츠', helmet: '헬멧', wheels: '바퀴' }, needSocks: '{n}켤레', needMedals: '메달 {n}개', real: '실제 DAYMOV 그립 양말입니다.', turn: '화면을 밀면 돌려 볼 수 있습니다.',
    duel: '친구 대결', duelTip: '친구가 보낸 도전장을 붙여넣으면 친구의 기록이 고스트로 함께 달립니다. 내 기록도 보낼 수 있습니다.', fight: '대결 시작', send: '내 도전장 보내기', dare: '친구에게 도전하기', letter: '여기에 도전장을 붙여넣으세요',
    friend: '친구 기록', own: '내 최고 기록', noRun: '아직 기록이 없습니다. 내리막 레이스를 한 번 완주해 보세요.', badLetter: '도전장을 찾지 못했습니다. 메시지 전체를 복사해 붙여넣어 주세요.',
    copied: '복사했습니다. 대화방에 붙여넣으세요.', copyIt: '이 글을 복사해서 보내세요.', dareText: 'DAYMOV Downhill 도전장! 내 기록은 {t}. 게임의 "친구 대결"에 이 메시지를 통째로 붙여넣으세요.',
    won: '친구보다 {t}초 빨랐습니다', lost: '친구가 {t}초 더 빨랐습니다', wonOwn: '내 최고 기록보다 {t}초 빨랐습니다', lostOwn: '내 최고 기록보다 {t}초 늦었습니다',
    nogl: '이 브라우저에서는 게임에 필요한 WebGL 2를 켤 수 없습니다. 최신 크롬, 사파리, 삼성 인터넷에서 열어 주세요.',
  },
};
export const lang = (navigator.language || 'en').toLowerCase().startsWith('ko') ? 'ko' : 'en';
export const T = TEXT[lang];
for (const k of ['freeKeys', 'freeTouch', 'allSocks']) T[k] = T[k].replace('{n}', SOCK_COUNT);
export const $ = (id) => document.getElementById(id);

export const fmtTime = (t) => {
  const m = Math.floor(t / 60);
  return m > 0 ? `${m}:${(t % 60).toFixed(1).padStart(4, '0')}` : t.toFixed(1);
};

const MEDAL = ['#ffd257', '#dfe4e8', '#e09a5c', '#fffaf0'];
const HOT = '#ff7a2e';

export class Hud {
  constructor(track, places, relief) {
    this.track = track;
    this.places = places;
    this.relief = relief;
    this.map = $('map');
    this.g = this.map.getContext('2d');
    this.last = {};
    this.rival = null;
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
    for (const id of ['msg', 'pop', 'trick', 'quest']) $(id).classList.remove('show');
  }

  flash(id, title, sub, ms) {
    const el = $(id);
    el.replaceChildren(...[['b', title], ['span', sub]].map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text })));
    el.classList.remove('show');
    void el.offsetWidth; // restart the pop
    el.classList.add('show');
    clearTimeout(el.timer);
    el.timer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /** Seconds behind the ghost, or null without one. */
  gap(t, s = null) {
    this.rival = s;
    const el = $('gap');
    el.classList.toggle('show', t !== null);
    if (t === null) return;
    el.classList.toggle('ahead', t < 0);
    this.set('gap', `${t < 0 ? '−' : '+'}${Math.abs(t).toFixed(1)}`);
  }

  trick(name, pts, l) {
    this.flash('trick', name, `+${pts}${l?.time > 1 ? `  ${l.time.toFixed(1)} s` : ''}`, 1500);
  }

  sock(n, all) {
    if (n === all) this.say(T.allSocks, T.allSub, 'hint');
    else this.flash('trick', `${T.socks} ${n}/${all}`, '+500', 1500);
  }

  quest(what, q, r) {
    if (what === 'start') this.say(q[lang], q.time ? `${q.time}${T.sec}, ${T.medal[0]} ${q.medals[0]} ${T.points}` : `${T.medal[0]} ${fmtTime(q.medals[0])}`, 'hint');
    if (what === 'drop') this.say(T.gone, q[lang], 'bad');
    if (what === 'done') this.say(T.medal[r.rank < 0 ? 3 : r.rank], `${q[lang]}  ${q.time ? `${Math.round(r.value)} ${T.points}` : fmtTime(r.value)}${r.best ? `  ${T.bestRun}` : ''}`, 'hint');
  }

  update(game, dt) {
    const p = game.p;
    const q = game.quest;
    this.set('time', game.roam ? `${T.socks} ${game.got.size}/${this.places.socks.length}` : fmtTime(game.time));
    $('quest').classList.toggle('show', !!q);
    if (q) this.set('quest', q.q.time ? `${fmtTime(Math.max(0, q.q.time - q.t))}   ${Math.round(game.score - q.from)} ${T.points}` : `${fmtTime(q.t)}   ${q.i}/${q.q.marks.length - 1} ${T.gates}`);
    const fuel = Math.round(p.boost * 100);
    if (this.last.fuel !== fuel) {
      this.last.fuel = fuel;
      document.body.style.setProperty('--fuel', p.boost.toFixed(2));
    }
    $('fuel').classList.toggle('hot', p.fire > 0.4);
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
      if (game.roam) this.drawLand(game);
      else this.drawMap(game);
    }
  }

  size() {
    const { g, map } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = map.clientWidth;
    const h = map.clientHeight;
    if (!w) return null;
    if (map.width !== Math.round(w * dpr) || map.height !== Math.round(h * dpr)) {
      map.width = Math.round(w * dpr);
      map.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return { w, h };
  }

  /** Free ride: a round piece of the map turned the way you look. */
  drawLand(game) {
    const { g, relief } = this;
    const s = this.size();
    if (!s) return;
    const { w, h } = s;
    const p = game.p;
    const k = 0.27; // pixels per metre
    const R = Math.min(w, h) / 2 - 2;
    g.save();
    g.translate(w / 2, h / 2);
    g.beginPath();
    g.arc(0, 0, R, 0, 7);
    g.fillStyle = '#2f5f78';
    g.fill();
    g.save();
    g.clip();
    g.rotate(-p.h);
    g.scale(k, k);
    g.translate(-p.x, -p.z);
    g.drawImage(relief, MAP.x0, MAP.z0, MAP.x1 - MAP.x0, MAP.z1 - MAP.z0);
    g.restore();
    const c = Math.cos(-p.h);
    const n = Math.sin(-p.h);
    const at = (o, keep) => {
      const dx = (o.x - p.x) * k;
      const dz = (o.z - p.z) * k;
      let [x, y] = [dx * c - dz * n, dx * n + dz * c];
      const d = Math.hypot(x, y);
      if (d > R - 5) {
        if (!keep) return null;
        x *= (R - 5) / d;
        y *= (R - 5) / d;
      }
      return [x, y];
    };
    this.icons(g, game, at, 1);
    g.beginPath();
    g.arc(0, 0, R, 0, 7);
    g.strokeStyle = 'rgba(255,250,240,.85)';
    g.lineWidth = 2;
    g.stroke();
    this.arrow(g, 0, 0, 0, 1);
    g.restore();
  }

  /** Socks, challenges and the next gate. `at` places a point, or returns null when it is off the map. */
  icons(g, game, at, k) {
    const dot = (o, r, fill, keep) => {
      const q = at(o, keep);
      if (!q) return;
      g.beginPath();
      g.arc(q[0], q[1], r * k, 0, 7);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = 1.2 * k;
      g.strokeStyle = 'rgba(30,18,8,.75)';
      g.stroke();
    };
    for (const s of this.places.socks) if (!game.got.has(s.id)) dot(s, 3, HOT);
    if (game.quest) {
      const m = game.quest.q.marks;
      dot(m[Math.min(game.quest.i, m.length - 1)] ?? m[0], 5, '#ffd257', true);
    } else for (const q of this.places.quests) dot(q.marks[0], 4.4, game.medals[q.id] ? MEDAL[game.medals[q.id].rank] : '#5fe0f0');
  }

  arrow(g, x, y, turn, k) {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.scale(k, k);
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(5.5, 6);
    g.lineTo(0, 2.6);
    g.lineTo(-5.5, 6);
    g.closePath();
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.lineWidth = 1.6;
    g.stroke();
    g.fill();
    g.restore();
  }

  /** The whole hill on one screen. */
  drawAtlas(game) {
    // the list first: the map gets the room it leaves
    $('tally').replaceChildren(
      ...[[T.socks, `${game.got.size}/${this.places.socks.length}`], ...this.places.quests.map((q) => {
        const m = game.medals[q.id];
        return [q[lang], m ? `${T.medal[m.rank]}  ${q.time ? `${Math.round(m.value)} ${T.points}` : fmtTime(m.value)}` : `${T.medal[0]} ${q.time ? `${q.medals[0]} ${T.points}` : fmtTime(q.medals[0])}`];
      })].map(([a, b]) => {
        const d = document.createElement('div');
        d.append(Object.assign(document.createElement('span'), { textContent: a }), Object.assign(document.createElement('b'), { textContent: b }));
        return d;
      }),
    );
    const el = $('chart');
    const box = $('sheet').getBoundingClientRect();
    const ratio = (MAP.x1 - MAP.x0) / (MAP.z1 - MAP.z0);
    const w = Math.min(box.width, box.height * ratio);
    const h = w / ratio;
    const dpr = Math.min(2, devicePixelRatio || 1);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.drawImage(this.relief, 0, 0, w, h);
    const at = (o) => [((o.x - MAP.x0) / (MAP.x1 - MAP.x0)) * w, ((o.z - MAP.z0) / (MAP.z1 - MAP.z0)) * h];
    this.icons(g, game, at, 1.25);
    const size = clamp(w / 52, 11, 15);
    g.font = `700 ${size}px "Helvetica Neue", Inter, "Apple SD Gothic Neo", "Noto Sans KR", Arial, sans-serif`;
    g.textBaseline = 'middle';
    this.targets = this.places.spots.map((s) => {
      const [x, y] = at(s);
      const text = s[lang];
      const tw = g.measureText(text).width + size * 1.5;
      const th = size * 2;
      const bx = clamp(x - tw / 2, 3, w - tw - 3);
      const by = clamp(y - th - 7, 3, h - th - 3);
      g.fillStyle = '#fffaf0';
      g.beginPath();
      g.roundRect(bx, by, tw, th, th / 2);
      g.fill();
      g.beginPath();
      g.moveTo(x - 5, by + th - 0.5);
      g.lineTo(x + 5, by + th - 0.5);
      g.lineTo(x, by + th + 6);
      g.fill();
      g.fillStyle = '#2a1303';
      g.fillText(text, bx + size * 0.75, by + th / 2 + 0.5);
      return { s, x: bx, y: by, w: tw, h: th + 8 };
    });
    const [px, py] = at(game.p);
    this.arrow(g, px, py, game.p.h, 1.5);
  }

  /** Place label under a tap on the big map. */
  spotAt(e) {
    const box = $('chart').getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    return this.targets?.find((t) => x > t.x - 6 && x < t.x + t.w + 6 && y > t.y - 6 && y < t.y + t.h + 6)?.s;
  }

  /** The road ahead as a bare line, red where it bites. */
  drawMap(game) {
    const { g, track } = this;
    const box = this.size();
    if (!box) return;
    const { w, h } = box;
    const p = game.p;
    const o = track.at(p.s, {});
    const c = Math.cos(-o.h);
    const s = Math.sin(-o.h);
    const k = h / 330;
    const pts = [];
    for (let q = -45; q <= 340; q += 5) {
      const a = p.s + q;
      const i = Math.floor(track.wrap(a));
      const dx = track.x[i] - o.x;
      const dz = track.z[i] - o.z;
      pts.push([w * 0.5 + (dx * c - dz * s) * k, h * 0.84 + (dx * s + dz * c) * k, game.danger(a), q]);
    }
    g.lineCap = g.lineJoin = 'round';
    const stroke = (from, to, style, width) => {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      for (let i = from; i <= to; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    };
    stroke(0, pts.length - 1, 'rgba(0,0,0,0.38)', 5.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pts[i][2];
      const fade = clamp((340 - pts[i][3]) / 90);
      const col = d > 0.62 ? `rgba(255,72,48,${fade})` : d > 0.2 ? `rgba(255,196,64,${fade})` : `rgba(255,255,255,${0.95 * fade})`;
      stroke(i, i + 1, col, 2.6);
    }
    if (this.rival !== null && Math.abs(this.rival - p.s) < 330) {
      const a = track.at(this.rival, {});
      const [dx, dz] = [a.x - o.x, a.z - o.z];
      g.fillStyle = '#7fe9ff';
      g.beginPath();
      g.arc(w * 0.5 + (dx * c - dz * s) * k, h * 0.84 + (dx * s + dz * c) * k, 4, 0, 7);
      g.fill();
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
