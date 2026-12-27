/** What can be read from a channel and changed on it. */
import assert from "node:assert/strict";
import test from "node:test";
import { secondsOf } from "../src/youtube.js";
import { describe } from "../src/videos.js";
import { KIB, readyStudio, START } from "./world.js";

const AT = "2027-01-05T10:00:00+09:00";
const DAYMOV = "UCdaymov0000000000000001";

/** A studio with one scheduled film that has every detail. */
async function withFilm(change = {}) {
  const studio = await readyStudio();
  const done = await studio.tool("schedule_video", {
    channel: "DAYMOV",
    title: "Socks that ride",
    description: "First words",
    tags: ["socks", "ride"],
    category_id: "26",
    language: "en",
    translations: { ko: { title: "달리는 양말", description: "첫 설명" }, ja: { title: "走る靴下" } },
    publish_at: AT,
    ai_generated: true,
    video_link: studio.google.addFile("film-detail-01", 100 * KIB),
    ...change,
  });
  const film = /** @type {any} */ (studio.google.channels.get(DAYMOV)?.videos.get(done.video_id));
  return { studio, film, id: done.video_id };
}

test("channels are listed with their size, and with their trouble", async () => {
  const studio = await readyStudio();
  const fine = await studio.tool("list_channels");
  assert.deepEqual(fine.channels[0], { channel_id: DAYMOV, title: "DAYMOV", handle: "@daymov", subscribers: 120, views: 4500, videos: 0, audience_numbers: true, trouble: null });
  assert.deepEqual([fine.channels.length, fine.paused, fine.settings_url], [2, false, "https://studio.test/"]);
  studio.google.meddle = ({ url }) => (url.pathname.endsWith("/channels") ? new Response("", { status: 500 }) : undefined);
  assert.match((await studio.tool("list_channels")).channels[0].trouble, /유튜브의 답/);
});

test("videos are listed with what is scheduled on top", async () => {
  const { studio, film, id } = await withFilm();
  await studio.tool("schedule_video", { channel: "DAYMOV", title: "Now", visibility: "public", video_link: studio.google.addFile("film-public-01", KIB) });
  Object.assign(film.statistics, { viewCount: "7", likeCount: "3" });
  const { videos, uploads, channel_id } = await studio.tool("list_videos", { channel: "daymov" });
  assert.equal(channel_id, DAYMOV);
  assert.deepEqual(videos.map((/** @type {any} */ video) => [video.title, video.status]), [["Socks that ride", "scheduled"], ["Now", "public"]]);
  const { thumbnail_url, ...first } = videos[0];
  assert.match(thumbnail_url, /^https:\/\/i\.ytimg\.com\//);
  assert.deepEqual(first, {
    video_id: id,
    channel_id: DAYMOV,
    title: "Socks that ride",
    description: "First words",
    tags: ["socks", "ride"],
    category_id: "26",
    language: "en",
    status: "scheduled",
    trouble: null,
    publish_at: "2027-01-05T01:00:00Z",
    published_at: null,
    uploaded_at: new Date(START).toISOString(),
    duration_seconds: 15,
    views: 7,
    likes: 3,
    comments: 0,
    made_for_kids: false,
    url: `https://www.youtube.com/watch?v=${id}`,
    note: null,
  });
  assert.deepEqual(uploads, []);
  assert.deepEqual((await studio.tool("list_videos", { channel: "@fun.stories" })).videos, []);

  const [one] = (await studio.tool("list_videos", { channel: "DAYMOV", video_ids: [id] })).videos;
  assert.deepEqual(one.translations, { ko: { title: "달리는 양말", description: "첫 설명" }, ja: { title: "走る靴下", description: "" } });
  assert.deepEqual((await studio.tool("list_videos", { channel: "Fun Stories", video_ids: [id] })).videos, []);
});

test("moving a video keeps everything else about it", async () => {
  const { studio, film, id } = await withFilm();
  const before = structuredClone(film);
  const moved = await studio.tool("update_video", { channel: "DAYMOV", video_id: id, publish_at: "2027-01-06T20:30:00+09:00" });
  assert.deepEqual([moved.status, moved.publish_at], ["scheduled", "2027-01-06T11:30:00.000Z"]);
  assert.deepEqual(film.snippet, before.snippet);
  assert.deepEqual(film.localizations, before.localizations);
  assert.deepEqual(film.status, { ...before.status, publishAt: "2027-01-06T11:30:00.000Z" });
  assert.equal(film.status.containsSyntheticMedia, true);
  const writes = studio.google.calls.filter((/** @type {any} */ call) => call.method === "PUT" && call.url.pathname === "/youtube/v3/videos");
  assert.deepEqual(writes.map((/** @type {any} */ call) => call.url.searchParams.get("part")), ["status"]);
});

test("new words keep the tags, the category, the languages and the time", async () => {
  const { studio, film, id } = await withFilm();
  const before = structuredClone(film);
  await studio.tool("update_video", { channel: "DAYMOV", video_id: id, title: "Socks that fly" });
  assert.deepEqual(film.snippet, { ...before.snippet, title: "Socks that fly" });
  assert.deepEqual([film.status, film.localizations], [before.status, before.localizations]);

  const after = await studio.tool("update_video", { channel: "DAYMOV", video_id: id, translations: { es: { title: "Calcetines" }, ja: null, ko: { title: "나는 양말" }, en: { title: "ignored" } } });
  assert.deepEqual(after.translations, { ko: { title: "나는 양말", description: "첫 설명" }, es: { title: "Calcetines", description: "" } });
  assert.equal(film.snippet.title, "Socks that fly");
});

test("a schedule can be taken back, given again, and turned into a publication", async () => {
  const { studio, film, id } = await withFilm();
  const change = (/** @type {any} */ input) => studio.tool("update_video", { channel: "DAYMOV", video_id: id, ...input });
  const back = await change({ visibility: "private" });
  assert.deepEqual([back.status, back.publish_at, film.status.publishAt], ["private", null, undefined]);
  assert.equal((await change({ publish_at: AT })).status, "scheduled");
  assert.equal((await change({ publish_at: AT, visibility: "public" })).error, "two-answers");
  const out = await change({ visibility: "public" });
  assert.deepEqual([out.status, out.publish_at, film.status.embeddable, film.status.publicStatsViewable], ["public", null, true, true]);
  assert.equal((await change({ publish_at: AT })).error, "already-out");
  assert.equal((await change({})).error, "nothing-to-change");
  assert.equal((await change({ video_id: "nothing" })).error, "videoNotFound");
  // A video of the other channel is not touched through this one.
  assert.equal((await studio.tool("update_video", { channel: "Fun Stories", video_id: id, title: "Mine" })).error, "videoNotFound");
});

test("words and times are checked before anything is sent", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-check-001", KIB);
  const refused = async (/** @type {any} */ change) => (await studio.tool("schedule_video", { channel: "DAYMOV", title: "Fine", video_link, ...change })).error;
  assert.equal(await refused({ title: "  " }), "no-title");
  assert.equal(await refused({ title: "x".repeat(101) }), "too-long");
  assert.equal(await refused({ title: "a <b> c" }), "angle-brackets");
  assert.equal(await refused({ description: "x".repeat(5001) }), "too-long");
  assert.equal(await refused({ tags: Array.from({ length: 30 }, (_, i) => `a tag number ${i} here`) }), "too-many-tags");
  assert.equal(await refused({ publish_at: "2027-01-05T10:00:00" }), "bad-time");
  assert.equal(await refused({ publish_at: "2027-01-04T10:01:00+09:00" }), "too-soon");
  assert.equal(await refused({ publish_at: "2037-01-04T10:01:00+09:00" }), "too-far");
  for (const publish_at of ["2027-02-29T10:00:00+09:00", "2027-04-31T10:00:00+09:00", "2027-13-01T10:00:00+09:00", "2027-01-05T24:00:00+09:00", "2027-01-05T10:60:00+09:00", "2027-01-05T10:00:00+15:00"]) {
    assert.equal(await refused({ publish_at }), "bad-time", publish_at);
  }
  assert.equal(await refused({ translations: { ko: { title: "가" } } }), "no-language");
  assert.equal(await refused({ language: "korean!", translations: {} }), "bad-language");
  assert.equal(await refused({ channel: "Nobody" }), "no-such-channel");
  assert.equal(await refused({ upload_id: "a" }), "bad-input");
  assert.ok(studio.google.calls.every((/** @type {any} */ call) => !call.url.pathname.startsWith("/upload")));
});

