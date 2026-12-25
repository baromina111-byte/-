#!/usr/bin/env node
// 서버(site/api) 자동 시험. 임시 폴더를 저장소로 쓰므로 실서버 저장소도, 메일도 건드리지 않는다.
//   node scripts/test-api.mjs     하나라도 어긋나면 1로 끝난다 (배포 전 점검)
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(process.env.SB_SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-test-"));
for (const k of ["BLOB_READ_WRITE_TOKEN", "VERCEL", "RESEND_API_KEY", "NOTIFY_TO", "NOTIFY_FROM"]) delete process.env[k];
process.env.SB_LOCAL_DB = dir;
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
const load = (f, copy = "") => import(pathToFileURL(path.join(root, "api", f)).href + copy); // copy 를 붙이면 같은 파일을 따로 하나 더 띄운다
const { hashPassword, makeToken } = await load("_lib/auth.js");
const { scrub } = await load("_lib/scrub.js");
const { candidates } = await load("_lib/anon.js");
const { default: api } = await load("index.js");

const pw = () => crypto.randomBytes(12).toString("base64url");
const raw = c => { try { return JSON.parse(fs.readFileSync(path.join(dir, c + ".json"), "utf8")); } catch { return []; } };
const db = c => raw(c).filter(x => !x.gone); // 지운 번호의 빈자리는 빼고 본다
const seed = (c, list) => fs.writeFileSync(path.join(dir, c + ".json"), JSON.stringify(list));

// 메일 발송은 가짜로 바꿔 둔다. 시험 중에 밖으로 나가는 요청은 없다.
let sent = [], mailer = () => { throw new Error("시험 중에는 밖으로 요청하지 않습니다"); };
globalThis.fetch = async (url, init) => { sent.push({ url, ...JSON.parse(init.body) }); return mailer(init); };

let ipN = 0;
async function call(method, route, { body, raw, cookie, ip, headers, reqBody } = {}) {
  const text = raw ?? (body === undefined ? null : JSON.stringify(body));
  const req = Object.assign(Readable.from(text == null ? [] : [Buffer.from(text)]), {
    method, url: "/api/index?r=" + route.replace("?", "&") + "&path=" + route.split("?")[0], // vercel.json 의 주소 바꾸기를 거친 모양 그대로
    headers: { host: "site.test", "x-forwarded-for": ip || `10.0.${ipN >> 8}.${ipN++ & 255}`, ...(cookie && { cookie }), ...headers },
  });
  if (reqBody) Object.defineProperty(req, "body", reqBody);
  const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; }, send(s) { this.body = s; } };
  await api(req, res);
  return { code: res.code, body: res.body, headers: res.headers, cookie: String(res.headers["set-cookie"] || "").split(";")[0] };
}
const get = (route, cookie) => call("GET", route, { cookie });
const post = (route, body, cookie, more) => call("POST", route, { body, cookie, ...more });
const ok = r => { assert.equal(r.code, 200, `${r.code} ${JSON.stringify(r.body)}`); return r; };
const no = (r, code, error) => { assert.equal(r.code, code, `${r.code} ${JSON.stringify(r.body)}`); if (error) assert.equal(r.body.error, error); return r; };
const hides = (value, ...words) => { const s = JSON.stringify(value); for (const w of words) assert.ok(!s.includes(w), `"${w}" 이(가) 보입니다: ${s.slice(0, 300)}`); };
const signup = async (role, email, more = {}) => { const password = pw(); const r = ok(await post("auth/signup", { role, email, password, name: "시험 담당", company: "시험 회사", ...more })); return { ...r.body.user, password, cookie: r.cookie }; };

let failed = 0, n = 0;
async function test(name, fn) {
  n++;
  try { await fn(); console.log("통과  " + name); } catch (e) { failed++; console.error(`실패  ${name}\n      ${e.message.split("\n").slice(0, 6).join("\n      ")}`); }
}
const quiet = async fn => { const { error, warn } = console; console.error = console.warn = () => {}; try { return await fn(); } finally { Object.assign(console, { error, warn }); } };

// ---------- 준비: 공장 4곳(하나는 숨김), 관리자 ----------
const maker = (id, name, item, moq, more = {}) => ({ id, "회사명": name, "홈페이지": `https://${id.toLowerCase()}.test/`, "소재지": "서울", "주력품목": item, MOQ: moq, "문의창구": `sales@${id.toLowerCase()}.test`, "확인일": "2026-12-01", "공장등록": "확인", ...more });
seed("makers", [maker("M-01", "가나향료", "향수", "500개부터"), maker("M-02", "다라퍼퓸", "향수, 디퓨저", "50개부터"), maker("M-03", "마바센트", "향수", "미확인"), maker("M-04", "사아양말", "양말", "600켤레부터"), maker("M-43", "숨긴공장", "향수", "10개부터", { hidden: true })]);
const adminPw = pw();
process.env.BOOTSTRAP_ADMIN = "admin@site.test|" + hashPassword(adminPw);
let admin, brand, other;
const A = (method, route, body) => call(method, "admin/" + route, { body, cookie: admin });

await test("관리자: 처음 로그인과 잘못된 비밀번호", async () => {
  no(await post("auth/login", { email: "admin@site.test", password: pw(), admin: true }), 401, "bad_credentials");
  const r = ok(await post("auth/login", { email: "Admin@Site.test", password: adminPw, admin: true }));
  admin = r.cookie; assert.equal(r.body.user.role, "admin"); hides(r.body, "scrypt", adminPw);
});

