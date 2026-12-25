// SCENT BRIDGE API (하나의 함수가 /api/* 전체를 처리한다)
import { all, allCached, allWithGone, mutate, newId, nextId } from "./_lib/db.js";
import { hashPassword, checkPassword, makeToken, cookie, currentUser, publicUser, isBootstrapEmail, ensureBootstrapAdmin } from "./_lib/auth.js";
import { anon, tagList, candidates, parseCsv, toCsv } from "./_lib/anon.js";
import { creatorRoutes, createInfluencer, forInfluencer, onlyRead } from "./_lib/creators.js";
import { scrub } from "./_lib/scrub.js";
import { notify, saveAndNotify } from "./_lib/notify.js";

const COLS = ["users", "requests", "inquiries", "makers", "brands", "influencers", "collabs"];
const FIRST_MAKER = 101; // 관리자 화면에서 넣는 공장의 첫 번호. 조사해서 CSV에 넣는 공장(M-100까지)과 번호가 겹치지 않게 한다
const REQ_STATUS = ["new", "reviewing", "matched", "quoted", "sample", "won", "lost"];
const MAKER_CSV = ["회사명", "영문명", "홈페이지", "소재지", "주력품목", "MOQ", "수출경험", "인증", "문의창구", "근거URL", "확인일", "비고", "공장등록", "등록생산품", "등록주소"];
const BRAND_CSV = ["브랜드명", "운영법인", "사이트", "주력품목", "대표제품", "가격대(엔)", "유형", "문의창구", "근거URL", "상태", "확인일", "비고"];
const now = () => new Date().toISOString();
const str = (v, n = 2000) => (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, n); // 글과 숫자만 받는다
const pwOf = v => (typeof v === "string" ? v : "");
const countryOf = v => (["JP", "KR", "ETC"].includes(v) ? v : "");
const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const langOf = v => (v === "ko" || v === "ja" ? v : ""); // 접수한 화면의 언어 = 답장할 언어

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpError(code, msg); };

async function body(req, max = 64e3) {
  if (Number(req.headers["content-length"] || 0) > max) fail(413, "too_large");
  const obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  let raw; try { raw = req.body; } catch { fail(400, "bad_json"); } // Vercel은 깨진 JSON이면 여기서 오류를 던진다
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) {
    if (!req.headers["content-length"] && JSON.stringify(raw).length > max) fail(413, "too_large");
    return obj(raw);
  }
  if (raw == null) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) fail(413, "too_large"); chunks.push(c); }
    raw = Buffer.concat(chunks);
  }
  try { return obj(JSON.parse(raw.toString("utf8") || "{}")); } catch { return {}; }
}

// 짧은 시간에 여러 번 보내면 저장소를 건드리기 전에 막는다. 하루에는 그 4배까지 받는다 (함수 인스턴스 메모리 기준).
// 저장소 무료 한도는 한 달에 읽기 1만 번, 쓰기 2천 번이고 넘기면 30일 동안 멈춘다. all 은 모든 손님을 합친 수다.
const hits = new Map(), DAY = 24 * 3600e3;
function limitBy(name, who, max, ms, all = max * 12) {
  const t = Date.now(); if (hits.size > 20000) hits.clear();
  const rows = [[`${name}:${who}`, max, ms], [`${name}:${who}:day`, max * 4, DAY], [`${name}:*`, all, ms], [`${name}:*:day`, all * 4, DAY]].map(([k, m, w]) => {
    const h = hits.get(k), n = h && t - h.t < w ? h : { n: 0, t };
    if (n.n >= m) fail(429, "too_many_attempts");
    return [k, n];
  });
  for (const [k, n] of rows) { n.n++; hits.set(k, n); }
}

const need = (u, ...roles) => { if (!u) fail(401, "login_required"); if (roles.length && !roles.includes(u.role)) fail(403, "forbidden"); return u; };

