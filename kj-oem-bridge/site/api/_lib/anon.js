// 제조사 원본 → 공개용(회사명·연락처 제외). 관리자 화면·실서버 목록·site/data.js 가 모두 이 규칙 하나를 쓴다.
// [찾을 말, id, 일본어, 한국어, 일본 구분, 먼저 지울 말]. 일본어 낱말은 견적 요청 글에서 품목을 찾을 때 쓴다.
// 마지막 칸: "섬유향수"의 향수, "바디 스프레이"의 스프레이처럼 다른 품목 이름에 들어 있는 글자로 잘못 잡히는 것을 막는다.
export const TAGS = [
  [["향수", "퍼퓸", "EDP", "オードトワレ", "オードパルファム"], "perfume", "香水", "향수", "cos", /섬유\s*향수|헤어\s*퍼퓸|퍼퓸\s*태그|퍼퓸 포함/g],
  [["디퓨저"], "diffuser", "ディフューザー", "디퓨저", "goods"],
  [["룸미스트", "스프레이", "ルームミスト"], "roomspray", "ルームスプレー", "룸스프레이", "goods", /(바디|헤어)\s*스프레이/g],
  [["캔들", "향초"], "candle", "キャンドル", "캔들", "goods"],
  [["섬유향수", "패브릭", "린넨"], "fabric", "ファブリックミスト", "섬유향수", "goods", /(린넨|패브릭)\s*(류|원단|셔츠|의류)/g],
  [["필로우미스트"], "pillow", "ピローミスト", "필로우미스트", "goods"],
  [["헤어"], "hair", "ヘアミスト・ヘアケア", "헤어미스트·헤어케어", "cos"],
  [["바디"], "body", "ボディミスト・ボディケア", "바디미스트·바디케어", "cos"],
  [["화장품", "스킨"], "skincare", "スキンケア・化粧品", "스킨케어·화장품", "cos"],
  [["인센스"], "incense", "インセンス", "인센스", "goods"],
  [["사쉐", "샤쉐", "방향제"], "sachet", "サシェ・芳香剤", "사쉐·방향제", "goods"],
  [["탈취제"], "deodorant", "消臭剤", "탈취제", "goods"],
  [["양말", "삭스", "스타킹", "靴下", "ソックス"], "socks", "靴下", "양말", "wear"],
  [["의류", "티셔츠", "맨투맨", "후드", "니트", "셔츠", "팬츠", "봉제", "어패럴", "의복", "스웨터", "스웨타", "쉐타", "가디건", "남방", "블라우스", "바지", "운동복", "트레이닝복", "유니폼", "T-SHIRT", "シャツ", "スウェット", "パーカー", "ニット", "セーター", "カーディガン", "服"], "apparel", "アパレル", "의류", "wear"],
];
const tagsOf = items => TAGS.filter(t => { const s = t[5] ? items.replace(t[5], "") : items; return t[0].some(k => s.includes(k)); }).map(t => t[1]);
const REGION = { "서울": "ソウル", "경기": "京畿道", "인천": "仁川", "부산": "釜山", "울산": "蔚山", "충북": "忠清北道", "충남": "忠清南道", "세종": "世宗", "대구": "大邱", "대전": "大田", "광주": "光州", "강원": "江原道", "경북": "慶尙北道", "경남": "慶尙南道", "전북": "全羅北道", "전남": "全羅南道", "제주": "済州" };
const CERTS = ["ISO 22716", "ISO 9001", "ISO 14001", "CGMP"];

export const tagList = () => TAGS.map(t => ({ id: t[1], ja: t[2], ko: t[3], kind: t[4] }));

export function anon(r) {
  const items = r["주력품목"] || "";
  const mq = r["MOQ"] || "";
  const m = mq.startsWith("미확인") ? null : /(\d[\d,]*)\s*(?:개|켤레|장|족)/.exec(mq);
  const regKo = Object.keys(REGION).find(k => (r["소재지"] || "").includes(k));
  const cert = r["인증"] || "", exp = r["수출경험"] || "";
  const certs = CERTS.filter(c => cert.includes(c));
  if (cert.includes("비건")) certs.push("Vegan");
  const trade = exp.startsWith("미확인") ? "" : exp; // "미확인(…)", "일본 미확인", "일본어 페이지"는 거래로 세지 않는다
  return {
    id: r.id, tags: tagsOf(items),
    moq: m ? Number(m[1].replace(/,/g, "")) : null,
    region: { ko: regKo || "비공개", ja: REGION[regKo] || "非公開" },
    certs, japan: /일본(?!어| ?미확인)/.test(trade), export: !!trade,
    large: (r["회사명"] || "").startsWith("[대형]"), checked: r["확인일"] || "",
    registered: r["공장등록"] === "확인",
  };
}

// 견적 요청 글에서 품목 id를 찾는다. 화면에서 고른 이름("サシェ・芳香剤")은 가운뎃점 앞뒤 어느 쪽만 있어도 찾는다.
const itemTags = text => {
  const s = String(text || ""), found = tagsOf(s);
  return TAGS.filter(t => found.includes(t[1]) || [t[1], ...`${t[2]}・${t[3]}`.split(/[・·]/)].some(w => s.includes(w))).map(t => t[1]);
};
// "３００個", "1,000", "1만2천", "5백개", "300〜500" → 첫 숫자. 읽지 못하면 null
const qtyOf = v => {
  const m = /(?=\d)(?:(\d+(?:\.\d+)?)[万만])?(?:(\d+(?:\.\d+)?)[千천])?(?:(\d+)[百백])?(\d+(?:\.\d+)?)?/.exec(String(v ?? "").normalize("NFKC").replace(/[,\s]/g, ""));
  return m && Math.round((m[1] || 0) * 1e4 + (m[2] || 0) * 1e3 + (m[3] || 0) * 100 + Number(m[4] || 0));
};
// 요청에 맞는 공장 후보(관리자 화면 전용). 공개 수량이 맞는 곳 → 수량 비공개 → 최소 수량이 더 큰 곳 순서.
export function candidates(makers, r, tag) {
  const byItem = itemTags(r.item), tags = tag ? [tag] : byItem.length ? byItem : itemTags(r.message), qty = qtyOf(r.qty);
  const fit = m => (m.moq == null ? 1 : qty && m.moq > qty ? 2 : 0);
  const list = makers.filter(m => !m.hidden).map(m => ({ ...anon(m), name: m["회사명"], moqText: m.MOQ || "", contact: m["문의창구"] || "" }))
    .filter(m => m.tags.some(t => tags.includes(t))).map(m => ({ ...m, fit: fit(m) }))
    .sort((a, b) => a.fit - b.fit || (a.moq || 0) - (b.moq || 0) || a.id.localeCompare(b.id, "en", { numeric: true }));
  return { tags, qty, list };
}

// 간단한 CSV 파서/작성기 (따옴표·줄바꿈 지원)
export function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.some(c => c.trim())).map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").replace(/^'(?='*[=+\-@＝＋－＠\t\r\n])/, "")])));
}
export function toCsv(list, cols) {
  const esc = v => { let s = v == null ? "" : String(v); if (/^'*[=+\-@＝＋－＠\t\r\n]/.test(s)) s = "'" + s; /* 엑셀 수식으로 읽히지 않게 */ return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [cols.join(","), ...list.map(r => cols.map(c => esc(r[c])).join(","))].join("\r\n");
}
