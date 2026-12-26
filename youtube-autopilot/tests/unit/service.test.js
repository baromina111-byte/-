import assert from "node:assert/strict";
import test from "node:test";
import { DAY, HOUR } from "../../page/app/domain/time.js";
import { defaultSettings } from "../../page/app/state/publish.js";
import { createService } from "../../page/app/state/service.js";
import { createStore, matchChannels } from "../../page/app/state/store.js";
import { CHANNELS, createDocuments, createWorld, refusal } from "../fake/world.js";

/** @import { Channel, Post, Video } from "../../page/app/domain/types.js" */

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

/** @param {ReturnType<typeof createWorld>} world */
const askedStudio = (world) => world.calls.filter((call) => call.server === "DAYMOV Studio").map((call) => call.tool);

test("nobody is asked about a direct connection that is not there", async () => {
  for (const studio of /** @type {const} */ (["absent", "unknown"])) {
    const { store, world, documents } = await open({ before: (it) => (it.settings.studio = studio) });
    assert.deepEqual([askedStudio(world), store.sources.youtube.value.phase, store.directChannels.value.length], [[], "waiting", 0], studio);
    assert.equal(/** @type {any} */ (documents.store.get("channels/bridge")).route, "studio");
  }
  // Pressing for it asks. Without the connection, the answer is no.
  const none = await open();
  assert.equal(await none.service.automation.findDirect(), false);
  const added = await open({ before: (it) => (it.settings.studio = "unknown") });
  assert.equal(await added.service.automation.findDirect(), true);
  await settle();
  assert.equal(added.store.channelById.value.get("bridge")?.route, "youtube");
  assert.equal(added.store.posts.value.filter((post) => post.channelId === "bridge").length, 4);
  added.world.fail("DAYMOV Studio", "list_channels", refusal("server_unavailable", "down"), { times: 9 });
  await assert.rejects(added.service.automation.findDirect(), /응답하지 않습니다/);
});

test("a directly connected channel has its videos in the calendar and its place in the memory", async () => {
  const order = /** @type {string[]} */ ([]);
  const { store, world, documents } = await open({
    before: (it) => {
      it.settings.studio = "connected";
      it.hooks.before = async (server) => void (order.includes(server) || order.push(server));
    },
  });
  assert.deepEqual(order, ["Buffer", "DAYMOV Studio", "Google Sheets", "Claude Code Remote"]);
  const mine = store.posts.value.filter((post) => post.channelId === "bridge");
  assert.deepEqual(mine.map((post) => [post.status, post.views]), [["sent", 640], ["sent", 1180], ["sent", 905], ["scheduled", null]], "old private and unlisted videos stay out");
  assert.ok(mine.every((post) => post.via === "youtube"));
  assert.deepEqual([store.boardChannels.value.length, store.calendars.value.has("bridge"), store.hasNumbers.value], [4, true, true]);
  assert.deepEqual([/** @type {any} */ (documents.store.get("channels/bridge")).route, /** @type {any} */ (documents.store.get("channels/history")).route], ["youtube", "buffer"]);
  assert.equal(store.normals.value.get("bridge")?.views, 905);
  assert.equal(store.sources.youtube.value.phase, "ok");
  assert.deepEqual([...new Set(askedStudio(world))], ["list_channels", "list_videos"], "opening writes nothing");
  assert.ok(!Object.keys(/** @type {any} */ (documents.store.get("memory/posts")).items).some((id) => id.startsWith("tube-")), "only Buffer's titles need remembering");
});

test("videos on the direct connection are moved, rewritten, taken back and translated there", async () => {
  const page = await open({ before: (world) => (world.settings.studio = "connected") });
  const { store, service, world } = page;
  const post = () => postCalled(page, "물에 뜬 다리의 비밀");
  const film = world.tube.videos.find((video) => video.id === post().id);
  const later = post().at + DAY;
  await service.posts.move(post(), later);
  assert.deepEqual([film.publishAt, post().at], [later, later]);
  await service.posts.rewrite(post(), { title: "물에 뜬 다리는 왜 안 가라앉을까 #Shorts", text: "새 글 #다리", settings: /** @type {any} */ (post().settings) });
  assert.deepEqual([film.title, film.text], ["물에 뜬 다리는 왜 안 가라앉을까 #Shorts", "새 글 #다리"]);
  const again = () => postCalled(page, "물에 뜬 다리는");
  await service.posts.toDraft(again());
  await settle();
  assert.deepEqual([film.publishAt, film.privacy, again().status], [null, "private", "draft"]);
  assert.match(store.log.value[0]?.text ?? "", /비공개로 내렸습니다/);
  assert.ok(store.todos.value.some((todo) => todo.kind === "draft" && todo.postId === film.id));
  await service.posts.move(again(), later);
  assert.equal(again().status, "scheduled");
  // Nothing of this has gone through Buffer.
  assert.equal(world.count("edit_post"), 0);

  // A write whose answer is lost counts when the video shows it.
  world.fail("DAYMOV Studio", "update_video", refusal("server_unavailable", "cut"), { after: true });
  await service.posts.move(again(), later + DAY);
  assert.equal(film.publishAt, later + DAY);
  world.fail("DAYMOV Studio", "update_video", refusal("tool_error", JSON.stringify({ error: "x", message: "안 됩니다" })));
  await assert.rejects(service.posts.move(again(), later), /안 됩니다/);
  assert.equal(again().at, later + DAY);

  const full = await service.posts.open(film.id);
  assert.deepEqual(full.translations, []);
  await assert.rejects(service.posts.translate(full, ["en"], new AbortController().signal), "Claude is not there");
});

