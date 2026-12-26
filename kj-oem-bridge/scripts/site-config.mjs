// 사이트 주소·페이지 목록·공용 머리글과 바닥글. 여기만 고치고 `node scripts/build-site.mjs` 를 돌리면 모든 페이지에 반영된다.
export const ORIGIN = "https://scent-bridge.vercel.app"; // 도메인을 사면 이 줄만 바꾼다

// 운영자 정보. 대표가 확인해 준 값만 적는다. 비어 있으면 "문의하면 알려 드린다"는 안내가 대신 나온다.
export const OPERATOR = {
  ja: { name: "", rep: "", address: "", phone: "" },
  ko: { name: "", rep: "", bizno: "", address: "", phone: "" },
};

// file: site/ 아래 파일 이름, url: 주소, ko: 한국어판을 만들지, index: 검색에 넣을지, og: site/og/ 안의 이미지 이름
export const PAGES = [
  { file: "index", url: "/", ko: true, og: "home" },
  { file: "find", url: "/find", ko: true, og: "home" },
  { file: "start", url: "/start", ko: true, og: "home" },
  { file: "makers", url: "/makers", ko: true, og: "makers", cta: { href: "#apply", ja: "掲載を申し込む", ko: "우리 공장 등록하기" } },
  { file: "creators", url: "/creators", ko: true, og: "home" },
  { file: "guide/index", url: "/guide", og: "guide" },
  { file: "guide/socks", url: "/guide/socks", og: "guide-socks" },
  { file: "guide/apparel", url: "/guide/apparel", og: "guide-apparel" },
  { file: "guide/fragrance", url: "/guide/fragrance", og: "guide-fragrance" },
  { file: "privacy", url: "/privacy", ko: true, og: "home" },
  { file: "account", url: "/account", ko: true, og: "home", index: false },
];

const NAV = [
  ["/find", "工場を探す", "제조사 찾기"],
  ["/#price", "料金", "요금"],
  ["/guide", "実務ガイド", null], // null = 그 언어에는 넣지 않는다
  ["/makers", "韓国の工場の方へ", "공장 등록"],
  ["/#contact", "お問い合わせ", "문의"],
];
const FOOT = [
  { ja: "ブランドの方へ", ko: "브랜드", links: [["/start", "製作依頼書を作る", "제작 의뢰서 만들기"], ["/find", "工場を探す", "제조사 찾기"], ["/#price", "料金", "요금"], ["/creators", "インフルエンサーの方・PRのご依頼", "인플루언서·홍보 의뢰"]] },
  { ja: "輸入の実務ガイド", ko: null, links: [["/guide/socks", "靴下をOEMする前に"], ["/guide/apparel", "アパレルをOEMする前に"], ["/guide/fragrance", "香りの製品をOEMする前に"]] },
  { ja: "韓国の工場の方へ", ko: "한국 공장", links: [["/makers", "掲載のご案内", "등록 안내"], ["/makers#edit", "掲載情報の修正・削除", "게재 정보 수정·삭제"]] },
  { ja: "運営", ko: "운영", links: [["/#contact", "お問い合わせ", "문의"], ["/privacy", "プライバシーポリシー・運営者情報", "개인정보처리방침·운영자 정보"], ["/account", "ログイン", "로그인"]] },
];
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pick = (lang, ja, ko) => (lang === "ko" ? ko : ja);

