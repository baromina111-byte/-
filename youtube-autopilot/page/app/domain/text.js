/** Text helpers for titles, descriptions and counts. */

/** Characters as people count them, so an emoji is one. @param {string} text */
export function countCharacters(text) {
  return [...text].length;
}

const HASHTAG = /(?:^|\s)#([\p{L}\p{N}_]+)/gu;

/** @param {string} text @returns {string[]} */
export function hashtagsIn(text) {
  return [...text.matchAll(HASHTAG)].map((match) => match[1] ?? "");
}

/** @param {string} text */
export function hasLink(text) {
  return /https?:\/\/\S+/i.test(text);
}

/** The part of a title that identifies the video. @param {string} title */
export function titleKey(title) {
  return title
    .normalize("NFKC")
    .replace(/#[\p{L}\p{N}_]+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();
}

/** A title without its trailing hashtags, for lists. @param {string | null} title @param {string} [text] */
export function shownTitle(title, text = "") {
  const clean = (title ?? "").replace(/\s*#[\p{L}\p{N}_]+/gu, "").trim();
  if (clean) return clean;
  const line = text.split("\n").find((part) => part.trim() && !part.trim().startsWith("#")) ?? "";
  return line.trim() || "제목 없음";
}

/** "9,467" @param {number} value */
export function sayCount(value) {
  return Math.round(value).toLocaleString("ko-KR");
}

/** Fits a narrow cell: "892", "3,412", "1.2만". @param {number} value */
export function sayCountShort(value) {
  if (value < 10_000) return sayCount(value);
  const tenThousands = value / 10_000;
  return `${tenThousands < 100 ? tenThousands.toFixed(1).replace(/\.0$/, "") : Math.round(tenThousands)}만`;
}

/** "2.4배" @param {number} ratio */
export function sayTimes(ratio) {
  return `${ratio < 10 ? ratio.toFixed(1) : Math.round(ratio)}배`;
}

/** @param {string} text */
function pairsOf(text) {
  const clean = text
    .split("\n")
    .filter((line) => !/^\s*(#|※|출처|참고|https?:)/u.test(line))
    .join("")
    .replace(/[^\p{L}\p{N}]+/gu, "");
  /** @type {Set<string>} */
  const pairs = new Set();
  for (let i = 0; i < clean.length - 1; i += 1) pairs.add(clean.slice(i, i + 2));
  return pairs;
}

/**
 * How alike two descriptions are, 0 to 1. Lines that every video repeats (sources, notes,
 * hashtags) are left out first.
 * @param {string} a @param {string} b
 */
export function likeness(a, b) {
  const left = pairsOf(a);
  const right = pairsOf(b);
  if (left.size < 12 || right.size < 12) return 0;
  let shared = 0;
  for (const pair of left) if (right.has(pair)) shared += 1;
  return shared / (left.size + right.size - shared);
}