test("a change on one channel is settled by that channel's own list", async () => {
  const page = await open({ before: (world) => (world.settings.studio = "connected") });
  const { store, service, world } = page;
  world.settings.stale = 3;
  const buffer = postCalled(page, "골목길이 구불구불한");
  await service.posts.move(buffer, buffer.at + HOUR);
  const film = postCalled(page, "물에 뜬 다리의 비밀");
  await service.posts.move(film, film.at + HOUR);
  await settle();
  assert.equal(postCalled(page, "물에 뜬 다리의 비밀").at, film.at + HOUR);
  assert.equal(postCalled(page, "골목길이 구불구불한").at, buffer.at + HOUR, "a list that lags behind takes nothing back");
  assert.equal(store.changes.value.has(film.id), false);
});

test("a direct connection that breaks or goes away is noticed", async () => {
  const page = await open({ before: (world) => (world.settings.studio = "connected") });
  const { store, service, world, visit } = page;
  const kinds = (/** @type {typeof store} */ from) => from.todos.value.filter((todo) => todo.channelId === "bridge" && todo.kind !== "approve").map((todo) => todo.kind);
  world.tube.settings.trouble = "유튜브 연결이 풀렸습니다. 설정 페이지에서 채널을 다시 연결해 주세요.";
  await service.refresh();
  assert.deepEqual(kinds(store), ["lost"]);
  assert.equal(store.sources.youtube.value.phase, "error");
  assert.equal(store.posts.value.filter((post) => post.channelId === "bridge").length, 4, "what was read stays");
  world.tube.settings.trouble = null;
  await service.refresh();
  assert.deepEqual([kinds(store), store.sources.youtube.value.phase], [[], "ok"]);

  // Taken off on the settings page, seen at the next visit.
  world.tube.settings.gone = true;
  const next = visit();
  await next.service.start();
  await settle();
  assert.deepEqual(kinds(next.store), ["gone"]);
  await next.service.automation.hide("bridge", true);
  assert.ok(!next.store.channels.value.some((channel) => channel.id === "bridge"));

  // Taken out of Claude: the page says so, because it knows that there was one.
  world.settings.studio = "absent";
  world.tube.settings.gone = false;
  const last = visit();
  await last.service.start();
  await settle();
  assert.equal(last.store.sources.youtube.value.error?.code, "server_not_connected");
});

