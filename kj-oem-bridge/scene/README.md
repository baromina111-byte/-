# 첫 화면의 서랍장 (3D)

첫 화면에 나오는 서랍장의 원본 코드입니다. 서랍 하나가 조사한 제조사 한 곳이고, 번호는 `site/data.js`의 번호와 같습니다.
한쪽에서 서랍을 밀어 넣으면 벽을 지나며 일본어 라벨이 붙고, 저쪽에서 열립니다.

사이트에 올라가는 것은 `site/3d/`에 만들어진 파일뿐입니다. 이 폴더는 배포되지 않습니다.

## 다시 만들기

```bash
cd kj-oem-bridge/scene
npm ci                                   # 처음 한 번
npm run build                            # site/3d/cabinet.js
export NODE_PATH=$(npm root -g)          # 아래는 전역으로 깔린 Playwright를 씁니다
npm run stills                           # site/3d/still-*.webp 10장
node stills.mjs /tmp/og-bg.png           # 홈 공유 이미지의 바탕 1200x630 (왼쪽 절반은 빈 벽)
node ../scripts/make-images.mjs --home-bg /tmp/og-bg.png   # 그 바탕에 제목을 얹어 site/og/home-*.png 로
npm run film -- /tmp/film                # outbox/2026-12-26-video/ 의 세로 영상 2편과 표지 (ffmpeg 필요, CPU 4개로 15분쯤)
npm run film -- /tmp/film --text         # 찍어 둔 그림에 글자만 다시 얹기 (3분쯤)
```

`site/data.js`의 공장 수나 조건이 바뀌면 번호와 열리는 서랍도 바뀝니다. 묶음은 그대로 두어도 되지만 정지 그림과 영상은 다시 찍어야 합니다.

## 폴더

| 파일 | 하는 일 |
|---|---|
| `src/stage.js` | 페이지가 부르는 함수가 모두 여기 있습니다 |
| `src/makers.js` | 공장을 세 품목으로 나누고, **예시 조건**에 맞는 곳을 고릅니다 |
| `src/layout.js` | 서랍 칸의 자리와 크기 (가로 화면용, 세로 화면용) |
| `src/view.js` | 장면마다 카메라 자리. "이 상자가 화면의 이 자리에 오게"로 적혀 있습니다 |
| `src/motion.js` | 서랍이 언제 얼마나 나오는지 |
| `src/furniture.js`, `src/cabinet.js` | 서랍, 이름표, 벽, 단면의 형태와 자리 |
| `src/goods.js`, `src/contents.js` | 서랍 속 견본의 모양, 서랍마다 무엇을 넣을지 |
| `src/lights.js`, `src/materials.js`, `src/shaders.js`, `src/textures.js` | 빛과 그림자, 재질, 나뭇결과 번호 카드 |
| `src/pointing.js`, `src/kit.js` | 손가락이 가리킨 서랍 찾기, 함께 쓰는 도구 |
| `build.mjs` | 묶기 |
| `stills.mjs`, `film.mjs` | 정지 그림 찍기, 세로 영상 만들기. 영상의 시간표는 `film.mjs`의 `PROGRESS` |
| `studio.mjs`, `studio.html`, `film.html` | 촬영용 화면, 영상에 얹는 글자. 문장과 시각은 `film.html`의 `LINES` |

### 예시 조건

| 품목 | 조건 | 열리는 서랍 |
|---|---|---|
| 향·화장품 | 디퓨저 500개 | 02(30개부터), 03(100개부터), 05(500개부터) |
| 양말 | 공장등록이나 최소 수량이 확인된 곳 | 44, 45, 46 |
| 의류 | 의류 100장 | 49(100장부터), 50(40장부터), 52(50장부터) |

조건은 `src/makers.js`의 `RULES`에 있습니다. 디퓨저의 품목과 두 품목의 수량은 `site/index.html`의 `ASK`와 `QTY`에도 있으니 둘을 같이 고치고 묶음, 정지 그림, 영상을 다시 만들어 주세요.
맞는 공장은 공개된 값으로만 거르며, 앞에서부터 세 곳을 엽니다. 화면 글이 "조건에 맞는 곳은 이 3곳입니다"라고 하므로 **정확히 세 곳이 맞아야 합니다.** 공장 자료가 바뀌어 수가 달라지면 `node scripts/check-site.mjs`가 알려 주니 조건을 고쳐 주세요.
저쪽으로 보내는 한 벌(디퓨저 병과 막대)은 `src/contents.js`의 `packDiffusers`에 있습니다.

## 페이지에서 쓰는 법

묶음은 `window.SBCabinet` 하나만 내놓습니다.