test("a video without a language needs one before its first translation", async () => {
  const { studio, film, id } = await withFilm({ language: undefined, translations: undefined });
  const translations = { en: { title: "Socks" } };
  assert.equal((await studio.tool("update_video", { channel: "DAYMOV", video_id: id, translations })).error, "no-language");
  await studio.tool("update_video", { channel: "DAYMOV", video_id: id, translations, language: "ko" });
  assert.deepEqual([film.snippet.defaultLanguage, film.snippet.title, film.localizations.en.title], ["ko", "Socks that ride", "Socks"]);
});

test("a thumbnail is set from a link", async () => {
  const { studio, film, id } = await withFilm();
  const picture_link = studio.google.addFile("pic-jpeg-00001", 3000, { type: "application/octet-stream" });
  assert.equal((await studio.tool("set_thumbnail", { channel: "DAYMOV", video_id: id, picture_link })).error, "not-a-picture");
  studio.google.files.get("pic-jpeg-00001")?.bytes.set([0xff, 0xd8]);
  assert.equal((await studio.tool("set_thumbnail", { channel: "DAYMOV", video_id: id, picture_link })).thumbnail, "set");
  assert.deepEqual(film.picture, { type: "image/jpeg", size: 3000, early: false });
  studio.google.phoneVerified = false;
  assert.match((await studio.tool("set_thumbnail", { channel: "DAYMOV", video_id: id, picture_link })).message, /permissions/);
});

test("the audience is told by country and by day", async () => {
  const studio = await readyStudio();
  const audience = await studio.tool("get_audience", { channel: "DAYMOV", days: 7 });
  assert.deepEqual([audience.from, audience.to, audience.views, audience.minutes_watched, audience.subscribers_gained], ["2026-12-28", "2027-01-04", 100, 55, 3]);
  assert.deepEqual(audience.countries[1], { country: "US", views: 30, minutes_watched: 20, share: 30 });
  assert.deepEqual(audience.days[0], { date: "2027-01-01", views: 40 });

  const { body } = await studio.page("connect", {});
  await studio.follow(studio.google.signIn(body.location, DAYMOV, { untick: "yt-analytics.readonly" }));
  assert.equal((await studio.tool("get_audience", { channel: "DAYMOV" })).error, "no-numbers");
});

test("YouTube's durations are read", () => {
  assert.deepEqual(["PT15S", "PT1M3S", "PT2H", "P1DT1S", "", "x"].map(secondsOf), [15, 63, 7200, 86401, null, null]);
});

test("tags lose their hash and their doubles", () => {
  const { resource } = describe({ title: "a", tags: ["#one", "one", " two words ", ""] });
  assert.deepEqual(resource.snippet.tags, ["one", "two words"]);
});
