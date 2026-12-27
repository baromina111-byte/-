/** Answers and problems. Everything this server says is private, so nothing may be stored on the way. */

const PRIVATE = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

/** A problem with words for the person and a code for the program. */
export class Problem extends Error {
  /** @param {string} code @param {string} message @param {number} [status] @param {Record<string, unknown>} [facts] What a program needs to go on. */
  constructor(code, message, status = 400, facts = {}) {
    super(message);
    this.name = "Problem";
    this.code = code;
    this.status = status;
    this.facts = facts;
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

/** Reads a body of bounded size. Of a larger one hardly more than that is taken in. @param {Request} request @param {number} most */
export async function textOf(request, most) {
  const tooLarge = () => new Problem("too-large", "보낸 내용이 너무 큽니다.", 413);
  if (Number(request.headers.get("content-length") ?? 0) > most) throw tooLarge();
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let [text, size] = ["", 0];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > most) {
      void reader.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Reads a JSON body of bounded size. @param {Request} request @param {number} [most] @returns {Promise<any>} */
export async function bodyOf(request, most = 262_144) {
  const text = await textOf(request, most);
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
