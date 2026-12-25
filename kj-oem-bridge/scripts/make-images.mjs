#!/usr/bin/env node
// 아이콘과 공유 이미지를 만든다. site/icon.svg 와 아래 글, scripts/images/og.html 의 그림을 크로미움으로 찍는다.
//   node scripts/make-images.mjs                   홈 두 장은 빼고 모두 만든다
//   node scripts/make-images.mjs --home-bg 그림    홈 두 장까지 만든다. 그림은 글자 없는 3D 화면(png·jpg·webp)이고 글은 왼쪽 절반에 놓인다. scene/ 에서 node stills.mjs <파일.png> 로 만든다
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PAGES } from "./site-config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(process.env.SB_SITE || path.join(here, "..", "site"));
const LIMIT = 300 * 1024; // 메신저 미리보기가 늦지 않게 한 장 300KB 이하

const CARDS = {
  "home-ja": { scene: "home", title: ["韓国の工場、", "合う3社だけ", "開く。"], sub: ["香り・靴下・アパレル", "調査した工場52社"] },
  "home-ko": { scene: "home", title: ["한국 공장,", "맞는 3곳만", "엽니다."], sub: ["향 제품 · 양말 · 의류 | 조사한 공장 52곳"] },
  "makers-ja": { scene: "makers", title: ["韓国の工場の", "皆さまへ"], sub: ["日本ブランドのご依頼を、", "韓国語でお届けします"] },
  "makers-ko": { scene: "makers", title: ["일본 브랜드의", "의뢰를 한국어로", "받아 보세요"], sub: ["향 제품 · 화장품 · 양말 · 의류 공장 등록 안내"] },
  "guide-ja": { scene: "guide", title: ["韓国OEMの", "実務ガイド"], sub: ["靴下・アパレル・香り", "表示・原産国・関税・輸送"] },
  "guide-socks-ja": { scene: "socks", title: ["韓国で靴下を", "OEMする前に"], sub: ["表示・原産国・関税・サンプル"] },
  "guide-apparel-ja": { scene: "apparel", title: ["韓国で", "アパレルを", "OEMする前に"], sub: ["洗濯表示・原産国・関税・ロット"] },
  "guide-fragrance-ja": { scene: "fragrance", title: ["韓国で香りを", "OEMする前に"], sub: ["許可・輸送・消防法・表示"] },
};
const names = [...new Set(PAGES.flatMap(p => (p.ko ? ["ja", "ko"] : ["ja"]).map(lang => `${p.og || "home"}-${lang}`)))];
const missing = names.filter(n => !CARDS[n]);
if (missing.length) { console.error("글이 없는 공유 이미지: " + missing.join(", ")); process.exit(1); }

const bgAt = process.argv.indexOf("--home-bg"), bgFile = bgAt > 0 && process.argv[bgAt + 1];
const homeBg = bgFile && `data:image/${path.extname(bgFile).slice(1).replace("jpg", "jpeg")};base64,` + (await fs.readFile(bgFile)).toString("base64");

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();
const save = async (file, data) => {
  await fs.writeFile(path.join(site, file), data);
  console.log(file.padEnd(26), Math.ceil(data.length / 1024) + "KB");
  if (data.length > LIMIT) { console.error(`${file}: 300KB를 넘었습니다.`); process.exitCode = 1; }
};

const icon = (await fs.readFile(path.join(site, "icon.svg"))).toString("base64");
async function shootIcon(size, inner = size, background = "transparent") {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${background}"><img src="data:image/svg+xml;base64,${icon}" width="${inner}" height="${inner}">`);
  return page.screenshot({ omitBackground: true });
}
/** PNG 여러 장을 ico 한 파일로 묶는다 */
function ico(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...frames.map(f => f.png)]);
}
const frames = [];
for (const size of [16, 32, 48]) frames.push({ size, png: await shootIcon(size) });
await save("favicon.ico", ico(frames));
await save("apple-touch-icon.png", await shootIcon(180, 160, "#191714"));
await fs.mkdir(path.join(site, "og"), { recursive: true });
await save("og/logo-512.png", await shootIcon(512, 376, "#fff")); // 홈의 검색용 정보(LD)가 가리키는 로고

await page.setViewportSize({ width: 1200, height: 630 });
const cdp = await page.context().newCDPSession(page);
await cdp.send("DOM.enable");
await cdp.send("CSS.enable");
async function fallbackText() {
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: ".mark, h1, .sub, text" });
  const used = await Promise.all(nodeIds.map(nodeId => cdp.send("CSS.getPlatformFontsForNode", { nodeId })));
  return [...new Set(used.flatMap(u => u.fonts).filter(f => !f.isCustomFont).map(f => f.familyName))].join(", ");
}
for (const name of names) {
  const home = name.startsWith("home-");
  if (home && !homeBg) { console.log(`og/${name}.png 는 그대로 두었습니다 (--home-bg 로 바꿉니다)`); continue; }
  await page.goto(pathToFileURL(path.join(here, "images", "og.html")).href);
  await page.evaluate(card => draw(card), { ...CARDS[name], lang: name.slice(-2), photo: home && homeBg });
  const other = await fallbackText();
  if (other) { console.error(`${name}: 구글 글꼴을 불러오지 못해 다른 글꼴(${other})로 그려졌습니다.`); process.exit(1); }
  await save(`og/${name}.png`, await page.screenshot());
}
await browser.close();
