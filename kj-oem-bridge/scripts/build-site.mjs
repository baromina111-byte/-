#!/usr/bin/env node
// 사이트 빌드: 각 HTML의 글자를 미리 채우고(일본어), 한국어판을 site/ko/ 아래에 만든다.
//   node scripts/build-site.mjs          만들기 (여러 번 돌려도 결과가 같다)
//   node scripts/build-site.mjs --check  만들면 달라지는 파일이 있을 때 실패 (배포 전 점검)
// 고칠 파일은 site/<이름>.html 하나뿐이다. site/ko/ 는 여기서 만들어지므로 손대지 않는다.
//
// 페이지 규칙
//   <!--sb:head--><!--/sb:head-->      주소·공유 이미지·글꼴·공용 스타일
//   <!--sb:header--><!--/sb:header-->  공용 머리글
//   <!--sb:footer--><!--/sb:footer-->  공용 바닥글
//   <script id="dict">
//     const T = { ja: { title, desc, … }, ko: { … } };
//     const FILL = { 이름: (lang, d) => "<html>" };   (선택) d = { makers, tags, operator, origin }
//     const LD = (lang, d) => [ { … } ];                   (선택) 검색용 구조화 데이터
//   </script>
//   data-i18n="키"  글자만      data-html="키"  태그가 든 글      data-fill="이름"  FILL이 만든 HTML
//   data-attr="placeholder:키;aria-label:키"  속성
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { ORIGIN, OPERATOR, PAGES, header, footer, head } from "./site-config.mjs";

const site = path.resolve(process.env.SB_SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site"));
const check = process.argv.includes("--check"), changed = [], problems = [];
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const data = {};
vm.runInNewContext(fs.readFileSync(path.join(site, "data.js"), "utf8"), { window: data });
const d = { makers: data.SB_MAKERS, tags: data.SB_TAGS, operator: OPERATOR, origin: ORIGIN };

function write(file, text) {
  const f = path.join(site, file), old = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
  if (old === text) return;
  changed.push(file);
  if (!check) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
}

// 같은 태그가 겹쳐 있어도 짝이 맞는 닫는 태그를 찾는다
function closeOf(html, tag, from) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = from;
  let n = 1, m;
  while ((m = re.exec(html))) { n += m[1] ? -1 : m[0].endsWith("/>") ? 0 : 1; if (!n) return m.index; }
  throw new Error(`<${tag}> 를 닫지 않았습니다`);
}
function inner(html, attr, fn) {
  const re = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\s${attr}="([^"]*)"[^>]*>`, "g");
  let out = "", pos = 0, m;
  while ((m = re.exec(html))) {
    const a = re.lastIndex, b = closeOf(html, m[1], a), v = fn(m[2]);
    out += html.slice(pos, a) + (v == null ? html.slice(a, b) : v);
    pos = re.lastIndex = b;
  }
  return out + html.slice(pos);
}
function between(html, name, text, where) {
  const re = new RegExp(`<!--sb:${name}-->[\\s\\S]*?<!--/sb:${name}-->`);
  if (!re.test(html)) { problems.push(`${where}: sb:${name} 자리가 없음`); return html; }
  return html.replace(re, () => `<!--sb:${name}-->\n${text}\n<!--/sb:${name}-->`);
}