await test("가입: 회원 정보가 나오고 비밀번호 값은 어디에도 없다", async () => {
  brand = await signup("brand", "brand@brand.test", { company: "株式会社プティ香房", name: "山田 太郎", lang: "ja" });
  other = await signup("brand", "other@other.test");
  hides(ok(await get("auth/me", brand.cookie)).body, "scrypt", brand.password, "pass");
  assert.match(db("users").find(u => u.email === "brand@brand.test").pass, /^scrypt:/);
  assert.equal(ok(await get("auth/me")).body.user, null);
});
await test("가입: 잘못된 값과 이미 있는 메일은 받지 않는다", async () => {
  const good = { role: "brand", email: "new@new.test", password: pw(), name: "a", company: "b" };
  no(await post("auth/signup", { ...good, email: "new" }), 400, "invalid_email");
  no(await post("auth/signup", { ...good, password: "1234567" }), 400, "weak_password");
  no(await post("auth/signup", { ...good, company: " " }), 400, "missing_fields");
  no(await post("auth/signup", { ...good, email: "BRAND@brand.test" }), 409, "email_taken");
});
await test("가입·정보 수정으로 관리자나 특정 공장이 될 수 없다", async () => {
  const u = await signup("admin", "sneaky@sneaky.test", { makerId: "M-02", influencerId: "I-01" });
  assert.equal(u.role, "brand"); assert.equal(u.makerId, null);
  const r = ok(await post("auth/profile", { company: "새 이름", role: "admin", makerId: "M-02" }, u.cookie));
  assert.deepEqual([r.body.user.company, r.body.user.role, r.body.user.makerId], ["새 이름", "brand", null]);
});
await test("로그인·로그아웃", async () => {
  ok(await post("auth/login", { email: "brand@brand.test", password: brand.password }));
  no(await post("auth/login", { email: "brand@brand.test", password: brand.password, admin: true }), 403, "not_admin");
  assert.equal(ok(await post("auth/logout", {}, brand.cookie)).cookie, "sb_s=");
  assert.equal(ok(await get("auth/me", brand.cookie + "x")).body.user, null);
});
await test("비밀번호를 바꾸면 다른 기기의 로그인이 끊긴다", async () => {
  const phone = ok(await post("auth/login", { email: "other@other.test", password: other.password })).cookie, next = pw();
  no(await post("auth/password", { current: pw(), next }, other.cookie), 400, "bad_current");
  no(await post("auth/password", { current: other.password, next: "short" }, other.cookie), 400, "weak_password");
  const r = ok(await post("auth/password", { current: other.password, next }, other.cookie));
  assert.equal(ok(await get("auth/me", phone)).body.user, null);
  assert.equal(ok(await get("auth/me", r.cookie)).body.user.email, "other@other.test");
  other = { ...other, password: next, cookie: r.cookie };
});

// ---------- 접수 ----------
const form = { company: "테스트상회", name: "김담당", email: "guest@guest.test" };
await test("문의: 브랜드 문의·공장 등록 신청·정보 수정 요청을 나누고 답장 언어를 남긴다", async () => {
  ok(await post("public/inquiry", { ...form, type: "brand", lang: "ja", message: "相談です" }));
  ok(await post("public/inquiry", { ...form, type: "maker", lang: "ko", item: "양말", qty: "600" }));
  ok(await post("public/inquiry", { ...form, type: "edit", lang: "ko", message: "M-04 전화번호를 고쳐 주세요" }));
  ok(await post("public/inquiry", { ...form, type: "admin", lang: "<b>" }));
  const list = ok(await A("GET", "inquiries")).body.items;
  assert.deepEqual(list.map(x => [x.kind, x.lang]), [["brand", "ja"], ["maker", "ko"], ["edit", "ko"], ["brand", ""]]);
  assert.deepEqual(ok(await A("GET", "summary")).body.inquiries.openByKind, { brand: 2, maker: 1, edit: 1 });
});
await test("접수: 봇 함정과 잘못된 값은 저장하지 않는다", async () => {
  const before = ["inquiries", "requests", "collabs"].map(c => db(c).length);
  for (const [route, more] of [["public/inquiry", {}], ["public/request", {}], ["public/collab", { product: "향수" }]]) {
    ok(await post(route, { ...form, ...more, website: "https://spam.test" }));
    no(await post(route, { ...form, ...more, email: "guest" }), 400, "missing_fields");
    no(await post(route, { ...form, ...more, company: "" }), 400, "missing_fields");
  }
  no(await post("public/collab", form), 400, "missing_fields");
  assert.deepEqual(["inquiries", "requests", "collabs"].map(c => db(c).length), before);
});
await test("견적: 숨긴 공장과 없는 번호는 빼고 3곳까지만 받는다", async () => {
  const { id } = ok(await post("public/request", { ...form, picks: ["M-43", "M-9999", "M-01", "x", "M-02", "M-03", "M-04"], item: "香水", qty: "100", lang: "ja" })).body;
  const r = db("requests").find(x => x.id === id);
  assert.deepEqual([r.picks, r.assigned, r.lang, r.userId, r.status], [["M-01", "M-02", "M-03"], ["M-01", "M-02", "M-03"], "ja", null, "new"]);
  ok(await post("public/request", { ...form, picks: "M-01", message: "あ".repeat(9000) }));
  const last = db("requests").at(-1); assert.deepEqual(last.picks, []); assert.equal(last.message.length, 5000);
});
await test("한 곳에서 이어서 보내면 5건까지만 받는다", async () => {
  const before = db("inquiries").length, codes = [];
  for (let i = 0; i < 12; i++) codes.push((await post("public/inquiry", form, null, { ip: "203.0.113.5" })).code);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429, 429, 429, 429, 429, 429, 429]);
  assert.equal(db("inquiries").length, before + 5);
  const joins = [];
  for (let i = 0; i < 7; i++) joins.push((await post("auth/signup", { email: `many${i}@many.test`, password: pw(), name: "a", company: "b" }, null, { ip: "203.0.113.6" })).code);
  assert.deepEqual(joins, [200, 200, 200, 200, 200, 429, 429]);
});
await test("로그인을 8번 틀리면 잠시 막고, 빈칸은 틀린 횟수로 세지 않는다", async () => {
  const ip = "203.0.113.7", login = (email, password) => post("auth/login", { email, password }, null, { ip });
  for (let i = 0; i < 10; i++) no(await login("", ""), 400, "missing_fields");
  for (let i = 0; i < 8; i++) no(await login("brand@brand.test", pw()), 401, "bad_credentials");
  no(await login("brand@brand.test", brand.password), 429, "too_many_attempts");
  ok(await post("auth/login", { email: "brand@brand.test", password: brand.password }));
});
await test("너무 큰 요청, 깨진 요청, 다른 사이트에서 보낸 요청을 막는다", async () => {
  no(await post("public/inquiry", { ...form, message: "x".repeat(70e3) }), 413, "too_large");
  for (const raw of ["null", "{bad", "[1]", "\"a\"", ""]) no(await call("POST", "public/inquiry", { raw }), 400, "missing_fields");
  no(await call("POST", "public/inquiry", { reqBody: { get() { throw new Error("Invalid JSON"); } } }), 400, "bad_json");
  for (const origin of ["null", "https://evil.test", "x"]) no(await post("public/inquiry", form, null, { headers: { origin } }), 403, "bad_origin");
  ok(await post("public/inquiry", form, null, { headers: { origin: "https://site.test" } }));
  no(await get("no/such/route"), 404, "not_found");
});

