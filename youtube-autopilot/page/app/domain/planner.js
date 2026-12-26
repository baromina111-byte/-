/**
 * Decides when videos go out: the next free slots of a channel, a plan for several waiting
 * videos, and the days a channel leaves empty.
 */
import { addDays, clockOf, DAY, dayOf, HOUR, instantAt, MINUTE, weekdayOf } from "./time.js";

/** @import { Channel, Post, Rule, Video } from "./types.js" */

/** Buffer often sends a minute late, so 23 h 58 min still counts as a full day. */
const GAP_SLACK = 30 * MINUTE;

/** Earliest a new video may be scheduled from now: uploading and checking take a while. */
export const LEAD = 20 * MINUTE;

/** @type {Rule} */
export const DEFAULT_RULE = { days: [0, 1, 2, 3, 4, 5, 6], time: "19:00", minGapHours: 24 };

/** Statuses that hold a place in the channel's calendar. @param {Post} post */
export function holdsPlace(post) {
  return post.status === "scheduled" || post.status === "sending" || post.status === "sent";
}

/**
 * The habit a channel already has: the weekdays and the hour of its recent and planned videos.
 * Weekdays are only narrowed when at least three videos over a week show a pattern; with fewer,
 * the habit is not `sure` and no day may be called empty because of it.
 * @param {Post[]} posts Posts of one channel.
 * @param {string} zone
 * @param {number} now
 * @returns {Rule & { sure: boolean }}
 */
