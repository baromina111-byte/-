/** Answers and problems. Everything this server says is private, so nothing may be stored on the way. */

const PRIVATE = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

/** A problem with words for the person and a code for the program. */
export class Problem extends Error {
  /** @param {string} code @param {string} message @param {number} [status] */
  constructor(code, message, status = 400) {
    super(message);
    this.name = "Problem";
    this.code = code;
    this.status = status;
  }
}

/** @param {unknown} value @param {number} [status] @param {Record<string, string>} [headers] */
export function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...PRIVATE, "Content-Type": "application/json; charset=utf-8", ...headers } });
}

/** @param {number} status @param {Record<string, string>} [headers] */
export const empty = (status, headers = {}) => new Response(null, { status, headers: { ...PRIVATE, ...headers } });

/** @param {string} address */
export const redirect = (address) => empty(302, { Location: address });

/** @param {unknown} value */
export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);

/** Reads a JSON body of bounded size. @param {Request} request @param {number} [most] @returns {Promise<any>} */
export async function bodyOf(request, most = 262_144) {
  if (Number(request.headers.get("content-length") ?? 0) > most) throw new Problem("too-large", "보낸 내용이 너무 큽니다.", 413);
  const text = await request.text();
  if (text.length > most) throw new Problem("too-large", "보낸 내용이 너무 큽니다.", 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new Problem("not-json", "보낸 내용을 읽지 못했습니다.", 400);
  }
}

/** @param {Request} request @param {string} name */
export function cookieOf(request, name) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
