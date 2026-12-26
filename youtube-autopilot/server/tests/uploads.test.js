/** Films reach YouTube whole, once, and at the right time, whatever happens on the way. */
import assert from "node:assert/strict";
import test from "node:test";
import { DAY, HOUR, KIB, MINUTE, readyStudio } from "./world.js";

const MIB = KIB * KIB;
const AT = "2027-01-05T10:00:00+09:00";
const DAYMOV = "UCdaymov0000000000000001";

/** @param {any} studio @param {string} id */
const films = (studio, id = DAYMOV) => [...studio.google.channels.get(id).videos.values()];
/** @param {any} studio @param {string} name */
const file = (studio, name) => studio.google.files.get(name).bytes;

test("a film is fetched, sent and scheduled in one call", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-one-0001", 3 * MIB + 5);
  const order = { channel: "DAYMOV", title: "This Longboard Game Is Free 🛹 #Shorts", description: "Ride", tags: ["longboard", "#game"], publish_at: AT, video_link, language: "en", translations: { ko: { title: "무료 롱보드 게임", description: "타 보세요" } }, ai_generated: false, category_id: "20" };
  const done = await studio.tool("schedule_video", order);
  assert.deepEqual([done.failed, done.state, done.percent, done.publish_at, done.note], [false, "ready", 100, "2027-01-05T01:00:00.000Z", null]);

  const [film] = films(studio);
  assert.equal(film.id, done.video_id);
  assert.deepEqual(film.bytes, Buffer.from(file(studio, "film-one-0001")));
  assert.deepEqual(film.snippet.tags, ["longboard", "game"]);
  assert.deepEqual([film.snippet.defaultLanguage, film.snippet.defaultAudioLanguage, film.localizations.ko.title], ["en", "en", "무료 롱보드 게임"]);
  assert.deepEqual(film.status, { privacyStatus: "private", publishAt: "2027-01-05T01:00:00Z", license: "youtube", embeddable: true, publicStatsViewable: true, selfDeclaredMadeForKids: false, containsSyntheticMedia: false, uploadStatus: "processed" });
  // Drive's page of warnings for large files is never asked for.
  assert.ok(studio.google.calls.every((/** @type {any} */ call) => call.url.hostname !== "drive.google.com"));

  // The same order again, in the same words or under its name, changes nothing.
  assert.equal((await studio.tool("schedule_video", order)).video_id, done.video_id);
  assert.equal((await studio.tool("get_upload", { upload_id: done.upload_id })).video_id, done.video_id);
  const twin = await studio.tool("schedule_video", { ...order, upload_id: "another-name" });
  assert.deepEqual([twin.failed, twin.error], [true, "twin"]);
  assert.equal(films(studio).length, 1);
});

test("a large film goes in pieces, and over several calls", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-big-00001", 70 * MIB + 123);
  // Every piece takes 25 seconds here, so the first call has time for two.
  studio.google.meddle = ({ method, url }) => void (method === "PUT" && url.pathname.startsWith("/upload") && studio.pass(25_000));
  const first = await studio.tool("schedule_video", { channel: "@daymov", title: "Big", publish_at: AT, video_link, upload_id: "big-film" });
  assert.deepEqual([first.state, first.percent, first.video_id], ["uploading", 91, null]);
  const second = await studio.tool("get_upload", { upload_id: "big-film" });
  assert.equal(second.state, "ready");
  assert.deepEqual(films(studio)[0].bytes, Buffer.from(file(studio, "film-big-00001")));
  const listed = studio.google.calls.filter((/** @type {any} */ call) => call.url.hostname === "drive.usercontent.google.com");
  assert.deepEqual(listed.map((/** @type {any} */ call) => call.headers.get("range")), [`bytes=0-${32 * MIB - 1}`, `bytes=${32 * MIB}-${64 * MIB - 1}`, `bytes=${64 * MIB}-${96 * MIB - 1}`]);
});

test("a broken line is picked up where YouTube stopped receiving", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-cut-00001", 40 * MIB);
  let puts = 0;
  studio.google.meddle = ({ method, headers }) => (method === "PUT" && !headers.get("content-range")?.startsWith("bytes *") && (puts += 1) === 2 ? "cut" : undefined);
  const order = { channel: "DAYMOV", title: "Cut", publish_at: AT, video_link };
  const first = await studio.tool("schedule_video", order);
  assert.deepEqual([first.failed, first.state, first.percent], [false, "uploading", 80]);
  assert.match(first.note, /이어서/);
  const second = await studio.tool("get_upload", { upload_id: first.upload_id });
  assert.deepEqual([second.state, second.note], ["ready", null]);
  assert.equal(studio.google.sessions.size, 1);
  assert.deepEqual(films(studio)[0].bytes, Buffer.from(file(studio, "film-cut-00001")));
});

