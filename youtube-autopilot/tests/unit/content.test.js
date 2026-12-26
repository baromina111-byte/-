import assert from "node:assert/strict";
import test from "node:test";
import { checkCandidate, isReady } from "../../page/app/domain/checks.js";
import { fileIdOf, plainDescription, plainFromMarkdown, readKit, readLinks, readPosted, readRows, readYoutubeId, stateOf } from "../../page/app/domain/record.js";
import { channelTable, contrast, heatPaint, inkOn, luminance, median, normals, SCALES, timesNormal, warmth, weekOnWeek } from "../../page/app/domain/stats.js";
import { hashtagsIn, likeness, sayCountShort, sayTimes, shownTitle, titleKey } from "../../page/app/domain/text.js";
import { DAY, HOUR } from "../../page/app/domain/time.js";
import { CHANNELS } from "../fake/world.js";

/** @import { Candidate } from "../../page/app/domain/checks.js" */
/** @import { Channel, Post } from "../../page/app/domain/types.js" */

const NOW = Date.parse("2026-12-27T01:05:00+09:00");
const channel = /** @type {Channel} */ (CHANNELS[0]);

/** @param {Partial<Post>} more @returns {Post} */
const post = (more) => ({
  id: "p1", channelId: "history", via: "buffer", status: "sent", at: NOW - 3 * DAY, text: "", title: "제목", link: null, assetId: null, durationMs: null,
  views: null, likes: null, comments: null, countedAt: null, error: null, settings: null, ...more,
});

/** @param {Partial<Candidate>} more @param {Post[]} [posts] @param {Partial<Channel>} [change] */
const check = (more, posts = [], change = {}) =>
  checkCandidate(
    { id: null, title: "돌계단 가운데만 닳은 까닭 #Shorts", text: "돌계단 가운데가 닳은 까닭을 봅니다.\n\n#골목 #돌계단 #역사", at: NOW + DAY, durationMs: 40_000, type: "short", hasVideo: true, ...more },
    { channel: { ...channel, ...change }, posts, limit: 10, zone: "Asia/Seoul", now: NOW },
  );
/** @param {ReturnType<typeof check>} issues */
const ids = (issues) => issues.map((issue) => `${issue.level}:${issue.id}`);

test("a sound video passes", () => {
  assert.deepEqual(ids(check({})), []);
  assert.equal(isReady(check({})), true);
});

test("YouTube's limits stop a video before it is sent", () => {
  assert.deepEqual(ids(check({ title: "가".repeat(101) })), ["stop:title-long"]);
  assert.deepEqual(ids(check({ title: "가".repeat(100) })), ["note:title-wide"]);
  assert.ok(ids(check({ title: "이유 <1>" })).includes("stop:title-marks"));
  assert.ok(ids(check({ text: `${"나".repeat(5001)} #하나` })).includes("stop:text-long"));
  assert.ok(ids(check({ text: Array.from({ length: 61 }, (_, i) => `#태그${i}`).join(" ") })).includes("stop:tags-many"));
  assert.ok(ids(check({ durationMs: 180_001 })).includes("stop:video-long"));
  assert.equal(isReady(check({ durationMs: 180_001, type: "regularVideo" })), true);
  assert.ok(ids(check({ hasVideo: false, title: " " })).includes("stop:video-none"));
});

test("links in a Short are only a remark", () => {
  assert.deepEqual(ids(check({ text: "자세히: https://example.org\n#골목" })), ["note:link-dead"]);
});

test("the same title twice in a channel stops, in another channel it warns", () => {
  const twin = post({ title: "돌계단, 가운데만 닳은 까닭! #쇼츠" });
  assert.ok(ids(check({}, [twin])).includes("stop:title-twin"));
  assert.ok(ids(check({}, [{ ...twin, channelId: "science" }])).includes("warn:title-twin"));
  assert.deepEqual(ids(check({ id: "p1" }, [twin])), []);
});

