/**
 * Buffer counts every request, this page's and those of the scheduled tasks together, over 15
 * minutes, a day and 30 days, and each of its answers says how many are left. From that follows
 * how often the page may look by itself, so that the tasks never run short.
 * https://developers.buffer.com/guides/api-limits.html
 */
import { DAY, HOUR, MINUTE } from "./time.js";

/**
 * @typedef {{ left: number, until: number }} Window  Requests left, and when the count starts again.
 * @typedef {{ at: number, windows: Window[] }} Budget  The longest window comes last, as in Buffer's answer.
 */

/** The page's own looks may take this part of what is left. The rest is for presses and tasks. */
const SHARE = 0.25;
const SHORTEST = 10 * MINUTE;
const LONGEST = 6 * HOUR;
/** Fewer than this for more than two days is worth a word. */
const FEW = 300;

/** @param {unknown[]} answers @param {number} at When they were given. @returns {Budget | null} */
export function readBudget(answers, at) {
  for (const answer of answers) {
    const list = /** @type {any} */ (answer)?.rateLimit;
    if (!Array.isArray(list)) continue;
    const windows = list
      .filter((item) => Number.isFinite(item?.remaining) && Number.isFinite(item?.resetSeconds))
      .map((item) => ({ left: Math.max(0, item.remaining), until: at + item.resetSeconds * 1000 }));
    if (windows.length) return { at, windows };
  }
  return null;
}

/** The wait between the page's own looks, or null while it should not look by itself. @param {Budget | null} budget @param {number} now */
export function paceOf(budget, now) {
  let pace = SHORTEST;
  for (const { left, until } of budget?.windows ?? []) {
    if (until > now) pace = Math.max(pace, (until - now) / (left * SHARE));
  }
  return pace > LONGEST ? null : pace;
}

/** Requests left until the end of the longest window. @param {Budget | null} budget @param {number} now @returns {Window | null} */
export function restOf(budget, now) {
  const rest = budget?.windows.at(-1);
  return rest && rest.until > now ? rest : null;
}

/** What the person should know: nothing is left for a while, or little for days. @param {Budget | null} budget @param {number} now @returns {Window | null} */
export function shortageOf(budget, now) {
  const spent = (budget?.windows ?? []).filter((item) => item.left === 0 && item.until - now > 15 * MINUTE).sort((a, b) => b.until - a.until)[0];
  if (spent) return spent;
  const rest = restOf(budget, now);
  return rest && rest.left < FEW && rest.until - now > 2 * DAY ? rest : null;
}