// 브랜드에게 보여줄 견적 요청 (제조사 실명·내부 메모 제외)
function forBrand(r) {
  return {
    id: r.id, createdAt: r.createdAt, updatedAt: r.updatedAt, status: r.status, picks: r.picks, item: r.item, qty: r.qty, message: r.message,
    company: r.company, name: r.name, email: r.email,
    messages: (r.messages || []).filter(m => m.to === "brand" || m.from === "brand").map(({ from, text, at }) => ({ from, text, at })),
    quotes: (r.quotes || []).filter(q => q.shared).map(({ makerId, price, moq, lead, note, at }) => ({ makerId, price, moq, lead, note, at })),
  };
}
// 제조사에게 보여줄 견적 요청 (브랜드 회사명·담당자·연락처는 가린다. 제조사가 직접 쓴 글은 그대로 둔다). 받은 날은 운영자가 처음 전달한 때다
function forMaker(r, makerId) {
  const q = (r.quotes || []).find(y => y.makerId === makerId), mine = (r.messages || []).filter(m => (m.to === "maker" || m.from === "maker") && m.makerId === makerId);
  return {
    id: r.id, createdAt: mine[0]?.at || r.createdAt, status: r.status, item: scrub(r.item, r, makerId), qty: scrub(r.qty, r, makerId), message: scrub(r.message, r, makerId), country: countryOf(r.country) || (r.lang === "ko" ? "" : "JP"),
    messages: mine.map(({ from, text, at }) => ({ from, text: from === "maker" ? text : scrub(text, r, makerId), at })),
    myQuote: (q?.byAdmin ? q.sent : q) || null, // 운영자가 대신 적은 견적은 브랜드에게 보일 글이라 공장에는 보이지 않는다
  };
}
// 제조사는 배정됐고 운영자가 한 번이라도 메시지를 보낸 요청만 본다.
const seenBy = makerId => x => !!x.assigned?.includes(makerId) && !!x.sentToMakers?.includes(makerId);

// 문의가 어디서 왔는지: 브랜드 문의 / 공장 등록 신청 / 공장 정보 수정·삭제 요청
const inquiryKind = x => (x.type === "edit" ? "edit" : x.type === "maker" ? (/修正|削除|수정|삭제|정정/.test(x.item || "") ? "edit" : "maker") : "brand");
const KIND_KO = { brand: "브랜드 문의", maker: "공장 등록 신청", edit: "공장 정보 수정·삭제 요청" };
const ROLE_KO = { brand: "브랜드", maker: "공장", influencer: "인플루언서" };

