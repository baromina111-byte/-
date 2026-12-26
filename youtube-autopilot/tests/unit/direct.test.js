/**
 * Channels that are connected straight to YouTube. What the page does is tried twice: with the
 * invented connection that the browser tests use, and with the real server in ../../server, which
 * talks to an invented Google. So the page, the invention and the server cannot drift apart.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createBuffer } from "../../page/app/connectors/buffer.js";
import { createCaller } from "../../page/app/connectors/call.js";
import { createDrive } from "../../page/app/connectors/drive.js";
import { createSheets } from "../../page/app/connectors/sheets.js";
import { createYouTube, readDirect } from "../../page/app/connectors/youtube.js";
import { HOUR, MINUTE } from "../../page/app/domain/time.js";
import { cancelJob, defaultSettings, newJob, runJob, stepsOf } from "../../page/app/state/publish.js";
import { readyStudio } from "../../server/tests/world.js";
import { TUBE_CHANNEL } from "../fake/tube.js";
import { CHANNELS, createWorld, refusal } from "../fake/world.js";

/** @import { Channel, Video } from "../../page/app/domain/types.js" */
/** @import { Job } from "../../page/app/state/publish.js" */

const REAL_CHANNEL = "UCdaymov0000000000000001";
const FILE = "video-arch-0000001";
const TITLE = "못 하나 없이 버티는 돌다리의 비밀 #Shorts";
const WORDS = [{ code: "en", title: "A bridge without a single nail #Shorts", description: "Stones that push each other." }, { code: "ja", title: "釘のない石橋 #Shorts", description: "石が押し合います。" }];

/**
 * One connection behind the page's adapter, and what can be seen on the channel afterwards.
 * @param {"invented" | "real"} kind
 */
async function connect(kind) {
  if (kind === "invented") {
    let clock = Date.parse("2027-01-04T10:00:00+09:00");
    const world = createWorld({ now: () => clock });
    world.settings.studio = "connected";
    return {
      world,
      channelId: TUBE_CHANNEL,
      now: () => clock,
      pass: (/** @type {number} */ ms) => void (clock += ms),
      mcp: world.mcp,
      pause: async (/** @type {boolean} */ on) => void (world.tube.settings.paused = on),
      films: () => world.tube.videos.filter((video) => video.order).map((video) => ({ id: video.id, title: video.title, text: video.text, at: video.publishAt, language: video.language, codes: Object.keys(video.translations), kids: video.kids })),
    };
  }
  const studio = await readyStudio();
  studio.google.channels.get(REAL_CHANNEL)?.videos.clear();
  const world = createWorld({ now: studio.now });
  studio.google.addFile(FILE, 700_000, { closed: true });
  return {
    world,
    studio,
    channelId: REAL_CHANNEL,
    now: studio.now,
    pass: (/** @type {number} */ ms) => void studio.pass(ms),
    mcp: {
      ...world.mcp,
      /** @param {string} server @param {string} tool @param {any} input */
      async callTool(server, tool, input) {
        if (server === "Google Drive" && tool === "share_file") Object.assign(studio.google.files.get(input.fileId) ?? {}, { closed: false });
        if (server !== "DAYMOV Studio") return world.mcp.callTool(server, tool, input);
        const { failed, ...value } = await studio.tool(tool, input);
        if (failed) throw refusal("tool_error", JSON.stringify(value));
        return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
      },
    },
    pause: async (/** @type {boolean} */ on) => void (await studio.page("pause", { paused: on })),
    films: () =>
      [...(studio.google.channels.get(REAL_CHANNEL)?.videos.values() ?? [])].map((/** @type {any} */ video) => ({
        id: video.id,
        title: video.snippet.title,
        text: video.snippet.description,
        at: video.status.publishAt ? Date.parse(video.status.publishAt) : null,
        language: video.snippet.defaultLanguage ?? null,
        codes: Object.keys(video.localizations ?? {}),
        kids: video.status.selfDeclaredMadeForKids,
      })),
  };
}