```js
SBCabinet.SCENES                         // 글자가 놓이는 다섯 구간 [{ from, to }]
const stage = SBCabinet.mount(canvas, { makers: SB_MAKERS, dpr: 2, onLost });
stage.resize(cssWidth, cssHeight);       // 크기가 정해져야 그릴 수 있습니다
stage.render();
```

| 함수 | 뜻 |
|---|---|
| `data.list[i]` | 공장: `id`, `no`("01"), `group`(`scent` `socks` `wear`), `tags`, `moq`, `region` 등 |
| `resize(w, h)` | 화면 크기(CSS 픽셀). 가로÷세로가 0.8보다 작으면 세로 배치. 처음 부를 때와 배치가 바뀔 때 셰이더를 만드느라 조금 걸립니다 |
| `setProgress(0~1)` | 스크롤 위치 |
| `setCategory(group, manual)` | 품목. `manual`이 참이면 첫 장면에서 그 품목 서랍이 바로 나오고, 다시 누르면 들어갑니다 |
| `setPick(i)`, `setHover(i)` | 고른 서랍, 가리킨 서랍. 없으면 -1 |
| `setQuality(0, 1, 2)` | 화질. 2가 처음 값. 1과 0은 화소비(1.5, 1)와 그림자를 줄입니다. 부르면 바로 다시 그립니다 |
| `step(dt)` | `dt`초만큼 움직입니다. **다시 그려야 하면 `true`**. `false`면 그리지 않아도 됩니다 |
| `render()` | 그리기 |
| `snap()`, `intro()` | 움직임을 건너뛰고 끝 상태로, 평평한 벽에서 서랍이 나오는 첫 등장 |
| `hit(x, y)` | 그 자리의 서랍 순번. 없으면 -1 |
| `anchor(i, where, out)` | 서랍 앞판의 화면 좌표 `{ x, y }`. `where`는 `front` `top` `bottom`. 매 프레임 부르면 `out`을 넘겨 다시 쓰세요 |
| `matched()`, `chosen()` | 예시 조건에 맞는 순번(0~3개), 저쪽에서 열리는 순번(없으면 -1) |
| `rule(group)` | 예시 조건 문장 `{ ja, ko }` |
| `info()` | 그리기 호출, 삼각형, 메모리에 남은 형태와 무늬의 수 |
| `dispose()` | 모두 치웁니다 |

번호 글꼴은 Shippori Mincho 600입니다. 페이지에서 글꼴이 늦게 와도 번호를 다시 그리며, 이때 `step`이 `true`를 돌려줍니다.
`onLost`는 그래픽이 끊겼을 때 한 번 불립니다. 이때 정지 그림으로 바꿔 주세요.
`mount`의 `frames`는 그림과 영상을 찍을 때만 쓰는 값입니다.

## 잰 값 (2026-12-26)

그래픽 카드가 없는 서버의 Chromium에서 쟀습니다. **실제 휴대폰에서는 재지 못했습니다.**

| 항목 | 값 | 상한 |
|---|---|---|
| 묶음 크기 (gzip) | 154KB | 170KB |
| 그리기 호출 | 16~47 | 60 |
| 삼각형 | 가장 많을 때 50만 개 | |
| 화소비 | 2 | 2 |
| 정지 그림 | 가로 56~135KB, 세로 53~97KB | 140KB, 100KB |
| 스크롤 한 프레임의 계산 시간 (CPU 4배 느리게, 390x844) | 가운데값 3ms, 95%가 8ms 안 | |
| 처음 올릴 때 (CPU 4배 느리게) | 준비 0.3초, 셰이더 만들기 0.5초 | |
| `dispose` 뒤 남은 형태와 무늬 | 0 | 0 |

움직임이 없으면 `step`이 `false`를 돌려주므로 그리지 않습니다.

## 고칠 때 지킬 것

- 서랍 속 물건은 상표 없는 일반 모양입니다. 네모난 유리병에 둥근 나무 뚜껑처럼 특정 상품으로 보이는 모양은 넣지 않습니다.
- 공장 이름을 그리지 않습니다. 번호만 씁니다.
- 벽 색은 페이지의 종이색(`#ECE6DA`)과 똑같이 맞춰져 있습니다. 어느 한쪽만 바꾸면 경계가 보입니다.
- 서랍이 앞으로 나오는 장면에서는 바로 아래 칸이 가려집니다. 맞는 칸을 늘릴 때는 라벨이 겹치는지 확인하세요.

## 쓴 것

three.js 0.188.0(MIT, 라이선스 글은 `cabinet.js` 끝에 있습니다), esbuild 0.28.2, Shippori Mincho와 Gowun Batang(SIL Open Font License, 그림과 영상을 찍을 때만).
