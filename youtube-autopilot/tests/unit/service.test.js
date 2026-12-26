import assert from "node:assert/strict";
import test from "node:test";
import { DAY, HOUR } from "../../page/app/domain/time.js";
import { defaultSettings } from "../../page/app/state/publish.js";
import { createService } from "../../page/app/state/service.js";
import { createStore } from "../../page/app/state/store.js";
import { CHANNELS, createDocuments, createWorld, refusal } from "../fake/world.js";

/** @import { Post, Video } from "../../page/app/domain/types.js" */

const START = Date.parse("2026-12-27T01:05:00+09:00");
/** Lets everything that is already on its way arrive. */
const settle = async () => {
  for (let i = 0; i < 30; i += 1) await new Promise((done) => setImmediate(done));
};

/** @param {{ saved?: boolean, db?: boolean, mcp?: boolean, before?: (world: ReturnType<typeof createWorld>) => void }} [options] */
async function open({ saved = true, db = true, mcp = true, before = () => {} } = {}) {
  let clock = START;
  const now = () => clock;
  const world = createWorld({ now });
  before(world);
  const documents = createDocuments(now);
  if (saved) {
    for (const channel of CHANNELS) await documents.doc(`channels/${channel.id}`).set(channel);
    await documents.doc("settings/main").set({ watchTasks: ["trig_approve"] });
  }
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const visit = () => {
    const store = createStore({ now });
    const service = createService(store, { mcp: mcp ? world.mcp : null, db: db ? documents : null, sample: null, now: () => (clock += 1), sleep: async (ms) => void (clock += ms), random });
    return { store, service };
  };
  const { store, service } = visit();
  await service.start();
  await settle();
  return { world, documents, store, service, visit, wait: (/** @type {number} */ ms) => (store.clock.value = clock += ms) };
}

/** @param {{ store: ReturnType<typeof createStore> }} page @param {string} title @returns {Post} */
const postCalled = ({ store }, title) => /** @type {Post} */ (store.posts.value.find((post) => post.title?.startsWith(title)));

test("opening the page fills the calendar, the sheets, the tasks and the titles", async () => {
  const { store, world, documents } = await open();
  assert.deepEqual(store.channels.value.map((channel) => channel.id), ["history", "science", "machine", "bridge"]);
  assert.equal(store.posts.value.length, 18);
  assert.ok(store.posts.value.every((post) => post.title));
  assert.equal(store.waitingVideos.value.length, 3);
  assert.equal(store.shownTasks.value.length, 5);
  assert.equal(store.sources.buffer.value.phase, "ok");
  assert.equal(store.mood.value, "ask");
  assert.deepEqual(store.todos.value.filter((todo) => todo.kind === "approve").map((todo) => todo.videoKey).sort(), ["bridge:6", "history:13", "science:5"]);
  assert.equal(Object.keys(/** @type {any} */ (documents.store.get("memory/posts")).items).length, 17, "the one title that a sheet knows is not asked for");
  const seen = JSON.stringify([...documents.store.entries()]);
  assert.ok(!seen.includes("nobody@example.com"), "no account details are kept");
  assert.equal(world.count("create_post") + world.count("edit_post") + world.count("update_values"), 0, "opening writes nothing");
});

test("permission questions come one connector at a time", async () => {
  const order = /** @type {string[]} */ ([]);
  await open({
    before: (world) => {
      let asking = "";
      world.hooks.before = async (server) => {
        if (order.includes(server)) return;
        order.push(asking ? `${server} while ${asking} was asking` : server);
        asking = server;
        await settle();
        asking = "";
      };
    },
  });
  assert.deepEqual(order, ["Buffer", "Google Sheets", "Claude Code Remote"]);
});

test("without settings the channels of Buffer are used, and nothing is stored", async () => {
  const { store, documents, service } = await open({ saved: false });
  assert.deepEqual(store.channels.value.map((channel) => channel.name), ["골목 역사", "부엌 과학", "기계 해부"]);
  assert.equal([...documents.store.keys()].filter((path) => path.startsWith("channels/")).length, 0);
  const id = store.channels.value[1]?.id ?? "";
  await service.automation.setRule(id, { days: [2], time: "12:00", minGapHours: 24 });
  await settle();
  assert.equal([...documents.store.keys()].filter((path) => path.startsWith("channels/")).length, 3);
  assert.deepEqual(store.channelById.value.get(id)?.rule, { days: [2], time: "12:00", minGapHours: 24 });
});

