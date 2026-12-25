#!/usr/bin/env node
// 배포 전 점검. site/ 의 HTML을 모두 읽어 끊긴 링크, 없는 파일, 빠진 제목·설명·대체 글, 빈칸, 금지 표현을 찾는다.
//   node scripts/build-site.mjs && node scripts/check-site.mjs     문제가 있으면 목록을 내고 1로 끝난다
// 금지 표현은 ops/site-guide.md 3장 끝과 4장을 따른다. 지도·국기 그림, 대표자 이름, 규제 설명이 맞는지는 사람이 봐야 한다.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { ORIGIN } from "./site-config.mjs";
import { fitsOf, ruleOf, GROUPS } from "../scene/src/makers.js";

const site = path.resolve(process.env.SB_SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site"));

const NEVER = [
  ["이모지", /\p{Emoji_Presentation}/gu],
  ["전화번호·메일 주소", /(?<!\d)01[016-9][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)|(?<!\d)0[789]0-\d{4}-\d{4}(?!\d)|[\w.+-]+@(?!example\.)[\w-]+\.\w[\w.]*/g],
  ["영토·바다 이름·역사", /独島|竹島|日本海|旭日旗|植民地|慰安婦|독도|다케시마|일본해|(?<![가-힣])동해|욱일기|식민지|위안부/g],
];
// 뒤에 "…ません", "…않습니다"가 이어지는 문장, 묻는 문장, 「 」 안에 짧게 인용한 말은 넘어간다
const CLAIMS = [
  ["성과를 약속하는 말", /売れる|売れます|必ず(?!しも)|(?<!推薦・)保証|확실히|매출 ?보장|보장(?=합|됩|해|된|하는)|보증(?=합|됩|해)/g],
  ["실적·후기·최초", /(?:取引|成約|納品|導入)実績|実績(?=多数|豊富)|豊富な実績|(?:거래|납품|성사|매칭) ?실적|お客様の声|導入事例|No\.? ?1(?!\d)|日本初|業界初|日本一(?!部)|고객 ?후기|이용 ?후기|추천사|일본 최초|국내 최초|업계 최초/gi],
  ["몸에 좋다는 말", /癒し効果|リラックス効果|睡眠改善|安眠|快眠|殺菌|抗菌|美白|치료|숙면|살균|항균|미백/g],
  ["조사한 공장을 제휴처로 쓴 말", /提携(?=工場|メーカー|先|企業)|パートナー(?=工場|メーカー|企業)|審査(?=済み|通過)|登録会員|제휴 ?(?=공장|제조사|업체)|파트너 ?(?=공장|제조사|업체|사)|심사를? ?통과|등록 ?회원/g],
  ["양말에는 세탁 표시 의무가 없음", /^(?!.*(?:シャツ|服|衣類|アパレル|셔츠|옷|의류|要否))(?=.*(?:靴下|ソックス|양말))(?=.*(?:洗濯(?:絵)?表示|세탁 ?표시)).*(?:義務|必要|必須|의무|필요|필수)/g],
  ["'확인이 필요하다'고 써야 하는 규제", /^(?!.*(?:確認|확인)).*(?:輸入届|香料.*(?:石油類|危険物))/g],
];
const DENIED = /ません|ない|なく|避け|控え|禁止|不可|않|없|아닙|아니|못|금지|안 됩|피해|피하|か$|[나까]요?$/;

const problems = new Map();
const report = (where, what) => problems.set(where, (problems.get(where) || new Set()).add(what));

const decode = s => s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" })[e]);
const plain = s => decode(s.replace(/<\/?(?:a|b|i|em|strong|span|small|wbr)\b[^<>]*>/gi, "").replace(/<\/?[a-z][^<>]*>/gi, "\n"));

function checkWords(where, text) {
  for (const line of plain(text).split(/[\n。！？!?]|(?<=[가-힣])\.\s/)) {
    const show = (why, s, i) => report(where, `금지 표현(${why}): ${s.slice(Math.max(0, i - 20), i + 30).trim()}`);
    for (const [why, re] of NEVER) for (const m of line.matchAll(re)) show(why, line, m.index);
    const said = line.replace(/[「『“‘][^」』”’]{1,12}[」』”’]/g, "").trim();
    for (const [why, re] of CLAIMS) for (const m of said.matchAll(re)) if (!DENIED.test(said.slice(m.index + m[0].length))) show(why, said, m.index);
  }
}

function read(file) {
  const page = { file, script: "", style: "", data: "" };
  const source = fs.readFileSync(path.join(site, file), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  page.html = source.replace(/(<(script|style)\b([^>]*)>)([\s\S]*?)(<\/\2>)/g, (_, open, tag, attrs, body, close) => {
    page[/ld\+json/.test(attrs) ? "data" : tag] += body + "\n";
    return open + close;
  });
  page.tags = [...page.html.matchAll(/<([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)].map(m => ({
    name: m[1].toLowerCase(),
    end: m.index + m[0].length,
    at: Object.fromEntries([...m[2].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map(a => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? "")])),
  }));
  page.ids = new Set(page.tags.flatMap(t => [t.at.id, t.name === "a" ? t.at.name : ""]));
  page.meta = key => (page.tags.find(t => t.name === "meta" && [t.at.name, t.at.property].includes(key))?.at.content || "").trim();
  page.title = (/<title>([\s\S]*?)<\/title>/.exec(page.html)?.[1] || "").trim();
  return page;
}
const pages = new Map(fs.readdirSync(site, { recursive: true }).map(f => f.split(path.sep).join("/"))
  .filter(f => f.endsWith(".html") && !/^(api|node_modules)\//.test(f)).sort()
  .map(f => ["/" + f.slice(0, -5).replace(/(^|\/)index$/, ""), read(f)]));

function broken(link, from) {
  if (!link || link === "#") return "빈 링크";
  if (/^(?!https?:)[a-z]+:/i.test(link) || (/^(https?:)?\/\//.test(link) && !link.startsWith(ORIGIN))) return "";
  const { pathname, hash } = new URL(link.replace(ORIGIN, "") || "/", "http://site" + from), p = decodeURI(pathname);
  if (p.startsWith("/api/")) return "";
  const page = pages.get(p), id = decodeURIComponent(hash.slice(1));
  if (page) return !id || id === "top" || page.ids.has(id) || (/location\.hash/.test(page.script) && page.script.includes(id)) ? "" : "링크가 가리키는 자리(#)가 없음";
  if (pages.has(p.replace(/(\/index)?\.html$|\/$/, "") || "/")) return "주소에서 .html 이나 끝의 / 를 빼야 함";
  return fs.statSync(path.join(site, p), { throwIfNoEntry: false })?.isFile() ? "" : "없는 주소";
}

const seen = new Map();
for (const [url, page] of pages) {
  const say = what => report(page.file, what);
  const only = (kind, text) => { if (seen.has(kind + text)) say(`${kind} 이 ${seen.get(kind + text)} 와 같음: ${text}`); else seen.set(kind + text, page.file); };
  if (!page.title) say("title 이 없음");
  if (!/noindex/.test(page.meta("robots"))) {
    if (page.title) only("title", page.title);
    if (page.meta("description")) only("description", page.meta("description")); else say("description 이 없음");
    if (!page.meta("og:image")) say("og:image 가 없음");
  }
  const h1 = page.tags.filter(t => t.name === "h1").length;
  if (h1 !== 1) say(`h1 이 ${h1}개`);

  const links = new Set([page.meta("og:url"), page.meta("og:image")].filter(Boolean)), shown = [page.html, page.title, page.meta("description"), page.meta("og:title"), page.meta("og:description")];
  for (const { name, end, at } of page.tags) {
    if (name === "img" && at.alt === undefined) say(`img 에 alt 가 없음: ${at.src}`);
    for (const key of ["data-i18n", "data-html"]) if (key in at && new RegExp(`^\\s*</${name}>`, "i").test(page.html.slice(end))) say(`빈칸: ${key}="${at[key]}"`);
    for (const one of (at["data-attr"] || "").split(";").filter(Boolean)) if (!at[one.split(":")[0].trim().toLowerCase()]) say(`빈칸: data-attr="${one.trim()}"`);
    for (const key of ["href", "src", "poster"]) if (key in at) links.add(at[key]);
    for (const one of (at.srcset || "").split(",").filter(Boolean)) links.add(one.trim().split(/\s/)[0]);
    shown.push(...["alt", "title", "placeholder", "aria-label"].map(key => at[key] || ""));
  }
  for (const m of page.data.matchAll(/"(https?:[^"#]+)/g)) links.add(m[1]);
  for (const m of page.style.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))/g)) links.add(m[1] ?? m[2] ?? m[3]);
  for (const link of links) { const why = broken(link, url); if (why) say(`${why}: ${link}`); }

  const text = shown.join("\n");
  for (const m of plain(text).matchAll(/undefined|\[object Object\]|\bNaN\b/g)) say(`채우지 못한 글: ${m[0]}`);
  checkWords(page.file, text);

  // 스크립트에는 두 언어의 글이 함께 있어 일본어판에서 한 번만 본다. ${ } 나 + 로 이어 붙인 주소는 알 수 없어 넘어간다
  if (page.file.startsWith("ko/")) continue;
  const made = [/\b(?:href|src)\s*[=:]\s*\\?["'`]([^"'`$\\]*)\\?["'`](?!\s*\+)/g, /\b(?:path|url)\(\s*["'`](\/[^"'`$]*)["'`](?!\s*\+)/g, /["'`](\/[\w./-]+\.(?:js|css|json|webp|jpe?g|png|svg|glb|woff2|mp4))["'`]/g];
  for (const link of new Set(made.flatMap(re => [...page.script.matchAll(re)].map(m => m[1])))) {
    const why = broken(link, url);
    if (why && broken(link, ("/ko" + url).replace(/\/$/, ""))) say(`${why}: ${link}`);
  }
  checkWords(page.file, page.script.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "").replace(/["'`]/g, "\n"));
}

const llms = path.join(site, "llms.txt");
if (fs.existsSync(llms)) {
  const text = fs.readFileSync(llms, "utf8");
  for (const m of text.matchAll(/\]\(([^)]+)\)/g)) { const why = broken(m[1], "/"); if (why) report("llms.txt", `${why}: ${m[1]}`); }
  checkWords("llms.txt", text);
}

// 첫 화면은 품목마다 "조건에 맞는 곳은 이 3곳"이라고 말한다. 공장 자료가 바뀌어 수가 달라지면 scene/src/makers.js 의 RULES 를 고친다
const data = {};
vm.runInNewContext(fs.readFileSync(path.join(site, "data.js"), "utf8"), { window: data });
for (const [group, ids] of Object.entries(fitsOf(data.SB_MAKERS))) if (ids.length !== 3) report("index.html", `첫 화면의 ${group} 예시에 맞는 공장이 3곳이 아니라 ${ids.length}곳: ${ids.join(", ")}`);

const bundle = fs.readFileSync(path.join(site, "3d/cabinet.js"), "utf8").replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
for (const text of GROUPS.flatMap(group => Object.values(ruleOf(group)))) if (!bundle.includes(text)) report("3d/cabinet.js", `예시 조건을 고친 뒤 다시 묶지 않음(scene 폴더에서 npm run build): ${text}`);

for (const [where, list] of problems) console.log(`${where}\n${[...list].map(x => "  - " + x).join("\n")}`);
const count = [...problems.values()].reduce((n, list) => n + list.size, 0);
console.log(`페이지 ${pages.size}개를 확인했습니다. ${count ? `문제 ${count}개` : "문제 없음"}`);
if (count || !pages.size) process.exit(1);