// ---------- 남의 것이 보이지 않는다 ----------
let mine;
await test("견적: 다른 회원의 것도, 같은 메일로 먼저 보낸 비회원 것도 보이지 않는다", async () => {
  const guest = ok(await post("public/request", { ...form, email: "victim@victim.test", message: "비밀" })).body.id;
  const thief = await signup("brand", "victim@victim.test");
  assert.deepEqual(ok(await get("me/requests", thief.cookie)).body.requests, []);
  no(await post(`me/requests/${guest}/message`, { text: "보여 주세요" }, thief.cookie), 404);
  mine = ok(await post("public/request", { item: "香水", qty: "500", message: "はじめまして", lang: "ja" }, brand.cookie)).body.id;
  assert.deepEqual(ok(await get("me/requests", brand.cookie)).body.requests.map(r => r.id), [mine]);
  assert.deepEqual(ok(await get("me/requests", other.cookie)).body.requests, []);
  no(await post(`me/requests/${mine}/message`, { text: "x" }, other.cookie), 404);
  ok(await post(`me/requests/${mine}/message`, { text: "追加です" }, brand.cookie));
  // 본인 확인을 마친 비회원 요청은 관리자가 이어 줄 수 있다
  ok(await A("PATCH", "requests/" + guest, { userId: thief.id }));
  assert.equal(ok(await get("me/requests", thief.cookie)).body.requests.length, 1);
});
await test("견적: 내부 메모와 공개 전 견적은 브랜드에게 보이지 않는다", async () => {
  ok(await A("PATCH", "requests/" + mine, { notes: "내부메모문구", quote: { makerId: "M-01", price: "3500원", shared: false } }));
  ok(await A("POST", `requests/${mine}/message`, { to: "internal", text: "내부대화문구" }));
  ok(await A("POST", `requests/${mine}/message`, { to: "brand", text: "確認しました" }));
  let r = ok(await get("me/requests", brand.cookie)).body.requests[0];
  hides(r, "내부메모문구", "내부대화문구", "가나향료", "3500원"); assert.equal(r.messages.at(-1).text, "確認しました");
  ok(await A("PATCH", "requests/" + mine, { shareQuote: "M-01" }));
  r = ok(await get("me/requests", brand.cookie)).body.requests[0];
  assert.equal(r.quotes[0].price, "3500원"); hides(r, "가나향료");
});
await test("로그인하지 않았거나 역할이 다르면 들어갈 수 없다", async () => {
  const adminRoutes = ["GET summary", "GET backup", "GET export", "GET users", "GET requests", "GET requests/" + mine, "GET inquiries", "GET makers", "GET brands", "GET influencers", "GET collabs", "POST import", "POST users", "POST makers", "POST influencers", "PATCH requests/" + mine, "PATCH users/x", "PATCH collabs/x", "PATCH influencers/x", "DELETE requests/" + mine, "DELETE users/x", `POST requests/${mine}/message`, "POST collabs/x/message"];
  for (const one of adminRoutes) { const [m, r] = one.split(" "); const body = m === "GET" ? undefined : {}; no(await call(m, "admin/" + r, { body }), 401); no(await call(m, "admin/" + r, { body, cookie: brand.cookie }), 403); }
  for (const r of ["maker/requests", "influencer/collabs", "me/influencer"]) { no(await get(r), 401); no(await get(r, brand.cookie), 403); }
  no(await get("me/requests"), 401); no(await post(`maker/requests/${mine}/quote`, {}, brand.cookie), 403);
  assert.ok(db("requests").some(r => r.id === mine));
});