test("near copies of a description are noticed, shared footers are not", () => {
  const body = "골목 계단은 비가 와도 미끄럽지 않게 거친 돌로 놓았고 가운데가 먼저 닳았습니다.";
  const footer = "\n\n※ 영상의 장면은 이해를 돕기 위한 그림입니다.\n\n#골목\n\n출처\nhttps://example.org";
  assert.ok(likeness(body + footer, `${body} 그렇습니다.${footer}`) > 0.8);
  assert.ok(likeness(body + footer, `부엌 창문에 물방울이 맺히는 것은 따뜻한 김이 차가운 유리에 닿아 식기 때문입니다.${footer}`) < 0.2);
  assert.ok(ids(check({ text: body + footer }, [post({ text: body + footer, title: "다른 제목" })])).includes("warn:text-alike"));
});

test("time, seats and a lost connection are checked", () => {
  assert.ok(ids(check({ at: NOW })).includes("stop:time-past"));
  assert.ok(ids(check({ at: null })).includes("stop:time-none"));
  assert.ok(ids(check({}, [post({ status: "scheduled", at: NOW + DAY + 2 * HOUR })])).includes("warn:time-near"));
  const full = Array.from({ length: 10 }, (_, i) => post({ id: `s${i}`, title: `제목 ${i}`, status: "scheduled", at: NOW + (i + 3) * DAY }));
  assert.ok(ids(check({}, full)).includes("stop:channel-full"));
  assert.ok(!ids(check({ id: "s0", title: "제목 0", at: NOW + 3 * DAY }, full)).includes("stop:channel-full"));
  assert.ok(ids(check({}, [], { problem: true })).includes("stop:channel-lost"));
  assert.ok(ids(checkCandidate({ id: null, title: "ㄱ", text: "ㄴ", at: null, durationMs: null, type: "short", hasVideo: true }, { channel: null, posts: [], limit: null, zone: "Asia/Seoul", now: NOW })).includes("stop:channel-none"));
});

test("sheet rows are read whatever their links look like", () => {
  const link = (/** @type {string} */ id) => `https://drive.google.com/file/d/${id}/view`;
  assert.deepEqual(readLinks(`영상(새 버전) ${link("new-video-0001")} / 썸네일(새 버전) ${link("new-thumb-0001")} / 이전본 영상 ${link("old-video-0001")} / 이전본 썸네일 ${link("old-thumb-0001")}`), { fileId: "new-video-0001", thumbId: "new-thumb-0001", kitId: null });
  assert.deepEqual(readLinks(`영상 ${link("video-000001")} / 썸네일 ${link("thumb-000001")} / 제목·설명·태그 ${link("words-000001")}`), { fileId: "video-000001", thumbId: "thumb-000001", kitId: "words-000001" });
  assert.deepEqual(readLinks(link("bare-video-01")), { fileId: "bare-video-01", thumbId: null, kitId: null });
  assert.equal(fileIdOf("https://drive.google.com/uc?export=download&id=by-query-0001"), "by-query-0001");
  assert.deepEqual(readPosted("buffer:0a0a0a"), { kind: "buffer", id: "0a0a0a" });
  assert.equal(readPosted("c1c7a10f-eb1f"), null);
  assert.deepEqual(["영상 완성(올려 대기)", "초안(올려 대기)", "채널 미연결 · 대기", "앱에서 예약 중", "공개 예약", "공개 완료", "보류", "기존 업로드"].map(stateOf), ["waiting", "waiting", "waiting", "working", "scheduled", "published", "held", "other"]);
  const rows = readRows([["번호"], ["이전", "", "옛것"], ["7", "2026-12-26", "주제", "사실", "제목", "", "", "공개 완료"], ["다음 편 메모"], []], "history");
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0]?.row, rows[0]?.key, rows[0]?.sources], [3, "history:7", ""]);
  assert.deepEqual(readRows(undefined, "history"), []);
});

test("a pasted YouTube link gives the video's id", () => {
  const id = "a1B2-c3_D4e";
  for (const link of [id, ` https://youtu.be/${id}?si=x `, `https://www.youtube.com/watch?v=${id}&t=3`, `https://youtube.com/shorts/${id}?feature=share`, `https://studio.youtube.com/video/${id}/edit`, `https://m.youtube.com/watch?app=m&v=${id}`]) {
    assert.equal(readYoutubeId(link), id, link);
  }
  for (const other of ["", "https://example.com/watch?v=a1B2-c3_D4e", "https://evil.example/youtube.com/shorts/a1B2-c3_D4e", "https://www.youtube.com/@someone", "https://youtu.be/a1B2-c3_D4eTOOLONG"]) {
    assert.equal(readYoutubeId(other), null, other);
  }
});