test("a second direct channel joins without another visit", async () => {
  const { store, service, world } = await open({ before: (it) => (it.settings.studio = "connected") });
  world.tube.settings.others.push("새로 연 채널");
  await service.refresh();
  await settle();
  const joined = store.channels.value.find((channel) => channel.name === "새로 연 채널");
  assert.deepEqual([joined?.route, store.calendars.value.has(joined?.id ?? "")], ["youtube", true]);
  await service.audiences();
  const seen = /** @type {any} */ (store.audiences.value.get("bridge"));
  assert.deepEqual([seen.views, seen.countries.length, seen.countries[0]], [2725, 9, { code: "KR", views: 1190, share: 43.7 }]);
  assert.match(String(store.audiences.value.get(joined?.id ?? "")), /연결된 채널이 아닙니다/);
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

test("a page that stays open for a day asks little of Buffer, and stops when little is left", async () => {
  const page = await open();
  const asked = () => page.world.calls.filter((call) => call.server === "Buffer").length;
  const stay = async (/** @type {number} */ hours) => {
    const before = asked();
    for (let i = 0; i < hours * 120; i += 1) {
      page.wait(30_000);
      page.service.look();
      await settle();
    }
    return asked() - before;
  };
  assert.equal(page.store.requests.value?.left, page.world.requests[2]?.left);
  const day = await stay(24);
  assert.ok(day >= 20 && day <= 32, `${day} requests in a day`);
  assert.equal(page.store.sources.buffer.value.phase, "ok");
  Object.assign(/** @type {object} */ (page.world.requests[2]), { left: 60 });
  await page.service.refresh();
  assert.equal(page.store.pace.value, null);
  assert.equal(await stay(24), 0);
  assert.deepEqual(page.store.todos.value.filter((todo) => todo.kind === "requests").map((todo) => todo.tone), ["tip"]);
});

test("someone who comes back finds the page current, and a second press costs less", async () => {
  const page = await open();
  const during = async (/** @type {() => unknown} */ act) => {
    const before = page.world.calls.length;
    await act();
    await settle();
    return page.world.calls.slice(before).filter((call) => call.server === "Buffer").map((call) => `${call.tool}${call.input.includeMetrics ? " sent" : ""}`).sort();
  };
  page.wait(5 * 60_000);
  assert.deepEqual(await during(() => page.service.look({ back: true })), []);
  page.wait(6 * 60_000);
  assert.deepEqual(await during(() => page.service.look()), []);
  assert.deepEqual(await during(() => page.service.look({ back: true })), ["list_posts"]);
  assert.deepEqual(await during(() => page.service.refresh()), ["list_channels", "list_posts"]);
  page.wait(2 * HOUR);
  assert.deepEqual(await during(() => page.service.refresh()), ["get_account", "list_channels", "list_posts", "list_posts sent"]);
});

test("after a refusal only a press asks again", async () => {
  const { store, service, world, wait } = await open({ before: (it) => it.fail("Buffer", "list_posts", refusal("approval_required", "declined"), { times: 2 }) });
  const before = world.count("list_posts");
  wait(9 * HOUR);
  service.look({ back: true });
  await settle();
  assert.equal(world.count("list_posts"), before);
  assert.equal(store.sources.buffer.value.error?.fix, "allow");
});

test("an answer that is too large is asked for again in a smaller part", async () => {
  const { store, world } = await open({ before: (it) => (it.settings.largest = 50) });
  assert.equal(store.sources.buffer.value.phase, "ok");
  assert.deepEqual(world.calls.filter((call) => call.input.includeMetrics).map((call) => call.input.first), [80, 40]);
  assert.ok(store.posts.value.some((post) => post.views !== null));
});

test("a list that lags behind a change does not undo it", async () => {
  const page = await open();
  const post = postCalled(page, "골목길이");
  const later = post.at + 5 * DAY;
  page.world.settings.stale = 1;
  const before = page.world.count("list_posts");
  await page.service.posts.move(post, later);
  assert.equal(postCalled(page, "골목길이").at, later);
  await settle();
  assert.equal(page.world.count("list_posts") - before, 2, "looked once more");
  assert.equal(postCalled(page, "골목길이").at, later);
  assert.equal(page.store.changes.value.size, 0);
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

test("channels are followed when they come and go in Buffer", () => {
  const saved = /** @type {Channel[]} */ (CHANNELS);
  const listed = saved.flatMap(({ bufferId, name }) => (bufferId ? [{ bufferId, name, problem: false }] : []));
  const [history, science, machine] = /** @type {[any, any, any]} */ (/** @type {unknown} */ (listed));
  const read = (/** @type {typeof listed | null} */ found, from = saved) => matchChannels(from, found).map((channel) => [channel.id, channel.route, channel.bufferId, channel.problem, channel.gone]);

  assert.deepEqual(read(null).map(([, , , problem]) => problem), [false, false, false, false], "nothing is lost before Buffer has answered");
  // One is taken out, one that was put up by hand is connected, a new one joins.
  const next = read([history, { ...science, problem: true }, { bufferId: "b4", name: "다리 이야기", problem: false }, { bufferId: "00000000newone", name: "새 채널", problem: false }]);
  assert.deepEqual(next, [
    ["history", "buffer", history.bufferId, false, false],
    ["science", "buffer", science.bufferId, true, false],
    ["machine", "buffer", machine.bufferId, true, true],
    ["bridge", "buffer", "b4", false, false],
    ["b00newone", "buffer", "00000000newone", false, false],
  ]);
  // Connected again under a new id, it is the same channel.
  assert.deepEqual(read([history, science, { ...machine, bufferId: "again" }])[2], ["machine", "buffer", "again", false, false]);
  const hidden = saved.map((channel) => (channel.id === "machine" ? { ...channel, hidden: true } : channel));
  assert.deepEqual(read([history, science], hidden).map(([id]) => id), ["history", "science", "bridge"]);
  assert.ok(read([history, science, machine], hidden).some(([id]) => id === "machine"), "back in Buffer, back on the page");
});

test("a direct connection takes over the channel it belongs to, and only that one", () => {
  const [history, science, machine, bridge] = /** @type {Channel[]} */ (CHANNELS);
  assert.ok(history && science && machine && bridge);
  const buffer = [history, science, machine].map(({ bufferId, name }) => ({ bufferId: bufferId ?? "", name, problem: false }));
  const line = { youtubeId: bridge.youtubeId ?? "", name: "다리 이야기", trouble: null };
  /** @param {any} lines @param {Partial<Channel>} [change] What is saved about the bridge channel. @param {typeof buffer | null} [found] */
  const read = (lines, change = {}, found = buffer) => matchChannels([history, science, machine, { ...bridge, ...change }], found, lines).map((channel) => [channel.id, channel.route, channel.problem, channel.gone]);

  assert.deepEqual(read(null)[3], ["bridge", "studio", false, false]);
  assert.deepEqual(read([line])[3], ["bridge", "youtube", false, false]);
  assert.deepEqual(read([{ ...line, trouble: "풀렸습니다" }])[3], ["bridge", "youtube", true, false]);
  // By name only where no id is known: two channels may share a name.
  assert.deepEqual(read([line], { youtubeId: null })[3], ["bridge", "youtube", false, false]);
  assert.deepEqual(read([{ ...line, youtubeId: "UCanother" }]).slice(3).map(([id, route]) => [id, route]), [["bridge", "studio"], ["yCanother", "youtube"]]);

  // Once it was direct, its absence is noticed. While nobody has answered, nothing is said.
  assert.deepEqual(read([], { route: "youtube" })[3], ["bridge", "youtube", true, true]);
  assert.deepEqual(read(null, { route: "youtube" })[3], ["bridge", "youtube", false, false]);

  // A channel that Buffer has as well stays where it was.
  const also = [...buffer, { bufferId: "b4", name: "다리 이야기", problem: false }];
  assert.deepEqual(read([line], { route: "youtube" }, also)[3]?.slice(0, 2), ["bridge", "youtube"]);
  assert.deepEqual(read([line], { route: "buffer", bufferId: "b4" }, also)[3]?.slice(0, 2), ["bridge", "buffer"]);
  assert.deepEqual(read([line], { route: "buffer", bufferId: "b4" }, null)[3]?.slice(0, 2), ["bridge", "buffer"], "Buffer has not answered yet");
  assert.deepEqual(read([line], { route: "buffer", bufferId: "b4" })[3]?.slice(0, 2), ["bridge", "youtube"], "Buffer has lost it");
  assert.equal(read([line], { route: "youtube" }, also).length, 4, "and is listed once");
});

test("a channel that Buffer no longer has can be taken out of the page and brought back", async () => {
  const page = await open({ before: (world) => world.channels.splice(2, 1) });
  const gone = () => page.store.todos.value.filter((todo) => todo.kind === "gone").map((todo) => todo.channelId);
  assert.deepEqual(gone(), ["machine"]);
  await page.service.automation.hide("machine", true);
  await settle();
  assert.deepEqual([gone(), page.store.channelById.value.has("machine")], [[], false]);
  assert.equal(/** @type {any} */ (page.documents.store.get("channels/machine")).hidden, true);
  await page.service.automation.hide("machine", false);
  await settle();
  assert.deepEqual(gone(), ["machine"]);
});

test("a rule for a channel that Buffer has just learned is kept", async () => {
  const page = await open({ before: (world) => world.channels.push({ .../** @type {any} */ (world.channels[0]), id: "f".repeat(24), displayName: "새 채널" }) });
  const fresh = page.store.channels.value.at(-1);
  assert.equal(fresh?.name, "새 채널");
  await page.service.automation.setRule(fresh?.id ?? "", { days: [6], time: "20:00", minGapHours: 24 });
  await settle();
  assert.deepEqual(/** @type {any} */ (page.documents.store.get(`channels/${fresh?.id}`)).rule, { days: [6], time: "20:00", minGapHours: 24 });
  assert.equal(page.store.channels.value.length, 5);
  assert.equal("problem" in /** @type {any} */ (page.documents.store.get(`channels/${fresh?.id}`)), false);
});

test("a view without connectors or memory says so and stays calm", async () => {
  const bare = await open({ mcp: false, db: false });
  assert.equal(bare.store.sources.buffer.value.error?.code, "none");
  assert.deepEqual(bare.store.channels.value, []);
  const noMemory = await open({ db: false });
  assert.equal(noMemory.store.channels.value.length, 3);
  assert.equal(noMemory.store.posts.value.length, 18);
});
