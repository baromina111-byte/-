// 공장·인플루언서에게 보여 줄 글에서 브랜드의 회사명·이름·연락처를 가린다.
// 저장된 원문은 그대로 두고 읽을 때마다 처리하므로, 연락처가 본문에 든 예전 의뢰서에도 적용된다.
// 다 잡지는 못한다. 운영자는 보내기 전에 "이렇게 보입니다"를 꼭 읽는다.
export const MASK = "***";

// 전각 영문·숫자와 반각 가나는 보통 글자로 바꿔 놓고 찾는다 ("ｈａｎａｋｏ＠ｂｒａｎｄ．ｊｐ", "ﾌﾟﾁﾌﾞﾗﾝ").
const plain = s => String(s || "").replace(/[０-９Ａ-Ｚａ-ｚ＠．＿＋－]|[｡-ﾟ]+/g, x => x.normalize("NFKC"));

const AT = "(?: ?@ ?| ?[(（\\[【] ?(?:at|@|アット(?:マーク)?|골뱅이) ?[)）\\]】] ?|[★☆●◎■])", DOT = "(?:\\.| ?[(（\\[【] ?(?:dot|ドット) ?[)）\\]】] ?)";
const EMAIL = new RegExp(`(?<![\\w.+-])[\\w.+-]+${AT}[\\w-]+(?:${DOT}[\\w-]+)*${DOT}[a-z]{2,}|@(?:[a-z_]|\\d+[a-z_]\\w)[\\w.]{2,}`, "gi"); // 메일 주소와 @계정명 ("@300円"은 남긴다)
const N = "[0-9]", GAP = "[ \\t　()（）.\\-‐-―−－ー]{0,2}";
const PHONE = new RegExp(`(?<!${N}[.,\\-/‐-―−－]?)(?:[+]${N}{1,3}${GAP}(?:[(（]0[)）])?${GAP}|[(（]?0|8[12][ -])${N}{1,4}${GAP}${N}{2,4}${GAP}${N}{3,4}(?!${N})`, "g");
const isPhone = s => s.replace(/\D/g, "").length >= 9; // 날짜·수량은 숫자가 이보다 적다
const POST = /〒 ?\d{3}[-‐-―−－ー]?\d{4}[^\n、。]{0,60}/g;

// "会社・ブランド: …", "담당자: …", "【メール】…" 처럼 연락처를 적은 줄. 예전 의뢰서가 붙이던 공장 후보 줄도 함께 뺀다.
const WHAT = "会社|社|ブランド|屋号|担当|氏|名前|[eE]?-?メール|電話|携帯|連絡先|住所|ホームページ|회사|상호|업체|브랜드|담당|이름|성함|성명|이?메일|전화|연락처|휴대폰|휴대전화|핸드폰|팩스|카카오톡|카톡|주소|홈페이지|company|brand|name|contact|e-?mail|mail|tel|phone|mobile|fax|line|条件に合う掲載メーカー|조건에 맞는 게재 제조사";
const TAIL = "名|者|様|アドレス|番号|電話|자|명|번호|주소|아이디|id|name|address|number";
const CONTACT_LINE = new RegExp(`^[^\\p{L}\\n]*(?:[ご貴御お]?(?:${WHAT})(?: ?(?:${TAIL})){0,2}[ 　・·/／&(（]{0,3}){1,3}[)） 　】\\]]{0,3}[:：】\\]].*\\n?`, "gimu");

// "インスタ: petit_blanc", "LINE ID petit12", "인스타 아이디 petit.blanc" 처럼 이름표 뒤에 적은 계정. "Instagram: リール1本", "TikTok 3 posts" 는 남긴다.
const SNS = "インスタ(?:グラム)?|スレッズ|ティックトック|ツイッター|ユーチューブ|フェイスブック|カカオ(?:トーク)?|アカウント|인스타(?:그램)?|스레드|틱톡|트위터|유튜브|페이스북|카카오톡|카톡|계정|아이디|instagram|insta|threads|tiktok|twitter|youtube|facebook|wechat|kakao(?:talk)?";
const HANDLE = new RegExp(`(?<![a-z])(${SNS}|LINE|ライン|라인|X)(?:(?![a-z])|(?=ID))((?: ?[(（]旧? ?(?:twitter|ツイッター)[)）])?[ 　]?(?:の|公式)?[ 　]?(?:ID|アカウント|ユーザー|account|아이디|계정)?(?:名|명)?[ 　]?(?:[:：=＝→]|は|은|는)?[ 　]?[「『"'(（]?)([a-z0-9_][\\w.]*\\w)(?=([ 　]+[a-z]+)?)`, "gi");
const WORD = new RegExp(`^\\d*(?:reels?|stor(?:y|ies)|posts?|feeds?|videos?|shorts?|lives?|photos?|images?|ads?|shop|pages?|reviews?|campaigns?|marketing|contents?|creators?|influencers?|followers?|official|yen|jpy|krw|usd|won|sec|min|pcs|id|url|line|x|${SNS}|[a-z]{0,2})$|^[A-Z]{2,6}$`), SITE = new RegExp(`^(?:${SNS}|line|x)$`, "i");
const handle = (all, label, link, id, next) => {
  if (WORD.test(id) || WORD.test(id.toLowerCase())) return all;
  const odd = /[_.\d]/.test(id), named = /[:：=＝→]|ID|アカウント|ユーザー|account|아이디|계정/i.test(label + link);
  if (/^(?:LINE|ライン|라인|X)$/i.test(label) && !named && !(odd && /[は은는]/.test(link))) return all; // "商品ライン", "サイズX"
  return odd || !next || SITE.test(next.trim()) ? label + link + MASK : all; // 낱말이 이어지면 영어 문장이다
};