test("when only the last answer is lost, no second copy is sent", async () => {
  for (const forgotten of [false, true]) {
    const studio = await readyStudio();
    const video_link = studio.google.addFile("film-lost-0001", 2 * MIB);
    let once = true;
    studio.google.meddle = ({ method, headers }) => (method === "PUT" && headers.get("content-range")?.startsWith("bytes 0-") && once ? ((once = false), "cut after") : undefined);
    const first = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Lost", publish_at: AT, video_link });
    assert.equal(first.state, "uploading");
    assert.equal(films(studio).length, 1);
    // A session that YouTube has thrown away as well: then the channel itself is asked.
    if (forgotten) studio.google.sessions.clear();
    const second = await studio.tool("get_upload", { upload_id: first.upload_id });
    assert.deepEqual([second.state, second.video_id], ["ready", films(studio)[0].id]);
    assert.equal(films(studio).length, 1);
  }
});

test("an unfinished upload makes room for a changed order, and never leaves two copies", async () => {
  const cut = (/** @type {any} */ studio, /** @type {"cut" | "cut after"} */ how) => {
    let once = true;
    studio.google.meddle = (/** @type {any} */ { method, headers }) => (method === "PUT" && headers.get("content-range")?.startsWith("bytes 0-") && once ? ((once = false), how) : undefined);
  };
  for (const [change, title] of /** @type {const} */ ([[{ upload_id: "second-name" }, "First"], [{ title: "Better" }, "Better"], [{ publish_at: "2027-01-06T10:00:00+09:00" }, "First"], [{ made_for_kids: true }, "First"]])) {
    const studio = await readyStudio();
    const order = { channel: "DAYMOV", title: "First", publish_at: AT, video_link: studio.google.addFile("film-first-0001", 2 * MIB), upload_id: "first-name" };
    cut(studio, "cut");
    assert.equal((await studio.tool("schedule_video", order)).state, "uploading");
    const second = await studio.tool("schedule_video", { ...order, ...change });
    assert.equal(second.state, "ready", JSON.stringify(change));
    const [film, ...others] = films(studio);
    assert.deepEqual([film.id, film.snippet.title, film.status.selfDeclaredMadeForKids, others.length], [second.video_id, title, "made_for_kids" in change, 0]);
    // Whoever still asks for the first one learns that it was given up.
    const first = await studio.tool("get_upload", { upload_id: "first-name" });
    assert.ok(first.video_id === second.video_id || /다시 주문해서/.test(first.note), JSON.stringify(first));
    assert.equal(films(studio).length, 1);
  }

  // The film had arrived, and only the answer was lost: it is kept, and nothing is sent again.
  for (const change of [{ upload_id: "second-name" }, { title: "Better" }]) {
    const studio = await readyStudio();
    const order = { channel: "DAYMOV", title: "First", publish_at: AT, video_link: studio.google.addFile("film-first-0001", 2 * MIB), upload_id: "first-name" };
    cut(studio, "cut after");
    assert.equal((await studio.tool("schedule_video", order)).state, "uploading");
    const second = await studio.tool("schedule_video", { ...order, ...change });
    assert.ok(second.error === "twin" || second.video_id === films(studio)[0].id, JSON.stringify(second));
    assert.equal(films(studio).length, 1);
  }
});

test("a forgotten session without a film starts over", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-over-0001", 40 * MIB);
  let puts = 0;
  studio.google.meddle = ({ method }) => (method === "PUT" && (puts += 1) === 2 ? "cut" : undefined);
  const first = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Over", publish_at: AT, video_link });
  studio.google.sessions.clear();
  await studio.wait(8 * HOUR);
  assert.equal((await studio.tool("get_upload", { upload_id: first.upload_id })).state, "ready");
  assert.deepEqual(films(studio)[0].bytes, Buffer.from(file(studio, "film-over-0001")));

  // Once its time has passed, a film that starts over would be public at once. Better to ask.
  puts = 0;
  const cut = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Too late", publish_at: "2027-01-04T19:30:00+09:00", video_link });
  studio.google.sessions.clear();
  await studio.wait(3 * HOUR);
  const over = await studio.tool("get_upload", { upload_id: cut.upload_id });
  assert.equal(over.state, "failed");
  assert.match(over.note, /공개 시각이 지났습니다/);
  assert.equal(films(studio).length, 1);
});

