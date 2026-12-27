/**
 * Films on their way to YouTube. A film is fetched from a link, or pushed by the caller, and goes
 * out in pieces. Whatever interrupts it, the next call asks YouTube how much has arrived and goes on
 * from there: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 *
 * No film may go out twice, and none at a time nobody chose. So one call at a time holds an upload,
 * every request that carries a film ends before that hold does, and an order is only replaced or
 * begun again after YouTube has said that its film is not there.
 */
import { Problem } from "./http.js";
import { addressOf, pictureOf, pieceOf } from "./source.js";
import { fingerprint, randomKey } from "./vault.js";
import { checkAhead, describe } from "./videos.js";
import { refusal, shapeOf } from "./youtube.js";

/** @import { Channels } from "./channels.js" */
/** @import { Fetch } from "./google.js" */
/** @import { ChannelRow, NewUpload, Store, UploadRow } from "./store.js" */
/** @import { Vault } from "./vault.js" */
/** @import { Terms, Words } from "./videos.js" */

const MIB = 1024 * 1024;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** YouTube takes pieces in multiples of 256 KiB. */
const PIECE = 32 * MIB;
/** One call may ask other servers 50 times on Cloudflare's free plan, and a piece takes two or three. */
const PIECES = 10;
/** No new piece after this long, so that every call answers in good time. */
const SPEND = 40 * SECOND;
/** How long one piece may take, and how long its call keeps others away: always a little longer. */
const FETCHED = { piece: 80 * SECOND, hold: 90 * SECOND };
/** A pushed film comes at the speed of the caller's own line. */
const PUSHED = { piece: 280 * SECOND, hold: 300 * SECOND };
/** For questions without a film in them. */
const QUESTION = 20 * SECOND;
/** YouTube needs a moment to put a film together, and its list of new videos can be minutes behind. */
const BEHIND = { session: MINUTE, list: 10 * MINUTE };
const TRIES = 6;
const FILMS_A_DAY = 20;
/** YouTube allows a project 100 a day, and counts also those that come to nothing. */
const SESSIONS_A_DAY = 60;

const PAUSED = "'잠시 멈춤'을 켜 두어 보내지 않고 기다립니다. 설정 페이지에서 다시 시작한 뒤 이어서 올려 주세요.";
const CHANNEL_GONE = "이 영상의 채널 연결이 없어졌습니다. 채널을 다시 연결해 주세요.";
const VIDEO_GONE = "유튜브에서 이 영상을 찾지 못했습니다. 지웠을 수 있습니다.";
const UNSURE = "영상을 끝까지 보냈지만 유튜브의 답을 받지 못했습니다. 두 번 올라가지 않도록 도착했는지부터 확인합니다. 잠시 뒤 다시 확인해 주세요.";
const NOT_THERE = "확인해 보니 영상이 유튜브에 도착하지 않았습니다. 같은 주문을 다시 하면 이어서 올립니다.";
const UNHEARD = "영상을 끝까지 보냈지만 하루가 지나도 유튜브에 도착했는지 확인하지 못했습니다. 유튜브 스튜디오에 이 영상이 있는지 먼저 봐 주세요. 없으면 다른 upload_id로 다시 주문하면 됩니다.";

/**
 * @typedef {Words & Terms & { channel: string, title: string, video_link?: string, thumbnail_link?: string, notify_subscribers?: boolean, upload_id?: string }} Order
 * @typedef {{ video?: any, sent?: number, gone?: true }} Heard
 *
 * @typedef {object} Grip  An upload in the hands of one call.
 * @property {UploadRow} row
 * @property {ChannelRow} channel
 * @property {typeof FETCHED} times
 * @property {(change?: Partial<UploadRow>) => Promise<void>} save  Writes down a change and keeps hold for as long again.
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

/** YouTube wants fewer requests at a time. */
const CROWDED = ["rateLimitExceeded", "userRateLimitExceeded", "uploadRateLimitExceeded"];
/** Whether trying the same thing again can help. @param {unknown} error */
const passing = (error) => !(error instanceof Problem) || error.status >= 500 || error.status === 429 || CROWDED.includes(error.code);