test("the text file gives title, description and tags", () => {
  const kit = readKit("[제목]\n주전자 김 #Shorts\n\n[설명]\n첫 줄\n둘째 줄\n\n출처\nhttps://example.org\n\n[태그]\n김, 수증기\n\n[설정]\n카테고리 27");
  assert.deepEqual(kit, { title: "주전자 김 #Shorts", description: "첫 줄\n둘째 줄\n\n출처\nhttps://example.org", tags: ["김", "수증기"] });
  assert.equal(readKit("제목: 한 줄 제목\n설명: 한 줄 설명").description, "한 줄 설명");
  assert.equal(plainFromMarkdown("\\[제목\\]  \nGPS \\#Shorts  "), "[제목]\nGPS #Shorts");
  assert.equal(plainDescription({ topic: "돌계단", sources: "a.org ; b.org" }), "돌계단\n\n출처\na.org\nb.org");
});

test("views are compared with the channel's own normal", () => {
  const posts = [100, 200, 300].map((views, i) => post({ id: `h${i}`, views })).concat(post({ id: "new", views: 9000, at: NOW - HOUR }), post({ id: "s", channelId: "science", views: 50 }));
  const table = normals(posts, ["history", "science", "machine"], NOW);
  assert.deepEqual(table.get("history"), { views: 200, own: true, count: 3 });
  assert.deepEqual(table.get("science"), { views: 150, own: false, count: 1 });
  assert.equal(timesNormal(post({ views: 400 }), table), 2);
  assert.equal(timesNormal(post({ views: null }), table), null);
  assert.equal(median([]), null);
  assert.equal(channelTable(posts, ["science"], NOW)[0]?.normal, null);
  const week = weekOnWeek([post({ views: 300 }), post({ views: 100, at: NOW - 9 * DAY }), post({ views: 7, at: NOW - 20 * DAY })], NOW);
  assert.deepEqual([week.views, week.before, week.change], [300, 100, 2]);
});

test("the colour scale is ordered, bounded and always readable", () => {
  assert.equal(warmth(1), 0.5);
  assert.equal(warmth(0.25), 0);
  assert.equal(warmth(4), 1);
  assert.equal(warmth(0), 0);
  assert.equal(warmth(1000), 1);
  for (const [theme, turn] of /** @type {const} */ ([["day", -1], ["night", 1]])) {
    SCALES[theme].forEach((fill, i, all) => {
      const ratio = contrast(fill, inkOn(fill));
      assert.ok(ratio >= 4.5, `${theme} ${i}: ${ratio}`);
      const before = all[i - 1];
      if (before) assert.ok((luminance(fill) - luminance(before)) * turn > 0, `${theme} ${i} runs one way`);
    });
  }
  assert.match(heatPaint(0.5).fill, /^light-dark\(rgb\(79 179 232\), rgb\(38 108 154\)\)$/);
  assert.ok(contrast([255, 255, 255], [0, 0, 0]) > 20.9);
});

test("words and numbers for people", () => {
  assert.deepEqual(hashtagsIn("글 #하나 #two_2 a#b https://x.org/#no"), ["하나", "two_2"]);
  assert.equal(shownTitle("제목입니다 #Shorts #쇼츠"), "제목입니다");
  assert.equal(shownTitle(null, "\n첫 문장입니다.\n#태그"), "첫 문장입니다.");
  assert.equal(titleKey("GPS, 위성! #Shorts"), "gps위성");
  assert.deepEqual([sayCountShort(892), sayCountShort(3412), sayCountShort(12_300), sayCountShort(2_300_000)], ["892", "3,412", "1.2만", "230만"]);
  assert.deepEqual([sayTimes(0.42), sayTimes(2), sayTimes(12.4)], ["0.4배", "2.0배", "12배"]);
});