// ---------- 공장·인플루언서에게 연락처가 가지 않는다 ----------
const who = { company: "株式会社プティ香房", name: "山田 太郎", email: "yamada@petit.test" }, secret = ["プティ香房", "山田", "太郎", "yamada", "petit.test", "1234", "M-03"];
const url = "https://shop.test/item/9?ref=0312345678";
const oldJa = `品目: 香水\n数量: 100個\n参考URL: ${url}\n\n会社・ブランド: ${who.company}\nご担当者: ${who.name}\nメール: ${who.email}\n\n条件に合う掲載メーカー: M-02, M-03`;
const oldKo = `품목: 향수\n수량: 100개\n참고 URL: ${url}\n\n회사·브랜드: 株式会社プティ香房\n담당자: 山田 太郎\n이메일: yamada@petit.test\n\n조건에 맞는 게재 제조사: M-02, M-03`;
const newer = `ウッディ系の香りです。プティ香房の既存品に近いもの。電話 03-1234-5678 / ０９０－１２３４－５６７８、yamada@petit.test\n参考: ${url}`;
let f2, f1, sentReq;
await test("공장: 연결 전에는 비어 있고, 배정되고 메시지를 받은 견적만 본다", async () => {
  f2 = await signup("maker", "m2@factory.test"); f1 = await signup("maker", "m1@factory.test");
  assert.equal(ok(await get("maker/requests", f2.cookie)).body.linked, false);
  assert.equal(ok(await A("GET", "summary")).body.users.waiting, 2);
  ok(await A("PATCH", "users/" + f2.id, { makerId: "M-02" })); ok(await A("PATCH", "users/" + f1.id, { makerId: "M-01" }));
  const list = async u => ok(await get("maker/requests", u.cookie)).body.requests;
  sentReq = ok(await post("public/request", { ...who, item: "香水", qty: "100", message: oldJa, picks: ["M-02"], lang: "ja" })).body.id;
  assert.deepEqual(await list(f2), []); // 배정만 되고 아직 전달 전
  no(await post(`maker/requests/${sentReq}/quote`, { price: "1" }, f2.cookie), 404);
  ok(await A("POST", `requests/${sentReq}/message`, { to: "maker", makerId: "M-02", text: "견적 부탁드립니다. 의뢰처는 プティ香房 山田님(yamada@petit.test, 03-1234-5678), 후보는 M-02와 M-03입니다." }));
  assert.deepEqual((await list(f2)).map(r => [r.id, r.createdAt]), [[sentReq, db("requests").at(-1).messages[0].at]]); assert.deepEqual(await list(f1), []); // 받은 날은 전달한 날
  no(await post(`maker/requests/${sentReq}/quote`, { price: "1" }, f1.cookie), 404);
  ok(await post(`maker/requests/${sentReq}/quote`, { price: "3,500원", moq: "100개" }, f2.cookie));
  ok(await post(`maker/requests/${sentReq}/message`, { text: "010-9999-8888로 전화 주세요" }, f2.cookie));
  ok(await A("PATCH", "requests/" + sentReq, { assigned: ["M-01"] })); // 배정을 풀면 보이지도, 쓸 수도 없다
  assert.deepEqual(await list(f2), []); no(await post(`maker/requests/${sentReq}/message`, { text: "x" }, f2.cookie), 404);
  ok(await A("PATCH", "requests/" + sentReq, { assigned: ["M-02"] }));
});
await test("견적을 고쳐 써서 공개하면 브랜드는 고친 글을, 공장은 자기가 보낸 글을 본다", async () => {
  const before = db("requests").find(r => r.id === sentReq);
  seed("requests", db("requests").map(r => (r.id === sentReq ? { ...r, userId: brand.id } : r)));
  for (const price of ["3,500ウォン", "3,600ウォン"]) ok(await A("PATCH", "requests/" + sentReq, { quote: { makerId: "M-02", price, moq: "100個", shared: true } }));
  const own = async (r, u) => ok(await get(r, u.cookie)).body.requests.find(x => x.id === sentReq), b = await own("me/requests", brand);
  assert.deepEqual(b.quotes.map(q => q.price), ["3,600ウォン"]); hides(b, "3,500원"); assert.equal((await own("maker/requests", f2)).myQuote.price, "3,500원");
  seed("requests", db("requests").map(r => (r.id === sentReq ? before : r)));
});
await test("공장: 예전·새 형식 모두 회사명·담당자·연락처가 가려지고 제품 주소와 조건은 남는다", async () => {
  for (const message of [oldKo, newer]) {
    const id = ok(await post("public/request", { ...who, item: "香水（プティ香房用）", qty: "100", message, picks: ["M-02"], lang: "ja" })).body.id;
    ok(await A("POST", `requests/${id}/message`, { to: "maker", makerId: "M-02", text: "확인 부탁드립니다." }));
  }
  const list = ok(await get("maker/requests", f2.cookie)).body.requests;
  assert.equal(list.length, 3);
  for (const r of list) { const rest = JSON.parse(JSON.stringify(r).replaceAll(url, "")); hides(rest, ...secret); assert.ok(r.message.includes(url), "제품 주소가 사라졌습니다"); assert.match(r.item, /香水/); }
  const first = list.find(r => r.id === sentReq);
  assert.match(first.message, /数量: 100個/); assert.ok(!/会社|ご担当者|メール/.test(first.message));
  assert.match(first.messages[0].text, /견적 부탁드립니다.*M-02/); assert.equal(first.messages[1].text, "010-9999-8888로 전화 주세요");
  assert.equal(first.myQuote.price, "3,500원");
  // 관리자는 원문과, 공장에게 보이는 글을 함께 본다
  const d = ok(await A("GET", "requests/" + sentReq)).body;
  assert.ok(d.item.message.includes("yamada@petit.test")); hides(d.preview.message.replaceAll(url, ""), ...secret);
});
await test("연락처 가리기: 날짜·수량·가격은 건드리지 않는다", () => {
  for (const s of ["希望納期: 2027-01-15 10000個", "2027/03/31まで、100-300-500個の3段階", "予算 1,000,000円〜3,000,000円", "サイズ 30×40×50、ISO 22716", "単価 0.5〜1.2ドル、@500円", "이름 각인: 있음", "ブランドコンセプト: ナチュラル", "작업 순서: 이메일로 답변 부탁드립니다", "個人で販売します"]) assert.equal(scrub(s, { company: "個人", name: "担当" }), s);
  for (const s of ["03-1234-5678", "(03) 1234-5678", "+81-90-1234-5678", "010.1234.5678", "０３－１２３４－５６７８", "a.b+c@mail.test", "ａ＠mail.test", "@petit_official"]) assert.ok(!/[0-9０-９]{3}|mail|petit/.test(scrub(`連絡は${s}へ`, {})), s + " → " + scrub(`連絡は${s}へ`, {}));
  for (const s of ["【会社名】X", "・電話番号：X", "1. 담당자명: X", "E-mail: X", "○○\nTEL：X"]) assert.ok(!scrub(s, {}).includes("X"), s);
  const site = (url, email) => scrub(`参考 ${url} です`, { email });
  for (const [u, m] of [["https://petit.test/items/9", "a@petit.test"], ["https://www.petit.test", "a@mail.petit.test"], ["http://shop.petit.test/x", "a@petit.test"]]) assert.equal(site(u, m), "参考 *** です", u);
  for (const [u, m] of [["https://shop.test/items/9", "a@petit.test"], ["https://www.yahoo.co.jp/x", "a@yahoo.co.jp"], ["https://notpetit.test/x", "a@petit.test"], ["https://shop.test/", ""]]) assert.equal(site(u, m), `参考 ${u} です`, u);
  const t = Date.now(); for (const s of ["電話 ", "0", "a.", "【", "ブランド名"]) scrub(s.repeat(5000).slice(0, 5000), who); assert.ok(Date.now() - t < 1500, "너무 오래 걸립니다");
});
await test("연락처 가리기: SNS 계정·자기 도메인·꾸며 쓴 메일도 가리고, 홍보 내용과 참고 제품 주소는 남긴다", () => {
  const w = { company: "株式会社プティ香房", name: "山田 太郎", email: "yamada@petit-kobo.test" }, see = s => scrub(s, w, "M-01");
  for (const s of ["弊社ﾌﾟﾃｨ香房の新作", "サイトは petit-kobo.test です", "www.petit-kobo.test/shop", "https://petit-kobo-online.test/item/3", "ｙａｍａｄａ＠ｐｅｔｉｔ－ｋｏｂｏ．ｔｅｓｔ", "yamada(at)petit-kobo.test", "yamada [at] petit-kobo [dot] test", "yamada @ petit-kobo.test", "yamada★petit-kobo.test",
    "インスタ: petit_kobo", "インスタグラムは petitkobo です", "Instagram petit.kobo", "LINE ID: petit12", "LINEのIDは petit12 です", "X(旧Twitter): petitkobo", "TikTok：petitkobo", "인스타 petit_kobo", "카톡 아이디 petit12", "@petit_kobo",
    "https://www.instagram.com/petitk/", "instagram.com/petitk?igsh=1", "https://x.com/petitk", "https://www.youtube.com/@petitk/videos", "https://petitk.base.shop/items/1", "https://petitk.stores.jp", "https://smartstore.naver.com/petitk", "https://lit.link/petitk", "https://line.me/ti/p/petit12", "〒150-0001 東京都渋谷区神宮前1-2-3 プチビル"]) assert.ok(!/petit|yamada|プティ|ﾌﾟﾃｨ|神宮前/i.test(see(s)), s + " → " + see(s));
  for (const s of ["Instagram: リール1本、ストーリーズ2本", "TikTok 3 posts", "YouTube: Shorts 3本", "インスタ PR 投稿、10000フォロワー", "Instagram / TikTok / YouTube", "商品ラインは aroma series", "サイズ X: 20cm, Y: 30cm", "単価 @300円", "https://www.instagram.com/reel/Cabc123/?igsh=1", "https://x.com/shop/status/123", "https://www.youtube.com/watch?v=abc", "https://shop.test/a_b?x=1&y=(2)", "shop.test のような香り", "予算は50万円、No.5のような香り", "①ローズ ②ムスク"]) assert.equal(see(s), s);
  assert.equal(see("M-01とM-02に依頼"), "M-01と***に依頼");
});
await test("인플루언서: 공개 목록에는 규모·분야만 나오고, 시험 계정 I-01은 빠진다", async () => {
  const profile = { platform: "instagram", handle: "handle_secret", url: "javascript:alert(1)", followers: "12,000", categories: ["beauty", "x"] };
  for (let i = 1; i <= 3; i++) { const u = await signup("influencer", `inf${i}@inf.test`, { profile }); assert.equal(u.influencerId, "I-0" + i); if (i < 3) ok(await A("PATCH", "influencers/I-0" + i, { status: "approved", adminNote: "메모문구" })); if (i === 2) f1.inf = u; }
  assert.equal(db("influencers")[0].url, "");
  const r = ok(await get("public/influencers"));
  assert.deepEqual(r.body.influencers.map(p => [p.id, p.band]), [["I-02", "10k-50k"]]); hides(r.body, "handle_secret", "메모문구", "inf2");
  for (const p of [await get("me/influencer", f1.inf.cookie), await post("me/influencer", { bio: "소개" }, f1.inf.cookie)]) { assert.equal(ok(p).body.profile.handle, "handle_secret"); hides(p.body, "메모문구"); }
  const id = ok(await post("public/collab", { ...who, product: "プティ香房 ハンドクリーム", message: oldJa, picks: ["I-01", "I-02", "I-03", "I-99"], lang: "ja" })).body.id;
  assert.deepEqual(db("collabs").at(-1).picks, ["I-02"]);
  const mineOnly = async () => ok(await get("influencer/collabs", f1.inf.cookie)).body.requests;
  assert.deepEqual(await mineOnly(), []);
  ok(await A("POST", `collabs/${id}/message`, { to: "influencer", influencerId: "I-02", text: "山田様(yamada@petit.test)のご依頼です" }));
  const [c] = await mineOnly(); hides(JSON.parse(JSON.stringify(c).replaceAll(url, "")), ...secret); assert.match(c.product, /ハンドクリーム/); assert.equal(c.createdAt, db("collabs").at(-1).messages[0].at);
  ok(await post(`influencer/collabs/${id}/respond`, { decision: "accept", fee: "30000円" }, f1.inf.cookie));
  hides(ok(await A("GET", "collabs/" + id)).body.preview.message.replaceAll(url, ""), ...secret);
  ok(await A("PATCH", "collabs/" + id, { assigned: [] })); assert.deepEqual(await mineOnly(), []);
  no(await post(`influencer/collabs/${id}/message`, { text: "담당에서 빠진 뒤" }, f1.inf.cookie), 404);
});
await test("공장 공개 목록: 회사명·연락처·숨긴 공장이 없고, 저장해 둔 응답을 쓴다", async () => {
  const r = ok(await get("public/makers"));
  assert.deepEqual(r.body.makers.map(m => m.id), ["M-01", "M-02", "M-03", "M-04"]);
  hides(r.body, "가나향료", "다라퍼퓸", "마바센트", "사아양말", "숨긴공장", "sales@", ".test/", "회사명", "문의창구");
  assert.match(r.headers["cache-control"], /s-maxage=3600/); assert.ok(!("set-cookie" in r.headers));
  const odd = await quiet(() => get("public/makers?x=1")); assert.equal(ok(odd).body.makers.length, 4); assert.ok(!/s-maxage/.test(odd.headers["cache-control"]));
});

