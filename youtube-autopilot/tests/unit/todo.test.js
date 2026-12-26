import assert from "node:assert/strict";
import test from "node:test";
import { HOUR } from "../../page/app/domain/time.js";
import { moodOf, todoList } from "../../page/app/domain/todo.js";
import { sayAge, sayAhead, sayNearDay, tasksHeadline, todayHeadline, weekHeadline } from "../../page/app/ui/words.js";
import { CHANNELS } from "../fake/world.js";

/** @import { Channel, Post, Video } from "../../page/app/domain/types.js" */

const ZONE = "Asia/Seoul";
const NOW = Date.parse("2026-12-27T09:00:00+09:00");
const channels = /** @type {Channel[]} */ (CHANNELS);
const TEXT = "첫 줄입니다.\n둘째 줄입니다.\n\n#하나 #둘 #셋";

/** @param {string} id @param {number} hours @param {Partial<Post>} [more] @returns {Post} */
const post = (id, hours, more = {}) => ({
  id, channelId: "history", via: "buffer", status: "scheduled", at: NOW + hours * HOUR, text: `${id} ${TEXT}`, title: `${id} 이야기 #Shorts`,
  link: null, assetId: null, durationMs: null, views: null, likes: null, comments: null, countedAt: null, error: null, settings: null, ...more,
});

/** @param {Partial<Video>} [more] @returns {Video} */
const video = (more = {}) => ({
  key: "history:7", channelId: "history", row: 2, number: "7", date: "", topic: "주제", facts: "", title: "기다리는 영상", fileId: "file-7-0000000", thumbId: null, kitId: null,
  posted: null, status: "영상 완성(올려 대기)", state: "waiting", sources: "", ...more,
});

/** @param {Partial<Parameters<typeof todoList>[0]>} state */
const todos = (state) => todoList({ channels: channels.filter((channel) => channel.id === "history"), posts: [post("가", 10), post("나", 34), post("다", 58), post("라", 82)], known: new Set(["history"]), videos: [], stuck: [], busy: [], tasks: [], limit: 10, zone: ZONE, now: NOW, ...state });
/** @param {Partial<Parameters<typeof todoList>[0]>} state */
const kinds = (state) => todos(state).map((todo) => todo.kind);

test("a full calendar asks for nothing", () => {
  assert.deepEqual(todos({}), []);
  assert.equal(moodOf([]), "calm");
});

test("what stops a video comes first, then what waits for a yes, then advice", () => {
  const list = todos({
    posts: [post("실패", -3, { status: "error", error: "거절됨" }), post("가", 10)],
    videos: [video()],
    stuck: [{ id: "job-1", channelId: "history", title: "멈춘 영상", text: "" }],
    tasks: [{ id: "t1", name: "만들기", on: false, result: "ok", channelId: "history" }, { id: "t2", name: "승인", on: true, result: "failed", channelId: "" }],
  });
  assert.deepEqual(list.map((todo) => todo.kind), ["failed", "job", "task", "approve", "task"]);
  assert.equal(moodOf(list), "alarm");
  assert.match(list[0]?.detail ?? "", /거절됨/);
});

test("an old failure is history, a lost connection is not", () => {
  assert.deepEqual(kinds({ posts: [post("오래된 실패", -8 * 24, { status: "error" }), post("가", 10), post("나", 34), post("다", 82)] }), []);
  const [channel] = channels;
  assert.deepEqual(kinds({ channels: [/** @type {Channel} */ ({ ...channel, problem: true })] }), ["lost"]);
});

test("the direct connection says itself what is wrong with it", () => {
  const direct = /** @type {Channel} */ ({ ...channels[0], route: "youtube", problem: true, trouble: "유튜브 연결이 풀렸습니다." });
  const [lost] = todos({ channels: [direct] });
  assert.deepEqual([lost?.kind, lost?.tone, lost?.detail], ["lost", "alarm", "유튜브 연결이 풀렸습니다."]);
  assert.match(todos({ channels: [{ ...direct, gone: true }] })[0]?.title ?? "", /유튜브 직접 연결이 빠졌습니다/);
  const [paused] = todos({ paused: true });
  assert.deepEqual([paused?.kind, paused?.tone], ["paused", "ask"]);
  const posts = [post("가", 10), post("나", 34), post("다", 82), post("비공개", 5, { via: "youtube", status: "draft" }), post("거절", -2, { via: "youtube", status: "error" })];
  assert.deepEqual(todos({ posts }).map((todo) => todo.title.split(":")[0]), ["올라가지 못했습니다", "비공개"]);
});