test("a refused connector hides only its own part, and a press brings it back", async () => {
  const page = await open({ before: (world) => world.fail("Buffer", "list_posts", refusal("approval_required", "declined"), { times: 2 }) });
  const { store } = page;
  assert.equal(store.posts.value.length, 0);
  assert.equal(store.sources.buffer.value.error?.fix, "allow");
  assert.equal(store.waitingVideos.value.length, 3);
  store.sources.buffer.value.ask?.();
  await settle();
  store.sources.buffer.value.ask?.();
  await settle();
  assert.equal(store.sources.buffer.value.phase, "ok");
  assert.equal(store.posts.value.length, 18);
});

test("a short failure keeps what was shown", async () => {
  const { store, world } = await open();
  world.fail("Buffer", "list_posts", refusal("server_unavailable", "down"), { times: 2 });
  await world.mcp.invalidate("Buffer", "list_posts");
  await settle();
  assert.equal(store.sources.buffer.value.phase, "error");
  assert.equal(store.posts.value.length, 18);
});

test("moving a post shows at once, survives a cut answer, and can be taken back", async () => {
  const page = await open();
  const post = postCalled(page, "골목길이");
  const later = post.at + 5 * DAY;
  page.world.fail("Buffer", "edit_post", refusal("upstream_error", "cut"), { after: true });
  await page.service.posts.move(post, later);
  await settle();
  assert.equal(postCalled(page, "골목길이").at, later);
  await page.service.posts.move(postCalled(page, "골목길이"), post.at);
  await settle();
  assert.equal(page.world.posts.find((item) => item.id === post.id)?.at, post.at);
  assert.equal(page.store.changes.value.size, 0, "Buffer's own answer has taken over");
  assert.equal(page.store.log.value.length, 2);
  page.world.fail("Buffer", "edit_post", refusal("upstream_error", "cut"));
  await assert.rejects(page.service.posts.move(postCalled(page, "골목길이"), later), { code: "upstream_error" });
  assert.equal(postCalled(page, "골목길이").at, post.at);
});

test("words and drafts reach Buffer, and the sheet follows", async () => {
  const page = await open();
  const post = await page.service.posts.open(postCalled(page, "지붕 기와").id);
  await page.service.posts.rewrite(post, { title: "기와를 겹쳐 얹는 까닭 #Shorts", text: "새 설명 #기와", settings: /** @type {any} */ (post.settings) });
  await settle();
  assert.equal(page.world.posts.find((item) => item.id === post.id)?.title, "기와를 겹쳐 얹는 까닭 #Shorts");
  assert.equal(postCalled(page, "기와를").text, "새 설명 #기와");
  await page.service.posts.toDraft(postCalled(page, "기와를"));
  await settle();
  assert.equal(page.world.tabs["역사"]?.[1]?.[7], "초안(올려 대기)");
  await page.service.posts.move(postCalled(page, "기와를"), START + 3 * DAY);
  await settle();
  assert.equal(page.world.tabs["역사"]?.[1]?.[7], "공개 예약");
});

