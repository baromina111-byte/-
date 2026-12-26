import crypto from "node:crypto";
import { all, allCached, mutate, newId } from "./db.js";

if (process.env.VERCEL && !process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is not set");
const SECRET = process.env.SESSION_SECRET || "dev-only-secret";
const DAY = 86400;

export function hashPassword(pw, salt = crypto.randomBytes(16).toString("hex")) {
  const h = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `scrypt:${salt}:${h}`;
}
export function checkPassword(pw, stored) {
  const [, salt, h] = String(stored).split(":");
  if (!salt || !h) return false;
  const a = Buffer.from(crypto.scryptSync(pw, salt, 64).toString("hex"));
  const b = Buffer.from(h);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const sign = v => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
// 비밀번호 해시의 지문을 토큰에 넣는다. 비밀번호가 바뀌면 지문이 달라져 옛 로그인이 모두 끊긴다.
const pwMark = u => sign("pw:" + u.pass).slice(0, 16);
export function makeToken(u, days = 14) {
  const v = `${u.id}.${Math.floor(Date.now() / 1000) + days * DAY}.${pwMark(u)}`;
  return `${v}.${sign(v)}`;
}
function readToken(t) {
  const p = String(t || "").split(".");
  if (p.length !== 4) return null;
  const v = p.slice(0, 3).join("."), s = sign(v);
  if (s.length !== p[3].length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(p[3]))) return null;
  if (Number(p[1]) < Date.now() / 1000) return null;
  return { uid: p[0], mark: p[2] };
}

export function cookie(res, token, maxAge) {
  res.setHeader("Set-Cookie", `sb_s=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
}

// 회원 목록은 30초 동안 함수 메모리의 것을 본다. 거기에 없거나 비밀번호 지문이 다르면(방금 가입했거나 바꿨으면) limit 을 거쳐 새로 읽는다.
export async function currentUser(req, limit) {
  const m = /(?:^|;\s*)sb_s=([^;]+)/.exec(req.headers.cookie || "");
  const t = m && readToken(m[1]);
  if (!t) return null;
  const find = list => list.find(x => x.id === t.uid && pwMark(x) === t.mark);
  let u = find(await allCached("users", 30e3));
  if (!u) { limit(t.uid); u = find(await allCached("users", 0)); }
  return u && !u.disabled ? u : null;
}

export const publicUser = u => u && ({ id: u.id, email: u.email, name: u.name, company: u.company, role: u.role, makerId: u.makerId || null, influencerId: u.influencerId || null, country: u.country || "", lang: u.lang || "ja", createdAt: u.createdAt });

// 처음 관리자: 환경변수 BOOTSTRAP_ADMIN = "이메일|scrypt해시" 가 있으면 사용자 목록에 없을 때 만든다.
export const isBootstrapEmail = email => !!process.env.BOOTSTRAP_ADMIN?.toLowerCase().startsWith(email + "|");
export async function ensureBootstrapAdmin() {
  const b = process.env.BOOTSTRAP_ADMIN;
  if (!b) return;
  const [email, hash] = b.split("|");
  const users = await all("users");
  if (users.some(u => u.role === "admin")) return;
  await mutate("users", list => {
    if (list.some(u => u.role === "admin")) return;
    list.push({ id: newId("u_"), email: email.toLowerCase(), name: "Admin", company: "SCENT BRIDGE", role: "admin", pass: hash, createdAt: new Date().toISOString() });
  });
}
