// 공장·인플루언서에게 보여 줄 글에서 브랜드의 회사명·이름·연락처를 가린다.
// 저장된 원문은 그대로 두고 읽을 때마다 처리하므로, 연락처가 본문에 든 예전 의뢰서에도 적용된다.
export const MASK = "***";

const N = "[0-9０-９]", GAP = "[ \\t　()（）.\\-‐-―−－ー]{0,2}";
const EMAIL = /[\w.+-]+[@＠][\w-]+(?:\.[\w-]+)+|[@＠][A-Za-z_][\w.]{2,}/g; // 메일 주소와 @계정명
const PHONE = new RegExp(`(?<!${N}[.,\\-/‐-―−－]?)(?:[+＋]${N}{1,3}${GAP}(?:[(（][0０][)）])?${GAP}|[(（]?[0０]|8[12][ -])${N}{1,4}${GAP}${N}{2,4}${GAP}${N}{3,4}(?!${N})`, "g");
const isPhone = s => s.normalize("NFKC").replace(/\D/g, "").length >= 9; // 날짜·수량은 숫자가 이보다 적다

// "会社・ブランド: …", "담당자: …", "【メール】…" 처럼 연락처를 적은 줄. 예전 의뢰서가 붙이던 공장 후보 줄도 함께 뺀다.
const WHAT = "会社|社|ブランド|屋号|担当|氏|名前|[eE]?-?メール|電話|携帯|連絡先|住所|ホームページ|회사|상호|업체|브랜드|담당|이름|성함|성명|이?메일|전화|연락처|휴대폰|휴대전화|핸드폰|팩스|카카오톡|카톡|주소|홈페이지|company|brand|name|contact|e-?mail|mail|tel|phone|mobile|fax|line|instagram|条件に合う掲載メーカー|조건에 맞는 게재 제조사";
const TAIL = "名|者|様|アドレス|番号|電話|자|명|번호|주소|아이디|id|name|address|number";
const CONTACT_LINE = new RegExp(`^[^\\p{L}\\n]*(?:[ご貴御お]?(?:${WHAT})(?: ?(?:${TAIL})){0,2}[ 　・·/／&(（]{0,3}){1,3}[)） 　】\\]]{0,3}[:：】\\]].*\\n?`, "gimu");

const LEGAL = /株式会社|有限会社|合同会社|合資会社|주식회사|유한회사|㈱|㈲|㈜|[(（](?:株|有|合|주|유)[)）]|\b(?:co\.?,? ?ltd|inc|llc|ltd|corp)\b\.?/gi;
const VAGUE = /^(?:個人(?:事業主)?|未定|なし|無し|検討中|準備中|개인(?:사업자)?|미정|없음|준비 ?중|担当者?|담당자?|none)$/i;
const word = s => (/^\w/.test(s) ? "(?<!\\w)" : "") + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*") + (/\w$/.test(s) ? "(?!\\w)" : "");

// 회사명 칸과 담당자 칸의 값이 본문에 다시 나오면 가린다. "株式会社"를 뗀 이름, 성만 쓴 이름도 찾는다.
function namesOf({ company, name }) {
  const co = String(company || "").replace(LEGAL, " ").trim(), who = String(name || "").trim();
  const all = [co, ...co.split(/[/／|｜()（）「」『』,、，\n]/), who, ...who.split(/[\s　・]+/)].map(s => s.trim()).filter(s => s.length > 1 && !VAGUE.test(s));
  return all.length ? new RegExp([...new Set(all)].sort((a, b) => b.length - a.length).map(word).join("|"), "gi") : null;
}

// 브랜드의 메일과 도메인이 같은 주소는 그 회사의 사이트다. 누구나 쓰는 메일 서비스는 제외한다.
const FREE_MAIL = /^(?:gmail|googlemail|yahoo|ymail|icloud|me|mac|outlook|hotmail|live|msn|docomo|ezweb|au|softbank|i\.softbank|rakuten|naver|daum|hanmail|kakao|nate|proton|protonmail)\./;
function isOwnSite(url, email) {
  const mail = String(email || "").split("@")[1]?.toLowerCase();
  if (!mail || FREE_MAIL.test(mail) || !URL.canParse(url)) return false;
  const site = new URL(url).hostname.replace(/^www\./, "");
  return `.${site}`.endsWith(`.${mail}`) || `.${mail}`.endsWith(`.${site}`);
}

// who: { company, name, email } 요청한 브랜드. own: 이 글을 보는 공장·인플루언서의 번호(다른 번호는 가린다)
export function scrub(text, who, own) {
  const names = namesOf(who);
  const clean = s => (names ? s.replace(names, MASK) : s).replace(/\b[MI]-\d+\b/g, x => (x === own ? x : MASK));
  return String(text || "").replace(CONTACT_LINE, "")
    .split(/(https?:\/\/[^\s<>"'、。）」』】]+)/i) // 참고 제품 주소는 남긴다
    .map((s, i) => (i % 2 ? (isOwnSite(s, who.email) ? MASK : s) : clean(s.replace(EMAIL, MASK).replace(PHONE, m => (isPhone(m) ? MASK : m)))))
    .join("").replace(/\n{3,}/g, "\n\n").trim();
}
