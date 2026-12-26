/**
 * Films on their way to YouTube. A film is fetched from a link, or pushed by the caller, and goes
 * out in pieces. Whatever interrupts it, the next call asks YouTube how much has arrived and goes on
 * from there: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 */
import { Problem } from "./http.js";
import { addressOf, pictureOf, pieceOf } from "./source.js";
import { fingerprint, randomKey } from "./vault.js";
import { describe } from "./videos.js";
import { refusal, shapeOf } from "./youtube.js";

/** @import { Channels } from "./channels.js" */
/** @import { Fetch } from "./google.js" */
/** @import { ChannelRow, Store, UploadRow } from "./store.js" */
/** @import { Vault } from "./vault.js" */
/** @import { Terms, Words } from "./videos.js" */

const MIB = 1024 * 1024;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** YouTube takes pieces in multiples of 256 KiB. */
const PIECE = 32 * MIB;
/** One call may ask other servers 50 times on Cloudflare's free plan, and a piece takes two or three. */
const PIECES = 10;
/** No new piece after this long, so that every call answers in good time. */
const SPEND = 40_000;
/** Longer than any single piece takes. A call that was cut off keeps others waiting no longer than this. */
const HOLD = 1.5 * MINUTE;
const TRIES = 6;
const A_DAY = 20;

/**
 * @typedef {Words & Terms & { channel: string, title: string, video_link?: string, thumbnail_link?: string, notify_subscribers?: boolean, upload_id?: string }} Order
 * @typedef {{ video?: any, sent?: number, gone?: true }} Heard
 *
 * @typedef {object} UploadShape
 * @property {string} upload_id
 * @property {string} channel_id
 * @property {string} title
 * @property {"waiting" | "uploading" | "processing" | "ready" | "failed"} state
 * @property {number} percent
 * @property {string | null} publish_at
 * @property {string | null} video_id
 * @property {string | null} url
 * @property {string | null} note
 */

const STATES = /** @type {const} */ ({ waiting: "waiting", sending: "uploading", sent: "processing", done: "ready", failed: "failed" });

/** @param {UploadRow} row @returns {UploadShape} */
export function uploadShape(row) {
  return {
    upload_id: row.id,
    channel_id: row.channel,
    title: row.title,
    state: STATES[row.state],
    percent: row.video ? 100 : row.size ? Math.min(99, Math.floor((row.sent / row.size) * 100)) : 0,
    publish_at: row.publish_at ? new Date(row.publish_at).toISOString() : null,
    video_id: row.video,
    url: row.video ? `https://www.youtube.com/watch?v=${row.video}` : null,
    note: row.note,
  };
}

/**
 * A stream that names its length: YouTube does not take a piece of unknown size.
 * @param {ReadableStream<Uint8Array>} body @param {number} length
 */
function sized(body, length) {
  const Fixed = /** @type {any} */ (globalThis).FixedLengthStream;
  if (!Fixed) return body;
  const { readable, writable } = new Fixed(length);
  // A source that breaks off also breaks the request, which is where the failure is dealt with.
  void body.pipeTo(writable).catch(() => {});
  return readable;
}

/** Whether trying the same thing again can help. @param {unknown} error */
const passing = (error) => !(error instanceof Problem) || error.status >= 500 || error.status === 429;

/** @typedef {ReturnType<typeof createUploads>} Uploads */