/** @param {"invented" | "real"} kind @param {{ languages?: string[] }} [options] */
async function setUp(kind, { languages = ["en", "ja"] } = {}) {
  const line = await connect(kind);
  const { world } = line;
  /** Lets a test cut one answer off. @type {{ tool: string, after: boolean, times: number } | null} */
  let fault = null;
  const mcp = {
    ...line.mcp,
    /** @param {string} server @param {string} tool @param {any} input */
    async callTool(server, tool, input) {
      if (!fault || fault.tool !== tool || fault.times < 1) return line.mcp.callTool(server, tool, input);
      fault.times -= 1;
      if (fault.after) await line.mcp.callTool(server, tool, input);
      throw refusal("server_unavailable", "cut off");
    },
  };
  const call = createCaller(mcp, { sleep: async () => {}, random: () => 0 });
  const channel = /** @type {Channel} */ ({ ...CHANNELS[3], route: "youtube", youtubeId: line.channelId });
  const sheets = createSheets(call);
  /** @type {Job[]} */
  const saved = [];
  const tools = {
    buffer: createBuffer(call),
    youtube: createYouTube(call),
    ask: { translate: async () => WORDS },
    sheets,
    drive: createDrive(call),
    account: { organizationId: "", zone: "Asia/Seoul", limit: null },
    channel,
    channelIds: new Map(),
    save: async (/** @type {Job} */ job) => void saved.push(structuredClone(job)),
    now: line.now,
    sleep: async (/** @type {number} */ ms) => line.pass(ms),
  };
  const video = /** @type {Video} */ ((await sheets.videos(/** @type {any} */ (channel.record), channel.id)).find((item) => item.state === "waiting"));
  const at = world.evening(4, 18);
  const job = newJob({ id: "d1", channel, title: video.title, text: "돌이 서로 밀어 버팁니다.\n\n#다리", at, settings: defaultSettings(channel), video, file: null, languages, now: line.now() });
  return {
    ...line,
    tools,
    saved,
    job,
    at,
    video,
    row: () => /** @type {string[]} */ (world.tabs["다리"]?.[2]),
    cut: (/** @type {string} */ tool, { after = false, times = 1 } = {}) => void (fault = { tool, after, times }),
  };
}

for (const kind of /** @type {const} */ (["invented", "real"])) {
  test(`${kind}: a waiting video goes straight to YouTube with its time and its languages`, async () => {
    const { tools, saved, job, at, row, films } = await setUp(kind);
    const done = await runJob(job, tools);
    assert.equal(done.state, "done", done.trouble?.text);
    assert.deepEqual(films(), [{ id: done.postId, title: TITLE, text: job.text, at, language: "ko", codes: ["en", "ja"], kids: false }]);
    assert.deepEqual(row().slice(6, 8), [`youtube:${done.postId}`, "공개 예약"]);
    assert.deepEqual([...new Set(saved.map((item) => item.step))], stepsOf(job));
    const post = await tools.youtube.post(tools.channel, done.postId ?? "");
    assert.deepEqual([post.status, post.at, post.via, post.translations?.map(({ code }) => code), post.note], ["scheduled", at, "youtube", ["en", "ja"], null]);
  });

  test(`${kind}: a lost answer never makes a second copy`, async () => {
    for (const tool of ["schedule_video", "list_videos", "update_values", "share_file"]) {
      for (const after of [true, false]) {
        const { tools, job, films, row, cut } = await setUp(kind);
        cut(tool, { after });
        let current = await runJob(job, tools);
        for (let i = 0; i < 3 && current.state !== "done"; i += 1) current = await runJob(current, tools);
        assert.equal(current.state, "done", `${tool} ${after}: ${current.trouble?.text}`);
        assert.equal(films().length, 1, `${tool} ${after}`);
        assert.equal(row()[7], "공개 예약", `${tool} ${after}`);
      }
    }
  });

  test(`${kind}: closing the page at any moment loses nothing`, async () => {
    const whole = await setUp(kind);
    await runJob(whole.job, whole.tools);
    for (let i = 0; i < whole.saved.length; i += 1) {
      const { tools, job, films, row, saved } = await setUp(kind);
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
      assert.deepEqual([done.state, films().length, row()[7]], ["done", 1, "공개 예약"], `cut at ${i}: ${done.trouble?.text}`);
    }
  });

  test(`${kind}: another time after a cut moves the film that had arrived`, async () => {
    const { tools, job, at, films, cut } = await setUp(kind);
    cut("schedule_video", { after: true, times: 9 });
    const stopped = await runJob(job, tools);
    assert.deepEqual([stopped.state, stopped.step, films().length], ["stopped", "send", 1]);
    cut("none");
    const later = at + 24 * HOUR;
    const done = await runJob({ ...stopped, at: later }, tools);
    assert.equal(done.state, "done", done.trouble?.text);
    assert.deepEqual(films().map((film) => film.at), [later]);
  });

  test(`${kind}: a pause stops the work in words, and it goes on afterwards`, async () => {
    const { tools, job, pause, films, row } = await setUp(kind);
    await pause(true);
    const stopped = await runJob(job, tools);
    assert.deepEqual([stopped.state, stopped.step, films().length], ["stopped", "send", 0]);
    assert.match(stopped.trouble?.text ?? "", /잠시 멈춤/);
    await pause(false);
    assert.equal((await runJob(stopped, tools)).state, "done");
    assert.deepEqual([films().length, row()[7]], [1, "공개 예약"]);
  });

  test(`${kind}: a job that is given up leaves nothing behind, and the same video can be ordered anew`, async () => {
    const { tools, job, films, row, cut, video, now } = await setUp(kind);
    cut("schedule_video", { times: 9 });
    const stopped = await runJob(job, tools);
    assert.equal(stopped.state, "stopped");
    cut("none");
    assert.equal((await cancelJob(stopped, tools)).state, "cancelled");
    assert.deepEqual([films().length, row()[7]], [0, "영상 완성(올려 대기)"]);
    const again = newJob({ id: "d2", channel: tools.channel, title: job.title, text: job.text, at: job.at, settings: job.settings, video, file: null, now: now() });
    assert.equal((await runJob(again, tools)).state, "done");
    assert.equal(films().length, 1);
  });

  test(`${kind}: a private video is only given its words and its time`, async () => {
    const { tools, job, row, films, at } = await setUp(kind);
    const first = await runJob(job, tools);
    await tools.youtube.toDraft(tools.channel, first.postId ?? "");
    row()[7] = "초안(올려 대기)";
    const [waiting] = (await tools.sheets.videos(/** @type {any} */ (tools.channel.record), "bridge")).filter((item) => item.state === "waiting");
    const second = newJob({ id: "d3", channel: tools.channel, title: "돌다리는 왜 안 무너질까 #Shorts", text: "새 글", at: at + 24 * HOUR, settings: job.settings, video: waiting ?? null, file: null, languages: ["en"], now: job.startedAt });
    assert.deepEqual([second.draft, second.postId, stepsOf(second)], [true, first.postId, ["check", "mark", "create", "confirm", "record"]]);
    assert.equal((await runJob(second, tools)).state, "done");
    assert.deepEqual(films().map(({ title, text, at: time, codes }) => [title, text, time, codes]), [["돌다리는 왜 안 무너질까 #Shorts", "새 글", at + 24 * HOUR, ["en", "ja"]]]);
    assert.deepEqual([row()[4], row()[7]], ["돌다리는 왜 안 무너질까 #Shorts", "공개 예약"]);
  });

  test(`${kind}: other languages are added to a video that is already there`, async () => {
    const { tools, job, films } = await setUp(kind, { languages: [] });
    const done = await runJob(job, tools);
    assert.deepEqual([done.state, films()[0]?.codes], ["done", []]);
    const post = await tools.youtube.post(tools.channel, done.postId ?? "");
    await tools.youtube.translate(tools.channel, post, WORDS);
    assert.deepEqual((await tools.youtube.post(tools.channel, post.id)).translations, WORDS.map((item) => ({ ...item })));
    assert.equal(films()[0]?.at, job.at, "the time stays");
  });
}