// ---------- 관리자 ----------
await test("관리자: 조건에 맞는 공장 후보를 순서대로 보여 준다", async () => {
  const match = async q => ok(await A("GET", `requests/${mine}${q || ""}`)).body.match, ids = m => m.list.map(x => [x.id, x.fit]);
  const m = await match(); assert.deepEqual([m.tags, m.qty, ids(m)], [["perfume"], 500, [["M-02", 0], ["M-01", 0], ["M-03", 1]]]);
  assert.equal(m.list[0].name, "다라퍼퓸");
  assert.deepEqual(ids(await match("?tag=socks")), [["M-04", 2]]);
  const qty = ["５００個", "1,000", "1만2천", "5백개", "2万5千個", "300〜500", "未定", ""].map(q => candidates([], { item: "香水", qty: q }).qty);
  assert.deepEqual(qty, [500, 1000, 12000, 500, 25000, 300, null, null]);
});
await test("관리자: 새 글을 열어 보기만 하면 목록 순서가 바뀌지 않는다", async () => {
  for (const col of ["requests", "collabs"]) {
    seed(col, db(col).map((x, i) => (i ? x : { ...x, unread: true, updatedAt: "2026-01-01T00:00:00.000Z" }))); const { id } = db(col)[0];
    ok(await A("PATCH", `${col}/${id}`, { read: true })); assert.deepEqual([db(col)[0].unread, db(col)[0].updatedAt], [false, "2026-01-01T00:00:00.000Z"]);
    ok(await A("PATCH", `${col}/${id}`, { notes: "메모" })); assert.notEqual(db(col)[0].updatedAt, "2026-01-01T00:00:00.000Z");
  }
});
await test("공장 CSV: 내보냈다가 다시 가져와도 번호와 숨김이 그대로다", async () => {
  ok(await A("PATCH", "makers/M-01", { "비고": "=1+1", junk: "x" })); ok(await A("DELETE", "makers/M-03"));
  const before = db("makers").map(m => [m.id, m["회사명"], !!m.hidden]), csv = ok(await A("GET", "export?kind=makers")).body;
  assert.ok(csv.includes("'=1+1") && !csv.includes("junk"));
  ok(await A("POST", "import", { kind: "makers", mode: "replace", csv }));
  assert.deepEqual(db("makers").map(m => [m.id, m["회사명"], m.hidden]), before); assert.equal(db("makers")[0]["비고"], "=1+1");
  no(await A("POST", "import", { kind: "makers", mode: "replace", csv: "id,회사명\nM-01,a\nM-01,b" }), 400, "duplicate_id");
  no(await A("POST", "import", { kind: "makers", csv: "" }), 400, "empty_csv"); no(await A("POST", "import", { kind: "makers", csv: "브랜드명\nx" }), 400, "wrong_csv");
  assert.equal(db("makers").length, 4);
});
await test("공장 CSV 합치기: 지우지 않고, 확인일이 늦은 줄만 바꾸고, 지운 번호와 다른 회사의 번호는 건드리지 않는다", async () => {
  const at = Object.fromEntries(db("makers").map(m => [m.id, m["확인일"]])), merge = (kind, csv) => A("POST", "import", { kind, mode: "merge", csv }), get1 = id => db("makers").find(m => m.id === id);
  const r = ok(await merge("makers", ["id,회사명,주력품목,MOQ,확인일", "M-01,가나향료,향수,300개부터,2099-01-01", "M-03,마바센트,향수,1개부터,2099-01-01", "M-04,다른회사,향수,1개부터,2099-01-01", "M-43,숨긴공장,향수,20개부터,2099-01-01", `,다라퍼퓸,향수,1개부터,${at["M-02"]}`, ",새공장,양말,100켤레부터,2099-01-01"].join("\n"))).body;
  assert.deepEqual([r.added, r.changed, r.skipped, r.total], [1, 2, ["M-03", "M-04"], 5]);
  assert.deepEqual(["M-01", "M-02", "M-03", "M-04", "M-43", "M-101"].map(id => get1(id)?.MOQ), ["300개부터", "50개부터", undefined, "600켤레부터", "20개부터", "100켤레부터"]);
  assert.equal(get1("M-43").hidden, true); ok(await merge("makers", "id,회사명,확인일,숨김\nM-43,숨긴공장,2099-02-01,\nM-101,새공장,2099-02-01,Y")); assert.deepEqual([get1("M-43").hidden, get1("M-101").hidden], [true, true]);
  // 마지막 번호를 지워도 되살아나지 않고, 조사해서 넣은 M-54는 직접 넣은 M-101보다 작아도 들어간다
  ok(await A("DELETE", "makers/M-101")); const s = ok(await merge("makers", "id,회사명,확인일\nM-101,새공장,2099-03-01\nM-54,조사한공장,2099-03-01")).body; assert.deepEqual([s.added, s.skipped, get1("M-101"), get1("M-54")["회사명"]], [1, ["M-101"], undefined, "조사한공장"]);
  assert.deepEqual(ok(await A("GET", "makers")).body.gone.sort(), ["M-03", "M-101"]); ok(await A("DELETE", "makers/M-54"));
  assert.equal(get1("M-01")["문의창구"], maker("M-01", "가나향료")["문의창구"]);
  const b = ok(await A("POST", "brands", { "브랜드명": "아", "상태": "발송", "확인일": "2026-01-01" })).body.item.id;
  ok(await merge("brands", "브랜드명,상태,확인일,비고\n아,신규,2099-01-01,새 내용")); const x = db("brands").filter(y => y["브랜드명"] === "아");
  assert.deepEqual(x.map(y => [y.id, y["상태"], y["비고"]]), [[b, "발송", "새 내용"]]);
});
await test("관리자: 전체 백업에 모든 표가 들어 있고 비밀번호 값은 없다", async () => {
  const r = ok(await A("GET", "backup"));
  for (const c of ["users", "requests", "inquiries", "makers", "brands", "influencers", "collabs"]) assert.deepEqual(r.body[c].map(x => x.id), raw(c).map(x => x.id), c);
  assert.ok(r.body.makers.some(m => m.gone)); hides(r.body, "scrypt:", '"pass"'); assert.ok(r.body.users.some(u => u.email === "brand@brand.test"));
  assert.match(r.headers["content-disposition"], /attachment; filename="backup-\d{4}-\d\d-\d\d\.json"/);
  hides(ok(await A("GET", "users")).body, "scrypt:", '"pass"');
});
await test("관리자: 정해진 칸만 고쳐지고 자기 계정은 지우거나 낮출 수 없다", async () => {
  const q = db("inquiries")[0], me = db("users").find(u => u.role === "admin");
  ok(await A("PATCH", "inquiries/" + q.id, { status: "done", email: "x@x.test", junk: "x" }));
  const after = db("inquiries")[0]; assert.deepEqual([after.status, after.email, after.junk], ["done", q.email, undefined]);
  ok(await A("PATCH", "makers/M-01", { hidden: "false" })); assert.equal(db("makers")[0].hidden, false);
  no(await A("PATCH", "users/" + me.id, { role: "brand" }), 400, "cannot_demote_self"); no(await A("DELETE", "users/" + me.id), 400, "cannot_delete_self"); no(await A("PATCH", "users/" + me.id, { disabled: true }), 400, "cannot_disable_self");
});
await test("관리자: 문의·견적·협업·인플루언서·회원을 실제로 지운다", async () => {
  const target = { inquiries: db("inquiries")[0].id, requests: mine, collabs: db("collabs")[0].id, influencers: "I-03", users: brand.id };
  for (const [col, id] of Object.entries(target)) { ok(await A("DELETE", `${col}/${id}`)); assert.deepEqual(raw(col).filter(x => x.id === id), col === "influencers" ? [{ id, gone: true }] : [], col); no(await A("DELETE", `${col}/${id}`), 404); }
  assert.equal(ok(await get("auth/me", brand.cookie)).body.user, null); no(await post("auth/login", { email: "brand@brand.test", password: brand.password }), 401);
  hides(db("users"), "brand@brand.test");
});
await test("지운 번호는 다시 쓰지 않아 예전 의뢰·제안이 새로 온 사람에게 보이지 않는다", async () => {
  const factory = async () => ok(await A("POST", "makers", { "회사명": "새공장", "주력품목": "양말" })).body.item.id, inf = email => signup("influencer", email, { profile: { platform: "x", handle: "h", followers: 10 } });
  const m = await factory(), r = ok(await A("POST", "requests", { company: "x", item: "양말" })).body.item, i = await inf("gone@inf.test"), c = ok(await A("POST", "collabs", { company: "x", product: "양말", picks: [] })).body.item;
  ok(await A("POST", `requests/${r.id}/message`, { to: "maker", makerId: m, text: "의뢰" })); ok(await A("POST", `collabs/${c.id}/message`, { to: "influencer", influencerId: i.influencerId, text: "제안" }));
  assert.equal(ok(await get("influencer/collabs", i.cookie)).body.requests.length, 1);
  for (const x of ["makers/" + m, "influencers/" + i.influencerId, "users/" + i.id]) ok(await A("DELETE", x));
  const next = await inf("next@inf.test"); assert.notEqual(next.influencerId, i.influencerId); assert.deepEqual(ok(await get("influencer/collabs", next.cookie)).body.requests, []);
  const n = await factory(); assert.notEqual(n, m); ok(await A("DELETE", "makers/" + n)); assert.notEqual(await factory(), n);
  ok(await A("POST", "import", { kind: "makers", mode: "merge", csv: "id,회사명\n,또새공장" })); assert.equal(new Set(raw("makers").map(x => x.id)).size, raw("makers").length);
  ok(await A("POST", "import", { kind: "makers", mode: "replace", csv: ok(await A("GET", "export?kind=makers")).body })); assert.ok([m, n].every(id => raw("makers").some(x => x.id === id && x.gone)));
});
await test("정지한 회원은 로그인이 끊긴다", async () => {
  ok(await A("PATCH", "users/" + other.id, { disabled: true }));
  assert.equal(ok(await get("auth/me", other.cookie)).body.user, null); no(await post("auth/login", { email: "other@other.test", password: other.password }), 401);
});
await test("관리자: 새 관리자를 만들고 처음 관리자를 정지할 수 있다", async () => {
  const password = pw(), first = db("users").find(u => u.role === "admin");
  ok(await A("POST", "users", { role: "admin", email: "owner@site.test", password, name: "대표" }));
  const mine = ok(await post("auth/login", { email: "owner@site.test", password, admin: true })).cookie;
  ok(await call("PATCH", "admin/users/" + first.id, { body: { disabled: true }, cookie: mine }));
  no(await A("GET", "summary"), 401); no(await post("auth/login", { email: first.email, password: adminPw, admin: true }), 401);
  assert.equal(db("users").filter(u => u.role === "admin").length, 2);
  admin = mine; // 아래 시험은 새 관리자로 한다
});

