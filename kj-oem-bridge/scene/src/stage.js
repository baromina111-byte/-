// 무대: 화면 상태를 받아 서랍·카메라·빛을 움직이고 그린다. 페이지가 부르는 함수는 모두 여기 있다.
import { BasicShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { Furniture } from './furniture.js';
import { clamp, ramp } from './kit.js';
import { DEPTH, arrange } from './layout.js';
import { createLights } from './lights.js';
import { GROUPS, readMakers, ruleOf } from './makers.js';
import { createPaint } from './materials.js';
import { Motion, behindAt, cutAt } from './motion.js';
import { drawerAt } from './pointing.js';
import { LABEL_FONT } from './textures.js';
import { LENS, glide, moveCamera, newRoute, planRoute } from './view.js';

/** 글자가 놓이는 다섯 구간 */
export const SCENES = [
  { from: 0, to: .15 },
  { from: .21, to: .44 },
  { from: .5, to: .69 },
  { from: .76, to: .88 },
  { from: .94, to: 1 },
];

const TALL = .8; // 가로÷세로가 이보다 작으면 세로 화면 배치
/** 화질 단계: 0 가장 가벼움, 2 가장 좋음. seek·taps·blur 는 그림자 표본 수와 번지는 폭, shade 는 이웃 서랍의 그늘 */
const QUALITY = [
  { ratio: 1, shadow: 1024, seek: 6, taps: 10, blur: 7, shade: 0 },
  { ratio: 1.5, shadow: 1536, seek: 8, taps: 16, blur: 10, shade: 1 },
  { ratio: 2, shadow: 2048, seek: 16, taps: 28, blur: 14, shade: 1 },
];
/** anchor 가 가리키는 앞판의 높이: 한가운데에서 앞판 높이의 몇 배인가 */
const LIFT = { top: .5, front: 0, bottom: -.5 };

/** 저쪽에서 열리는 서랍. 작은 칸은 가운데 것, 넓은 칸은 벽 끝의 것이라야 글자 자리가 남는다. 맞는 곳이 없으면 -1 */
function chosenOf(group, matched) {
  const middle = group === 'scent' ? matched[1] : undefined;
  return middle ?? matched[0] ?? -1;
}

function createRenderer(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = BasicShadowMap;
  renderer.localClippingEnabled = true;
  return renderer;
}

/**
 * canvas 에 서랍장을 올린다. makers 는 data.js 의 SB_MAKERS, dpr 은 화소비 상한, onLost 는 그래픽이 끊겼을 때 부를 함수.
 * frames 는 그림을 찍을 때만 쓴다: 화면 비율과 상관없이 세로 배치로 두고, 그림이 놓일 자리를 직접 정한다.
 *   { wall | group | match | cut | open: [왼쪽, 위, 오른쪽, 아래] } (0~1)
 */
export function mount(canvas, { makers, dpr = 2, onLost, frames } = {}) {
  const data = readMakers(makers);
  const chosenIn = Object.fromEntries(GROUPS.map(group => [group, chosenOf(group, data.matched[group])]));
  const layouts = { portrait: arrange(true, data), landscape: arrange(false, data) };
  const renderer = createRenderer(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(LENS, 1, 1, 200);
  const lights = createLights(scene);
  const paint = createPaint(data.list.map(maker => maker.no), layouts.landscape.rows.length);
  const motion = new Motion(data.list.length);
  const route = newRoute(), nextRoute = newRoute(); // 지금 지나는 카메라 길, 옮겨 갈 길
  const point = new Vector3();
  const size = { width: 1, height: 1 };
  const state = { progress: 0, group: GROUPS[0], matched: data.matched[GROUPS[0]], chosen: chosenIn[GROUPS[0]], pick: -1, hover: -1, manual: 0 };
  let layout = null, furniture = null;
  let manualGoal = 0; // 첫 장면에서 품목을 직접 눌렀으면 1. state.manual 이 천천히 따라간다
  let dirty = true;   // 다시 그려야 하나
  let disposed = false;
  scene.add(paint.sky);

  function plan() {
    const { cells } = layout, { group, matched, chosen } = state;
    const focus = cells[chosen < 0 ? data.byGroup[group][0] : chosen];
    planRoute(layout, { group, matched: matched.map(i => cells[i]), focus }, size, frames ?? {}, nextRoute);
  }

  function build(next) {
    furniture?.dispose();
    layout = next;
    furniture = new Furniture(scene, paint, data, layout, new Set(Object.values(chosenIn)));
    lights.fitTo(layout);
    warm();
  }

  /** 뒤 장면에만 나오는 물체까지 한 번 그려 둔다. 셰이더를 지금 만들어야 스크롤하다 멈추지 않는다 */
  function warm() {
    furniture.showAll();
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
  }

  /** 단면으로 열린 줄. 없으면 -1 */
  const openRow = () => (state.chosen >= 0 && cutAt(state.progress) > 0 ? layout.cells[state.chosen].row : -1);

  function place() {
    furniture.place(motion.pull, openRow());
    lights.refresh(state.progress > .6);
    dirty = true;
  }

  /** 세로 화면에서 아래쪽 넓은 칸을 볼 때, 글자와 겹치는 윗칸을 빈 벽으로 바꾼다 */
  function setVeil() {
    const veil = paint.uniforms.uVeil.value, p = state.progress;
    if (!layout.portrait || state.group === 'scent') {
      veil.z = 0;
      return;
    }
    const top = layout.topRow[state.group].y1, behind = ramp(p, .9, .95);
    if (behind > 0) veil.set(top + .1, top + .85, behind);
    else veil.set(top + .9, top + 2, ramp(p, .1, .2) * (1 - ramp(p, .64, .7)));
  }

  const stage = {
    data,

    /** 화면 크기(CSS 픽셀)를 알린다 */
    resize(width, height) {
      const next = frames || width / height < TALL ? layouts.portrait : layouts.landscape, rebuild = layout !== next;
      if (rebuild) build(next);
      size.width = width;
      size.height = height;
      renderer.setSize(width, height, false);
      plan();
      route.set(nextRoute);
      if (rebuild) stage.snap();
      dirty = true;
    },

    setProgress(p) {
      const next = clamp(p);
      if (next === state.progress) return;
      const row = openRow();
      state.progress = next;
      if (openRow() !== row) place();
      dirty = true;
    },

    /** 품목을 고른다. 첫 장면에서 직접 눌렀으면(manual) 그 품목의 서랍이 바로 나오고, 다시 누르면 들어간다 */
    setCategory(group, manual) {
      if (!GROUPS.includes(group)) return;
      if (manual && state.progress < .2) manualGoal = state.group === group && manualGoal ? 0 : 1;
      state.group = group;
      state.matched = data.matched[group];
      state.chosen = chosenIn[group];
      if (layout) plan();
      dirty = true;
    },

    setPick(i) {
      state.pick = i;
    },

    setHover(i) {
      state.hover = i;
    },

    setQuality(level) {
      const { ratio, shadow, seek, taps, blur, shade } = QUALITY[level], { uSeek, uTaps, uBlur, uShade } = paint.uniforms;
      uSeek.value = seek;
      uTaps.value = taps;
      uBlur.value = blur;
      uShade.value = shade;
      lights.setShadowSize(shadow);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dpr, ratio));
      if (layout) stage.render(); // 캔버스 크기가 바뀌면 그림이 지워진다
    },

    /** dt 초만큼 움직인다. 다시 그려야 하면 true */
    step(dt) {
      const manualRest = manualGoal - state.manual;
      state.manual += Math.sign(manualRest) * Math.min(Math.abs(manualRest), dt * 1.1);
      motion.aim(state, layout);
      if (motion.step(dt)) place();
      if (glide(route, nextRoute, 1 - Math.exp(-dt * 5))) dirty = true;
      return dirty || manualRest !== 0;
    },

    render() {
      const cut = state.chosen < 0 ? 0 : cutAt(state.progress);
      moveCamera(camera, route, state.progress, size.width / size.height);
      setVeil();
      if (furniture.cut(layout.cells[Math.max(0, state.chosen)], cut)) lights.refresh(true);
      renderer.render(scene, camera);
      dirty = false;
    },

    /** 움직임을 건너뛰고 끝 상태로 */
    snap() {
      state.manual = manualGoal;
      motion.aim(state, layout);
      motion.snap();
      route.set(nextRoute);
      place();
    },

    /** 첫 등장: 평평한 벽에서 서랍이 천천히 나온다 */
    intro() {
      motion.flatten();
      place();
    },

    /** 화면 좌표(CSS 픽셀)에 있는 서랍의 순번. 없으면 -1 */
    hit(x, y) {
      const veil = paint.uniforms.uVeil.value;
      return drawerAt(x / size.width * 2 - 1, 1 - y / size.height * 2, camera, layout.cells, motion.pull, veil.z > .5 ? veil.x : Infinity);
    },

    /** 서랍 앞판의 화면 좌표(CSS 픽셀). where: "front" 가운데 | "top" 윗변 | "bottom" 아랫변. 매 프레임 부를 때는 out 을 넘겨 다시 쓴다 */
    anchor(i, where = 'front', out = {}) {
      const cell = layout.cells[i], pull = motion.pull[i];
      const behind = pull < -.1 || behindAt(state.progress);
      point.set(cell.x, cell.y + cell.h * LIFT[where], behind ? pull - DEPTH : pull).project(camera);
      out.x = (point.x + 1) / 2 * size.width;
      out.y = (1 - point.y) / 2 * size.height;
      return out;
    },

    matched: () => state.matched,
    chosen: () => state.chosen,
    rule: ruleOf,

    /** 그리기 호출, 삼각형, 메모리에 있는 형태와 무늬의 수 */
    info() {
      const { render, memory } = renderer.info;
      return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
    },

    dispose() {
      disposed = true;
      canvas.removeEventListener('webglcontextlost', lost);
      furniture?.dispose();
      paint.dispose();
      lights.dispose();
      renderer.dispose();
    },
  };

  function lost(event) {
    event.preventDefault();
    onLost?.();
  }
  canvas.addEventListener('webglcontextlost', lost);
  document.fonts.load(LABEL_FONT, '0123456789').then(() => {
    if (disposed) return;
    paint.sheet.redraw();
    dirty = true;
  });
  stage.setQuality(2);
  return stage;
}