test("a shortage of requests says when it ends, and that the calendar goes on", () => {
  const until = NOW + 5 * 24 * HOUR;
  const [none] = todos({ shortage: { left: 0, until } });
  assert.deepEqual([none?.kind, none?.tone], ["requests", "ask"]);
  assert.match(none?.detail ?? "", /1월 1일\(금\) 오전 9:00에 다시 채워집니다\. 이미 예약한 영상은 그대로/);
  const [few] = todos({ shortage: { left: 120, until } });
  assert.deepEqual([few?.tone, few?.title], ["tip", "Buffer 요청이 120번 남았습니다"]);
  assert.equal(todayHeadline({ todos: [/** @type {any} */ (few)], upcoming: [post("가", 10)], now: NOW }).title, "급한 일은 없습니다");
});

test("nothing is called empty before its calendar has been read", () => {
  assert.deepEqual(kinds({ posts: [], known: new Set() }), []);
  assert.deepEqual(kinds({ posts: [] }), ["thin"]);
  assert.deepEqual(kinds({ posts: [post("가", 10)] }), ["thin"]);
});

test("a mark in the sheet is only left over when no job holds it", () => {
  const held = video({ state: "working", status: "작업 중(예약) job-5" });
  assert.deepEqual(kinds({ videos: [held], busy: ["job-5"] }), []);
  assert.deepEqual(kinds({ videos: [held], busy: ["job-6"] }), ["left"]);
});

test("two videos close together, words YouTube would refuse, and loose drafts are pointed out", () => {
  assert.ok(kinds({ posts: [post("가", 10), post("나", 12), post("다", 82)] }).includes("clash"));
  assert.ok(kinds({ posts: [post("가", 10, { title: "제목에 <태그>" }), post("다", 82)] }).includes("fix"));
  const draft = post("초안", 50, { status: "draft" });
  assert.ok(kinds({ posts: [post("가", 10), post("다", 82), draft] }).includes("draft"));
  assert.ok(!kinds({ posts: [post("가", 10), post("다", 82), draft], videos: [video({ posted: { kind: "buffer", id: "초안" } })] }).includes("draft"));
});

test("the headline names the most pressing thing", () => {
  const upcoming = [post("가", 10), post("나", 300)];
  assert.equal(todayHeadline({ todos: [], upcoming, now: NOW }).text, "앞으로 7일 동안 영상 1편이 저절로 올라갑니다.");
  assert.equal(todayHeadline({ todos: [], upcoming: [], now: NOW }).title, "예약된 영상이 없습니다");
  assert.equal(todayHeadline({ todos: todos({ videos: [video()] }), upcoming, now: NOW }).title, "승인할 영상이 1편 있습니다");
  assert.equal(todayHeadline({ todos: todos({ videos: [video()], posts: [post("실패", -1, { status: "error" })] }), upcoming, now: NOW }).title, "영상 1편이 올라가지 못했습니다");
});

test("times are said the way people say them", () => {
  assert.equal(sayAhead(NOW + 10 * HOUR, NOW), "10시간 뒤");
  assert.equal(sayAhead(NOW + 12 * 60_000, NOW), "12분 뒤");
  assert.equal(sayAhead(NOW + 26 * HOUR, NOW), "");
  assert.equal(sayAhead(NOW - 1, NOW), "곧 올라감");
  assert.deepEqual([10, 34, 58, 240].map((hours) => sayNearDay(NOW + hours * HOUR, ZONE, NOW)), ["오늘", "내일", "화요일", "1월 6일"]);
  assert.equal(sayAge(NOW - 30_000, ZONE, NOW), "방금 확인");
  assert.equal(sayAge(NOW - 8 * 60_000, ZONE, NOW), "8분 전 확인");
});

test("the week is only compared when there is something to compare", () => {
  assert.match(weekHeadline({ videos: 3, views: 900, before: 0, change: null }).text, /비교할 영상이 없습니다/);
  assert.match(weekHeadline({ videos: 3, views: 900, before: 600, change: 0.5 }).text, /600번보다 50% 늘었습니다/);
  assert.match(weekHeadline({ videos: 3, views: 900, before: 1200, change: -0.25 }).text, /25% 줄었습니다/);
  assert.match(weekHeadline({ videos: 3, views: 900, before: 890, change: 0.011 }).text, /비슷합니다/);
  assert.match(weekHeadline({ videos: 0, views: 0, before: 0, change: null }).title, /없습니다/);
});

test("tasks that are off or failing are counted in words", () => {
  const task = { id: "a", name: "만들기", on: true, schedule: "", next: NOW + HOUR, last: null, result: /** @type {const} */ ("ok") };
  assert.equal(tasksHeadline([task, { ...task, id: "b" }], ZONE, NOW).title, "자동 작업 2개가 돌고 있습니다");
  assert.equal(tasksHeadline([task, { ...task, id: "b", on: false }], ZONE, NOW).title, "자동 작업 2개 중 1개가 켜져 있습니다");
  assert.equal(tasksHeadline([task, { ...task, id: "b", result: "failed" }], ZONE, NOW).title, "자동 작업 1개가 실패했습니다");
  assert.match(tasksHeadline([task], ZONE, NOW).text, /만들기입니다/);
});
