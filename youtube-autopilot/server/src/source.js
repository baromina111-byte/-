/** Where films and pictures come from: a link anyone can open, read piece by piece. */
import { Problem } from "./http.js";

/** @import { Fetch } from "./google.js" */

const DRIVE = new Set(["drive.google.com", "docs.google.com", "drive.usercontent.google.com"]);
const PICTURE_MOST = 10 * 1024 * 1024;

/**
 * The address a file is fetched from. Links to a file in Google Drive are turned into the one that
 * answers with the file itself: the usual one shows a page of warnings for anything large.
 * @param {string} link
 */
export function addressOf(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    throw new Problem("bad-link", "파일 링크가 아닙니다. https://로 시작하는 주소를 넣어 주세요.");
  }
  const named = /\.[a-z][a-z0-9-]*$/i.test(url.hostname);
  if (url.protocol !== "https:" || !named || url.port || url.username || url.password) throw new Problem("bad-link", "파일 링크는 누구나 열 수 있는 https:// 주소여야 합니다.");
  if (!DRIVE.has(url.hostname)) return url.href;

  const id = /\/d\/([\w-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
  if (!id || !/^[\w-]{10,}$/.test(id)) throw new Problem("bad-link", "구글 드라이브의 파일 하나를 가리키는 링크를 넣어 주세요. 폴더 링크는 쓸 수 없습니다.");
  const direct = new URL("https://drive.usercontent.google.com/download");
  direct.search = new URLSearchParams({ id, export: "download", confirm: "t" }).toString();
  const key = url.searchParams.get("resourcekey");
  if (key) direct.searchParams.set("resourcekey", key);
  return direct.href;
}

/** @param {Response} response */
function refuse(response) {
  void response.body?.cancel().catch(() => {});
  if (response.status === 429 || response.status >= 500) throw new Problem("source-busy", "파일이 있는 곳이 지금 답하지 않습니다. 잠시 뒤 이어서 받습니다.", 503);
  throw new Problem("source-closed", "파일을 내려받지 못했습니다. 드라이브 파일이라면 '링크가 있는 모든 사용자'가 볼 수 있게 공유했는지 확인해 주세요.");
}

/** @param {Response} response */
const typeOf = (response) => (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";

/**
 * Part of a file. "whole" says that the place cannot serve parts and is sending everything.
 * @param {Fetch} fetch @param {string} address @param {number} from @param {number} most
 * @returns {Promise<{ body: ReadableStream<Uint8Array>, length: number, total: number, type: string, whole: boolean }>}
 */
export async function pieceOf(fetch, address, from, most) {
  const response = await fetch(address, { headers: { Range: `bytes=${from}-${from + most - 1}`, "Accept-Encoding": "identity" } });
  const type = typeOf(response);
  if (!response.ok || !response.body || type === "text/html") refuse(response);
  if (type && !type.startsWith("video/") && type !== "application/octet-stream") {
    void response.body?.cancel().catch(() => {});
    throw new Problem("not-a-film", `영상 파일이 아닙니다(${type}).`);
  }
  const body = /** @type {ReadableStream<Uint8Array>} */ (response.body);
  const film = type.startsWith("video/") ? type : "application/octet-stream";

  if (response.status === 206) {
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    if (!range || Number(range[1]) !== from) refuse(response);
    const [, first, last, total] = /** @type {RegExpExecArray} */ (range).map(Number);
    return { body, length: Number(last) - Number(first) + 1, total: Number(total), type: film, whole: false };
  }
  const total = Number(response.headers.get("content-length") ?? 0);
  if (!total) {
    void body.cancel().catch(() => {});
    throw new Problem("no-size", "파일이 있는 곳이 크기를 알려 주지 않아 올릴 수 없습니다. 구글 드라이브에 올린 뒤 그 링크를 써 주세요.");
  }
  return { body, length: total, total, type: film, whole: true };
}

/** @param {Fetch} fetch @param {string} address */
export async function pictureOf(fetch, address) {
  const response = await fetch(address);
  if (!response.ok || typeOf(response) === "text/html") refuse(response);
  if (Number(response.headers.get("content-length") ?? 0) > PICTURE_MOST) {
    void response.body?.cancel().catch(() => {});
    throw new Problem("picture-large", "썸네일은 10MB보다 작아야 합니다.");
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > PICTURE_MOST) throw new Problem("picture-large", "썸네일은 10MB보다 작아야 합니다.");
  // The first bytes tell more than the label that came with them.
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  if (head[0] === 0xff && head[1] === 0xd8) return { bytes, type: "image/jpeg" };
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return { bytes, type: "image/png" };
  throw new Problem("not-a-picture", "썸네일은 JPG나 PNG 그림이어야 합니다.");
}
