import assert from "node:assert/strict";
import test from "node:test";
import { createBuffer } from "../../page/app/connectors/buffer.js";
import { createCaller } from "../../page/app/connectors/call.js";
import { createDrive } from "../../page/app/connectors/drive.js";
import { createSheets } from "../../page/app/connectors/sheets.js";
import { createYouTube } from "../../page/app/connectors/youtube.js";
import { HOUR, isoWithOffset, MINUTE } from "../../page/app/domain/time.js";
import { cancelJob, defaultSettings, needsHelp, newJob, NO_PLACE, runJob, SILENT, stepsOf } from "../../page/app/state/publish.js";
import { CHANNELS, createWorld, ORGANIZATION, refusal } from "../fake/world.js";

/** @import { Channel, Video } from "../../page/app/domain/types.js" */
/** @import { Job } from "../../page/app/state/publish.js" */

const START = Date.parse("2026-12-27T01:05:00+09:00");
const science = /** @type {Channel} */ (CHANNELS[1]);

/** @param {Partial<Channel>} [change] */
async function setUp(change = {}) {
  let clock = START;
  const world = createWorld({ now: () => clock });
  const call = createCaller(world.mcp, { sleep: async () => {}, random: () => 0 });
  const channel = { ...science, ...change };
  /** @type {Job[]} */
  const saved = [];
  const sheets = createSheets(call);
  const tools = {
    buffer: createBuffer(call),
    youtube: createYouTube(call),
    ask: { translate: async () => [] },
    sheets,
    drive: createDrive(call),
    account: { organizationId: ORGANIZATION, zone: "Asia/Seoul", limit: 10 },
    channel,
    channelIds: new Map(CHANNELS.map((item) => [item.bufferId ?? "", item.id])),
    save: async (/** @type {Job} */ job) => void saved.push(structuredClone(job)),
    now: () => (clock += 10),
    sleep: async (/** @type {number} */ ms) => void (clock += ms),
  };
  const video = /** @type {Video} */ ((await sheets.videos(/** @type {any} */ (channel.record), channel.id)).find((item) => item.state === "waiting"));
  const at = world.evening(4);
  const job = newJob({ id: "j1", channel, title: video.title, text: "김이 왜 안 보이는지 봅니다.\n\n#김", at, settings: defaultSettings(channel), video, file: null, now: START });
  const row = () => /** @type {string[]} */ (world.tabs["과학"]?.[1]);
  const mine = () => world.posts.filter((post) => post.title === video.title);
  return { world, tools, saved, job, at, row, mine, video, wait: (/** @type {number} */ ms) => (clock += ms) };
}