// 한국어판에서는 한국어판이 있는 페이지로 가는 링크만 /ko 로 바꾼다. data-keep 이 붙은 링크는 그대로 둔다.
const koUrls = new Set(PAGES.filter(p => p.ko).map(p => p.url));
const toKo = html => html.replace(/(<a\b[^>]*\shref=")(\/[^"#?]*)([#?][^"]*)?"([^>]*>)/g, (all, a, p, rest = "", end) =>
  /\sdata-keep\b/.test(a + end) || !koUrls.has(p) ? all : `${a}/ko${p === "/" ? "" : p}${rest}"${end}`);

function render(src, page, lang) {
  const where = `${page.url} (${lang})`, dict = /<script id="dict">([\s\S]*?)<\/script>/.exec(src);
  if (!dict) throw new Error('<script id="dict"> 가 없습니다');
  const box = { window: data, console };
  vm.runInNewContext(dict[1] + "\n;globalThis.__o = { T, FILL: typeof FILL === 'undefined' ? {} : FILL, LD: typeof LD === 'undefined' ? null : LD };", box);
  const { T, FILL, LD } = box.__o, t = T[lang];
  if (!t) throw new Error(`T.${lang} 가 없습니다`);
  const miss = k => { problems.push(`${where}: "${k}" 없음`); return null; };
  for (const k of ["title", "desc"]) if (!t[k]) miss(k);

  let html = src.replace(/<html[^>]*>/, `<html lang="${lang}">`)
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(t.title || "")}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, (_, a) => a + esc(t.desc || "").replace(/"/g, "&quot;"));
  html = between(html, "head", head(page, lang, { title: "", desc: "", ...t }, LD ? LD(lang, d) : []), where);
  html = between(html, "header", header(page, lang), where);
  html = between(html, "footer", footer(page, lang), where);

  // 스크립트와 스타일 안의 글자는 건드리지 않는다
  const keep = [];
  html = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, m => `\u0001${keep.push(m) - 1}\u0001`);
  html = inner(html, "data-fill", k => (FILL[k] ? String(FILL[k](lang, d)) : miss("FILL." + k)));
  html = inner(html, "data-html", k => (typeof t[k] === "string" ? t[k] : miss(k)));
  html = inner(html, "data-i18n", k => (typeof t[k] === "string" ? esc(t[k]) : miss(k)));
  html = html.replace(/<[a-zA-Z][^>]*\sdata-attr="([^"]*)"[^>]*>/g, (tag, spec) => spec.split(";").filter(Boolean).reduce((s, one) => {
    const [name, key] = one.split(":").map(x => x.trim()), v = t[key];
    if (typeof v !== "string") { miss(key); return s; }
    const val = `${name}="${esc(v).replace(/"/g, "&quot;")}"`, re = new RegExp(`(\\s)${name}="[^"]*"`);
    return re.test(s) ? s.replace(re, (_, sp) => sp + val) : s.replace(/\s*(\/?)>$/, (_, slash) => ` ${val}${slash}>`);
  }, tag));
  // 가운뎃점과 닫는 괄호 뒤의 조사가 줄 맨 앞에 오지 않게 앞 글자에 붙인다(U+2060)
  if (lang === "ko") html = toKo(html).replace(/(<(?!option|title|script)[^>]+>)([^<]+)/g, (_, tag, text) => tag + text.replace(/(?<=[가-힣])·(?=[가-힣])|(?<=[)%’”])(?=[가-힣])/g, "\u2060$&"));
  return html.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[i]);
}

for (const page of PAGES) {
  const f = path.join(site, page.file + ".html");
  if (!fs.existsSync(f)) { problems.push(`${page.file}.html 파일 없음`); continue; }
  const src = fs.readFileSync(f, "utf8");
  try {
    write(page.file + ".html", render(src, page, "ja"));
    if (page.ko) write(`ko/${page.file}.html`, render(src, page, "ko"));
  } catch (e) { problems.push(`${page.file}.html: ${e.message}`); }
}
const listed = PAGES.filter(p => p.index !== false && fs.existsSync(path.join(site, p.file + ".html")));
const urls = listed.flatMap(p => [p.url, ...(p.ko ? ["/ko" + (p.url === "/" ? "" : p.url)] : [])]);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${ORIGIN}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);

if (problems.length) console.error("확인할 것:\n- " + problems.join("\n- "));
console.log(changed.length ? `${check ? "다시 만들어야 할" : "바뀐"} 파일 ${changed.length}개: ${changed.join(", ")}` : "바뀐 파일 없음");
if (problems.length || (check && changed.length)) process.exit(1);