test("a place that cannot serve parts still works, and one that sends a page does not", async () => {
  const studio = await readyStudio();
  const whole = studio.google.addFile("film-whole-001", 33 * MIB, { ranges: false });
  assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: "Whole", video_link: whole })).state, "ready");
  assert.equal(films(studio)[0].status.privacyStatus, "private");

  const closed = studio.google.addFile("film-closed-01", MIB, { closed: true });
  const order = { channel: "DAYMOV", title: "Closed", publish_at: AT, video_link: closed, upload_id: "closed-film" };
  const failed = await studio.tool("schedule_video", order);
  assert.equal(failed.state, "failed");
  assert.match(failed.note, /링크가 있는 모든 사용자/);
  // Shared now, and asked for again under the same name.
  Object.assign(studio.google.files.get("film-closed-01") ?? {}, { closed: false });
  assert.equal((await studio.tool("schedule_video", order)).state, "ready");

  const text = studio.google.addFile("film-text-0001", 100, { type: "text/plain" });
  assert.match((await studio.tool("schedule_video", { channel: "DAYMOV", title: "Text", video_link: text })).note, /영상 파일이 아닙니다/);
  for (const video_link of ["http://a.example/film.mp4", "https://127.0.0.1/film.mp4", "https://localhost/film.mp4", "https://a.example:8443/f.mp4", "https://drive.google.com/drive/folders/", "film.mp4"]) {
    assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: "Link", video_link })).error, "bad-link", video_link);
  }
});

test("YouTube's refusals are told in words and end the upload", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-refused-1", MIB);
  studio.google.meddle = ({ method }) => (method === "POST" ? new Response(JSON.stringify({ error: { errors: [{ reason: "uploadLimitExceeded" }] } }), { status: 400 }) : undefined);
  const failed = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Refused", publish_at: AT, video_link });
  assert.equal(failed.state, "failed");
  assert.match(failed.note, /하루에 올릴 수 있는/);

  // Trouble on Google's side is waited out, but not for ever.
  studio.google.meddle = ({ method }) => (method === "POST" ? new Response("", { status: 503 }) : undefined);
  let state = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Busy", publish_at: AT, video_link });
  assert.equal(state.state, "waiting");
  for (let i = 0; i < 4; i += 1) state = await studio.tool("get_upload", { upload_id: state.upload_id });
  assert.equal(state.state, "waiting");
  assert.equal((await studio.tool("get_upload", { upload_id: state.upload_id })).state, "failed");
});

test("the thumbnail waits until YouTube has worked on the film", async () => {
  const studio = await readyStudio();
  studio.google.quick = false;
  const video_link = studio.google.addFile("film-short-001", MIB);
  const thumbnail_link = studio.google.addFile("pic-short-0001", 5000, { type: "image/png" });
  studio.google.files.get("pic-short-0001")?.bytes.set([0x89, 0x50, 0x4e, 0x47]);
  const order = { channel: "DAYMOV", title: "Picture", publish_at: AT, video_link, thumbnail_link };
  const sent = await studio.tool("schedule_video", order);
  assert.deepEqual([sent.state, sent.percent], ["processing", 100]);
  assert.equal(films(studio)[0].picture, undefined);

  studio.google.finish();
  // Looking at the list is enough to finish it.
  await studio.tool("list_videos", { channel: "DAYMOV" });
  assert.deepEqual(films(studio)[0].picture, { type: "image/png", size: 5000, early: false });
  assert.equal((await studio.tool("get_upload", { upload_id: sent.upload_id })).state, "ready");

  studio.google.phoneVerified = false;
  studio.google.quick = true;
  const refused = await studio.tool("schedule_video", { ...order, title: "Picture two" });
  assert.equal(refused.state, "ready");
  assert.match(refused.note, /썸네일은 넣지 못했습니다/);
  // The list says so too, until a thumbnail has been set.
  const noteOf = async () => (await studio.tool("list_videos", { channel: "DAYMOV" })).videos.find((/** @type {any} */ video) => video.video_id === refused.video_id).note;
  assert.match(await noteOf(), /썸네일은 넣지 못했습니다/);
  studio.google.phoneVerified = true;
  await studio.tool("set_thumbnail", { channel: "DAYMOV", video_id: refused.video_id, picture_link: thumbnail_link });
  assert.equal(await noteOf(), null);
});

test("a film YouTube cannot use is reported", async () => {
  const studio = await readyStudio();
  studio.google.quick = false;
  const sent = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Copy", publish_at: AT, video_link: studio.google.addFile("film-copy-0001", MIB) });
  Object.assign(films(studio)[0].status, { uploadStatus: "rejected", rejectionReason: "duplicate" });
  const after = await studio.tool("get_upload", { upload_id: sent.upload_id });
  assert.equal(after.state, "failed");
  assert.match(after.note, /같은 영상이 이미/);
});