test("a waiting video is scheduled, stored and logged; another visit can go on after a cut", async () => {
  const page = await open();
  const video = /** @type {Video} */ (page.store.waitingVideos.value.find((item) => item.key === "science:5"));
  const channel = page.store.channelById.value.get("science");
  assert.ok(channel);
  const order = { channel, title: video.title, text: "글 #하나", at: page.world.evening(5), settings: defaultSettings(channel), video, file: null };
  page.world.fail("Buffer", "upload_asset", refusal("tool_error", "too busy"));
  const stopped = await page.service.jobs.run(page.service.jobs.prepare(order));
  assert.equal(stopped.state, "stopped");
  await settle();
  assert.equal(page.store.todos.value[0]?.kind, "job");
  assert.equal(page.store.mood.value, "alarm");

  page.service.stop();
  const next = page.visit();
  await next.service.start();
  await settle();
  const [stuck] = next.store.stuck.value;
  assert.equal(stuck?.id, stopped.id);
  const done = await next.service.jobs.run(/** @type {any} */ (stuck));
  await settle();
  assert.equal(done.state, "done", done.trouble?.text);
  assert.equal(next.store.stuck.value.length, 0);
  assert.equal(next.store.waitingVideos.value.length, 2);
  assert.match(next.store.log.value[0]?.text ?? "", /부엌 과학에 "주전자 김은/);
  assert.equal(next.store.posts.value.filter((post) => post.id === done.postId).length, 1);
});

test("two devices never work at the same time", async () => {
  const page = await open();
  await page.documents.doc("locks/jobs").acquire({ holder: "another device", ttlMs: HOUR });
  const video = /** @type {Video} */ (page.store.waitingVideos.value[0]);
  const channel = page.store.channelById.value.get(video.channelId);
  assert.ok(channel);
  const job = page.service.jobs.prepare({ channel, title: video.title, text: "글", at: page.world.evening(6), settings: defaultSettings(channel), video, file: null });
  await assert.rejects(page.service.jobs.run(job), { code: "busy" });
  assert.equal(page.world.count("upload_asset"), 0);
});

test("giving up puts the sheet back, and a mark left behind can be cleared", async () => {
  const page = await open();
  const video = /** @type {Video} */ (page.store.waitingVideos.value.find((item) => item.key === "history:13"));
  const channel = page.store.channelById.value.get("history");
  assert.ok(channel);
  page.world.fail("Google Drive", "share_file", refusal("server_unavailable", "down"));
  const stopped = await page.service.jobs.run(page.service.jobs.prepare({ channel, title: video.title, text: "글", at: page.world.evening(8), settings: defaultSettings(channel), video, file: null }));
  const row = () => page.world.tabs["역사"]?.[2]?.[7];
  assert.equal(row(), `앱에서 예약 중 ${stopped.id}`);
  await page.service.jobs.drop(stopped);
  assert.equal(row(), "영상 완성(올려 대기)");

  /** @type {string[]} */ (page.world.tabs["역사"]?.[2])[7] = "앱에서 예약 중 zzzzz";
  await page.service.refresh();
  await settle();
  const left = page.store.todos.value.find((todo) => todo.kind === "left");
  assert.equal(left?.videoKey, "history:13");
  await page.service.records.release(/** @type {Video} */ (page.store.videos.value.find((item) => item.key === "history:13")));
  assert.equal(row(), "영상 완성(올려 대기)");
});

test("a video put up by hand, a held one and a next topic are written into the sheet", async () => {
  const page = await open();
  const find = (/** @type {string} */ key) => /** @type {Video} */ (page.store.videos.value.find((item) => item.key === key));
  await page.service.records.byHand(find("bridge:6"), "a1B2c3D4e5F", false);
  assert.deepEqual(page.world.tabs["다리"]?.[2]?.slice(6, 8), ["youtube:a1B2c3D4e5F", "공개 예약"]);
  await page.service.records.hold(find("science:5"));
  assert.equal(page.world.tabs["과학"]?.[1]?.[7], "보류");
  await page.service.records.suggest(/** @type {any} */ (page.store.channelById.value.get("science")), { title: "=1+1 이상한 제목", why: "조회가 많음" });
  const note = page.world.tabs["과학"]?.at(-1);
  assert.deepEqual([note?.[0], note?.[2], note?.[7]], ["다음 편 메모", "앱에서 고름: =1+1 이상한 제목", "메모(영상 아님)"]);
});

test("tasks are found although each page of them is large, and can be switched", async () => {
  const page = await open();
  assert.equal(page.store.tasks.value.get("trig_machine")?.on, false);
  await page.service.automation.turn("trig_machine", true);
  await settle();
  assert.equal(page.world.tasks.find((task) => task.id === "trig_machine")?.enabled, true);
  assert.equal(page.store.tasks.value.get("trig_machine")?.on, true);
  assert.equal(page.store.tasks.value.get("trig_bridge")?.schedule, "월·수·금 07:23");
});

test("a view without connectors or memory says so and stays calm", async () => {
  const bare = await open({ mcp: false, db: false });
  assert.equal(bare.store.sources.buffer.value.error?.code, "none");
  assert.deepEqual(bare.store.channels.value, []);
  const noMemory = await open({ db: false });
  assert.equal(noMemory.store.channels.value.length, 3);
  assert.equal(noMemory.store.posts.value.length, 18);
});