export function header(page, lang) {
  const cta = page.cta || { href: "/start", ja: "製作依頼書を作る", ko: "의뢰서 만들기" };
  const cur = h => (h === page.url ? ' aria-current="page"' : "");
  const links = NAV.filter(n => pick(lang, n[1], n[2])).map(n => `<a href="${n[0]}"${cur(n[0])}>${esc(pick(lang, n[1], n[2]))}</a>`).join("");
  const other = l => (l === "ja" ? page.url : page.ko ? "/ko" + (page.url === "/" ? "" : page.url) : "/ko");
  const lng = [["ja", "日本語"], ["ko", "한국어"]].map(([l, t]) => `<a data-keep href="${other(l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  return `<a class="skip" href="#main">${pick(lang, "本文へ", "본문으로")}</a>
<header class="sb-head"><div class="wrap">
<a class="sb-mark" href="/">SCENT<i>·</i>BRIDGE</a>
<nav class="sb-nav" id="sb-nav" aria-label="${pick(lang, "メインメニュー", "주 메뉴")}">${links}<a href="/account" data-acct data-my="${pick(lang, "マイページ", "마이페이지")}"${cur("/account")}>${pick(lang, "ログイン", "로그인")}</a><a class="sb-btn" href="${cta.href}">${esc(pick(lang, cta.ja, cta.ko))}</a></nav>
<div class="sb-lang" role="group" aria-label="${pick(lang, "言語", "언어")}">${lng}</div>
<button class="sb-menu" type="button" aria-expanded="false" aria-controls="sb-nav">${pick(lang, "メニュー", "메뉴")}</button>
</div></header>`;
}

export function footer(page, lang) {
  const cols = FOOT.filter(c => pick(lang, c.ja, c.ko)).map(c => `<div><h2>${esc(pick(lang, c.ja, c.ko))}</h2><ul>${c.links.filter(l => pick(lang, l[1], l[2])).map(l => `<li><a href="${l[0]}">${esc(pick(lang, l[1], l[2]))}</a></li>`).join("")}</ul></div>`).join("");
  const fine = lang === "ja"
    ? ["掲載工場は、公開情報と韓国の工場登録リストをもとに当方が調べた会社で、提携先ではありません。", "表示・許可・関税に関する記載は一般的な目安です。個別の製品については、所管の行政機関や税関にご確認ください。"]
    : ["목록의 제조사는 각 회사의 공개 정보와 한국 공장등록 명단을 바탕으로 저희가 조사한 곳입니다. 제휴를 뜻하지 않습니다.", "표시·허가·관세 내용은 일반적인 기준입니다. 개별 제품은 담당 기관과 세관에 확인해 주세요."];
  return `<footer class="sb-foot"><div class="wrap"><div class="cols">${cols}</div>
<div class="fine">${fine.map(f => `<p>${f}</p>`).join("")}<p>© 2026 SCENT BRIDGE</p></div></div></footer>`;
}

const FONTS = {
  ja: "family=Shippori+Mincho:wght@600;800&amp;family=Zen+Kaku+Gothic+New:wght@400;500;700",
  ko: "family=Gowun+Batang:wght@400;700&amp;family=IBM+Plex+Sans+KR:wght@400;500;700&amp;family=Shippori+Mincho:wght@600;800",
};

export function head(page, lang, t, ld) {
  const ko = "/ko" + (page.url === "/" ? "" : page.url), here = lang === "ko" ? ko : page.url, abs = p => ORIGIN + p;
  const font = `https://fonts.googleapis.com/css2?${FONTS[lang]}&amp;display=swap`;
  return [
    page.index === false ? `<meta name="robots" content="noindex">` : "",
    `<link rel="canonical" href="${abs(here)}">`,
    page.ko ? `<link rel="alternate" hreflang="ja" href="${abs(page.url)}">\n<link rel="alternate" hreflang="ko" href="${abs(ko)}">\n<link rel="alternate" hreflang="x-default" href="${abs(page.url)}">` : "",
    `<meta property="og:site_name" content="SCENT BRIDGE"><meta property="og:type" content="${page.url.startsWith("/guide/") ? "article" : "website"}"><meta property="og:locale" content="${lang === "ko" ? "ko_KR" : "ja_JP"}">`,
    `<meta property="og:title" content="${esc(t.ogTitle || t.title)}"><meta property="og:description" content="${esc(t.ogDesc || t.desc)}"><meta property="og:url" content="${abs(here)}">`,
    `<meta property="og:image" content="${ORIGIN}/og/${page.og || "home"}-${lang}.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`,
    `<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    // 글꼴 목록만 약 150KB다. 첫 화면은 이것을 기다리지 않고 글부터 보여 준다. 다른 페이지는 줄이 밀리지 않게 기다린다
    page.url === "/"
      ? `<link rel="preload" as="style" href="${font}"><link id="fontcss" rel="stylesheet" href="${font}" media="print" onload="this.media='all'" onerror="this.media='all'"><noscript><link rel="stylesheet" href="${font}"></noscript>`
      : `<link rel="stylesheet" href="${font}">`,
    `<link rel="stylesheet" href="/sb.css">`,
    ...ld.map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`),
  ].filter(Boolean).join("\n");
}
