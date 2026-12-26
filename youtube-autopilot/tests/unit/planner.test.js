import assert from "node:assert/strict";
import test from "node:test";
import { clashes, coverage, DEFAULT_RULE, freeSeats, habitOf, keepsDistance, LEAD, nextSlots, placeAll } from "../../page/app/domain/planner.js";
import { DAY, dayOf, HOUR, instantAt, isoWithOffset, weekdayOf } from "../../page/app/domain/time.js";
import { CHANNELS } from "../fake/world.js";

/** @import { Channel, Post, Video } from "../../page/app/domain/types.js" */

const ZONE = "Asia/Seoul";
const NOW = Date.parse("2026-12-27T01:05:00+09:00");
const channels = /** @type {Channel[]} */ (CHANNELS);

/** @param {string} channelId @param {string} day @param {string} clock @param {Partial<Post>} [more] @returns {Post} */
const post = (channelId, day, clock, more = {}) => ({
  id: `${channelId}-${day}-${clock}`, channelId, via: "buffer", status: "scheduled", at: instantAt(day, clock, ZONE), text: "", title: `${day} ${clock}`,
  link: null, assetId: null, durationMs: null, views: null, likes: null, comments: null, countedAt: null, error: null, settings: null, ...more,
});

/** @param {string} channelId @param {string} number @param {Partial<Video>} [more] @returns {Video} */
const video = (channelId, number, more = {}) => ({
  key: `${channelId}:${number}`, channelId, row: 2, number, date: "", topic: "", facts: "", title: `제목 ${number}`, fileId: `file-${number}-000000`, thumbId: null, kitId: null,
  posted: null, status: "영상 완성(올려 대기)", state: "waiting", sources: "", ...more,
});

test("the next slots skip taken days and times already gone", () => {
  const taken = ["2026-12-27", "2026-12-28", "2026-12-30"].map((day) => instantAt(day, "19:00", ZONE));
  const slots = nextSlots({ rule: DEFAULT_RULE, taken, zone: ZONE, now: NOW, count: 3 });
  assert.deepEqual(slots.map((at) => dayOf(at, ZONE)), ["2026-12-29", "2026-12-31", "2027-01-01"]);
  const afterSeven = instantAt("2026-12-27", "18:55", ZONE);
  assert.equal(dayOf(nextSlots({ rule: DEFAULT_RULE, taken: [], zone: ZONE, now: afterSeven, count: 1 })[0] ?? 0, ZONE), "2026-12-28");
});

test("a video sent a minute late does not block the same hour next day", () => {
  const late = instantAt("2026-12-26", "19:00", ZONE) + 102_000;
  const [slot] = nextSlots({ rule: DEFAULT_RULE, taken: [late], zone: ZONE, now: NOW, count: 1 });
  assert.equal(isoWithOffset(slot ?? 0, ZONE), "2026-12-27T19:00:00+09:00");
});

test("a rule for some weekdays only offers those", () => {
  const rule = { days: [1, 3, 5], time: "18:00", minGapHours: 24 };
  const slots = nextSlots({ rule, taken: [], zone: ZONE, now: NOW, count: 4 });
  assert.deepEqual(slots.map((at) => weekdayOf(dayOf(at, ZONE))), [1, 3, 5, 1]);
});

test("whatever is taken, offered slots keep their distance and lie ahead", () => {
  // A small generator with a fixed seed, so a failure can be repeated.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let round = 0; round < 300; round += 1) {
    const rule = {
      days: [0, 1, 2, 3, 4, 5, 6].filter(() => random() < 0.6),
      time: `${String(Math.floor(random() * 24)).padStart(2, "0")}:${random() < 0.5 ? "00" : "30"}`,
      minGapHours: [12, 24, 48][Math.floor(random() * 3)] ?? 24,
    };
    const taken = Array.from({ length: Math.floor(random() * 12) }, () => NOW + Math.floor((random() * 30 - 5) * DAY));
    const slots = nextSlots({ rule, taken, zone: round % 2 ? ZONE : "America/New_York", now: NOW, count: 5 });
    slots.forEach((slot, i) => {
      assert.ok(slot >= NOW + LEAD);
      assert.ok(keepsDistance(slot, [...taken, ...slots.slice(0, i)], rule.minGapHours), `round ${round}`);
    });
  }
});

test("a channel's habit is read from its own videos", () => {
  const daily = ["22", "23", "24", "25", "26", "27", "28"].map((d) => post("history", `2026-12-${d}`, "19:00", Number(d) < 27 ? { status: "sent", at: instantAt(`2026-12-${d}`, "19:00", ZONE) + 99_000 } : {}));
  assert.deepEqual(habitOf(daily, ZONE, NOW), { days: [0, 1, 2, 3, 4, 5, 6], time: "19:00", minGapHours: 24, sure: false });
  daily.push(post("history", "2026-12-30", "19:00"));
  assert.equal(habitOf(daily, ZONE, NOW).sure, true);
  const twice = [post("machine", "2026-12-26", "20:00", { status: "sent" }), post("machine", "2026-12-29", "19:00"), post("machine", "2027-01-02", "19:00")];
  assert.deepEqual(habitOf(twice, ZONE, NOW), { days: [2, 6], time: "19:00", minGapHours: 24, sure: true });
  assert.deepEqual(habitOf([], ZONE, NOW), { ...DEFAULT_RULE, sure: false });
});

test("seats are counted per channel", () => {
  const posts = Array.from({ length: 10 }, (_, i) => post("history", `2027-01-${String(i + 1).padStart(2, "0")}`, "19:00"));
  assert.equal(freeSeats(posts, "history", 10), 0);
  assert.equal(freeSeats(posts, "science", 10), 10);
  assert.equal(freeSeats(posts, "history", null), Infinity);
});

test("waiting videos each get their own slot, and those that cannot go say why", () => {
  const posts = [post("history", "2026-12-27", "19:00"), post("history", "2026-12-28", "19:00")];
  const videos = [video("history", "13"), video("history", "14"), video("bridge", "6"), video("science", "5", { fileId: null }), video("machine", "4", { fileId: null, posted: { kind: "buffer", id: "x" } })];
  const plan = placeAll({ videos, channels, posts, limit: 3, zone: ZONE, now: NOW });
  assert.deepEqual(plan.map((item) => item.waits), ["", "full", "studio", "no-file", ""]);
  assert.equal(dayOf(plan[0]?.at ?? 0, ZONE), "2026-12-29");
});

test("only pairs that can still change are reported as too close", () => {
  const posts = [
    post("history", "2026-12-20", "19:00", { status: "sent" }),
    post("history", "2026-12-20", "21:00", { status: "sent" }),
    post("history", "2026-12-28", "10:00"),
    post("history", "2026-12-28", "19:00"),
    post("science", "2026-12-28", "19:00"),
  ];
  const found = clashes(posts, channels, ZONE, NOW);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.second.id, "history-2026-12-28-19:00");
});

test("coverage names the last covered day and the empty ones", () => {
  const posts = [post("bridge", "2026-12-28", "18:00")];
  const channel = /** @type {Channel} */ (channels.find((item) => item.id === "bridge"));
  const { lastDay, empty, next } = coverage(channel, posts, ZONE, NOW, 7);
  assert.equal(lastDay, "2026-12-28");
  assert.equal(next?.id, "bridge-2026-12-28-18:00");
  assert.deepEqual(empty, ["2026-12-30", "2027-01-01"]);
  assert.ok(HOUR > 0);
});