export function habitOf(posts, zone, now) {
  const near = posts.filter((post) => holdsPlace(post) && Math.abs(post.at - now) < 15 * DAY);
  if (!near.length) return { ...DEFAULT_RULE, sure: false };
  /** @type {Map<string, number>} */
  const clocks = new Map();
  const days = new Set(near.map((post) => weekdayOf(dayOf(post.at, zone))));
  for (const post of near) {
    // Sent posts carry the second they went out, so the minute is rounded to the quarter hour.
    const clock = clockOf(Math.round(post.at / (15 * MINUTE)) * 15 * MINUTE, zone);
    clocks.set(clock, (clocks.get(clock) ?? 0) + 1);
  }
  const [time = DEFAULT_RULE.time] = [...clocks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
  const times = near.map((post) => post.at);
  const sure = near.length >= 3 && Math.max(...times) - Math.min(...times) > 6 * DAY;
  return {
    days: sure && days.size < 5 ? [...days].sort((a, b) => a - b) : DEFAULT_RULE.days,
    time,
    minGapHours: DEFAULT_RULE.minGapHours,
    sure,
  };
}

/** @param {Channel} channel @param {Post[]} posts All posts. @param {string} zone @param {number} now @returns {Rule & { sure: boolean }} */
export function ruleOf(channel, posts, zone, now) {
  return channel.rule ? { ...channel.rule, sure: true } : habitOf(posts.filter((post) => post.channelId === channel.id), zone, now);
}

/** @param {number} at @param {number[]} taken @param {number} minGapHours */
export function keepsDistance(at, taken, minGapHours) {
  const least = minGapHours * HOUR - GAP_SLACK;
  return taken.every((other) => Math.abs(other - at) >= least);
}

/**
 * The next moments a channel can use.
 * @param {object} options
 * @param {Rule} options.rule
 * @param {number[]} options.taken   Instants the channel already uses.
 * @param {string} options.zone
 * @param {number} options.now
 * @param {number} [options.count]
 * @param {number} [options.horizonDays]
 * @returns {number[]}
 */
export function nextSlots({ rule, taken, zone, now, count = 3, horizonDays = 90 }) {
  /** @type {number[]} */
  const slots = [];
  const days = new Set(rule.days.length ? rule.days : DEFAULT_RULE.days);
  const used = [...taken];
  const today = dayOf(now, zone);
  for (let i = 0; i <= horizonDays && slots.length < count; i += 1) {
    const day = addDays(today, i);
    if (!days.has(weekdayOf(day))) continue;
    const at = instantAt(day, rule.time, zone);
    if (at < now + LEAD || !keepsDistance(at, used, rule.minGapHours)) continue;
    slots.push(at);
    used.push(at);
  }
  return slots;
}

/**
 * The draft that already holds a waiting video. One that lies where the channel's videos no
 * longer go is of no use.
 * @param {Pick<Video, "posted">} video @param {Pick<Channel, "route"> | null | undefined} channel
 */
export function draftOf(video, channel) {
  return video.posted && video.posted.kind === channel?.route ? video.posted.id : null;
}

/**
 * How many more videos a channel can hold in Buffer. The plan's limit counts per channel.
 * @param {Post[]} posts @param {string} channelId @param {number | null} limit
 */
export function freeSeats(posts, channelId, limit) {
  if (limit === null) return Infinity;
  const used = posts.filter((post) => post.channelId === channelId && post.status === "scheduled").length;
  return Math.max(0, limit - used);
}

/**
 * @typedef {object} Placement
 * @property {Video} video
 * @property {number | null} at      null when the video has to wait.
 * @property {"" | "full" | "studio" | "no-file"} waits
 */

/**
 * Gives every waiting video its own slot, oldest first, one channel at a time.
 * @param {object} options
 * @param {Video[]} options.videos
 * @param {Channel[]} options.channels
 * @param {Post[]} options.posts
 * @param {number | null} options.limit
 * @param {string} options.zone
 * @param {number} options.now
 * @returns {Placement[]}
 */
export function placeAll({ videos, channels, posts, limit, zone, now }) {
  /** @type {Map<string, { taken: number[], seats: number, rule: Rule, channel: Channel }>} */
  const books = new Map();
  for (const channel of channels) {
    books.set(channel.id, {
      taken: posts.filter((post) => post.channelId === channel.id && holdsPlace(post)).map((post) => post.at),
      seats: channel.route === "buffer" ? freeSeats(posts, channel.id, limit) : Infinity,
      rule: ruleOf(channel, posts, zone, now),
      channel,
    });
  }
  return videos.map((video) => {
    const book = books.get(video.channelId);
    if (!book || book.channel.route === "studio") return { video, at: null, waits: "studio" };
    if (!video.fileId && !draftOf(video, book.channel)) return { video, at: null, waits: "no-file" };
    if (book.seats < 1) return { video, at: null, waits: "full" };
    const [at] = nextSlots({ rule: book.rule, taken: book.taken, zone, now, count: 1 });
    if (at === undefined) return { video, at: null, waits: "full" };
    book.taken.push(at);
    book.seats -= 1;
    return { video, at, waits: "" };
  });
}

/**
 * Two videos of one channel that are closer than its rule allows. Only pairs that can still be
 * changed are listed, so at least one of them is ahead.
 * @param {Post[]} posts @param {Channel[]} channels @param {string} zone @param {number} now
 * @returns {{ channelId: string, first: Post, second: Post }[]}
 */
export function clashes(posts, channels, zone, now) {
  /** @type {{ channelId: string, first: Post, second: Post }[]} */
  const found = [];
  for (const channel of channels) {
    const rule = ruleOf(channel, posts, zone, now);
    const own = posts
      .filter((post) => post.channelId === channel.id && holdsPlace(post))
      .sort((a, b) => a.at - b.at);
    for (let i = 1; i < own.length; i += 1) {
      const first = own[i - 1];
      const second = own[i];
      if (!first || !second || second.at < now || second.status !== "scheduled") continue;
      if (!keepsDistance(second.at, [first.at], rule.minGapHours)) found.push({ channelId: channel.id, first, second });
    }
  }
  return found;
}

/**
 * How long a channel is covered, and the rule's days without a video.
 * @param {Channel} channel @param {Post[]} posts @param {string} zone @param {number} now
 * @param {number} [span] Days to look ahead.
 */
export function coverage(channel, posts, zone, now, span = 14) {
  const rule = ruleOf(channel, posts, zone, now);
  const today = dayOf(now, zone);
  const ahead = posts
    .filter((post) => post.channelId === channel.id && post.status === "scheduled" && post.at > now)
    .sort((a, b) => a.at - b.at);
  const held = new Set(
    posts.filter((post) => post.channelId === channel.id && holdsPlace(post)).map((post) => dayOf(post.at, zone)),
  );
  const days = new Set(rule.days);
  /** @type {string[]} */
  const empty = [];
  for (let i = 0; i < span && rule.sure; i += 1) {
    const day = addDays(today, i);
    if (!days.has(weekdayOf(day)) || held.has(day)) continue;
    if (instantAt(day, rule.time, zone) < now + LEAD) continue;
    empty.push(day);
  }
  const last = ahead.at(-1);
  return { rule, ahead, next: ahead[0] ?? null, lastDay: last ? dayOf(last.at, zone) : null, empty };
}