/** Nothing more happens to it by itself. @param {UploadRow} row */
const isOver = (row) => row.state === "done" || row.state === "failed";

/** Another call has taken the upload over. What that one writes down counts. */
class Lost extends Error {}

/** @typedef {ReturnType<typeof createUploads>} Uploads */

/** @param {{ fetch: Fetch, store: Store, vault: Vault, channels: Channels, paused: () => Promise<boolean>, now: () => number, timeout: (ms: number) => AbortSignal, origin: string }} tools */
export function createUploads({ fetch, store, vault, channels, paused, now, timeout, origin }) {
  /** When this request came in. */
  const asked = now();
  const dayAgo = () => now() - DAY;

  /** @param {Response} response @returns {Promise<Heard>} */
  async function hear(response) {
    if (response.ok) return { video: await response.json() };
    if (response.status === 308) return { sent: Number(/-(\d+)$/.exec(response.headers.get("range") ?? "")?.[1] ?? -1) + 1 };
    if (response.status === 404 || response.status === 410) return { gone: true };
    throw await refusal(response);
  }

  /** @param {ChannelRow} channel */
  const talk = (channel) => ({
    /** @param {string} session @param {{ body: ReadableStream<Uint8Array>, from: number, length: number, total: number, type: string, signal: AbortSignal }} piece */
    async send(session, { body, from, length, total, type, signal }) {
      const headers = { "Content-Type": type, "Content-Range": `bytes ${from}-${from + length - 1}/${total}` };
      return hear(await channels.youtube(channel).send(session, { method: "PUT", headers, body: sized(body, length), duplex: "half", redirect: "manual", signal, once: true }));
    },
    /** How much of the film has arrived. @param {string} session @param {number} total */
    async ask(session, total) {
      return hear(await channels.youtube(channel).send(session, { method: "PUT", headers: { "Content-Range": `bytes */${total}` }, body: new Uint8Array(0), redirect: "manual", signal: timeout(QUESTION) }));
    },
  });

  /** A film that arrives after its time would be public at that very moment, in the middle of the night if need be. @param {UploadRow} row */
  function checkTime(row) {
    if (row.publish_at && row.publish_at <= now()) throw new Problem("too-late", "올리는 동안 공개 시각이 지났습니다. 새 시각으로 다시 예약해 주세요.");
  }

  /** Whether the person still wants films to go out. Asked before every piece. @param {ChannelRow} channel */
  async function stopped(channel) {
    if (!(await store.channels.one(channel.id))) throw new Problem("no-such-channel", CHANNEL_GONE, 404);
    return paused();
  }

  /** @param {Grip} grip @param {number} size @param {string} type @param {AbortSignal} signal */
  async function openSession({ row, channel, save }, size, type, signal) {
    if (!(await store.uploads.mayOpen(row.id, row.held_by, { since: dayAgo(), most: SESSIONS_A_DAY }))) {
      await save();
      throw new Problem("enough-today", "오늘은 유튜브에 업로드를 더 시작할 수 없습니다. 내일 다시 주문해 주세요.", 409);
    }
    const session = await channels.youtube(channel).open(JSON.parse(row.body), { size, type, notify: row.notify === 1, signal });
    // Written down before the first byte is sent, so that whoever comes next finds this session.
    await save({ state: "sending", session: await vault.seal(session, `session:${row.id}`), size, type, sent: 0 });
    return session;
  }

  /** What became of the order's time or visibility, where YouTube did something else. @param {UploadRow} row @param {any} status */
  function surprise(row, status = {}) {
    if (row.publish_at) {
      if (Date.parse(status.publishAt ?? "") === row.publish_at) return null;
      if (status.privacyStatus !== "public") return "유튜브가 공개 시각을 받지 않아 비공개로 올라갔습니다. 시각을 다시 정해 주세요.";
      return row.publish_at <= now() ? "공개 시각이 막 지난 뒤에 도착해 바로 공개됐습니다." : "유튜브가 공개 시각을 받지 않고 바로 공개했습니다. 유튜브에서 확인해 주세요.";
    }
    const wanted = JSON.parse(row.body).status?.privacyStatus;
    return status.privacyStatus && wanted && status.privacyStatus !== wanted ? "유튜브가 주문과 다른 공개 상태로 올렸습니다. 유튜브에서 확인해 주세요." : null;
  }

  /** YouTube has the whole film. @param {Grip} grip @param {any} video */
  async function arrived({ row, save }, video) {
    await save({ state: "sent", video: String(video.id), sent: row.size ?? 0, unsure: 0, session: null, source: null, note: surprise(row, video.status), tries: 0 });
    await store.log.add(now(), row.publish_at ? "예약" : "업로드", row.channel, row.title);
  }

  /**
   * A session that YouTube has forgotten may have finished first. Then the film is among the
   * newest ones, and sending it again would make a second copy. One without a time counts too, if
   * there is none with the right one: YouTube drops the time of a film that came late.
   * @param {UploadRow} row @param {ChannelRow} channel
   */
  async function lookForLost(row, channel) {
    const youtube = channels.youtube(channel);
    const videos = (await youtube.videos(await youtube.newest(channel.playlist, 20), "snippet,status")).filter(({ snippet = {} }) => snippet.title === row.title && Date.parse(snippet.publishedAt ?? "") >= row.added_at - MINUTE);
    // Another upload may have the same title. Its film is not this one's.
    const others = (await store.uploads.ofVideos(videos.map((video) => video.id))).filter(({ id }) => id !== row.id).map(({ video }) => video);
    const timeOf = (/** @type {any} */ video) => (video.status?.publishAt ? Date.parse(video.status.publishAt) : null);
    const free = videos.filter((video) => !others.includes(video.id));
    return free.find((video) => timeOf(video) === row.publish_at) ?? free.find((video) => timeOf(video) === null);
  }

  /** Whether YouTube still has a video that had arrived. Both of its lists have to agree that it is gone. @param {UploadRow} row @param {ChannelRow} channel */
  async function stillThere(row, channel) {
    const [youtube, id] = [channels.youtube(channel), /** @type {string} */ (row.video)];
    const [video] = await youtube.videos([id], "snippet,status,processingDetails");
    if (video) return shapeOf(video).status !== "failed";
    // A new one can take a moment to appear.
    return (row.state === "sent" && now() - row.changed_at < 10 * MINUTE) || (await youtube.newest(channel.playlist, 50)).includes(id);
  }

  /** Whether YouTube has not said for a day if it has the film. @param {UploadRow} row */
  const isUnheard = (row) => row.unsure > 0 && now() - row.unsure > DAY;

  /** What is known about an upload that was begun earlier. @param {Grip} grip @returns {Promise<{ session: string | null, sent: number, over: boolean }>} */
  async function resume(grip) {
    const { row, channel, save } = grip;
    if (!row.session || !row.size) return { session: null, sent: 0, over: false };
    const session = await vault.open(row.session, `session:${row.id}`);
    const heard = await talk(channel).ask(session, row.size);
    const video = heard.video ?? (heard.gone ? await lookForLost(row, channel) : null);
    if (video) {
      await arrived(grip, video);
      return { session: null, sent: row.sent, over: true };
    }
    const waited = now() - row.unsure;
    const sent = heard.sent ?? 0;
    // Every byte is there, or the film may only be missing from a list that is behind.
    if (sent >= row.size || (heard.gone && waited < BEHIND.list)) throw new Problem("unsure", UNSURE, 503);
    const known = row.unsure && (heard.gone || waited >= BEHIND.session) ? { unsure: 0, note: isOver(row) ? NOT_THERE : null } : {};
    if (heard.gone) {
      await save({ session: null, sent: 0, ...known });
      return { session: null, sent: 0, over: false };
    }
    // More has arrived since the last look, so the line is slow and not dead.
    await save({ sent, ...known, ...(sent > row.sent ? { tries: 0 } : {}) });
    return { session, sent, over: false };
  }

  /**
   * Sends one piece. Before the last one goes off it is written down that the film may have arrived:
   * should the answer get lost, or say only that every byte is there or that the session is over,
   * nobody may take the upload for a failed one, or begin it anew, until YouTube has had its time.
   * @param {Grip} grip @param {string} session @param {{ body: ReadableStream<Uint8Array>, from: number, length: number, total: number, type: string, signal: AbortSignal }} piece
   */
  async function sendPiece({ row, channel, save }, session, piece) {
    const last = piece.from + piece.length >= piece.total;
    if (last) await save({ unsure: now() });
    try {
      const heard = await talk(channel).send(session, piece);
      if ((heard.sent ?? 0) >= piece.total || (heard.gone && row.unsure)) throw new Problem("unsure", UNSURE, 503);
      return heard;
    } catch (error) {
      if (last) await save({ unsure: now() });
      throw error;
    }
  }

  /** Fetches the film and sends it, piece by piece. @param {Grip} grip */
  async function carry(grip) {
    const { row, channel, times, save } = grip;
    const started = now();
    const address = await vault.open(/** @type {string} */ (row.source), `source:${row.id}`);
    let { session, sent, over } = await resume(grip);
    for (let pieces = 0; !over && pieces < PIECES && now() - started < SPEND; pieces += 1) {
      if (await stopped(channel)) return save({ note: PAUSED });
      checkTime(row);
      // From here on the hold is good for longer than anything this piece can take, also when writing that down takes long.
      const signal = timeout(times.piece);
      await save();
      const piece = await pieceOf(fetch, address, sent, PIECE, signal);
      const other = session && row.size && piece.total !== row.size;
      if (other || (piece.whole && sent > 0)) {
        // The file behind the link has changed, or it cannot be read from the middle: once more from the start.
        void piece.body.cancel().catch(() => {});
        if (row.unsure) throw new Problem("unsure", UNSURE, 503);
        [session, sent] = [null, 0];
        await save({ session, sent, size: null });
        continue;
      }
      session ??= await openSession(grip, piece.total, piece.type, signal).catch((error) => {
        void piece.body.cancel().catch(() => {});
        throw error;
      });
      const heard = await sendPiece(grip, session, { ...piece, from: sent, signal });
      if (heard.video) return arrived(grip, heard.video);
      if (heard.gone) {
        [session, sent] = [null, 0];
        await save({ session, sent });
        continue;
      }
      await save({ unsure: 0 });
      if ((heard.sent ?? 0) <= sent) throw new Problem("no-progress", "유튜브가 영상을 받지 않고 있습니다. 잠시 뒤 이어서 올립니다.", 503);
      sent = /** @type {number} */ (heard.sent);
      await save({ sent, tries: 0, note: null });
    }
  }

  /** The film is there: wait until YouTube has worked on it, then set the thumbnail. @param {Grip} grip */
  async function settle({ row, channel, save }) {
    const youtube = channels.youtube(channel);
    const [video] = await youtube.videos([/** @type {string} */ (row.video)], "snippet,status,processingDetails");
    if (!video) {
      if (!(await stillThere(row, channel))) await save({ state: "failed", picture: null, note: VIDEO_GONE });
      return;
    }
    const { status, trouble } = shapeOf(video);
    if (status === "failed") {
      await save({ state: "failed", picture: null, note: `유튜브가 영상을 받지 않았습니다: ${trouble}` });
      return;
    }
    const worked = video.status?.uploadStatus === "processed" || ["succeeded", "terminated"].includes(video.processingDetails?.processingStatus);
    if (!worked || (row.picture && (await stopped(channel)))) return;
    let note = row.note;
    if (row.picture) {
      try {
        const { bytes, type } = await pictureOf(fetch, await vault.open(row.picture, `picture:${row.id}`), timeout(QUESTION));
        await youtube.setPicture(video.id, bytes, type);
      } catch (error) {
        if (passing(error) && row.tries < TRIES) throw error;
        note = [note, `썸네일은 넣지 못했습니다: ${error instanceof Error ? error.message : error}`].filter(Boolean).join(" ");
      }
    }
    await save({ state: "done", picture: null, note });
  }

  /** @param {Grip} grip @param {unknown} error */
  async function stumble({ row, channel, save }, error) {
    const words = error instanceof Problem ? error.message : "연결이 잠시 끊겼습니다. 이어서 올립니다.";
    const tries = row.tries + 1;
    // It was only asked how one that is over stands on YouTube.
    if (isOver(row)) return;
    // The film is safe on YouTube by then: only its thumbnail or its last check is missing. That can wait for tomorrow.
    if (row.video && error instanceof Problem && error.code === "quotaExceeded") return;
    if (row.video) return save(passing(error) && tries < TRIES ? { tries } : { state: "done", picture: null, note: [row.note, words].filter(Boolean).join(" ") });
    // Whoever hears "failed" orders the film once more. As long as it may be there, that is not said: for a day.
    const unheard = channel && isUnheard(row);
    if (row.unsure && channel && !unheard) return save({ tries, note: passing(error) ? UNSURE : `영상을 끝까지 보냈지만 도착했는지 확인하지 못하고 있습니다: ${words}` });
    if (passing(error) && tries < TRIES && !unheard) return save({ tries, note: words });
    // The session is kept: the same order again goes on from there.
    const note = unheard ? UNHEARD : words;
    await save({ state: "failed", source: null, note });
    await store.log.add(now(), "업로드 실패", row.channel, `${row.title}: ${note}`);
  }

  /** @param {string} id @returns {Promise<UploadRow>} */
  async function one(id) {
    const row = await store.uploads.one(id);
    if (!row) throw new Problem("no-such-upload", "그 업로드를 찾지 못했습니다.", 404);
    return row;
  }

  /**
   * Takes an upload for this call alone, does something with it, and lets go. Nothing is done while
   * another call has it, or with one that is over.
   * @param {string} id @param {(grip: Grip) => Promise<unknown>} act @param {{ times?: typeof FETCHED, over?: boolean, orphan?: boolean }} [options] `over`: also with one that is over. `orphan`: also without its channel.
   * @returns {Promise<UploadRow>} How it stands afterwards.
   */
  async function hold(id, act, { times = FETCHED, over = false, orphan = false } = {}) {
    const before = await one(id);
    if (!over && isOver(before)) return before;
    const who = randomKey();
    if (!(await store.uploads.hold(id, who, now(), now() + times.hold))) return before;
    const row = await one(id);
    /** @param {Partial<UploadRow>} [change] */
    const save = async (change = {}) => {
      if (!(await store.uploads.change(id, who, { ...change, held_until: now() + times.hold }, now()))) throw new Lost();
      Object.assign(row, change);
    };
    try {
      // It may have been given up for another order a moment ago.
      if (!over && isOver(row)) return row;
      const channel = await store.channels.one(row.channel);
      const grip = /** @type {Grip} */ ({ row, channel, times, save });
      try {
        if (!channel && !orphan) throw new Problem("no-such-channel", CHANNEL_GONE, 404);
        await act(grip);
      } catch (error) {
        if (error instanceof Lost) throw error;
        if (!(error instanceof Problem)) console.warn("upload interrupted", error instanceof Error ? error.message : error);
        await stumble(grip, error);
      }
    } catch (error) {
      if (!(error instanceof Lost)) throw error;
    } finally {
      await store.uploads.release(id, who);
    }
    return one(id);
  }

  /** How long until another call can take it, at the latest. @param {UploadRow} row */
  const wait = (row) => `${Math.max(1, Math.ceil((row.held_until - now()) / MINUTE))}분`;

  /** Goes on with an upload as far as one call can. @param {string} id */
  const work = (id) =>
    hold(id, async (grip) => {
      if (grip.row.source && !grip.row.video) await carry(grip);
      else if (grip.row.unsure && !(await resume(grip)).over && grip.row.unsure) throw new Problem("unsure", UNSURE, 503);
      if (grip.row.state === "sent") await settle(grip);
    });

  /**
   * Whether an upload can be given up for another order, and gives it up. With `ask` it only finds out.
   * YouTube is asked first: its last answer may have been lost, and a video that had arrived may have
   * been deleted. "there": YouTube has the film, or nobody can say that it does not. "busy": another
   * call is sending it right now. "unsure": YouTube did not say.
   * @param {UploadRow} upload @param {{ ask?: boolean }} [options] @returns {Promise<"free" | "there" | "busy" | "unsure">}
   */
  async function giveWay(upload, { ask = false } = {}) {
    /** @type {"free" | "there" | "busy" | "unsure"} */
    let way = "busy";
    /** @param {Grip} grip */
    const act = async (grip) => {
      const { row, channel, save } = grip;
      // Another order has taken its place in the meantime. That one is not meant.
      if (row.turn !== upload.turn) return;
      if (!channel) {
        // Its channel has been taken out, and nobody can ask or send there any more. What may be there keeps its name.
        way = row.unsure || (row.video && row.state !== "failed") ? "there" : "free";
        if (way === "free" && !ask && row.state !== "failed") await save({ state: "failed", source: null, picture: null, note: CHANNEL_GONE });
        return;
      }
      way = "unsure";
      // After a day without an answer the person was told to look for the film. Then the word of another order counts.
      const unheard = row.state === "failed" && isUnheard(row);
      let there = false;
      try {
        there = row.video ? await stillThere(row, channel) : (await resume(grip)).over;
      } catch (error) {
        if (!unheard || error instanceof Lost) throw error;
      }
      // It is not there yet, but it may be in a moment.
      if (!there && row.unsure && !unheard) return;
      // One that had been given up as lost has turned up again.
      if (there && row.state === "failed") await save({ state: "sent", note: null });
      if (!there && !ask && (row.state !== "failed" || row.unsure)) await save({ state: "failed", unsure: 0, source: null, picture: null, note: row.video ? VIDEO_GONE : "같은 영상을 다시 주문해서 이 업로드는 그만뒀습니다." });
      way = there ? "there" : "free";
    };
    await hold(upload.id, act, { over: true, orphan: true });
    return way;
  }

  /** The upload that stands in the way of an order. @param {UploadRow} row */
  const factsOf = (row) => ({ upload_id: row.id, channel_id: row.channel, video_id: row.video });

  /** Why an order cannot take the place of the one with the same name. @param {"there" | "busy" | "unsure"} way @param {UploadRow} before @param {ChannelRow} channel */
  async function refuseChange(way, before, channel) {
    if (way === "busy") return new Problem("busy", `이 영상을 지금 보내는 중이라 새 주문으로 바꾸지 못했습니다. ${wait(before)} 뒤 다시 주문해 주세요.`, 409);
    if (way === "unsure") return new Problem("unsure", "먼저 보낸 영상이 유튜브에 도착했는지 확인하지 못했습니다. 두 번 올라가지 않도록 아직 보내지 않았으니 1분 뒤 다시 주문해 주세요.", 503);
    const facts = factsOf(before);
    if (before.channel === channel.id) return new Problem("already-up", "이 이름(upload_id)으로 주문한 영상이 이미 유튜브에 있어, 바뀐 주문은 반영하지 않았습니다. 내용이나 시각은 update_video로 바꾸고, 다른 영상이라면 새 upload_id로 주문해 주세요.", 409, facts);
    const other = await store.channels.one(before.channel);
    return new Problem("already-up", `이 이름(upload_id)으로 주문한 영상은 이미 ${other ? `'${other.title}' 채널` : "다른 채널"}에 올라가 있습니다. '${channel.title}' 채널에는 올리지 않았습니다. 여기에도 올리려면 새 upload_id로 주문해 주세요.`, 409, facts);
  }

  /** What there is to do now for a started upload: carry on, or tell the caller where to send the file. @param {UploadRow} row @returns {Promise<{ row: UploadRow, put?: string }>} */
  async function goOn(row) {
    // One that ended while its film may be there: now YouTube may be able to say.
    if (row.state === "failed" && row.unsure) {
      await giveWay(row, { ask: true });
      row = await one(row.id);
    }
    const after = row.source || row.unsure || row.state === "sent" ? await work(row.id) : row;
    if (after.source || after.unsure || (after.state !== "waiting" && after.state !== "sending")) return { row: after };
    const key = randomKey();
    await store.keys.add(await fingerprint(key), "push", now() + 2 * HOUR, { upload: after.id, turn: after.turn, asked });
    return { row: after, put: `${origin}/push/${key}` };
  }

  return {
    one,
    goOn,

    /**
     * Starts an upload. The same order again finds the one that was started, so a repeated call never
     * puts a second copy on the channel. A changed order under the same name takes the place of one
     * that has not arrived, and is refused in words after that.
     * @param {Order} order
     * @returns {Promise<{ row: UploadRow, put?: string }>}
     */
    async begin(order) {
      const channel = await channels.find(order.channel);
      const { resource, title, at } = describe(order);
      const source = order.video_link ? addressOf(order.video_link) : null;
      const picture = order.thumbnail_link ? addressOf(order.thumbnail_link) : null;
      const id = order.upload_id?.trim() || (await fingerprint(JSON.stringify([channel.id, source, title, at]))).slice(0, 22);
      if (!/^[\w.:-]{6,80}$/.test(id)) throw new Problem("bad-id", "upload_id는 영문, 숫자, . : _ - 로 6자에서 80자까지 쓸 수 있습니다.");
      const [body, notify] = [JSON.stringify(resource), order.notify_subscribers === false ? 0 : 1];
      const wish = await fingerprint(JSON.stringify([channel.id, body, source, picture, notify]));
      const allowance = { since: dayAgo(), most: FILMS_A_DAY };
      /** @type {NewUpload} */
      const wanted = {
        id,
        turn: randomKey(),
        wish,
        channel: channel.id,
        title,
        publish_at: at,
        body,
        notify,
        source: source && (await vault.seal(source, `source:${id}`)),
        picture: picture && (await vault.seal(picture, `picture:${id}`)),
        added_at: now(),
      };

      /** Everything that can speak against carrying it out. @param {{ ask?: boolean }} [options] */
      const check = async (options) => {
        if (at !== null) checkAhead(at, now());
        if ((await store.uploads.countOthers(id, allowance.since)) >= allowance.most) throw new Problem("enough-today", `하루에 ${FILMS_A_DAY}편까지만 올립니다. 내일 이어서 올려 주세요.`, 409);
        const twin = await store.uploads.twin(wanted, allowance);
        const way = twin ? await giveWay(twin, options) : "free";
        if (twin && way === "unsure") throw await refuseChange(way, twin, channel);
        if (twin && way !== "free") throw new Problem("twin", "같은 제목과 시각의 영상이 이미 있습니다. 두 번 올리지 않았습니다.", 409, factsOf(await one(twin.id)));
      };

      // What was read may be out of date a moment later, when the same film is ordered twice at once.
      // Then the step that would change something does nothing, and everything is looked at again.
      for (let look = 0; look < 4; look += 1) {
        const before = await store.uploads.one(id);
        const same = before?.wish === wish;
        if (before && same && !isOver(before)) return goOn(before);
        // Nothing that is on its way is given up for an order that is refused in the end. So first it is only asked.
        if (before && !same) await check({ ask: true });
        if (before) {
          const way = await giveWay(before);
          const after = await one(id);
          if (after.turn !== before.turn) continue;
          if (same && (way === "there" || (way !== "free" && after.state === "done"))) return goOn(after);
          if (way !== "free") throw await refuseChange(way, after, channel);
        }
        await check();
        if (await (before ? store.uploads.renew(await one(id), wanted, allowance) : store.uploads.add(wanted, allowance))) return goOn(await one(id));
      }
      throw new Problem("busy", "같은 영상을 여러 곳에서 동시에 주문하고 있습니다. 잠시 뒤 다시 주문해 주세요.", 409);
    },

    /**
     * A film, or a piece of one, sent here by the caller.
     * @param {string} key @param {Request} request
     */
    async receive(key, request) {
      const found = await store.keys.one(await fingerprint(key), "push");
      const upload = found && found.until > now() ? await store.uploads.one(found.data.upload) : null;
      // An address belongs to one order. A newer one under the same name is given its own.
      const turn = found?.data.turn;
      // Nor does it outlive the connection it was asked over, even if that ended in the middle of the answer.
      const closed = !upload || upload.turn !== turn || found?.data.asked <= Number((await store.settings.get("forgotten_at")) ?? 0);
      if (closed) throw new Problem("closed", "이 업로드 주소는 없거나 만료됐습니다.", 404);
      if (await paused()) throw new Problem("paused", PAUSED, 409);
      const length = Number(request.headers.get("content-length") ?? 0);
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(request.headers.get("content-range") ?? "");
      const [from, last, total] = range ? range.slice(1).map(Number) : [0, length - 1, length];
      if (!request.body || !length || from === undefined || last === undefined || !total || last - from + 1 !== length || last >= total) {
        throw new Problem("bad-piece", "Send the file as the request body, with Content-Length, and Content-Range for a piece of it.");
      }
      if (upload.size && upload.size !== total) throw new Problem("other-file", "앞에서 보낸 파일과 크기가 다릅니다.", 409);
      const body = /** @type {ReadableStream<Uint8Array>} */ (request.body);
      const label = request.headers.get("content-type") ?? "";
      const type = /^video\/[\w.+-]{1,60}$/.test(label) ? label : "application/octet-stream";
      let taken = false;
      const after = await hold(
        upload.id,
        async (grip) => {
          taken = true;
          const { row, times, save } = grip;
          // The film has arrived, and only the answer was lost: the caller learns it now, and nothing is sent again.
          if (row.video || row.turn !== turn) return;
          let { session, sent, over } = await resume(grip);
          if (over || from !== sent || (row.size && row.size !== total)) return;
          checkTime(row);
          const signal = timeout(times.piece);
          await save();
          session ??= await openSession(grip, total, type, signal);
          const heard = await sendPiece(grip, session, { body, from, length, total, type, signal });
          if (heard.video) await arrived(grip, heard.video);
          else await save({ sent: heard.sent ?? 0, unsure: 0, tries: 0, note: null });
        },
        { times: PUSHED },
      );
      if (!taken && !isOver(after)) throw new Problem("busy", `다른 요청이 이 영상을 보내는 중입니다. ${wait(after)} 안에 끝나니 get_upload로 확인해 주세요.`, 409);
      return after;
    },

    /** Finishes films that YouTube has, or may have. Sends nothing. @param {number} most */
    async tidy(most) {
      const open = (await store.uploads.open(now())).filter((row) => (row.state === "sent" || row.unsure) && row.held_until <= now());
      for (const { id } of open.slice(0, most)) {
        await hold(id, async (grip) => {
          if (grip.row.unsure) await resume(grip);
          if (grip.row.state === "sent") await settle(grip);
        });
      }
    },
  };
}