test("a waiting video goes all the way into the calendar and the sheet", async () => {
  const { world, tools, saved, job, at, row, mine } = await setUp();
  const done = await runJob(job, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.equal(mine().length, 1);
  assert.equal(mine()[0].at, at);
  assert.equal(mine()[0].status, "scheduled");
  assert.deepEqual(row().slice(6, 8), [`buffer:${done.postId}`, "공개 예약"]);
  assert.equal(world.files.get("video-steam-000001")?.shared, true);
  assert.deepEqual([...new Set(saved.map((item) => item.step))], stepsOf(job));
  const sent = world.calls.find((call) => call.tool === "create_post")?.input;
  assert.equal(sent.dueAt, isoWithOffset(at, "Asia/Seoul"));
  assert.deepEqual(sent.metadata.youtube, { title: job.title, type: "short", categoryId: "27", privacy: "public", license: "youtube", notifySubscribers: true, madeForKids: false, embeddable: true, isAiGenerated: false });
});

test("a lost answer never makes a second post", async () => {
  for (const code of ["upstream_error", "server_unavailable", "cancelled", "response_too_large"]) {
    const { world, tools, job, mine } = await setUp();
    world.fail("Buffer", "create_post", refusal(code, "cut off"), { after: true });
    const done = await runJob(job, tools);
    assert.equal(done.state, "done", code);
    assert.equal(mine().length, 1, code);
    assert.equal(world.count("create_post"), 1, code);
  }
});

test("an answer that was lost before the work stops, and going on makes exactly one post", async () => {
  const { world, tools, job, mine } = await setUp();
  world.fail("Buffer", "create_post", refusal("upstream_error", "cut off"));
  const stopped = await runJob(job, tools);
  assert.deepEqual([stopped.state, stopped.step, stopped.trouble?.code], ["stopped", "create", "unsure"]);
  assert.equal(mine().length, 0);
  const done = await runJob(stopped, tools);
  assert.equal(done.state, "done");
  assert.equal(mine().length, 1);
  assert.equal(world.count("upload_asset"), 1);
});

test("whichever call fails, going on ends with one post and one finished row", async () => {
  const tried = [
    ["Buffer", "list_posts"], ["Google Sheets", "get_values"], ["Google Sheets", "update_values"], ["Google Drive", "share_file"],
    ["Buffer", "upload_asset"], ["Buffer", "list_assets"], ["Buffer", "create_post"], ["Buffer", "get_post"],
  ];
  for (const [server = "", tool = ""] of tried) {
    for (const after of [false, true]) {
      const { world, tools, job, row, mine } = await setUp();
      world.fail(server, tool, refusal("server_unavailable", "down"), { after });
      let current = await runJob(job, tools);
      for (let i = 0; i < 3 && current.state !== "done"; i += 1) current = await runJob(current, tools);
      assert.equal(current.state, "done", `${tool} ${after}: ${current.trouble?.text}`);
      assert.equal(mine().length, 1, `${tool} ${after}`);
      assert.equal(row()[7], "공개 예약", `${tool} ${after}`);
    }
  }
});

test("closing the page at any moment loses nothing", async () => {
  const whole = await setUp();
  await runJob(whole.job, whole.tools);
  for (let i = 0; i < whole.saved.length; i += 1) {
    // Everything up to save i happened, then the page was gone. The world is replayed up to there.
    const { tools, job, mine, row, saved } = await setUp();
    class Gone extends Error {}
    let left = i;
    const save = tools.save;
    tools.save = async (state) => {
      await save(state);
      if (left === 0) throw new Gone();
      left -= 1;
    };
    await assert.rejects(runJob(job, tools), Gone);
    tools.save = save;
    const last = /** @type {Job} */ (saved.at(-1));
    const done = last.state === "done" ? last : await runJob(last, tools);
    assert.equal(done.state, "done", `cut at ${i}: ${done.trouble?.text}`);
    assert.equal(mine().length, 1, `cut at ${i}`);
    assert.equal(row()[7], "공개 예약", `cut at ${i}`);
  }
});

test("a refusal is final until the person tries again", async () => {
  const { world, tools, job, row } = await setUp();
  world.fail("Buffer", "create_post", refusal("approval_required", "declined"));
  const stopped = await runJob(job, tools);
  assert.deepEqual([stopped.state, stopped.trouble?.code], ["stopped", "approval_required"]);
  assert.equal(world.count("create_post"), 1);
  assert.equal(row()[7], "앱에서 예약 중 j1");
  const cancelled = await cancelJob(stopped, tools);
  assert.equal(cancelled.state, "cancelled");
  assert.equal(row()[7], "영상 완성(올려 대기)");
});

test("a video that another task took is left alone", async () => {
  const { world, tools, job, row, mine } = await setUp();
  row()[7] = "공개 예약";
  const stopped = await runJob(job, tools);
  assert.equal(stopped.trouble?.code, "already");
  assert.equal(mine().length, 0);
  assert.equal(world.count("upload_asset"), 0);
  row()[7] = "앱에서 예약 중 other";
  assert.equal((await runJob(job, tools)).trouble?.code, "already");
});

test("a full channel, a taken hour and a time gone by stop before anything is sent", async () => {
  const full = await setUp();
  for (let i = 0; i < 8; i += 1) full.world.addPost(0xa2, full.world.evening(10 + i), `가득 ${i}`);
  assert.equal((await runJob(full.job, full.tools)).trouble?.code, "full");
  const taken = await setUp();
  taken.world.addPost(0xa2, taken.at + 10 * MINUTE, "먼저 온 영상");
  assert.equal((await runJob(taken.job, taken.tools)).trouble?.code, "taken");
  const late = await setUp();
  late.wait(5 * 24 * HOUR);
  assert.equal((await runJob(late.job, late.tools)).trouble?.code, "late");
  for (const { world } of [full, taken, late]) assert.equal(world.count("upload_asset") + world.count("update_values"), 0);
});

test("a video that Buffer could not fetch is sent again from the start", async () => {
  const { world, tools, job, mine } = await setUp();
  world.fail("Google Drive", "share_file", refusal("tool_error", "no"), { times: 1 });
  const stopped = await runJob(job, tools);
  assert.equal(stopped.step, "share");
  world.settings.receiveChecks = 1;
  const upload = tools.buffer.assetState;
  let first = true;
  tools.buffer.assetState = async (...input) => (first ? ((first = false), "failed") : upload(...input));
  const failed = await runJob(stopped, tools);
  assert.equal(failed.trouble?.code, "not-received");
  const done = await runJob(failed, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.equal(world.count("upload_asset"), 2);
  assert.equal(mine().length, 1);
});

test("a draft that already waits in Buffer is only given its time", async () => {
  const { world, tools, at, row, video } = await setUp();
  const draft = world.addPost(0xa2, world.evening(9), video.title, { status: "draft" });
  row()[6] = `buffer:${draft}`;
  row()[7] = "초안(올려 대기)";
  const [waiting] = (await tools.sheets.videos(/** @type {any} */ (science.record), "science")).filter((item) => item.state === "waiting");
  const job = newJob({ id: "j2", channel: science, title: video.title, text: "글", at, settings: defaultSettings(science), video: waiting ?? null, file: null, now: START });
  assert.equal(job.draft, true);
  const done = await runJob(job, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.equal(world.count("upload_asset") + world.count("create_post"), 0);
  const post = world.posts.find((item) => item.id === draft);
  assert.deepEqual([post?.at, post?.status, post?.text], [at, "scheduled", "글"]);
  assert.equal(row()[7], "공개 예약");
});

test("a file that Drive will not share is accepted once the person has opened it", async () => {
  const { world, tools, job, mine } = await setUp();
  world.fail("Google Drive", "share_file", refusal("tool_error", "The user does not have sufficient permissions"), { times: 9 });
  const stopped = await runJob(job, tools);
  assert.deepEqual([stopped.step, stopped.trouble?.code], ["share", "not-shared"]);
  const file = world.files.get("video-steam-000001");
  if (file) file.shared = true;
  const done = await runJob(stopped, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.equal(mine().length, 1);
});

test("a new title reaches YouTube and the sheet, even after a cut", async () => {
  const { world, tools, job, row } = await setUp();
  const title = "김은 왜 주전자 입구에서 안 보일까 #Shorts";
  world.fail("Google Sheets", "update_values", refusal("upstream_error", "cut"), { after: true, times: 3 });
  let current = await runJob({ ...job, title }, tools);
  for (let i = 0; i < 4 && current.state !== "done"; i += 1) current = await runJob(current, tools);
  assert.equal(current.state, "done", current.trouble?.text);
  assert.deepEqual([row()[4], row()[7]], [title, "공개 예약"]);
  assert.equal(world.posts.filter((post) => post.title === title).length, 1);
});

/** Fills other channels until the account holds as many videos as one channel may. @param {any} world */
function fillElsewhere(world) {
  world.settings.perAccount = true;
  const scheduled = () => world.posts.filter((/** @type {any} */ post) => post.status === "scheduled").length;
  for (let i = 0; scheduled() < world.settings.limit; i += 1) world.addPost(0xa1, world.evening(20 + i), `다른 채널 ${i}`);
}

test("a refusal with the account's places taken names the reason and goes on later from there", async () => {
  const { world, tools, job, mine, row } = await setUp();
  fillElsewhere(world);
  const stopped = await runJob(job, tools);
  assert.deepEqual([stopped.state, stopped.step, stopped.trouble?.code], ["stopped", "create", NO_PLACE]);
  assert.match(stopped.trouble?.text ?? "", /모든 채널을 합쳐 10편이 예약돼 있어 .*scheduled post limit/);
  const other = world.posts.find((post) => post.title === "다른 채널 0");
  if (other) other.status = "sent";
  const done = await runJob(stopped, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.deepEqual([mine().length, world.count("upload_asset"), row()[7]], [1, 1, "공개 예약"]);
});

test("a refusal for another reason keeps Buffer's own words", async () => {
  const { world, tools, job } = await setUp();
  world.fail("Buffer", "create_post", refusal("tool_error", "The title is not allowed"));
  const stopped = await runJob(job, tools);
  assert.deepEqual([stopped.trouble?.code, stopped.trouble?.text], ["tool_error", "Buffer의 답: The title is not allowed"]);
});

test("a job that went silent asks for help", async () => {
  const { job } = await setUp();
  assert.equal(needsHelp(job, START + MINUTE), false);
  assert.equal(needsHelp(job, START + SILENT + 1), true);
  assert.equal(needsHelp({ ...job, state: "done" }, START + SILENT + 1), false);
});