// ---------- 공격·장애 ----------
await test("공장: 운영자가 대신 적은 견적은 보이지 않고, 나라 칸에 적은 글과 겹친 번호는 버린다", async () => {
  const u = await signup("brand", "odd@odd.test", { country: "連絡先 odd@odd.test" }), f = await signup("maker", "odd@factory.test"); ok(await A("PATCH", "users/" + f.id, { makerId: "M-02" }));
  const id = ok(await post("public/request", { item: "香水", picks: ["M-02", "M-02", "M-01"] }, u.cookie)).body.id; assert.deepEqual(db("requests").at(-1).picks, ["M-02", "M-01"]);
  ok(await A("POST", `requests/${id}/message`, { to: "maker", makerId: "M-02", text: "확인 부탁드립니다" })); ok(await A("PATCH", "requests/" + id, { quote: { makerId: "M-02", price: "350円", note: "브랜드용 번역문", shared: true } }));
  const [r] = ok(await get("maker/requests", f.cookie)).body.requests; assert.deepEqual([r.id, r.myQuote, r.country], [id, null, "JP"]); hides(r, "odd@odd", "번역문");
  assert.equal(ok(await get("me/requests", u.cookie)).body.requests[0].quotes[0].price, "350円");
});
await test("로그인: 한꺼번에 60번 시도하거나 IPv6 끝자리를 바꿔 가며 시도해도 8번까지만 확인한다", async () => {
  const tries = await Promise.all(Array.from({ length: 60 }, () => post("auth/login", { email: "owner@site.test", password: "wrong-pass" }, "", { ip: "9.9.9.9" }))), count = c => tries.filter(r => r.code === c).length;
  assert.deepEqual([count(401), count(429)], [8, 52]);
  for (let i = 1; i <= 9; i++) no(await post("auth/login", { email: "owner@site.test", password: "wrong-pass" }, "", { ip: `2001:db8:1:2:${i}::${i}` }), i < 9 ? 401 : 429);
});
await test("회원 한 명이 되풀이해 쓰거나 불러오는 것을 막고, 관리자는 막지 않는다", async () => {
  const u = await signup("brand", "loop@loop.test"), id = ok(await post("public/request", { item: "향수" }, u.cookie)).body.id, codes = [];
  for (let i = 0; i < 20; i++) codes.push((await post(`me/requests/${id}/message`, { text: "글 " + i }, u.cookie)).code);
  assert.deepEqual([codes.filter(c => c === 200).length, codes.at(-1), db("requests").at(-1).messages.length], [15, 429, 15]);
  let n = 0; while (n < 200 && (await get("me/requests", u.cookie)).code === 200) n++; assert.ok(n > 100 && n < 150, n + "번");
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => A("POST", `requests/${id}/message`, { to: "internal", text: "메모 " + i }))); many.forEach(ok); // 한꺼번에 와도 하나도 잃지 않는다
  assert.equal(db("requests").at(-1).messages.filter(m => m.from === "admin").length, 30);
});
await test("주소를 꾸며도 큰 요청은 막고, 글이 올 자리에 다른 값이 와도 서버 오류가 나지 않는다", async () => {
  const big = { ...who, message: "가".repeat(70e3) }, inq = db("inquiries").length;
  for (const to of ["public/inquiry", "public/inquiry?x=admin/import", "auth/login?admin/import"]) no(await post(to, big), 413, "too_large");
  no(await post("public/inquiry", big, admin), 413, "too_large"); no(await A("POST", "import", { kind: "makers", csv: "가".repeat(90e3) }), 400, "empty_csv"); // CSV 가져오기만 크게 받는다
  for (const v of [{}, [], [{}], null, true, { toString: 1 }]) for (const [to, b] of [["public/inquiry", { company: v, name: v, email: v }], ["public/request", { ...who, company: v, picks: v }], ["public/collab", { ...who, product: v }], ["auth/login", { email: "owner@site.test", password: v }], ["auth/signup", { email: "v@v.test", password: v, name: v, company: v }]]) assert.ok([400, 401].includes((await post(to, b)).code) || to === "public/request" && v === true, to + JSON.stringify(v));
  assert.equal(db("inquiries").length, inq);
});
await test("공장 CSV: 줄바꿈·전각 기호로 시작하는 수식도 막고, 다시 넣으면 원래 글로 돌아온다", async () => {
  const odd = ["=1+1", "+1", "-1", "@SUM(1)", "\n=1+1", "\t=1", "＝1+1", "＋1", "－1", "＠SUM(1)", "'=1", "a\n=1", '=HYPERLINK("http://x.test","x")'].map((v, i) => maker("M-" + (201 + i), "이상한" + i, "향수", "1개부터", { "비고": v }));
  seed("makers", [...raw("makers"), ...odd]); const csv = ok(await A("GET", "export?kind=makers")).body, cell = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  for (const { "비고": v } of odd) assert.ok(csv.includes("," + cell((v[0] === "a" ? "" : "'") + v) + ","), "막지 못한 칸: " + v);
  ok(await A("POST", "import", { kind: "makers", mode: "replace", csv })); for (const m of odd) assert.equal(db("makers").find(x => x.id === m.id)["비고"], m["비고"]);
});
await test("처음 관리자의 메일로는 가입할 수 없다", async () => {
  const before = process.env.BOOTSTRAP_ADMIN; process.env.BOOTSTRAP_ADMIN = "Boot@Site.test|x";
  try { no(await post("auth/signup", { role: "brand", email: "boot@site.test", password: pw(), name: "a", company: "b" }), 409, "email_taken"); } finally { process.env.BOOTSTRAP_ADMIN = before; }
});
await test("실서버 저장소(Vercel Blob): 두 함수가 함께 써도 모두 남고, 대답이 없으면 기다리지 않는다", async () => {
  if (!module.registerHooks) return console.log("      (Node 22.15 이상에서만 시험합니다)");
  // 가짜 저장소: 내용이 바뀌면 ETag도 바뀌고, 맞지 않는 ETag로 쓰면 @vercel/blob 2.9.0 과 같은 글의 오류를 낸다
  const files = new Map(), log = []; let mode = "ok", tag = 0; class BlobNotFoundError extends Error {}
  const wait = async op => { log.push(op); await new Promise(r => setImmediate(r)); if (mode === "hang") await new Promise(() => {}); if (mode === "stopped") throw new Error("Vercel Blob: This store has been suspended."); };
  globalThis.fakeBlob = { BlobNotFoundError, head: async k => { await wait("head"); if (!files.has(k)) throw new BlobNotFoundError(); return { etag: files.get(k).etag }; }, get: async k => { await wait("get"); const f = files.get(k); return f ? { statusCode: 200, stream: new Response(f.body).body } : null; },
    put: async (k, body, o) => { await wait("put"); const f = files.get(k); if (f && !o.allowOverwrite) throw new Error("Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it."); if (o.ifMatch && o.ifMatch !== f?.etag) throw new Error("Vercel Blob: Precondition failed: ETag mismatch."); files.set(k, { body, etag: String(++tag) }); } };
  module.registerHooks({ resolve: (name, ctx, next) => (name === "@vercel/blob" ? { url: "data:text/javascript,export const { get, head, put, BlobNotFoundError } = globalThis.fakeBlob;", shortCircuit: true } : next(name, ctx)) });
  const slow = globalThis.setTimeout; process.env.VERCEL = "1"; const [a, b] = [await load("_lib/db.js", "?a"), await load("_lib/db.js", "?b")]; delete process.env.VERCEL;
  globalThis.setTimeout = (f, ms, ...x) => slow(f, ms / 50, ...x); // 6초를 0.12초로 줄여 시험한다
  try {
    assert.deepEqual(await a.all("requests"), []);
    await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).mutate("requests", list => { list.push({ id: "r" + i }); }))); // 이름이 같은 함수 두 개에 나눠 보낸다
    assert.deepEqual((await b.all("requests")).map(x => x.id).sort(), Array.from({ length: 12 }, (_, i) => "r" + i).sort());
    mode = "stopped"; await assert.rejects(a.all("requests"), /suspended/); await assert.rejects(a.mutate("requests", list => { list.length = 0; })); // 읽지 못하면 빈 목록으로 덮어쓰지 않는다
    mode = "hang"; await assert.rejects(a.all("requests"), /blob_timeout/); const n = log.length; await assert.rejects(a.mutate("requests", () => {}), /blob_down/); assert.equal(log.length, n); // 멈춘 것을 안 뒤에는 묻지 않고 바로 실패한다
    mode = "ok"; assert.equal((await b.all("requests")).length, 12);
  } finally { globalThis.setTimeout = slow; delete globalThis.fakeBlob; }
});

