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

/** @typedef {readonly [number, number, number]} Rgb */

/**
 * One hue in seven steps from little to much. By day more is deeper, at night more is brighter, so
 * that a strong video stands out from the page in both. The steps leave out the middle tones on
 * which neither ink reads well.
 * @type {{ day: Rgb[], night: Rgb[] }}
 */
export const SCALES = {
  day: [
    [228, 243, 252],
    [190, 226, 247],
    [140, 205, 241],
    [79, 179, 232],
    [28, 112, 165],
    [17, 88, 138],
    [10, 66, 110],
  ],
  night: [
    [21, 46, 70],
    [27, 66, 99],
    [34, 88, 130],
    [38, 108, 154],
    [111, 191, 232],
    [163, 218, 246],
    [210, 240, 255],
  ],
};

/** @param {number} t 0 to 1 */
const stepOf = (t) => Math.round(Math.min(1, Math.max(0, t)) * 6);

/** WCAG relative luminance. @param {Rgb} rgb */
export function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** @param {Rgb} a @param {Rgb} b */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** @type {Rgb} */
const INK_DARK = [16, 34, 58];
/** @type {Rgb} */
const INK_LIGHT = [255, 255, 255];

/** The more readable ink on a fill. @param {Rgb} fill @returns {Rgb} */
export function inkOn(fill) {
  return contrast(fill, INK_DARK) >= contrast(fill, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

/** Fill and ink for a place on the scale, as CSS colours that follow the theme. @param {number} t */
export function heatPaint(t) {
  const day = SCALES.day[stepOf(t)] ?? INK_LIGHT;
  const night = SCALES.night[stepOf(t)] ?? INK_DARK;
  const css = (/** @type {Rgb} */ a, /** @type {Rgb} */ b) => `light-dark(rgb(${a.join(" ")}), rgb(${b.join(" ")}))`;
  return { fill: css(day, night), ink: css(inkOn(day), inkOn(night)) };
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