test("the invented connection answers in the same shapes as the real server", async () => {
  const lines = [await connect("real"), await connect("invented")];
  for (const { mcp } of lines) await mcp.callTool("Google Drive", "share_file", { fileId: FILE, role: "reader", permissionId: "anyoneWithLink" });
  const video_link = `https://drive.usercontent.google.com/download?id=${FILE}&export=download&confirm=t`;
  /** The names of all fields, and the kind of each value; null and a value may stand for each other. @param {any} value @returns {unknown} */
  const shape = (value) => {
    if (Array.isArray(value)) return value.length ? [shape(value[0])] : [];
    if (typeof value !== "object" || value === null) return "value";
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, key === "translations" ? "words" : shape(value[key])]));
  };
  const order = (/** @type {string} */ channel) => ({ channel, upload_id: "same-order", title: "같은 주문", description: "글", language: "ko", translations: { en: { title: "Same", description: "" } }, category_id: "28", publish_at: "2027-01-08T18:00:00+09:00", made_for_kids: false, ai_generated: false, notify_subscribers: true, video_link });
  for (const [tool, input] of /** @type {[string, (channel: string, id: string | undefined) => any][]} */ ([
    ["list_channels", () => ({})],
    ["schedule_video", order],
    ["get_upload", () => ({ upload_id: "same-order" })],
    ["list_videos", (channel) => ({ channel, limit: 1 })],
    ["list_videos", (channel, id) => ({ channel, video_ids: [id] })],
    ["update_video", (channel, id) => ({ channel, video_id: id, publish_at: "2027-01-09T18:00:00+09:00" })],
    ["get_audience", (channel) => ({ channel, days: 28 })],
  ])) {
    const [real, invented] = await Promise.all(
      lines.map(async ({ mcp, channelId, films }) => {
        const answer = /** @type {any} */ (await mcp.callTool("DAYMOV Studio", tool, input(channelId, films()[0]?.id)));
        return shape({ ...JSON.parse(answer.content[0].text), days: [], uploads: [] });
      }),
    );
    assert.deepEqual(invented, real, tool);
  }
  // Also when they say no.
  for (const [error, tool, input] of /** @type {[string, string, (channel: string) => any][]} */ ([
    ["already-up", "schedule_video", (channel) => ({ ...order(channel), title: "바뀐 주문" })],
    ["too-soon", "schedule_video", (channel) => ({ ...order(channel), upload_id: "too-soon", publish_at: "2027-01-04T10:01:00+09:00" })],
    ["no-such-channel", "list_videos", () => ({ channel: "UCnobody" })],
    ["no-such-upload", "get_upload", () => ({ upload_id: "never-ordered" })],
  ])) {
    const answers = await Promise.all(lines.map(({ mcp, channelId }) => mcp.callTool("DAYMOV Studio", tool, input(channelId)).then(() => ({ error: "none" }), (/** @type {any} */ refused) => JSON.parse(refused.message))));
    assert.deepEqual(answers.map((answer) => answer.error), [error, error]);
    assert.deepEqual(shape(answers[1]), shape(answers[0]), error);
  }
});