/** @param {{ fetch: Fetch, store: Store, vault: Vault, channels: Channels, now: () => number, origin: string }} tools */
export function createUploads({ fetch, store, vault, channels, now, origin }) {
  /** @param {string} id @param {Partial<UploadRow>} change */
  const save = (id, change) => store.uploads.change(id, change, now());

  /** @param {Response} response @returns {Promise<Heard>} */
  async function hear(response) {
    if (response.ok) return { video: await response.json() };
    if (response.status === 308) return { sent: Number(/-(\d+)$/.exec(response.headers.get("range") ?? "")?.[1] ?? -1) + 1 };
    if (response.status === 404 || response.status === 410) return { gone: true };
    throw await refusal(response);
  }

  /** @param {ChannelRow} channel */
  const talk = (channel) => ({
    /** @param {string} session @param {{ body: ReadableStream<Uint8Array>, from: number, length: number, total: number, type: string }} piece */
    async send(session, { body, from, length, total, type }) {
      const headers = { "Content-Type": type, "Content-Range": `bytes ${from}-${from + length - 1}/${total}` };
      return hear(await channels.youtube(channel).send(session, { method: "PUT", headers, body: sized(body, length), duplex: "half", redirect: "manual", once: true }));
    },
    /** How much of the film has arrived. @param {string} session @param {number} total */
    async ask(session, total) {
      return hear(await channels.youtube(channel).send(session, { method: "PUT", headers: { "Content-Range": `bytes */${total}` }, body: new Uint8Array(0), redirect: "manual" }));
    },
  });

  /** @param {UploadRow} row @param {ChannelRow} channel @param {number} size @param {string} type */
  async function openSession(row, channel, size, type) {
    if (row.publish_at && row.publish_at < now()) throw new Problem("too-late", "올리는 동안 공개 시각이 지났습니다. 새 시각으로 다시 예약해 주세요.");
    const session = await channels.youtube(channel).open(JSON.parse(row.body), { size, type, notify: row.notify === 1 });
    await save(row.id, { state: "sending", session: await vault.seal(session, `session:${row.id}`), size, type, sent: 0, held_until: now() + HOLD });
    return session;
  }

  /** YouTube has the whole film. @param {UploadRow} row @param {any} video */
  async function arrived(row, video) {
    const agreed = !row.publish_at || Date.parse(video.status?.publishAt ?? "") === row.publish_at;
    const note = agreed ? null : "유튜브가 공개 시각을 받지 않아 비공개로 올라갔습니다. 시각을 다시 정해 주세요.";
    await save(row.id, { state: "sent", video: String(video.id), sent: row.size ?? 0, session: null, source: null, note, tries: 0 });
    await store.log.add(now(), row.publish_at ? "예약" : "업로드", row.channel, row.title);
  }

  /**
   * A session that YouTube has forgotten may have finished first. Then the film is among the
   * newest ones, and sending it again would make a second copy.
   * @param {UploadRow} row @param {ChannelRow} channel
   */
  async function lookForLost(row, channel) {
    const youtube = channels.youtube(channel);
    const videos = await youtube.videos(await youtube.newest(channel.playlist, 10), "snippet,status");
    return videos.find((video) => video.snippet?.title === row.title && Date.parse(video.snippet?.publishedAt ?? "") >= row.added_at - MINUTE && (video.status?.publishAt ? Date.parse(video.status.publishAt) : null) === row.publish_at);
  }

  /** What is known about an upload that was begun earlier. @param {UploadRow} row @param {ChannelRow} channel @returns {Promise<{ session: string | null, sent: number, over: boolean }>} */
  async function resume(row, channel) {
    if (!row.session || !row.size) return { session: null, sent: 0, over: false };
    const session = await vault.open(row.session, `session:${row.id}`);
    const heard = await talk(channel).ask(session, row.size);
    const video = heard.video ?? (heard.gone ? await lookForLost(row, channel) : null);
    if (video) {
      await arrived(row, video);
      return { session: null, sent: row.size, over: true };
    }
    if (heard.gone) return { session: null, sent: 0, over: false };
    await save(row.id, { sent: heard.sent ?? 0 });
    return { session, sent: heard.sent ?? 0, over: false };
  }

  /** Fetches the film and sends it, piece by piece. @param {UploadRow} row @param {ChannelRow} channel @param {number} started */
  async function carry(row, channel, started) {
    const address = await vault.open(/** @type {string} */ (row.source), `source:${row.id}`);
    let { session, sent, over } = await resume(row, channel);
    for (let pieces = 0; !over && pieces < PIECES && now() - started < SPEND; pieces += 1) {
      const piece = await pieceOf(fetch, address, sent, PIECE);
      const other = session && row.size && piece.total !== row.size;
      if (other || (piece.whole && sent > 0)) {
        // The file behind the link has changed, or it cannot be read from the middle: once more from the start.
        void piece.body.cancel().catch(() => {});
        [session, sent, row.size] = [null, 0, null];
        continue;
      }
      row.size = piece.total;
      session ??= await openSession(row, channel, piece.total, piece.type);
      const heard = await talk(channel).send(session, { ...piece, from: sent });
      if (heard.video) return arrived(row, heard.video);
      if (heard.gone) {
        session = null;
        sent = 0;
        continue;
      }
      if ((heard.sent ?? 0) <= sent) throw new Problem("no-progress", "유튜브가 영상을 받지 않고 있습니다. 잠시 뒤 이어서 올립니다.", 503);
      sent = /** @type {number} */ (heard.sent);
      await save(row.id, { sent, tries: 0, note: null, held_until: now() + HOLD });
    }
  }

  /** The film is there: wait until YouTube has worked on it, then set the thumbnail. @param {UploadRow} row @param {ChannelRow} channel */
  async function settle(row, channel) {
    const youtube = channels.youtube(channel);
    const [video] = await youtube.videos([/** @type {string} */ (row.video)], "snippet,status,processingDetails");
    if (!video) {
      // A video can take a moment to appear. After that, somebody has deleted it.
      if (now() - row.changed_at > 10 * MINUTE) await save(row.id, { state: "failed", picture: null, note: "유튜브에서 이 영상을 찾지 못했습니다. 지웠을 수 있습니다." });
      return;
    }
    const { status, trouble } = shapeOf(video);
    if (status === "failed") {
      await save(row.id, { state: "failed", picture: null, note: `유튜브가 영상을 받지 않았습니다: ${trouble}` });
      return;
    }
    const worked = video.status?.uploadStatus === "processed" || ["succeeded", "terminated"].includes(video.processingDetails?.processingStatus);
    if (!worked) return;
    let note = row.note;
    if (row.picture) {
      try {
        const { bytes, type } = await pictureOf(fetch, await vault.open(row.picture, `picture:${row.id}`));
        await youtube.setPicture(video.id, bytes, type);
      } catch (error) {
        if (passing(error) && row.tries < TRIES) throw error;
        note = [note, `썸네일은 넣지 못했습니다: ${error instanceof Error ? error.message : error}`].filter(Boolean).join(" ");
      }
    }
    await save(row.id, { state: "done", picture: null, note });
  }

  /** @param {UploadRow} row @param {unknown} error */
  async function stumble(row, error) {
    const words = error instanceof Problem ? error.message : "연결이 잠시 끊겼습니다. 이어서 올립니다.";
    const tries = row.tries + 1;
    if (passing(error) && tries < TRIES) return save(row.id, row.video ? { tries } : { tries, note: words });
    // The film is safe on YouTube by then: only its thumbnail or its last check is missing.
    if (row.video) return save(row.id, { state: "done", picture: null, note: [row.note, words].filter(Boolean).join(" ") });
    await save(row.id, { state: "failed", source: null, session: null, picture: null, note: words });
    await store.log.add(now(), "업로드 실패", row.channel, `${row.title}: ${words}`);
  }

  /** @param {string} id @returns {Promise<UploadRow>} */
  async function one(id) {
    const row = await store.uploads.one(id);
    if (!row) throw new Problem("no-such-upload", "그 업로드를 찾지 못했습니다.", 404);
    return row;
  }

  /**
   * Takes an upload for this call alone, does something with it, and lets go.
   * @param {string} id @param {(row: UploadRow, channel: ChannelRow) => Promise<unknown>} act
   * @returns {Promise<UploadRow>} How it stands afterwards.
   */
  async function hold(id, act) {
    const row = await one(id);
    if (row.state === "done" || row.state === "failed") return row;
    if (!(await store.uploads.hold(id, now(), now() + HOLD))) return row;
    try {
      const held = await one(id);
      const channel = await store.channels.one(held.channel);
      if (!channel) throw new Problem("no-such-channel", "이 영상의 채널 연결이 없어졌습니다. 채널을 다시 연결해 주세요.", 404);
      await act(held, channel);
    } catch (error) {
      if (!(error instanceof Problem)) console.warn("upload interrupted", error instanceof Error ? error.message : error);
      await stumble(await one(id), error);
    } finally {
      await store.uploads.release(id);
    }
    return one(id);
  }

  /** Goes on with an upload as far as one call can. @param {string} id */
  const work = (id) =>
    hold(id, async (row, channel) => {
      if (row.source) await carry(row, channel, now());
      const after = await one(id);
      if (after.state === "sent") await settle(after, channel);
    });

  /**
   * An order whose film is not on YouTube yet makes room for a newer one. YouTube is asked first,
   * because the last answer may have been lost. False when the film is there after all, or on its way right now.
   * @param {UploadRow} row
   */
  async function giveWay(row) {
    if (row.video) return false;
    const after = await hold(row.id, async (held, channel) => {
      const { over } = await resume(held, channel);
      if (!over) await save(held.id, { state: "failed", source: null, session: null, picture: null, note: "같은 영상을 다시 주문해서 이 업로드는 그만뒀습니다." });
    });
    return after.state === "failed" && !after.video;
  }

  /** What there is to do now for a started upload: carry on, or tell the caller where to send the file. @param {UploadRow} row @returns {Promise<{ row: UploadRow, put?: string }>} */
  async function goOn(row) {
    if (row.source || row.state === "sent") return { row: await work(row.id) };
    if (row.state !== "waiting" && row.state !== "sending") return { row };
    const key = randomKey();
    await store.keys.add(await fingerprint(key), "push", now() + 2 * HOUR, { upload: row.id });
    return { row, put: `${origin}/push/${key}` };
  }

  return {
    one,
    goOn,

    /**
     * Starts an upload. The same order again finds the one that was started, so a repeated call
     * never puts a second copy on the channel. A changed order takes the place of an unfinished one.
     * @param {Order} order
     * @returns {Promise<{ row: UploadRow, put?: string }>}
     */
    async begin(order) {
      const channel = await channels.find(order.channel);
      const { resource, title, at } = describe(order, now());
      const source = order.video_link ? addressOf(order.video_link) : null;
      const picture = order.thumbnail_link ? addressOf(order.thumbnail_link) : null;
      const id = order.upload_id?.trim() || (await fingerprint(JSON.stringify([channel.id, source, title, at]))).slice(0, 22);
      if (!/^[\w.:-]{6,80}$/.test(id)) throw new Problem("bad-id", "upload_id는 영문, 숫자, . : _ - 로 6자에서 80자까지 쓸 수 있습니다.");

      const body = JSON.stringify(resource);
      const before = await store.uploads.one(id);
      if (before) {
        const begunSame = before.state !== "failed" && before.body === body;
        if (before.video || begunSame || !(await giveWay(before))) return goOn(await one(id));
        await store.uploads.drop(id);
      }

      const twin = await store.uploads.twin(channel.id, title, at, id);
      if (twin && !(await giveWay(twin))) throw new Problem("twin", "같은 제목과 시각의 영상이 이미 있습니다. 두 번 올리지 않았습니다.", 409);
      if ((await store.uploads.countSince(now() - 24 * HOUR)) >= A_DAY) throw new Problem("enough-today", `하루에 ${A_DAY}편까지만 올립니다. 내일 이어서 올려 주세요.`, 409);
      await store.uploads.add({
        id,
        channel: channel.id,
        title,
        publish_at: at,
        body,
        notify: order.notify_subscribers === false ? 0 : 1,
        source: source && (await vault.seal(source, `source:${id}`)),
        size: null,
        type: null,
        picture: picture && (await vault.seal(picture, `picture:${id}`)),
        added_at: now(),
      });
      return goOn(await one(id));
    },

    /**
     * A film, or a piece of one, sent here by the caller.
     * @param {string} key @param {Request} request
     */
    async receive(key, request) {
      const found = await store.keys.one(await fingerprint(key), "push");
      if (!found || found.until < now()) throw new Problem("closed", "이 업로드 주소는 없거나 만료됐습니다.", 404);
      const length = Number(request.headers.get("content-length") ?? 0);
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(request.headers.get("content-range") ?? "");
      const [from, last, total] = range ? range.slice(1).map(Number) : [0, length - 1, length];
      if (!request.body || !length || from === undefined || last === undefined || !total || last - from + 1 !== length || last >= total) {
        throw new Problem("bad-piece", "Send the file as the request body, with Content-Length, and Content-Range for a piece of it.");
      }
      const type = request.headers.get("content-type")?.startsWith("video/") ? /** @type {string} */ (request.headers.get("content-type")) : "application/octet-stream";
      return hold(found.data.upload, async (row, channel) => {
        let { session, sent, over } = await resume(row, channel);
        if (over) return;
        if (row.size && row.size !== total) throw new Problem("other-file", "앞에서 보낸 파일과 크기가 다릅니다.");
        if (from !== sent) return;
        row.size = total;
        session ??= await openSession(row, channel, total, type);
        const heard = await talk(channel).send(session, { body: /** @type {ReadableStream<Uint8Array>} */ (request.body), from, length, total, type });
        if (heard.video) await arrived(row, heard.video);
        else await save(row.id, { sent: heard.sent ?? 0, tries: 0, note: null });
      });
    },

    /** Finishes films that YouTube already has. @param {number} most */
    async tidy(most) {
      const open = (await store.uploads.open(now())).filter((row) => row.state === "sent" && row.held_until <= now());
      for (const row of open.slice(0, most)) await work(row.id);
    },
  };
}