// ---------- 메일 알림 ----------
await test("알림: 설정이 없으면 보내지 않고, 발송이 실패해도 접수는 된다", async () => {
  assert.equal(sent.length, 0);
  process.env.RESEND_API_KEY = "test"; process.env.NOTIFY_TO = "owner@site.test";
  const send = () => post("public/inquiry", { ...who, type: "maker", item: "향수", message: "본문내용", lang: "ko" });
  mailer = () => ({ ok: true }); ok(await send());
  assert.equal(sent.length, 1); assert.match(sent[0].text, /공장 등록 신청[\s\S]*답장 언어: 한국어/); hides(sent[0], "yamada", "본문내용");
  await quiet(async () => {
    mailer = () => ({ ok: false, status: 500 }); ok(await send());
    mailer = () => { throw new Error("down"); }; ok(await send());
  });
});
await test("알림: 저장소가 멈추면 전체 내용을 메일로 보내고, 그것도 안 되면 실패로 알린다", async () => {
  fs.rmSync(path.join(dir, "inquiries.json")); fs.mkdirSync(path.join(dir, "inquiries.json"));
  const send = () => quiet(() => post("public/inquiry", { ...who, type: "brand", message: "본문내용" }));
  mailer = () => ({ ok: true }); assert.equal(ok(await send()).body.saved, false); assert.match(sent.at(-1).text, /yamada@petit\.test[\s\S]*본문내용/);
  mailer = () => ({ ok: false, status: 500 }); no(await send(), 500, "server_error");
});
await test("저장소가 멈춰 회원인지 알 수 없어도 공개 폼은 받는다", async () => {
  fs.rmSync(path.join(dir, "users.json")); fs.mkdirSync(path.join(dir, "users.json"));
  const unknown = "sb_s=" + makeToken({ id: "u_unknown", pass: "-" }); // 함수 메모리에 없는 회원이라 저장소를 읽어야 한다
  await quiet(async () => { ok(await post("public/request", { ...who, item: "향수" }, unknown)); no(await get("me/requests", unknown), 500, "server_error"); });
  assert.equal(db("requests").at(-1).userId, null);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${n}개 중 ${failed}개 실패` : `\n${n}개 모두 통과`);
process.exit(failed ? 1 : 0);