test("a film that needs many calls is followed to its end", async () => {
  const { world, tools, job, films } = await setUp("invented");
  world.tube.settings.calls = 6;
  const done = await runJob(job, tools);
  assert.equal(done.state, "done", done.trouble?.text);
  assert.deepEqual([films().length, world.count("schedule_video"), world.count("get_upload")], [1, 1, 5]);
});

test("a thumbnail or a translation that fails does not hold the film back", async () => {
  const { world, tools, job, row, films } = await setUp("invented");
  tools.ask.translate = async () => Promise.reject(refusal("rate_limited", "later"));
  const drive = tools.drive.shareByLink;
  tools.drive.shareByLink = async (id) => (id === "thumb" ? Promise.reject(new Error("no")) : drive(id));
  const done = await runJob({ ...job, thumbId: "thumb" }, tools);
  assert.deepEqual([done.state, done.thumbId, films()[0]?.codes, row()[7]], ["done", null, [], "공개 예약"]);
  assert.equal(world.calls.find((call) => call.tool === "schedule_video")?.input.thumbnail_link, undefined);
});

test("a film YouTube cannot fetch, a taken hour and a lost connection stop in words", async () => {
  const closed = await setUp("invented");
  closed.tools.drive.shareByLink = async () => {};
  const stopped = await runJob(closed.job, closed.tools);
  assert.deepEqual([stopped.step, stopped.trouble?.code], ["send", "not-sent"]);
  assert.match(stopped.trouble?.text ?? "", /링크가 있는 모든 사용자/);
  Object.assign(closed.world.files.get(FILE) ?? {}, { shared: true });
  assert.equal((await runJob(stopped, closed.tools)).state, "done", "going on starts anew");

  const taken = await setUp("invented");
  taken.world.tube.add(taken.now(), "먼저 온 영상", { privacy: "private", publishAt: taken.at + 10 * MINUTE });
  assert.equal((await runJob(taken.job, taken.tools)).trouble?.code, "taken");

  const lost = await setUp("invented");
  lost.tools.channel = { ...lost.tools.channel, problem: true, trouble: "유튜브 연결이 풀렸습니다." };
  const answer = await runJob(lost.job, lost.tools);
  assert.deepEqual([answer.trouble?.code, answer.trouble?.text], ["channel-lost", "유튜브 연결이 풀렸습니다."]);
  lost.tools.channel = { ...lost.tools.channel, route: "buffer", problem: false };
  assert.match((await runJob(lost.job, lost.tools)).trouble?.text ?? "", /이제 유튜브에 직접 연결돼 있지 않습니다/);
  for (const { world } of [taken, lost]) assert.equal(world.count("schedule_video") + world.count("share_file") + world.count("update_values"), 0);
});

test("an answer in another form is not taken for an empty channel", () => {
  assert.throws(() => readDirect({ content: [{ type: "text", text: "Hello" }] }), /예상과 다른 답/);
  assert.deepEqual(readDirect({ structuredContent: { channels: [{ channel_id: "UC1", title: "가", trouble: " " }, null], paused: true } }), { paused: true, lines: [{ youtubeId: "UC1", name: "가", trouble: null }] });
});