const LEGAL = /株式会社|有限会社|合同会社|合資会社|주식회사|유한회사|㈱|㈲|㈜|[(（](?:株|有|合|주|유)[)）]|\b(?:co\.?,? ?ltd|inc|llc|ltd|corp)\b\.?/gi;
const VAGUE = /^(?:個人(?:事業主)?|未定|なし|無し|検討中|準備中|개인(?:사업자)?|미정|없음|준비 ?중|担当者?|담당자?|none)$/i;
const word = s => (/^\w/.test(s) ? "(?<!\\w)" : "") + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*") + (/\w$/.test(s) ? "(?!\\w)" : "");

// 브랜드의 메일 도메인. 누구나 쓰는 메일 서비스는 제외한다. label 은 "info@petit-blanc.co.jp" 의 petit-blanc
const FREE_MAIL = /^(?:gmail|googlemail|yahoo|ymail|icloud|me|mac|outlook|hotmail|live|msn|aol|docomo|ezweb|au|softbank|i\.softbank|rakuten|ocn|nifty|biglobe|so-net|plala|naver|daum|hanmail|kakao|nate|proton|protonmail)\./;
const domainOf = email => { const d = plain(email).split("@")[1]?.trim().toLowerCase(); return d && !FREE_MAIL.test(d) ? d : ""; };
const labelOf = d => d.replace(/\.(?:(?:co|or|ne|gr|com|re|pe)\.)?[a-z]{2,}$/, "").split(".").pop();

// 회사명 칸과 담당자 칸의 값이 본문에 다시 나오면 가린다. "株式会社"를 뗀 이름, 성만 쓴 이름, 메일 도메인의 이름도 찾는다.
function namesOf({ company, name, email }) {
  const co = plain(company).replace(LEGAL, " ").trim(), who = plain(name).trim(), label = labelOf(domainOf(email));
  const all = [co, ...co.split(/[/／|｜()（）「」『』,、，\n]/), who, ...who.split(/[\s　・]+/), label.length > 3 ? label : ""].map(s => s.trim()).filter(s => s.length > 1 && !VAGUE.test(s));
  return all.length ? new RegExp([...new Set(all)].sort((a, b) => b.length - a.length).map(word).join("|"), "gi") : null;
}

// 참고 제품의 주소는 남기고 브랜드 자신의 주소는 가린다: 메일과 도메인이 같은 곳, 주소에 회사 이름이 든 곳, SNS 계정의 첫 화면, 작은 브랜드가 주로 쓰는 쇼핑몰 서비스, 연락용 링크.
const LINK = /(https?:\/\/[\w.-]+(?::\d+)?(?:[/?#][!#-&(-;=?-~]*)?)/i, BARE = /(?<![\w@./-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[!#-&(-;=?-~]*)?/gi;
const PROFILE = [
  /^(?:[\w-]+\.)?(?:instagram|threads|tiktok|twitter|x|facebook|fb|youtube|pinterest|ameblo|note|minne)\.(?:com|net|jp)\/(?!(?:watch|shorts|explore|search|hashtag|playlist|results|reels?|p|tv|i)(?:[/?#]|$))(?:channel\/|c\/|user\/)?[^/?#]+(?:\/(?:reels|tagged|videos|shorts|about|featured|photos)?)?(?:[?#]|$)/,
  /^(?:m\.)?(?:blog|cafe|brand|smartstore)\.naver\.com\/[^/?#]+\/?(?:[?#]|$)/,
  /^[\w-]+\.(?:base\.(?:shop|ec)|thebase\.in|theshop\.jp|official\.ec|buyshop\.jp|handcrafted\.jp|stores\.jp|shop-pro\.jp|myshopify\.com|square\.site|jimdofree\.com|studio\.site|cafe24\.com|imweb\.me)(?:[/?#]|$)/,
  /^(?:line\.me|lin\.ee|lit\.link|linktr\.ee|(?:open|pf)\.kakao\.com)\//,
];
function isOwn(url, { company, email }) {
  const u = url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, ""), site = u.split(/[/:?#]/)[0], mail = domainOf(email);
  if (mail && (`.${site}`.endsWith(`.${mail}`) || `.${mail}`.endsWith(`.${site}`))) return true;
  const latin = [labelOf(mail), plain(company).replace(LEGAL, " ").toLowerCase()].map(s => s.match(/[a-z0-9]+/g) || []);
  return PROFILE.some(p => p.test(u)) || latin.some(w => w.join("").length > 5 && new RegExp("(?<![a-z0-9])" + w.join("[^a-z0-9]?")).test(u));
}

// who: { company, name, email } 요청한 브랜드. own: 이 글을 보는 공장·인플루언서의 번호(다른 번호는 가린다)
export function scrub(text, who, own) {
  const names = namesOf(who), link = s => (isOwn(s, who) ? MASK : s);
  const clean = s => (names ? s.replace(names, MASK) : s).replace(/\b[MI]-\d+\b/g, x => (x === own ? x : MASK));
  return plain(text).replace(CONTACT_LINE, "").split(LINK)
    .map((s, i) => (i % 2 ? link(s) : clean(s.replace(EMAIL, MASK).replace(POST, MASK).replace(BARE, link).replace(HANDLE, handle).replace(PHONE, m => (isPhone(m) ? MASK : m)))))
    .join("").replace(/\n{3,}/g, "\n\n").trim();
}