async function route(req, res, r, method) {
  const ip = (String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local").replace(/^((?:[\da-f]*:){4}).*/i, "$1"); // IPv6는 한 집이 같은 앞자리를 쓰므로 앞 네 묶음만 본다
  const seg = r.split("/").filter(Boolean);
  const limit = (name, max, ms) => limitBy(name, ip, max, ms);
  // 모두에게 같은 공개 목록: CDN이 1시간 들고 있고, 저장소가 멈춰도 30일까지는 마지막 목록을 보여 준다.
  // r, path 는 vercel.json 의 주소 바꾸기가 붙이는 값이다. 그 밖의 값이 붙은 주소는 CDN에 따로 쌓이지 않게 저장하지 않는다(저장소는 allCached 가 지켜 준다).
  const extra = [...new URL(req.url, "http://x").searchParams.keys()].filter(k => k !== "r" && k !== "path");
  const cacheable = () => { if (!extra.length) res.setHeader("Cache-Control", "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=2592000"); else console.warn("not_cached", extra.join(",")); };

  // 저장소가 멈춰 회원인지 볼 수 없어도 공개 폼은 받는다 (아래 saveAndNotify 가 메일로 보낸다).
  const user = r === "public/makers" || r === "public/influencers" ? null : await currentUser(req, id => limitBy("reread", id, 20, 10 * 60e3, Infinity)).catch(e => { if (r.startsWith("public/")) return null; throw e; });
  // 회원 한 명이 되풀이해 부르는 것을 막는다. 관리자는 막지 않는다.
  const pace = (name, max) => { if (user && user.role !== "admin") limitBy(name, user.id, max, 10 * 60e3, Infinity); };
  pace("api", 150);

  // ---------- 인플루언서 연결 (별도 모듈) ----------
  const cr = await creatorRoutes({ r, seg, method, user, body: () => body(req), need, fail, str, isEmail, limit, pace, cacheable });
  if (cr !== undefined) return cr;

  // ---------- 인증 ----------
  if (r === "auth/me" && method === "GET") return { user: publicUser(user) };

  if (r === "auth/signup" && method === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), pw = pwOf(b.password);
    const role = ["maker", "influencer"].includes(b.role) ? b.role : "brand";
    if (!isEmail(email)) fail(400, "invalid_email");
    if (pw.length < 8) fail(400, "weak_password");
    if (!str(b.name) || !str(b.company)) fail(400, "missing_fields");
    limit("signup", 5, 60 * 60e3);
    if (isBootstrapEmail(email)) fail(409, "email_taken"); // 관리자가 처음 로그인하기 전에 같은 메일로 가입해 자리를 막지 못하게 한다
    const pass = hashPassword(pw);
    const u = await mutate("users", list => {
      if (list.some(x => x.email === email)) fail(409, "email_taken");
      const u = { id: newId("u_"), email, pass, name: str(b.name, 100), company: str(b.company, 200), role, country: countryOf(b.country), lang: b.lang === "ko" ? "ko" : "ja", createdAt: now() };
      list.push(u); return u;
    });
    if (role === "influencer") {
      const p = await createInfluencer(u.id, b.profile || {}, str);
      await mutate("users", list => { const x = list.find(y => y.id === u.id); x.influencerId = p.id; });
      u.influencerId = p.id;
    }
    cookie(res, makeToken(u), 14 * 86400);
    await notify(`새 가입 (${ROLE_KO[role]})`, { "회사": u.company });
    return { user: publicUser(u) };
  }

  if (r === "auth/login" && method === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), pw = pwOf(b.password);
    if (!email || !pw) fail(400, "missing_fields");
    limitBy("login", ip, 30, 10 * 60e3, Infinity);
    limitBy("wrong", ip, 8, 10 * 60e3, Infinity); // 한꺼번에 여러 번 시도해도 세어지도록 먼저 세고, 맞으면 지운다
    let u = (await all("users")).find(x => x.email === email);
    if (!u && isBootstrapEmail(email)) { await ensureBootstrapAdmin(); u = (await all("users")).find(x => x.email === email); }
    if (!u || u.disabled || !checkPassword(pw, u.pass)) fail(401, "bad_credentials");
    if (b.admin && u.role !== "admin") fail(403, "not_admin");
    hits.delete("wrong:" + ip); hits.delete(`wrong:${ip}:day`);
    if ((u.lastLogin || "").slice(0, 10) !== now().slice(0, 10)) try { await mutate("users", list => { const x = list.find(y => y.id === u.id); if (x) x.lastLogin = now(); }); } catch (e) { console.error("lastLogin", e); }
    cookie(res, makeToken(u, u.role === "admin" ? 1 : 14), u.role === "admin" ? 86400 : 14 * 86400);
    return { user: publicUser(u) };
  }

  if (r === "auth/logout" && method === "POST") { cookie(res, "", 0); return { ok: true }; }

  if (r === "auth/password" && method === "POST") {
    need(user); limitBy("password", user.id, 8, 10 * 60e3, Infinity);
    const b = await body(req), next = pwOf(b.next);
    if (!checkPassword(pwOf(b.current), user.pass)) fail(400, "bad_current");
    if (next.length < 8) fail(400, "weak_password");
    const pass = hashPassword(next);
    const u = await mutate("users", list => { const x = list.find(y => y.id === user.id); x.pass = pass; x.updatedAt = now(); return x; });
    cookie(res, makeToken(u, u.role === "admin" ? 1 : 14), u.role === "admin" ? 86400 : 14 * 86400); // 지금 이 기기만 로그인 유지
    return { ok: true };
  }

  if (r === "auth/profile" && method === "POST") {
    need(user); pace("profile", 10);
    const b = await body(req);
    const u = await mutate("users", list => {
      const x = list.find(y => y.id === user.id);
      for (const k of ["name", "company"]) if (str(b[k])) x[k] = str(b[k], 200);
      if (b.country != null) x.country = countryOf(b.country);
      if (b.lang) x.lang = b.lang === "ko" ? "ko" : "ja";
      return x;
    });
    return { user: publicUser(u) };
  }

  // ---------- 공개 ----------
  if (r === "public/makers" && method === "GET") {
    const makers = (await allCached("makers")).filter(m => !m.hidden);
    cacheable();
    return { tags: tagList(), makers: makers.map(anon) };
  }

  if (r === "public/inquiry" && method === "POST") {
    const b = await body(req);
    const email = str(b.email, 200);
    if (!str(b.company) || !str(b.name) || !isEmail(email)) fail(400, "missing_fields");
    if (str(b.website)) return { ok: true }; // 스팸 봇 함정 필드
    limit("form", 5, 10 * 60e3);
    const save = () => mutate("inquiries", list => {
      const it = { id: newId("q_"), type: ["maker", "edit"].includes(b.type) ? b.type : "brand", company: str(b.company, 200), name: str(b.name, 100), email, item: str(b.item, 100), qty: str(b.qty, 40), message: str(b.message, 5000), lang: langOf(b.lang), userId: user?.id || null, status: "new", createdAt: now() };
      list.push(it); return it;
    });
    const brief = { "구분": KIND_KO[inquiryKind(b)], "회사": str(b.company, 200), "품목": str(b.item, 100), "수량": str(b.qty, 40), "답장 언어": b.lang === "ko" ? "한국어" : "일본어" };
    return saveAndNotify("새 문의", save, brief, { ...brief, "담당자": str(b.name, 100), "메일": email, "내용": str(b.message, 5000) });
  }

  if (r === "public/request" && method === "POST") {
    const b = await body(req);
    const email = str(b.email || user?.email, 200);
    if (!str(b.company || user?.company) || !str(b.name || user?.name) || !isEmail(email)) fail(400, "missing_fields");
    if (str(b.website)) return { ok: true };
    limit("form", 5, 10 * 60e3);
    const open = new Set((await allCached("makers").catch(() => [])).filter(m => !m.hidden).map(m => m.id)); // 숨긴 공장·없는 번호는 뺀다
    const picks = [...new Set((Array.isArray(b.picks) ? b.picks : []).map(x => str(x, 10)))].filter(x => /^M-\d+$/.test(x) && (!open.size || open.has(x))).slice(0, 3);
    const save = () => mutate("requests", list => {
      const it = { id: newId("r_"), userId: user?.id || null, fromRole: user?.role || "guest", company: str(b.company || user.company, 200), name: str(b.name || user.name, 100), email, picks, item: str(b.item, 200), qty: str(b.qty, 40), message: str(b.message, 5000), lang: langOf(b.lang), country: user?.country || "", status: "new", assigned: [...picks], messages: [], quotes: [], notes: "", createdAt: now(), updatedAt: now() };
      list.push(it); return it;
    });
    const brief = { "회사": str(b.company || user?.company, 200), "품목": str(b.item, 200), "수량": str(b.qty, 40), "고른 공장": picks.join(", "), "답장 언어": b.lang === "ko" ? "한국어" : "일본어" };
    return saveAndNotify("새 견적 요청", save, brief, { ...brief, "담당자": str(b.name || user?.name, 100), "메일": email, "내용": str(b.message, 5000) });
  }

  // ---------- 브랜드 마이페이지 ----------
  if (r === "me/requests" && method === "GET") {
    need(user);
    const list = (await all("requests")).filter(x => x.userId === user.id);
    return { requests: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(forBrand) };
  }
  if (seg[0] === "me" && seg[1] === "requests" && seg[3] === "message" && method === "POST") {
    need(user); pace("write", 15);
    const b = await body(req); const text = str(b.text, 3000); if (!text) fail(400, "empty");
    await mutate("requests", list => {
      const x = list.find(y => y.id === seg[2] && y.userId === user.id); if (!x) fail(404, "not_found");
      x.messages.push({ id: newId("m_"), from: "brand", to: "admin", text, at: now(), by: user.id }); x.updatedAt = now(); x.unread = true;
    });
    await notify("브랜드 메시지 (견적)", { "요청 번호": seg[2] });
    return { ok: true };
  }

  // ---------- 제조사 포털 ----------
  if (r === "maker/requests" && method === "GET") {
    need(user, "maker");
    if (!user.makerId) return { linked: false, requests: [] };
    const list = (await all("requests")).filter(seenBy(user.makerId)).map(x => forMaker(x, user.makerId));
    return { linked: true, makerId: user.makerId, requests: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  }
  if (seg[0] === "maker" && seg[1] === "requests" && seg[3] && method === "POST") {
    need(user, "maker"); if (!user.makerId) fail(403, "not_linked"); pace("write", 15);
    const b = await body(req);
    await mutate("requests", list => {
      const x = list.filter(seenBy(user.makerId)).find(y => y.id === seg[2]); if (!x) fail(404, "not_found");
      if (seg[3] === "quote") {
        const q = { makerId: user.makerId, price: str(b.price, 100), moq: str(b.moq, 100), lead: str(b.lead, 100), note: str(b.note, 3000), at: now(), shared: false };
        x.quotes = (x.quotes || []).filter(y => y.makerId !== user.makerId); x.quotes.push(q);
      } else if (seg[3] === "message") {
        const text = str(b.text, 3000); if (!text) fail(400, "empty");
        x.messages.push({ id: newId("m_"), from: "maker", to: "admin", makerId: user.makerId, text, at: now(), by: user.id });
      } else fail(404, "not_found");
      x.updatedAt = now(); x.unread = true;
    });
    await notify(seg[3] === "quote" ? "공장이 견적을 냈습니다" : "공장 메시지", { "요청 번호": seg[2], "공장": user.makerId });
    return { ok: true };
  }

  // ---------- 관리자 ----------
  if (seg[0] === "admin") {
    need(user, "admin");
    const col = seg[1];

    if (col === "summary" && method === "GET") {
      const [users, requests, inquiries, makers, brands, influencers, collabs] = await Promise.all(COLS.map(all));
      const count = (l, k) => l.reduce((a, x) => (a[x[k]] = (a[x[k]] || 0) + 1, a), {});
      return {
        users: { total: users.length, byRole: count(users, "role"), waiting: users.filter(x => x.role === "maker" && !x.makerId && !x.disabled).length },
        requests: { total: requests.length, byStatus: count(requests, "status"), unread: requests.filter(x => x.unread).length },
        inquiries: { total: inquiries.length, open: inquiries.filter(x => x.status !== "done").length, openByKind: count(inquiries.filter(x => x.status !== "done").map(x => ({ kind: inquiryKind(x) })), "kind") },
        makers: { total: makers.length, registered: makers.filter(m => m["공장등록"] === "확인").length, withMoq: makers.filter(m => /\d/.test(m.MOQ || "")).length },
        brands: { total: brands.length, byStatus: count(brands, "상태") },
        influencers: { total: influencers.length, byStatus: count(influencers, "status"), verified: influencers.filter(x => x.verified).length },
        collabs: { total: collabs.length, byStatus: count(collabs, "status"), unread: collabs.filter(x => x.unread).length },
        recent: [...requests.map(x => ({ kind: "request", id: x.id, title: x.company, at: x.updatedAt })), ...inquiries.map(x => ({ kind: "inquiry", id: x.id, title: x.company, at: x.createdAt })), ...collabs.map(x => ({ kind: "collab", id: x.id, title: x.company, at: x.updatedAt })), ...influencers.map(x => ({ kind: "influencer", id: x.id, title: `${x.id} ${x.handle || ""}`, at: x.createdAt }))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10),
      };
    }

    if (col === "import" && method === "POST") {
      const b = await body(req, 4e6); // CSV만 크게 받는다
      const kind = b.kind === "brands" ? "brands" : "makers", merge = b.mode === "merge";
      const rows = parseCsv(typeof b.csv === "string" ? b.csv : ""), [p, name] = kind === "makers" ? ["M", "회사명"] : ["B", "브랜드명"];
      if (!rows.length) fail(400, "empty_csv");
      if (!(name in rows[0])) fail(400, "wrong_csv");
      const ok = new RegExp(`^${p}-\\d+$`);
      return mutate(kind, (list, ids) => {
        // 번호는 한 번 붙으면 바꾸지 않는다. CSV의 id를 쓰고, 비어 있으면 이름이 같은 줄의 번호를, 그것도 없으면 다음 번호를 준다.
        const old = new Map(list.map(x => [x.id, x])), named = new Map(list.map(x => [x[name], x.id]));
        const inFile = rows.map(x => str(x.id, 10)).filter(x => ok.test(x)), used = new Set(inFile), deleted = new Set(ids.filter(x => !old.has(x))), skipped = [];
        if (used.size !== inFile.length) fail(400, "duplicate_id");
        let added = 0, changed = 0;
        if (!merge) list.length = 0;
        for (const row of rows) {
          let id = str(row.id, 10);
          if (!ok.test(id)) { id = named.get(row[name]); if (!id || used.has(id)) id = nextId(p, [...ids, ...used], p === "M" ? FIRST_MAKER : 1); used.add(id); }
          const { id: _x, "숨김": hide, ...rest } = row, before = old.get(id);
          const next = { ...rest, id, hidden: hide === "Y" || ((merge || hide === undefined) && !!before?.hidden), updatedAt: now() };
          if (!merge) { list.push(next); continue; }
          // 합치기: 지운 번호는 되살리지 않고, 같은 번호에 다른 회사가 있으면 건드리지 않는다. 확인일이 늦은 쪽의 내용을 남기되 숨김과 영업 상태는 지금 것을 지킨다.
          if (before ? before[name] !== row[name] : deleted.has(id)) skipped.push(id);
          else if (!before) { list.push(next); added++; }
          else if ((rest["확인일"] || "") > (before["확인일"] || "")) { Object.assign(before, next, before["상태"] && { "상태": before["상태"] }); changed++; }
        }
        return { ok: true, total: list.length, added, changed, skipped };
      });
    }

    if (col === "export" && method === "GET") {
      const kind = new URL(req.url, "http://x").searchParams.get("kind") === "brands" ? "brands" : "makers";
      const csv = toCsv((await all(kind)).map(x => ({ ...x, "숨김": x.hidden ? "Y" : "" })), ["id", ...(kind === "makers" ? [...MAKER_CSV, "숨김"] : BRAND_CSV)]);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${kind}.csv"`);
      res.status(200).send(csv); return undefined;
    }

    if (col === "backup" && method === "GET") {
      const lists = await Promise.all(COLS.map(allWithGone)); // 지운 번호의 빈자리까지 담아야 되살린 뒤에도 번호를 다시 쓰지 않는다
      const data = Object.fromEntries(COLS.map((c, i) => [c, c === "users" ? lists[i].map(({ pass, ...u }) => u) : lists[i]]));
      res.setHeader("Content-Disposition", `attachment; filename="backup-${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}.json"`); // 한국 날짜
      return { savedAt: now(), ...data };
    }

    if (col === "requests" && seg[3] === "message" && method === "POST") {
      const b = await body(req); const text = str(b.text, 3000); if (!text) fail(400, "empty");
      const to = ["brand", "maker", "internal"].includes(b.to) ? b.to : "internal";
      await mutate("requests", list => {
        const x = list.find(y => y.id === seg[2]); if (!x) fail(404, "not_found");
        const m = { id: newId("m_"), from: "admin", to, text, at: now(), by: user.id };
        if (to === "maker") { if (!b.makerId) fail(400, "maker_required"); m.makerId = str(b.makerId, 10); x.sentToMakers = [...new Set([...(x.sentToMakers || []), m.makerId])]; x.assigned = [...new Set([...(x.assigned || []), m.makerId])]; }
        x.messages.push(m); x.updatedAt = now();
      });
      return { ok: true };
    }

    if (!COLS.includes(col)) fail(404, "not_found");
    const id = seg[2];

    if (method === "GET") {
      const raw = await allWithGone(col); let list = raw.filter(x => !x.gone);
      if (col === "users") list = list.map(u => ({ ...publicUser(u), disabled: !!u.disabled, lastLogin: u.lastLogin || null }));
      if (col === "inquiries") list = list.map(x => ({ ...x, kind: inquiryKind(x) }));
      if (!id) return { items: list, gone: raw.filter(x => x.gone).map(x => x.id) };
      const item = list.find(y => y.id === id); if (!item) fail(404, "not_found");
      // 상세에는 상대에게 실제로 보이는 글(연락처를 가린 것)과, 견적이면 맞는 공장 후보를 붙인다.
      if (col === "collabs") return { item, preview: forInfluencer(item, "") };
      if (col !== "requests") return { item };
      return { item, preview: forMaker(item, ""), match: candidates(await allCached("makers", 60e3), item, new URL(req.url, "http://x").searchParams.get("tag")) };
    }

    if (method === "POST" && !id) {
      const b = await body(req);
      if (col === "users") {
        const email = str(b.email, 200).toLowerCase(), pw = pwOf(b.password);
        if (!isEmail(email) || pw.length < 8) fail(400, "invalid");
        const pass = hashPassword(pw);
        const u = await mutate("users", list => {
          if (list.some(x => x.email === email)) fail(409, "email_taken");
          const u = { id: newId("u_"), email, pass, name: str(b.name, 100), company: str(b.company, 200), role: ["brand", "maker", "influencer", "admin"].includes(b.role) ? b.role : "brand", makerId: str(b.makerId, 10) || null, influencerId: str(b.influencerId, 10) || null, createdAt: now() };
          list.push(u); return u;
        });
        return { item: publicUser(u) };
      }
      const item = await mutate(col, (list, ids) => {
        let it = { ...b, createdAt: now(), updatedAt: now() };
        if (col === "makers") it.id = nextId("M", ids, FIRST_MAKER);
        else if (col === "brands") it.id = nextId("B", ids);
        else it = { messages: [], quotes: [], responses: [], sentTo: [], assigned: [], status: "new", ...it, id: newId(col[0] + "_") };
        list.push(it); return it;
      });
      return { item };
    }

    if (method === "PATCH" && id) {
      const b = await body(req), pw = pwOf(b.password);
      if (pw && pw.length < 8) fail(400, "weak_password");
      const pass = pw && col === "users" ? hashPassword(pw) : "";
      const item = await mutate(col, list => {
        const x = list.find(y => y.id === id); if (!x) fail(404, "not_found");
        if (col === "users") {
          for (const k of ["name", "company"]) if (b[k] != null) x[k] = str(b[k], 200);
          if (b.influencerId !== undefined) x.influencerId = str(b.influencerId, 10) || null;
          if (b.role && ["brand", "maker", "influencer", "admin"].includes(b.role)) { if (x.id === user.id && b.role !== "admin") fail(400, "cannot_demote_self"); x.role = b.role; }
          if (b.makerId !== undefined) x.makerId = str(b.makerId, 10) || null;
          if (b.disabled !== undefined) { if (x.id === user.id) fail(400, "cannot_disable_self"); x.disabled = !!b.disabled; }
          if (pass) x.pass = pass;
          x.updatedAt = now(); return publicUser(x);
        }
        if (col === "requests") {
          if (b.status && REQ_STATUS.includes(b.status)) x.status = b.status;
          if (b.userId !== undefined) x.userId = str(b.userId, 40) || null; // 본인 확인을 마친 비회원 요청을 계정에 이어 준다
          if (Array.isArray(b.assigned)) x.assigned = b.assigned.map(v => str(v, 10)).slice(0, 10);
          if (b.notes != null) x.notes = str(b.notes, 10000);
          if (b.read) x.unread = false;
          if (b.shareQuote) { const q = (x.quotes || []).find(y => y.makerId === b.shareQuote); if (q) q.shared = b.shared !== false; }
          if (b.quote) { // 운영자가 고쳐 쓴 견적. 공장이 보낸 원문은 sent 에 남긴다
            const q = { makerId: str(b.quote.makerId, 10), price: str(b.quote.price, 100), moq: str(b.quote.moq, 100), lead: str(b.quote.lead, 100), note: str(b.quote.note, 3000), at: now(), shared: !!b.quote.shared, byAdmin: true };
            const old = (x.quotes || []).find(y => y.makerId === q.makerId);
            if (old) q.sent = old.byAdmin ? old.sent : { price: old.price, moq: old.moq, lead: old.lead, note: old.note, at: old.at };
            x.quotes = (x.quotes || []).filter(y => y !== old); x.quotes.push(q);
          }
          if (!onlyRead(b)) x.updatedAt = now();
          return x;
        }
        const allow = { makers: MAKER_CSV, brands: BRAND_CSV, inquiries: ["status", "notes", "makerId"] }[col] || [];
        for (const k of allow) if (b[k] != null) x[k] = str(b[k], 5000);
        if (col === "makers" && b.hidden !== undefined) x.hidden = b.hidden === true;
        x.updatedAt = now(); return x;
      });
      return { item };
    }

    if (method === "DELETE" && id) {
      if (col === "users" && id === user.id) fail(400, "cannot_delete_self");
      await mutate(col, list => { const i = list.findIndex(y => y.id === id); if (i < 0) fail(404, "not_found"); list.splice(i, 1); });
      return { ok: true };
    }
  }

  fail(404, "not_found");
}

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  let r = url.searchParams.get("r") || url.pathname.replace(/^\/api\/?/, "");
  r = r.replace(/^index\/?/, "").replace(/\/+$/, "");
  const method = req.method;
  // 다른 사이트에서 보낸 쓰기 요청 차단 (CSRF)
  if (method !== "GET") {
    const origin = req.headers.origin;
    let same = false; try { same = new URL(origin).host === req.headers.host; } catch {}
    if (origin && !same) { res.status(403).json({ error: "bad_origin" }); return; }
  }
  try {
    const out = await route(req, res, r, method);
    if (out !== undefined) res.status(200).json(out);
  } catch (e) {
    const code = e instanceof HttpError ? e.code : 500;
    if (code === 500) console.error(e);
    res.status(code).json({ error: e instanceof HttpError ? e.message : "server_error" });
  }
}
