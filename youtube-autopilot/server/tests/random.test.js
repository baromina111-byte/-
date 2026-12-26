/**
 * Chance against the rules. Several callers order, ask, push and look at the same time, every
 * database statement and every request is let through one by one in random order, and lines break.
 * Whatever comes of it: no film is on YouTube twice, and none that the server does not know of.
 *
 * A number always gives the same run. SEED=86 node --test server/tests/random.test.js tells one of
 * them, and RUNS=5000 tries many more than usual.
 */
import assert from "node:assert/strict";
import * as node from "node:crypto";
import test from "node:test";
import { KIB, MINUTE, readyStudio, START } from "./world.js";

const [DAYMOV, STORIES] = ["UCdaymov0000000000000001", "UCstories000000000000002"];
/** Three pieces, when it is pushed. */
const SIZE = 600 * KIB;

// The same results as the real ones, but at once: a run must not depend on how busy this computer is.
{
  const bytes = (/** @type {any} */ data) => (ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data));
  const exact = (/** @type {Buffer} */ data) => new Uint8Array(data).buffer;
  Object.assign(crypto.subtle, {
    digest: async (/** @type {any} */ _, /** @type {any} */ data) => exact(node.createHash("sha256").update(bytes(data)).digest()),
    importKey: async (/** @type {any} */ _, /** @type {any} */ raw) => bytes(raw),
    async encrypt(/** @type {any} */ { iv, additionalData }, /** @type {any} */ key, /** @type {any} */ data) {
      const cipher = node.createCipheriv("aes-256-gcm", key, iv).setAAD(additionalData);
      return exact(Buffer.concat([cipher.update(bytes(data)), cipher.final(), cipher.getAuthTag()]));
    },
    async decrypt(/** @type {any} */ { iv, additionalData }, /** @type {any} */ key, /** @type {any} */ data) {
      const sealed = bytes(data);
      const decipher = node.createDecipheriv("aes-256-gcm", key, iv).setAAD(additionalData).setAuthTag(sealed.slice(-16));
      return exact(Buffer.concat([decipher.update(sealed.slice(0, -16)), decipher.final()]));
    },
  });
}

/** Numbers between 0 and 1, the same ones for the same seed (mulberry32). @param {number} seed */
const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let mix = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix;
  return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
};

/** Everything that can go on by itself does. */
const rest = async (turns = 14) => {
  for (let i = 0; i < turns; i += 1) await new Promise((go) => setImmediate(go));
};

