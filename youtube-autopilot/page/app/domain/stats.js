/** Turns view counts into something comparable: how a video did against its channel's normal. */
import { DAY } from "./time.js";

/** @import { Post } from "./types.js" */

/** A video younger than this is still being counted. */
export const RIPE = DAY;

/** @param {number[]} values @returns {number | null} */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/** @param {Post} post */
export function isCounted(post) {
  return post.status === "sent" && post.views !== null;
}

/**
 * The normal number of views of each channel: the median of its counted videos that are at least
 * a day old. With fewer than three of them, the median of all channels stands in.
 * @param {Post[]} posts @param {string[]} channelIds @param {number} now
 * @returns {Map<string, { views: number, own: boolean, count: number }>}
 */
export function normals(posts, channelIds, now) {
  const ripe = posts.filter((post) => isCounted(post) && now - post.at >= RIPE);
  const everyone = median(ripe.map((post) => post.views ?? 0));
  /** @type {Map<string, { views: number, own: boolean, count: number }>} */
  const result = new Map();
  for (const id of channelIds) {
    const own = ripe.filter((post) => post.channelId === id).map((post) => post.views ?? 0);
    const middle = own.length >= 3 ? median(own) : everyone;
    if (middle !== null) result.set(id, { views: Math.max(1, middle), own: own.length >= 3, count: own.length });
  }
  return result;
}

/** Views as a multiple of normal. @param {Post} post @param {ReturnType<typeof normals>} table */
export function timesNormal(post, table) {
  const normal = table.get(post.channelId);
  return normal && post.views !== null ? post.views / normal.views : null;
}

/** Position on the colour scale: a quarter of normal = 0, normal = 0.5, four times = 1. @param {number} times */
export function warmth(times) {
  const t = (Math.log2(Math.max(times, 0.01)) + 2) / 4;
  return Math.min(1, Math.max(0, t));
}

/** @type {[number, number, number][]} Blue, teal, yellow, red. */
const STOPS = [
  [59, 79, 216],
  [79, 193, 198],
  [247, 228, 99],
  [232, 69, 44],
];

/** @param {number} t 0 to 1 @returns {[number, number, number]} */
export function heatRgb(t) {
  const x = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  const from = STOPS[i] ?? [0, 0, 0];
  const to = STOPS[i + 1] ?? from;
  const mix = (/** @type {number} */ a, /** @type {number} */ b) => Math.round(a + (b - a) * (x - i));
  return [mix(from[0], to[0]), mix(from[1], to[1]), mix(from[2], to[2])];
}

/** WCAG relative luminance. @param {readonly [number, number, number]} rgb */
export function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** @param {readonly [number, number, number]} a @param {readonly [number, number, number]} b */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** Dark enough that one of the two inks always reaches 4.5:1. @type {[number, number, number]} */
const INK_DARK = [3, 5, 16];
/** @type {[number, number, number]} */
const INK_LIGHT = [255, 255, 255];

/** Fill and the more readable of two inks. @param {number} t */
export function heatPaint(t) {
  const fill = heatRgb(t);
  const ink = contrast(fill, INK_DARK) >= contrast(fill, INK_LIGHT) ? INK_DARK : INK_LIGHT;
  return { fill: `rgb(${fill.join(" ")})`, ink: `rgb(${ink.join(" ")})`, ratio: contrast(fill, ink) };
}

/**
 * Views gathered by the videos of the last seven days, against the seven days before.
 * @param {Post[]} posts @param {number} now
 */
export function weekOnWeek(posts, now) {
  const counted = posts.filter(isCounted);
  const inside = (/** @type {number} */ from, /** @type {number} */ to) =>
    counted.filter((post) => now - post.at >= from && now - post.at < to);
  const sum = (/** @type {Post[]} */ list) => list.reduce((total, post) => total + (post.views ?? 0), 0);
  const thisWeek = inside(0, 7 * DAY);
  const lastWeek = inside(7 * DAY, 14 * DAY);
  const views = sum(thisWeek);
  const before = sum(lastWeek);
  return {
    videos: thisWeek.length,
    views,
    before,
    beforeVideos: lastWeek.length,
    change: before > 0 ? views / before - 1 : null,
  };
}

/**
 * One row per channel for the results table.
 * @param {Post[]} posts @param {string[]} channelIds @param {number} now
 */
export function channelTable(posts, channelIds, now) {
  const table = normals(posts, channelIds, now);
  return channelIds.map((id) => {
    const own = posts.filter((post) => post.channelId === id && isCounted(post));
    const best = [...own].sort((a, b) => (b.views ?? 0) - (a.views ?? 0))[0] ?? null;
    const normal = table.get(id);
    return {
      channelId: id,
      videos: own.length,
      views: own.reduce((total, post) => total + (post.views ?? 0), 0),
      normal: normal?.own ? normal.views : null,
      best,
    };
  });
}