test("the caller can push the file, whole or in pieces", async () => {
  const studio = await readyStudio();
  studio.google.addFile("pushed", 3 * MIB);
  const bytes = file(studio, "pushed");
  const begun = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Pushed", publish_at: AT });
  assert.equal(begun.state, "waiting");
  const push = async (/** @type {string} */ address, /** @type {Uint8Array} */ body, headers = {}) => {
    const response = await studio.send(address, { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Length": String(body.length), ...headers }, body: new Blob([/** @type {any} */ (body)]).stream() });
    return { status: response.status, body: /** @type {any} */ (await response.json()) };
  };
  assert.equal((await push("https://studio.test/push/guess", bytes)).status, 404);
  const whole = await push(begun.put_file_to, bytes);
  assert.deepEqual([whole.status, whole.body.state, whole.body.next_byte], [200, "processing", 3 * MIB]);
  assert.deepEqual(films(studio)[0].bytes, Buffer.from(bytes));

  const pieces = await studio.tool("schedule_video", { channel: "DAYMOV", title: "Pieces", publish_at: AT });
  const range = (/** @type {number} */ from, /** @type {number} */ to) => ({ "Content-Range": `bytes ${from}-${to - 1}/${bytes.length}` });
  assert.equal((await push(pieces.put_file_to, bytes.slice(0, MIB), range(0, MIB))).body.next_byte, MIB);
  // A piece from the wrong place changes nothing and learns the right one.
  assert.equal((await push(pieces.put_file_to, bytes.slice(0, MIB), range(0, MIB))).body.next_byte, MIB);
  assert.equal((await push(pieces.put_file_to, bytes.slice(0, MIB), { "Content-Range": "bytes 5-4/3" })).status, 400);
  assert.equal((await push(pieces.put_file_to, bytes.slice(MIB), range(MIB, 3 * MIB))).body.state, "processing");
  assert.deepEqual(films(studio)[1].bytes, Buffer.from(bytes));
  assert.equal((await studio.tool("get_upload", { upload_id: pieces.upload_id })).state, "ready");
});

test("two calls at once do not send twice, and a cut-off call blocks others only briefly", async () => {
  const studio = await readyStudio();
  const order = { channel: "DAYMOV", title: "Twice", publish_at: AT, video_link: studio.google.addFile("film-twice-001", 2 * MIB) };
  await Promise.all([studio.tool("schedule_video", order), studio.tool("schedule_video", order)]);
  assert.equal(films(studio).length, 1);

  // Cloudflare ends a call without a word: the hold stays.
  studio.google.meddle = ({ method }) => (method === "POST" ? new Response("", { status: 503 }) : undefined);
  const stuck = await studio.tool("schedule_video", { ...order, title: "Stuck" });
  await studio.env.DB.prepare("UPDATE uploads SET held_until = ? WHERE id = ?").bind(studio.now() + 1.5 * MINUTE, stuck.upload_id).run();
  studio.google.meddle = () => {};
  assert.equal((await studio.tool("get_upload", { upload_id: stuck.upload_id })).state, "waiting");
  studio.pass(2 * MINUTE);
  assert.equal((await studio.tool("get_upload", { upload_id: stuck.upload_id })).state, "ready");
});

test("no more than twenty films a day, and none while paused", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-many-0001", 1000);
  await studio.page("pause", { paused: true });
  assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: "Paused", video_link })).error, "paused");
  assert.equal((await studio.tool("list_videos", { channel: "DAYMOV" })).failed, false);
  await studio.page("pause", { paused: false });
  for (let i = 0; i < 20; i += 1) assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: `Film ${i}`, video_link })).state, "ready");
  assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: "One more", video_link })).error, "enough-today");
  await studio.wait(DAY + HOUR);
  assert.equal((await studio.tool("schedule_video", { channel: "DAYMOV", title: "One more", video_link })).state, "ready");
});

test("a channel whose permission is gone says so, and works again once connected", async () => {
  const studio = await readyStudio();
  const video_link = studio.google.addFile("film-gone-0001", MIB);
  for (const token of studio.google.refreshTokens.values()) token.over = true;
  studio.google.accessTokens.clear();
  const order = { channel: "DAYMOV", title: "Gone", publish_at: AT, video_link };
  const failed = await studio.tool("schedule_video", order);
  assert.equal(failed.state, "failed");
  assert.match(failed.note, /다시 연결/);
  assert.match((await studio.page("state")).body.channels[0].trouble, /다시 연결/);

  const { body } = await studio.page("connect", {});
  await studio.follow(studio.google.signIn(body.location, DAYMOV));
  assert.equal((await studio.page("state")).body.channels[0].trouble, null);
  assert.equal((await studio.tool("schedule_video", order)).state, "ready");
});