/** @param {number} seed @returns {Promise<{ wrong: string[], told: string[] }>} */
async function play(seed) {
  const roll = dice(seed);
  const pick = (/** @type {any[]} */ list) => list[Math.floor(roll() * list.length)];
  const studio = await readyStudio();
  const { google } = studio;
  /** @type {string[]} */
  const told = [];
  const tell = (/** @type {any[]} */ ...words) => void told.push(`${((studio.now() - START) / 1000).toFixed(1).padStart(8)}s ${words.join(" ")}`);

  const film = (/** @type {string} */ id, /** @type {number} */ byte, more = {}) => {
    const link = google.addFile(id, SIZE, more);
    google.files.get(id)?.bytes.fill(byte);
    return link;
  };
  const links = { one: film("film-one-00001", 1), two: film("film-two-00001", 2), whole: film("film-whole-001", 3, { ranges: false }), push: undefined };
  const pushed = new Uint8Array(SIZE).fill(9);

  // Every statement and every request waits here until its turn comes.
  let wild = true;
  /** @type {{ what: string, go: (value?: unknown) => void }[]} */
  const waiting = [];
  const turn = (/** @type {string} */ what) => (wild ? new Promise((go) => waiting.push({ what, go })) : undefined);
  studio.env.DB.meddle = async () => void (await turn("db"));
  const [real, trouble, outage] = [google.fetch, pick([0.3, 1, 2, 4]), pick([0, 0, 0.7])];
  let down = 0;
  google.fetch = async (/** @type {any} */ input, /** @type {any} */ init = {}) => {
    const url = new URL(input);
    const what = `${init.method ?? "GET"} ${url.hostname}${url.pathname} ${new Headers(init.headers).get("content-range") ?? ""}`;
    if (!wild) return real(input, init);
    await turn(what);
    const drop = () => init.body?.cancel?.().catch(() => {});
    const upload = init.method === "PUT" && url.hostname === "www.googleapis.com";
    const luck = roll() / trouble;
    if (luck < 0.03 || (upload && studio.now() < down)) {
      await drop();
      return new Response("", { status: 503 });
    }
    if (luck < 0.08) {
      await drop();
      tell("   cut before", what);
      throw new TypeError("network connection lost");
    }
    const answer = await real(input, init);
    if (upload) tell("   done", what, answer.status);
    if (luck < 0.14) {
      tell("   cut after", what);
      if (upload && roll() < outage) down = studio.now() + pick([1, 7, 25]) * MINUTE;
      throw new TypeError("network connection lost");
    }
    await turn(what);
    init.signal?.throwIfAborted();
    return answer;
  };

  /** @param {string} name @param {any} input */
  const call = async (name, input) => (await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } })).body?.result?.structuredContent ?? { error: "no answer" };
  /** @param {string} address @param {number} from @param {number} to */
  const put = async (address, from, to) => {
    const headers = { "Content-Type": "video/mp4", "Content-Length": String(to - from), "Content-Range": `bytes ${from}-${to - 1}/${SIZE}` };
    return /** @type {any} */ (await (await studio.send(address, { method: "PUT", headers, body: new Blob([pushed.slice(from, to)]).stream() })).json());
  };
  const names = pick([["name-one"], ["name-one", "name-two"]]);
  /** @type {[string, string][]} */
  const addresses = [];
  const heard = (/** @type {string} */ name, /** @type {any} */ answer) => {
    tell(`= ${name}`, answer.error ?? answer.state, answer.video_id ?? "", answer.note ?? "");
    if (answer.put_file_to) addresses.unshift([name, answer.put_file_to]);
  };

  /** What the callers and the person do, and how often. @type {[number, () => Promise<unknown>][]} */
  const deeds = [
    [pick([4, 10]), async () => {
      const [name, how] = [pick(names), pick(["one", "one", "two", "whole", "push"])];
      const order = { channel: pick([DAYMOV, DAYMOV, STORIES]), title: pick(["Song", "Song", "Other"]), upload_id: name, description: `by ${name}`, video_link: /** @type {any} */ (links)[how], ...pick([{ publish_at: "2027-01-05T10:00:00+09:00" }, { publish_at: "2027-01-06T10:00:00+09:00" }, { visibility: "public" }]) };
      tell("order", JSON.stringify({ ...order, video_link: how }));
      heard(name, await call("schedule_video", order));
    }],
    [pick([7, 20]), async () => {
      const name = pick(names);
      heard(name, await call("get_upload", { upload_id: name }));
    }],
    [pick([2, 8]), async () => {
      if (!addresses.length) return;
      const [name, address] = roll() < 0.7 ? /** @type {[string, string]} */ (addresses[0]) : pick(addresses);
      const parts = pick([[[0, SIZE]], [[0, 256 * KIB], [256 * KIB, 512 * KIB], [512 * KIB, SIZE]]]);
      for (const [from, to] of parts) {
        const answer = await put(address, from, to);
        tell(`= push ${name} ${from}-${to}`, answer.error ?? answer.state, answer.video_id ?? "");
        if (answer.error || answer.next_byte !== to) break;
      }
    }],
    [1, () => call("list_videos", { channel: DAYMOV })],
    [0.5, async () => {
      tell("YouTube forgets every session");
      google.sessions.clear();
    }],
    [0.5, async () => {
      const videos = google.channels.get(DAYMOV)?.videos;
      const id = pick([...(videos?.keys() ?? [])]);
      if (id && videos?.delete(id)) tell("the person deletes", id);
    }],
  ];
  const all = deeds.reduce((sum, [weight]) => sum + weight, 0);
  const anyDeed = () => {
    let left = roll() * all;
    return /** @type {[number, () => Promise<unknown>]} */ (deeds.find(([weight]) => (left -= weight) < 0) ?? deeds[0])[1];
  };

  const running = new Set();
  for (let left = 6 + Math.floor(roll() * 14); left > 0 || running.size; ) {
    if (left > 0 && running.size < 3 && (running.size === 0 || roll() < 0.12)) {
      left -= 1;
      const deed = anyDeed()().finally(() => running.delete(deed));
      running.add(deed);
      await rest();
      continue;
    }
    // Streams take a moment of real time.
    for (let i = 0; i < 3000 && !waiting.length && running.size; i += 1) await (i < 20 ? rest() : new Promise((go) => setTimeout(go, 1)));
    if (!waiting.length) {
      assert.equal(running.size, 0, `seed ${seed} is stuck`);
      continue;
    }
    const [next] = waiting.splice(Math.floor(roll() * waiting.length), 1);
    studio.pass(next?.what === "db" ? Math.floor(roll() * 300) : pick([50, 200, 1000, 4000, 15_000, 30_000, 85_000]));
    next?.go();
    await rest();
  }

  // Then all is quiet, and everybody asks until nothing changes any more.
  wild = false;
  for (const { go } of waiting.splice(0)) go();
  await studio.wait(10 * MINUTE);
  for (const name of names) {
    for (let i = 0; i < 6; i += 1) {
      const { put_file_to } = await call("get_upload", { upload_id: name });
      for (let next = 0, tries = 0; put_file_to && tries < 4; tries += 1) {
        const answer = await put(put_file_to, next, SIZE);
        if (answer.video_id || answer.error) break;
        next = answer.next_byte;
      }
    }
  }

  const known = (await studio.env.DB.prepare("SELECT video FROM uploads").all()).results.map((/** @type {any} */ row) => row.video);
  /** @type {string[]} */
  const wrong = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const [channel, { videos }] of google.channels) {
    for (const { id, bytes, snippet, status } of videos.values()) {
      if (!known.includes(id)) wrong.push(`nobody knows of ${id}`);
      if (new Set(bytes).size !== 1) wrong.push(`${id} is made of two films`);
      for (const mark of [`${channel} ${snippet.title} ${status.publishAt ?? status.privacyStatus}`, snippet.description]) {
        if (seen.has(mark)) wrong.push(`twice: ${mark}`);
        seen.add(mark);
      }
    }
  }
  return { wrong, told };
}

test("in whatever order things happen, no film goes out twice", async () => {
  // Broken lines are the point here, and the server would report every one.
  Object.assign(console, { warn: () => {}, error: () => {} });
  const { SEED, RUNS = "300" } = process.env;
  for (let seed = Number(SEED ?? 1); seed <= Number(SEED ?? RUNS); seed += 1) {
    const { wrong, told } = await play(seed);
    if (SEED) console.log(told.join("\n"));
    assert.deepEqual(wrong, [], `seed ${seed}`);
  }
});
