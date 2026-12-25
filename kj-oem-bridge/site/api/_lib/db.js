// 저장소: 배포 환경에서는 Vercel Blob(비공개), 로컬 테스트에서는 파일.
// 컬렉션 하나 = JSON 파일 하나. 쓸 때 ETag로 충돌을 막고 다시 시도한다.
import { promises as fs } from "node:fs";
import path from "node:path";

const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
const LOCAL = process.env.SB_LOCAL_DB || path.join(process.cwd(), ".localdb");
const key = c => `db/${c}.json`;

async function readRaw(c) {
  if (!useBlob) {
    try { return { data: JSON.parse(await fs.readFile(path.join(LOCAL, c + ".json"), "utf8")), etag: null }; }
    catch (e) { if (e.code === "ENOENT") return { data: [], etag: null }; throw e; }
  }
  const { get, head, BlobNotFoundError } = await import("@vercel/blob");
  // 쓰기 조건(ifMatch)에는 저장소 메타데이터의 ETag를 써야 한다. 먼저 head로 받고 내용을 읽는다.
  let etag = null;
  try { etag = (await head(key(c))).etag; } catch (e) { if (e instanceof BlobNotFoundError || /not.?found|does not exist/i.test(String(e?.name) + String(e?.message))) return { data: [], etag: null, missing: true }; throw e; }
  const r = await get(key(c), { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) return { data: [], etag: null, missing: true };
  const text = await new Response(r.stream).text();
  return { data: JSON.parse(text), etag };
}

async function writeRaw(c, data, etag) {
  const body = JSON.stringify(data);
  if (!useBlob) {
    await fs.mkdir(LOCAL, { recursive: true });
    await fs.writeFile(path.join(LOCAL, c + ".json"), body);
    return;
  }
  const { put } = await import("@vercel/blob");
  const opt = { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 };
  if (etag) opt.ifMatch = etag;
  else opt.allowOverwrite = false; // 처음 만들 때 동시에 둘이 만들면 하나는 실패 → 다시 시도
  await put(key(c), body, opt);
}

// 공장 M-54, 일본 브랜드 B-31, 인플루언서 I-07 같은 번호는 지워도 다시 쓰지 않는다. 회원·견적·협업에 남은 예전 번호가
// 새로 온 곳을 가리키면 남의 의뢰가 보이기 때문이다. 그래서 지운 번호는 내용 없이 { id, gone } 으로 자리만 남긴다.
const NUMBERED = ["makers", "brands", "influencers"];
export const nextId = (p, ids, first = 1) => `${p}-${String(Math.max(first - 1, ...ids.map(id => Number(String(id).slice(2)) || 0)) + 1).padStart(2, "0")}`;

// 읽기만 할 때는 ETag가 필요 없으니 head 없이 한 번에 읽는다 (Blob 단순 작업 2회 → 1회).
export async function allWithGone(c) {
  if (!useBlob) return (await readRaw(c)).data;
  const { get } = await import("@vercel/blob");
  const r = await get(key(c), { access: "private", useCache: false });
  if (!r) return []; // 아직 한 번도 저장하지 않은 컬렉션
  if (r.statusCode !== 200) throw new Error("blob_read_" + r.statusCode);
  return JSON.parse(await new Response(r.stream).text());
}
export const all = async c => (await allWithGone(c)).filter(x => !x.gone);

// 공개 목록 전용: 함수 메모리에 잠깐 들고 있는다. 주소를 바꿔 가며 CDN 캐시를 피해도 저장소는 읽지 않는다.
const memo = new Map();
export async function allCached(c, ttl = 10 * 60e3) {
  const m = memo.get(c);
  if (m && Date.now() - m.at < ttl) return m.data;
  const data = await all(c);
  memo.set(c, { data, at: Date.now() });
  return data;
}

// fn(list, ids) 은 list를 직접 고치고 결과값을 돌려준다. ids는 지운 것까지 지금껏 쓴 번호다.
export async function mutate(c, fn) {
  for (let i = 0; i < 5; i++) {
    const { data, etag } = await readRaw(c);
    const list = data.filter(x => !x.gone), ids = data.map(x => x.id), out = await fn(list, [...ids]);
    const left = new Set(list.map(x => x.id)), gone = NUMBERED.includes(c) ? ids.filter(id => !left.has(id)).map(id => ({ id, gone: true })) : [];
    try { await writeRaw(c, [...list, ...gone], etag); memo.delete(c); return out; }
    catch (e) { if (!/Precondition|412|already exists|does not exist/i.test(String(e?.name) + String(e?.message))) throw e; await new Promise(r => setTimeout(r, 120 * (i + 1))); }
  }
  throw new Error("busy");
}

export const newId = (p = "") => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
