// 저장소: 배포 환경에서는 Vercel Blob(비공개), 로컬 테스트에서는 파일.
// 컬렉션 하나 = JSON 파일 하나. 쓸 때 ETag로 충돌을 막고 다시 시도한다.
import { promises as fs } from "node:fs";
import path from "node:path";

const useBlob = !!(process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN); // 실서버에서 열쇠가 빠지면 빈 목록을 보여 주지 않고 오류를 낸다
const LOCAL = process.env.SB_LOCAL_DB || path.join(process.cwd(), ".localdb");
const key = c => `db/${c}.json`;

// 저장소가 6초 안에 대답하지 않으면 그만두고, 그 뒤 5초 동안은 기다리지 않고 바로 실패로 돌린다. 그래야 손님이 보낸 내용이 메일로 빨리 나간다.
// @vercel/blob 은 장애 때 간격을 늘려 가며 10번까지 다시 시도하므로, 그대로 두면 폼이 몇 분씩 "보내는 중"에서 멈춘다.
let downUntil = 0;
async function blob(run) {
  if (Date.now() < downUntil) throw new Error("blob_down");
  const stop = new AbortController(); let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => { downUntil = Date.now() + 5000; stop.abort(); no(new Error("blob_timeout")); }, 6000); });
  try { return await Promise.race([import("@vercel/blob").then(b => run(b, stop.signal)), late]); } finally { clearTimeout(timer); }
}
const download = c => blob(async ({ get }, abortSignal) => {
  const r = await get(key(c), { access: "private", useCache: false, abortSignal });
  if (!r) return null; // 아직 한 번도 저장하지 않은 컬렉션
  if (r.statusCode !== 200) throw new Error("blob_read_" + r.statusCode);
  return JSON.parse(await new Response(r.stream).text());
});

async function readRaw(c) {
  if (!useBlob) {
    try { return { data: JSON.parse(await fs.readFile(path.join(LOCAL, c + ".json"), "utf8")), etag: null }; }
    catch (e) { if (e.code === "ENOENT") return { data: [], etag: null }; throw e; }
  }
  // 쓰기 조건(ifMatch)에는 저장소 메타데이터의 ETag를 써야 한다. 먼저 head로 받고 내용을 읽는다.
  const etag = await blob(({ head, BlobNotFoundError }, abortSignal) => head(key(c), { abortSignal }).then(m => m.etag, e => { if (e instanceof BlobNotFoundError) return null; throw e; }));
  const data = etag && await download(c);
  return data ? { data, etag } : { data: [], etag: null };
}

async function writeRaw(c, data, etag) {
  const body = JSON.stringify(data);
  if (!useBlob) {
    const f = path.join(LOCAL, c + ".json");
    await fs.mkdir(LOCAL, { recursive: true });
    await fs.writeFile(f + ".tmp", body); await fs.rename(f + ".tmp", f); // 쓰는 도중의 파일이 읽히지 않게 한다
    return;
  }
  const opt = { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 };
  if (etag) opt.ifMatch = etag;
  else opt.allowOverwrite = false; // 처음 만들 때 동시에 둘이 만들면 하나는 실패 → 다시 시도
  await blob(({ put }, abortSignal) => put(key(c), body, { ...opt, abortSignal }));
}

// 공장 M-54, 일본 브랜드 B-31, 인플루언서 I-07 같은 번호는 지워도 다시 쓰지 않는다. 회원·견적·협업에 남은 예전 번호가
// 새로 온 곳을 가리키면 남의 의뢰가 보이기 때문이다. 그래서 지운 번호는 내용 없이 { id, gone } 으로 자리만 남긴다.
const NUMBERED = ["makers", "brands", "influencers"];
export const nextId = (p, ids, first = 1) => `${p}-${String(Math.max(first - 1, ...ids.map(id => Number(String(id).slice(2)) || 0)) + 1).padStart(2, "0")}`;

// 읽기만 할 때는 ETag가 필요 없으니 head 없이 한 번에 읽는다 (Blob 단순 작업 2회 → 1회).
export const allWithGone = async c => (useBlob ? (await download(c)) || [] : (await readRaw(c)).data);
export const all = async c => (await allWithGone(c)).filter(x => !x.gone);

// 함수 메모리에 잠깐 들고 있는다. 공개 목록은 주소를 바꿔 가며 CDN 캐시를 피해도 저장소를 읽지 않고, 회원 확인은 화면을 옮길 때마다 읽지 않는다.
const memo = new Map();
export async function allCached(c, ttl = 10 * 60e3) {
  const m = memo.get(c);
  if (m && Date.now() - m.at < ttl) return m.data;
  const data = await all(c);
  memo.set(c, { data, at: Date.now() });
  return data;
}

// fn(list, ids) 은 list를 직접 고치고 결과값을 돌려준다. ids는 지운 것까지 지금껏 쓴 번호다.
// 이 함수 안에서 겹친 쓰기는 한 줄로 세운다. 다른 함수와 겹치면 ETag가 어긋나 실패하니, 조금 쉬었다가 새로 읽어 다시 한다.
const line = new Map();
export function mutate(c, fn) {
  const job = (line.get(c) || Promise.resolve()).then(() => write(c, fn));
  line.set(c, job.catch(() => {}));
  return job;
}
async function write(c, fn) {
  for (let i = 0; i < 8; i++) {
    const { data, etag } = await readRaw(c);
    const list = data.filter(x => !x.gone), ids = data.map(x => x.id), out = await fn(list, [...ids]);
    const left = new Set(list.map(x => x.id)), gone = NUMBERED.includes(c) ? ids.filter(id => !left.has(id)).map(id => ({ id, gone: true })) : [];
    try { await writeRaw(c, [...list, ...gone], etag); memo.delete(c); return out; }
    catch (e) { if (!/Precondition|already exists/i.test(String(e?.message))) throw e; await new Promise(r => setTimeout(r, 100 + Math.random() * 200 * (i + 1))); }
  }
  throw new Error("busy");
}

export const newId = (p = "") => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
