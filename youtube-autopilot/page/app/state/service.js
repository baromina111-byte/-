/**
 * Keeps the store current and does what the person asks for. Reading runs by itself, one
 * connector after another so that permission questions never overlap; writing only follows a press.
 */
import { batch, effect } from "@preact/signals-core";
import { createAsk, fitting } from "../connectors/ask.js";
import { calendarQueries, createBuffer, readAccount, readChannels, readPosts } from "../connectors/buffer.js";
import { answersIn, asConnectorError, ConnectorError, createCaller, explain } from "../connectors/call.js";
import { createDrive } from "../connectors/drive.js";
import { createSheets } from "../connectors/sheets.js";
import { createTasks } from "../connectors/tasks.js";
import { createYouTube, QUERIES, readDirect, readVideos } from "../connectors/youtube.js";
import { readBudget } from "../domain/budget.js";
import { draftOf } from "../domain/planner.js";
import { STATUS } from "../domain/record.js";
import { shownTitle, withParticle } from "../domain/text.js";
import { DAY, dayOf, HOUR, MINUTE, sayMoment } from "../domain/time.js";
import { cancelJob, newJob, runJob, SILENT } from "./publish.js";
import { createStorage } from "./storage.js";

/** @import { Channel, Post, PostSettings, Rule, Translation, Video } from "../domain/types.js" */
/** @import { Job, Tools } from "./publish.js" */
/** @import { Source, Store } from "./store.js" */

/** After these, what was shown may no longer be shown. */
const DENIALS = new Set(["needs_reauth", "server_not_connected", "server_not_found", "selection_required", "blocked_by_policy", "approval_required", "not_in_manifest", "not_granted", "capability_disabled", "held_export"]);
/** The direct connection is not there, or not any more. */
const ABSENT = new Set(["server_not_connected", "server_not_found", "not_in_manifest"]);
/** Someone who comes back to the page finds it no older than this. */
const GLANCE = 10 * MINUTE;
const LOG_LENGTH = 80;
const LEASE = "locks/jobs";

/** @typedef {ReturnType<typeof createService>} Service */

/**
 * @param {Store} store
 * @param {object} tools
 * @param {any} tools.mcp
 * @param {any} tools.db
 * @param {any} tools.sample
 * @param {() => number} [tools.now]
 * @param {(ms: number) => Promise<void>} [tools.sleep]
 * @param {() => number} [tools.random]
 */
export function createService(store, { mcp, db, sample, now = Date.now, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), random = Math.random }) {
  const storage = createStorage(db, { sleep, random });
  const call = createCaller(mcp, {
    sleep,
    random,
    overhear(server, result) {
      const budget = server === "Buffer" ? readBudget(answersIn(result), result?.cache?.storedAt ?? now()) : null;
      if (budget && budget.at >= (store.budget.value?.at ?? 0)) store.budget.value = budget;
    },
  });
  const buffer = createBuffer(call);
  const youtube = createYouTube(call);
  const sheets = createSheets(call);
  const drive = createDrive(call);
  const tasks = createTasks(call);
  const ask = createAsk(sample);
  /** @type {(() => void)[]} */
  const stops = [];
  /** Names a job or this visit, in letters that read well in a sheet. */
  const newId = () => Math.floor(random() * 36 ** 5).toString(36).padStart(5, "0");
  const holder = `visit-${newId()}${newId()}`;

  // ---------------------------------------------------------------- reading

  /**
   * Joins the answers of one connector into one state.
   * @param {import("@preact/signals-core").Signal<Source>} source
   * @param {string} [main] The answer whose age is shown; without it, the oldest one.
   */
  function gauge(source, main) {
    /** @type {Map<string, Source>} */
    const parts = new Map();
    return (/** @type {string} */ name, /** @type {Source} */ part) => {
      parts.set(name, part);
      const all = [...parts.values()];
      const times = all.flatMap((item) => (item.at === null ? [] : [item.at]));
      const at = main ? (parts.get(main)?.at ?? null) : times.length ? Math.min(...times) : null;
      const bad = all.find((item) => item.phase === "error");
      source.value = bad ? { ...bad, at } : { phase: all.some((item) => item.phase === "loading") ? "loading" : "ok", error: null, at, ask: null };
    };
  }

  /**
   * Keeps one answer current. `first` resolves at the first news, good or bad; `again` asks anew.
   * @param {ReturnType<typeof gauge>} report @param {string} name
   * @param {[server: string, tool: string, ...inputs: unknown[]]} query  Each further input asks for less, for when an answer was too large.
   * @param {(result: unknown, at: number) => void} take
   * @param {number} fresh  A stored answer younger than this is good enough at the start.
   * @returns {{ first: Promise<void>, again: () => Promise<void> }}
   */
  function live(report, name, [server, tool, ...inputs], take, fresh) {
    let [size, turn, retried] = [0, 0, false];
    let heard = () => {};
    let stop = () => {};
    const first = new Promise((/** @type {(value: void) => void} */ done) => {
      heard = done;
    });
    const start = () => {
      stop = call.watch(server, tool, inputs[size], hear, { fresh, keep: 7 * DAY });
    };
    /** @param {{ result?: any, error?: ConnectorError }} event */
    function hear({ result, error }) {
      if (error?.code === "response_too_large" && size < inputs.length - 1) {
        size += 1;
        stop();
        start();
        return;
      }
      batch(() => {
        let problem = error;
        if (result) {
          const at = result.cache?.storedAt ?? now();
          try {
            take(result, at);
            retried = false;
            report(name, { phase: "ok", error: null, at, ask: null });
          } catch (cause) {
            problem = asConnectorError(cause, server);
          }
        }
        if (problem) {
          if (DENIALS.has(problem.code)) take(null, 0);
          report(name, { phase: "error", error: { code: problem.code, ...explain(problem) }, at: null, ask: () => void again() });
          if (problem.retryable && !retried) {
            retried = true;
            void sleep((problem.waitMs || 3000) + random() * 1500).then(again);
          }
        }
      });
      heard();
    }
    async function again() {
      const mine = (turn += 1);
      report(name, { phase: "loading", error: null, at: null, ask: null });
      /** @type {Parameters<typeof hear>[0]} */
      let news;
      try {
        news = { result: await call.read(server, tool, inputs[size], { refresh: true, keep: 7 * DAY }) };
      } catch (error) {
        news = { error: asConnectorError(error, server) };
      }
      if (mine === turn) hear(news);
    }
    report(name, { phase: "loading", error: null, at: null, ask: null });
    start();
    stops.push(() => stop());
    return { first, again };
  }

  const reportBuffer = gauge(store.sources.buffer, "ahead");
  const reportYouTube = gauge(store.sources.youtube);
  const reportSheets = gauge(store.sources.sheets);

  /** What is read from Buffer. Each of these costs one request, so each has its own pace. @type {Partial<Record<"account" | "ahead" | "sent" | "channels", ReturnType<typeof live>>>} */
  const fromBuffer = {};
  let sentAt = 0;

  async function readBuffer() {
    let organization = "";
    const account = live(reportBuffer, "account", ["Buffer", "get_account", {}], (result) => {
      const next = result ? readAccount(result) : null;
      store.account.value = next;
      if (!next || organization === next.organizationId) return;
      organization = next.organizationId;
      const { ahead, sent } = calendarQueries(organization);
      fromBuffer.ahead = live(reportBuffer, "ahead", ["Buffer", "list_posts", ahead], (answer, at) => {
        store.aheadAnswer.value = answer;
        settleChanges("", at);
      }, 2 * MINUTE);
      // Buffer counts the views once a day.
      fromBuffer.sent = live(reportBuffer, "sent", ["Buffer", "list_posts", ...sent], (answer, at) => {
        store.sentAnswer.value = answer;
        sentAt = at;
      }, 3 * HOUR);
      fromBuffer.channels = live(reportBuffer, "channels", ["Buffer", "list_channels", { organizationId: organization }], (answer) => {
        store.bufferChannels.value = answer ? readChannels(answer) : null;
      }, 6 * HOUR);
    }, DAY);
    fromBuffer.account = account;
    await account.first;
    await Promise.all(Object.values(fromBuffer).map((part) => part.first));
  }

  /** Reads what is ahead once more, after a change. */
  const lookAhead = async () => fromBuffer.ahead?.again();

  /** The answer about the direct connection itself, and one for each channel's videos. @type {Map<string, ReturnType<typeof live>>} */
  const fromYouTube = new Map();

  /** Follows the videos of every directly connected channel, and keeps in mind that it is one. */
  async function followDirect() {
    for (const channel of store.directChannels.value) {
      const id = channel.youtubeId ?? "";
      if (channel.gone || fromYouTube.has(id)) continue;
      const reading = live(reportYouTube, id, [youtube.server, "list_videos", QUERIES.videos(id)], (answer, at) => {
        if (answer) readVideos(answer, channel.id, at);
        const next = new Map(store.videoAnswers.value);
        if (answer) next.set(id, answer);
        else next.delete(id);
        store.videoAnswers.value = next;
        settleChanges(channel.id, at);
      }, 5 * MINUTE);
      fromYouTube.set(id, reading);
    }
    await Promise.all([...fromYouTube.values()].map((part) => part.first));
    // Without this, a connection that breaks later would look like a channel that never had one.
    for (const { id, gone, youtubeId } of store.directChannels.value) {
      const saved = store.savedChannels.value ?? [];
      const known = saved.some((channel) => channel.id === id && channel.route === "youtube" && channel.youtubeId === youtubeId);
      if (saved.length && !gone && !known) await changeChannel(id, {}).catch(() => {});
    }
  }

  /**
   * The channels that are connected straight to YouTube. Not everyone has such a connection, so
   * Claude is not made to ask for it before the person has used it here, or presses for it.
   * @param {{ pressed?: boolean }} [how]
   */
  async function readYouTube({ pressed = false } = {}) {
    if (fromYouTube.has("channels")) return;
    if (!pressed && !store.directChannels.value.length && !(await youtube.isAllowed())) return;
    const direct = live(reportYouTube, "channels", [youtube.server, "list_channels", QUERIES.channels], (answer) => {
      store.direct.value = answer ? readDirect(answer) : null;
    }, 10 * MINUTE);
    fromYouTube.set("channels", direct);
    await direct.first;
    await followDirect();
    // A channel may join later, after a press or a new look.
    stops.push(
      effect(() => {
        if (store.directChannels.value.some((channel) => !channel.gone && !fromYouTube.has(channel.youtubeId ?? ""))) void Promise.resolve().then(followDirect);
      }),
    );
  }

  /** @param {Channel | null | undefined} channel */
  const lookAtVideos = async (channel) => fromYouTube.get(channel?.youtubeId ?? "")?.again();

  /** @type {Map<string, number>} */
  const looked = new Map();
  /**
   * Whether it is time for the page to look again. After a refusal only a press may ask.
   * @param {Source} source @param {string} name @param {number} wait
   */
  function isDue({ phase, error, at }, name, wait) {
    if (phase === "waiting" || phase === "loading" || (error && DENIALS.has(error.code))) return false;
    if (now() - Math.max(at ?? 0, looked.get(name) ?? 0) < wait) return false;
    looked.set(name, now());
    return true;
  }

  /** @type {Set<string>} */
  const watchedTabs = new Set();
  async function readSheets() {
    /** @type {Promise<void>[]} */
    const first = [];
    for (const channel of store.channels.value) {
      if (!channel.record || watchedTabs.has(channel.id)) continue;
      watchedTabs.add(channel.id);
      const { spreadsheetId, tab } = channel.record;
      const reading = live(reportSheets, channel.id, ["Google Sheets", "get_values", { spreadsheetId, range: sheets.range(tab) }], (answer) => {
        const next = new Map(store.sheetAnswers.value);
        if (answer) next.set(channel.id, sheets.rowsIn(answer));
        else next.delete(channel.id);
        store.sheetAnswers.value = next;
      }, MINUTE).first;
      // The first one may ask for permission; the others wait for that answer.
      if (!first.length) await reading;
      first.push(reading);
    }
    await Promise.all(first);
  }

  /** @param {{ refresh?: boolean }} [options] */
  async function readTasks({ refresh = false } = {}) {
    const ids = [...store.channels.value.flatMap((channel) => channel.makerTask ?? []), ...(store.settings.value.watchTasks ?? [])];
    const source = store.sources.tasks;
    if (!ids.length) {
      source.value = { phase: "ok", error: null, at: now(), ask: null };
      return;
    }
    source.value = { ...source.value, phase: "loading", error: null };
    try {
      const found = await tasks.find(ids, { refresh });
      batch(() => {
        store.tasks.value = found;
        source.value = { phase: "ok", error: null, at: now(), ask: null };
      });
    } catch (error) {
      source.value = { phase: "error", error: { code: asConnectorError(error, tasks.server).code, ...explain(error) }, at: source.value.at, ask: () => void readTasks({ refresh: true }) };
    }
  }

  /** Buffer's lists carry no titles. The few that no sheet knows are asked for once and remembered. */
  async function learnTitles() {
    if (store.pace.value === null) return;
    const missing = store.posts.value.filter((post) => post.via === "buffer" && post.title === null && now() - post.at < 45 * DAY).slice(-25);
    for (const { id } of missing) {
      try {
        const post = await buffer.post(id, store.channelIds.value, { fresh: HOUR });
        remember(post);
      } catch {
        break;
      }
    }
    if (missing.length) await saveKnown();
  }

  /** @param {Post} post */
  function remember(post) {
    if (post.title === null) return;
    store.known.value = { ...store.known.value, [post.id]: { title: post.title, link: post.link } };
  }

  async function saveKnown() {
    const alive = new Set(store.posts.value.filter((post) => post.via === "buffer").map((post) => post.id));
    const items = Object.fromEntries(Object.entries(store.known.value).filter(([id]) => alive.has(id)));
    await storage.save("memory/posts", { items }).catch(() => {});
  }

  /** Listens to the page's own memory. Resolves when all of it has answered. */
  function openMemory() {
    const source = store.sources.store;
    if (!storage.available) {
      store.savedChannels.value = [];
      source.value = { phase: "error", error: { code: "none", text: "이 화면에서는 설정과 기록을 저장할 수 없습니다.", fix: "retry" }, at: null, ask: null };
      return Promise.resolve();
    }
    source.value = { phase: "loading", error: null, at: null, ask: null };
    /** @param {string} path @param {(docs: import("./storage.js").Saved[], sure: boolean) => void} hear @returns {Promise<void>} */
    const listen = (path, hear) =>
      new Promise((heard) => {
        stops.push(
          storage.watch(
            path,
            (docs, sure) => {
              batch(() => hear(docs, sure));
              // Nothing found in a copy from an earlier visit does not mean that nothing is stored.
              if (sure || docs.length) heard();
            },
            (code) => {
              source.value = { phase: "error", error: { code, text: "설정과 기록을 읽지 못했습니다. 페이지를 다시 열어 주세요.", fix: "retry" }, at: null, ask: null };
              if (path === "channels") store.savedChannels.value ??= [];
              heard();
            },
          ),
        );
      });
    return Promise.all([
      listen("channels", (docs, sure) => {
        if (docs.length || sure) store.savedChannels.value = docs.map(({ id, data }) => ({ ...data, id }));
      }),
      listen("settings", (docs) => {
        store.settings.value = docs.find((doc) => doc.id === "main")?.data ?? {};
      }),
      listen("memory", (docs) => {
        const find = (/** @type {string} */ id) => docs.find((doc) => doc.id === id)?.data;
        store.known.value = { ...(find("posts")?.items ?? {}), ...store.known.value };
        store.log.value = find("log")?.lines ?? [];
        store.insight.value = find("insight") ?? null;
      }),
      listen("jobs", (docs) => {
        store.savedJobs.value = docs.map(({ data }) => data);
      }),
      listen("translations", (docs) => {
        store.translations.value = Object.fromEntries(docs.map(({ id, data }) => [id, data.items ?? []]));
      }),
    ]).then(() => {
      if (source.value.phase === "loading") source.value = { phase: "ok", error: null, at: now(), ask: null };
    });
  }

  // ---------------------------------------------------------------- writing

  /** @param {string} text @param {string | null} [channelId] */
  function writeLog(text, channelId = null) {
    store.log.value = [{ at: now(), text, channelId }, ...store.log.value].slice(0, LOG_LENGTH);
    void storage.save("memory/log", { lines: store.log.value }).catch(() => {});
  }

  /** When each change was made, and on which list it will appear: Buffer's (""), or a direct channel's own. @type {Map<string, { at: number, list: string }>} */
  const changed = new Map();
  /** Shows a change at once; the next answer from where the post is kept takes over. @param {Post} post @param {Partial<Post>} change */
  function show({ id, via, channelId }, change) {
    changed.set(id, { at: now(), list: via === "buffer" ? "" : channelId });
    store.changes.value = new Map(store.changes.value).set(id, { ...store.changes.value.get(id), ...change });
  }

  /** The posts as the last answer had them. @param {string} list @returns {Post[]} */
  function listedPosts(list) {
    if (!list) return store.aheadAnswer.value ? readPosts(store.aheadAnswer.value, store.channelIds.value) : [];
    const answer = store.videoAnswers.value.get(store.channelById.value.get(list)?.youtubeId ?? "");
    return answer ? readVideos(answer, list, now()) : [];
  }

  /** @type {Set<string>} */
  const settling = new Set();
  /**
   * A list may lag behind a change for a moment. A change stays on show until the list agrees
   * with it, or for a minute whatever the list says.
   * @param {string} list @param {number} at When the new answer was given.
   */
  function settleChanges(list, at) {
    const mine = [...store.changes.value.keys()].filter((id) => changed.get(id)?.list === list);
    if (!mine.length) return;
    const listed = new Map(listedPosts(list).map((post) => [post.id, post]));
    const left = new Map(
      [...store.changes.value].filter(([id, change]) => {
        if (!mine.includes(id)) return true;
        const since = at - (changed.get(id)?.at ?? 0);
        const post = listed.get(id);
        const agrees =
          post !== undefined &&
          (change.at === undefined || Math.abs(post.at - change.at) < MINUTE) &&
          (change.status === undefined || post.status === change.status) &&
          (change.text === undefined || post.text.trim() === change.text.trim());
        return since < 0 || (!agrees && since < MINUTE);
      }),
    );
    if (left.size !== store.changes.value.size) store.changes.value = left;
    if (settling.has(list) || !mine.some((id) => left.has(id))) return;
    settling.add(list);
    void sleep(MINUTE / 3).then(() => {
      settling.delete(list);
      return list ? lookAtVideos(store.channelById.value.get(list)) : lookAhead();
    });
  }

  /**
   * A write whose answer was cut off counts as done when a new look shows that it happened.
   * @param {() => Promise<void>} write @param {() => Promise<boolean>} happened
   */
  async function surely(write, happened) {
    try {
      await write();
    } catch (error) {
      if (!(error instanceof ConnectorError) || !error.unsure || !(await happened())) throw error;
    }
  }

  /** What can be done with a post, where it is kept. @param {Pick<Post, "id" | "via" | "channelId">} post */
  function holderOf({ id, via, channelId }) {
    const zone = store.zone.value;
    if (via === "buffer") {
      return {
        look: () => buffer.post(id, store.channelIds.value, { refresh: true }),
        move: (/** @type {number} */ at) => buffer.move(id, at, zone),
        rewrite: (/** @type {string} */ title, /** @type {string} */ text, /** @type {PostSettings} */ settings) => buffer.rewrite(id, title, text, settings),
        toDraft: () => buffer.toDraft(id),
        again: lookAhead,
      };
    }
    const channel = store.channelById.value.get(channelId);
    if (!channel) throw new Error("no channel");
    return {
      look: () => youtube.post(channel, id),
      move: (/** @type {number} */ at) => youtube.move(channel, id, at, zone),
      rewrite: (/** @type {string} */ title, /** @type {string} */ text) => youtube.rewrite(channel, id, title, text),
      toDraft: () => youtube.toDraft(channel, id),
      again: () => lookAtVideos(channel),
    };
  }

  /** @param {Post} post @param {string} status */
  async function markRow(post, status) {
    const video = store.videos.value.find((item) => item.posted?.id === post.id);
    const record = video && store.channelById.value.get(video.channelId)?.record;
    if (!video || !record || video.status === status) return;
    const row = await sheets.find(record, { channelId: video.channelId, number: video.number, titles: [video.title] });
    await sheets.mark(record, row.row, { status });
  }

  /** @param {string | null} channelId */
  const nameOf = (channelId) => (channelId ? store.channelById.value.get(channelId)?.name : "") ?? "";
  /** @param {number} at */
  const say = (at) => sayMoment(at, store.zone.value, now());

  const posts = {
    /** The whole post with its settings, read now. @param {string} id */
    async open(id) {
      const { via, channelId } = store.posts.value.find((item) => item.id === id) ?? { via: /** @type {const} */ ("buffer"), channelId: "" };
      const post = await holderOf({ id, via, channelId }).look();
      if (via === "buffer") {
        remember(post);
        void saveKnown();
      }
      return post;
    },

    /** @param {Post} post @param {number} at */
    async move(post, at) {
      const wasDraft = post.status === "draft" || post.status === "approval";
      const holder = holderOf(post);
      await surely(
        () => holder.move(at),
        async () => {
          const found = await holder.look();
          return found.status === "scheduled" && Math.abs(found.at - at) < MINUTE;
        },
      );
      show(post, { at, status: "scheduled", error: null });
      writeLog(`"${shownTitle(post.title, post.text)}" 시각을 ${say(at)}로 바꿨습니다.`, post.channelId);
      void holder.again();
      if (wasDraft) await markRow(post, STATUS.scheduled);
    },

    /** @param {Post} post @param {{ title: string, text: string, settings: PostSettings }} words */
    async rewrite(post, { title, text, settings }) {
      const holder = holderOf(post);
      await surely(
        () => holder.rewrite(title, text, settings),
        async () => {
          const found = await holder.look();
          return found.title === title && found.text.trim() === text.trim();
        },
      );
      show(post, { title, text });
      writeLog(`"${shownTitle(title)}" 제목과 설명을 고쳤습니다.`, post.channelId);
      void holder.again();
      if (post.via !== "buffer") return;
      remember({ ...post, title });
      await saveKnown();
    },

    /** @param {Post} post */
    async toDraft(post) {
      const holder = holderOf(post);
      await surely(
        () => holder.toDraft(),
        async () => (await holder.look()).status === "draft",
      );
      show(post, { status: "draft" });
      writeLog(`"${shownTitle(post.title, post.text)}" 예약을 풀고 ${post.via === "youtube" ? "비공개로" : "초안으로"} 내렸습니다.`, post.channelId);
      void holder.again();
      await markRow(post, STATUS.draft);
    },

    /**
     * Writes the title and description in other languages and puts them on YouTube.
     * @param {Post} post As it was read just now, with what YouTube knows of its languages.
     * @param {string[]} codes @param {AbortSignal} signal
     * @returns {Promise<Post>} With its new translations.
     */
    async translate(post, codes, signal) {
      const channel = store.channelById.value.get(post.channelId);
      const items = fitting(await ask.translate({ title: post.title ?? "", text: post.text, codes }, signal));
      if (!channel || !items.length) throw new Error("empty");
      await youtube.translate(channel, post, items);
      writeLog(`"${shownTitle(post.title, post.text)}" 영상에 ${items.length}개 나라 말 제목을 넣었습니다.`, post.channelId);
      return youtube.post(channel, post.id);
    },
  };

  // ---------------------------------------------------------------- jobs

  let working = false;

  /** @param {Channel} channel @returns {Tools} */
  function toolsFor(channel) {
    const account = store.account.value ?? (channel.route === "youtube" ? { organizationId: "", zone: store.zone.value, limit: null } : null);
    if (!account) throw new ConnectorError("server_not_connected", "Buffer", "no account");
    let savedAt = now();
    /** @type {Job | null} */
    let last = null;
    const save = async (/** @type {Job} */ job) => {
      last = job;
      savedAt = now();
      await Promise.all([storage.save(`jobs/${job.id}`, job), storage.claim(LEASE, holder, SILENT)]);
    };
    return {
      buffer,
      youtube,
      ask,
      sheets,
      drive,
      account,
      channel,
      channelIds: store.channelIds.value,
      now,
      save,
      async sleep(ms) {
        await sleep(ms);
        // A sign of life while Buffer is still fetching the file.
        if (last && now() - savedAt > MINUTE / 2) await save({ ...last, changedAt: now() });
      },
    };
  }

  /** @param {Job} job */
  function tell(job) {
    store.liveJobs.value = new Map(store.liveJobs.value).set(job.id, job);
  }

  /**
   * @param {Job} job @param {(tools: Tools) => Promise<Job>} work
   * @returns {Promise<Job>}
   */
  async function alone(job, work) {
    const channel = store.channelById.value.get(job.channelId);
    if (!channel) throw new Error("no channel");
    if (working || !(await storage.claim(LEASE, holder, SILENT))) {
      throw new ConnectorError("busy", "이 앱", "다른 예약 작업이 진행 중입니다. 끝난 뒤 다시 눌러 주세요.");
    }
    working = true;
    try {
      return await work(toolsFor(channel));
    } catch (error) {
      const text = error instanceof ConnectorError ? explain(error).text : "진행 상황을 저장하지 못해 멈췄습니다. 다시 눌러 주세요.";
      /** @type {Job} */
      const stopped = { ...(store.liveJobs.value.get(job.id) ?? job), state: "stopped", trouble: { code: "storage", text }, changedAt: now() };
      tell(stopped);
      return stopped;
    } finally {
      working = false;
      void storage.claim(LEASE, holder, 1000);
      void (job.route === "youtube" ? lookAtVideos(channel) : lookAhead());
    }
  }

  const jobs = {
    /** @param {Parameters<typeof newJob>[0] extends infer O ? Omit<O, "id" | "now"> : never} order */
    prepare: (order) => newJob({ ...order, id: newId(), now: now() }),

    /** Starts a new job or goes on with one. @param {Job} job */
    async run(job) {
      const before = store.liveJobs.value.get(job.id);
      // Shown as running at once, before the first step has been stored.
      tell({ ...job, state: "running", trouble: null, changedAt: now() });
      let done;
      try {
        done = await alone(job, (tools) => runJob(job, tools, tell));
      } catch (error) {
        const live = new Map(store.liveJobs.value);
        if (before) live.set(job.id, before);
        else live.delete(job.id);
        store.liveJobs.value = live;
        throw error;
      }
      if (done.state === "done") {
        writeLog(`${nameOf(done.channelId)}에 "${shownTitle(done.title)}" 영상을 ${say(done.at)}로 예약했습니다.`, done.channelId);
        if (done.postId && done.route !== "youtube") store.known.value = { ...store.known.value, [done.postId]: { title: done.title, link: null } };
        await saveKnown();
        await tidyJobs();
      }
      return done;
    },

    /** @param {Job} job */
    async drop(job) {
      const done = await alone(job, (tools) => cancelJob(job, tools));
      if (done.state === "cancelled") {
        tell(done);
        writeLog(`"${shownTitle(done.title)}" 예약을 그만뒀습니다.`, done.channelId);
      }
      return done;
    },
  };

  async function tidyJobs() {
    const old = store.jobs.value.filter((job) => (job.state === "done" || job.state === "cancelled") && now() - job.changedAt > 14 * DAY);
    for (const job of old.slice(0, 20)) await storage.remove(`jobs/${job.id}`).catch(() => {});
  }

  // ---------------------------------------------------------------- sheets, tasks, settings

  /** @param {Video} video @returns {import("../domain/types.js").RecordRef} */
  function recordOf(video) {
    const record = store.channelById.value.get(video.channelId)?.record;
    if (!record) throw new Error("no record");
    return record;
  }

  /** @param {Video} video */
  const rowOf = (video) => sheets.find(recordOf(video), { channelId: video.channelId, number: video.number, titles: [video.title] });

  const records = {
    /** Puts a row back that a job left behind. @param {Video} video */
    async release(video) {
      const row = await rowOf(video);
      if (row.state !== "working") return;
      await sheets.mark(recordOf(video), row.row, { status: draftOf(row, store.channelById.value.get(video.channelId)) ? STATUS.draft : STATUS.waiting });
      writeLog(`"${shownTitle(video.title, video.topic)}" 상태를 대기로 되돌렸습니다.`, video.channelId);
    },

    /** Notes a video that was put on YouTube by hand. @param {Video} video @param {string} youtubeId @param {boolean} isPublic */
    async byHand(video, youtubeId, isPublic) {
      const row = await rowOf(video);
      await sheets.mark(recordOf(video), row.row, { posted: `youtube:${youtubeId}`, status: isPublic ? STATUS.published : STATUS.scheduled });
      writeLog(`"${shownTitle(video.title, video.topic)}" 영상을 직접 올린 것으로 적었습니다.`, video.channelId);
    },

    /** @param {Video} video */
    async hold(video) {
      const row = await rowOf(video);
      await sheets.mark(recordOf(video), row.row, { status: STATUS.held });
      writeLog(`"${shownTitle(video.title, video.topic)}" 영상을 보류했습니다.`, video.channelId);
    },

    /** @param {Video} video The row as it was before. */
    async unhold(video) {
      const row = await rowOf(video);
      await sheets.mark(recordOf(video), row.row, { status: video.status });
    },

    /** Leaves a topic for the next making task to read. @param {Channel} channel @param {{ title: string, why: string }} topic */
    async suggest(channel, { title, why }) {
      if (!channel.record) throw new Error("no record");
      await sheets.note(channel.record, ["다음 편 메모", dayOf(now(), store.zone.value), `앱에서 고름: ${title}`, why, "", "", "", STATUS.note]);
      writeLog(`다음 주제 "${title}"을 기록 시트에 적었습니다.`, channel.id);
    },
  };

  /** @param {string} channelId @param {Partial<Channel>} change */
  async function changeChannel(channelId, change) {
    const { savedChannels, channels } = store;
    const before = savedChannels.value;
    // Whether the connection works is not a setting.
    const shown = channels.value.map((channel) => ({ ...channel, problem: undefined, gone: undefined, trouble: undefined }));
    const unseen = (before ?? []).filter((channel) => !shown.some((item) => item.id === channel.id));
    const next = [...shown, ...unseen].map((channel) => (channel.id === channelId ? { ...channel, ...change } : channel));
    savedChannels.value = next;
    try {
      // Channels found in Buffer are only stored once the person changes one.
      for (const channel of before?.length ? next.filter((item) => item.id === channelId) : next) await storage.save(`channels/${channel.id}`, channel);
    } catch (error) {
      savedChannels.value = before;
      throw error;
    }
  }

  const automation = {
    /** @param {string} id @param {boolean} on */
    async turn(id, on) {
      await tasks.turn(id, on);
      const task = store.tasks.value.get(id);
      if (task) store.tasks.value = new Map(store.tasks.value).set(id, { ...task, on, next: on ? task.next : null });
      writeLog(`자동 작업 ${withParticle(task?.name ?? id, "을를")} ${on ? "켰습니다" : "껐습니다"}.`);
      await readTasks({ refresh: true });
    },

    /** @param {string} id */
    async runNow(id) {
      await tasks.runNow(id);
      writeLog(`자동 작업 ${withParticle(store.tasks.value.get(id)?.name ?? id, "을를")} 지금 실행했습니다.`);
    },

    reload: () => readTasks({ refresh: true }),

    /** @param {string} channelId @param {Rule | null} rule */
    setRule: (channelId, rule) => changeChannel(channelId, { rule }),

    /** Asks which channels are connected straight to YouTube. Resolves with whether there are any. */
    async findDirect() {
      const known = fromYouTube.get("channels");
      await (known ? known.again() : readYouTube({ pressed: true }));
      await followDirect();
      const { error } = store.sources.youtube.value;
      if (error && !ABSENT.has(error.code)) throw new ConnectorError(error.code, youtube.server, error.text);
      return store.directChannels.value.length > 0;
    },

    /** Takes a channel that has lost its connection out of this page, or back in. @param {string} channelId @param {boolean} hidden */
    async hide(channelId, hidden) {
      const name = store.channelById.value.get(channelId)?.name;
      await changeChannel(channelId, { hidden });
      if (hidden) writeLog(`${withParticle(name ?? channelId, "을를")} 이 앱에서 뺐습니다.`);
    },
  };

  const advice = {
    ...ask,
    /** @param {import("./store.js").SavedInsight} insight */
    async keepInsight(insight) {
      store.insight.value = insight;
      await storage.save("memory/insight", insight).catch(() => {});
    },
    /** @param {string} postId @param {Translation[]} items */
    async keepTranslations(postId, items) {
      store.translations.value = { ...store.translations.value, [postId]: items };
      await storage.save(`translations/${postId}`, { items }).catch(() => {});
    },
  };

  return {
    /** Starts reading. Resolves when every connector has answered or refused once. */
    async start() {
      store.abilities.value = { mcp: Boolean(mcp), db: Boolean(db), sample: Boolean(sample) };
      const memory = openMemory();
      if (!mcp) {
        const error = { code: "none", text: "이 화면에서는 Buffer와 구글에 연결할 수 없습니다. Claude 앱이나 claude.ai에서 열어 주세요.", fix: /** @type {const} */ ("connect") };
        for (const source of [store.sources.buffer, store.sources.youtube, store.sources.sheets, store.sources.tasks]) source.value = { phase: "error", error, at: null, ask: null };
        return;
      }
      await readBuffer();
      await Promise.race([memory, sleep(10_000)]);
      await readYouTube();
      await readSheets();
      await readTasks();
      await learnTitles();
      void memory.then(async () => {
        await readYouTube();
        await readSheets();
        if (store.sources.tasks.value.phase === "ok" && !store.tasks.value.size) await readTasks();
      });
    },

    /** Reads everything again by a press. What rarely changes is left alone when it is less than an hour old. */
    async refresh() {
      store.clock.value = now();
      const { account, ahead, sent, channels } = fromBuffer;
      const parts = !ahead ? [account] : now() - sentAt < HOUR ? [ahead, channels] : [ahead, channels, sent, account];
      await Promise.all([...[...parts, ...fromYouTube.values()].map((part) => part?.again()), call.forget("Google Sheets")]);
      await readTasks({ refresh: true });
      await learnTitles();
    },

    /**
     * Looks again by itself where it is time to. To be called while the page is in sight.
     * @param {{ back?: boolean }} [options] `back`: the person has just returned to the page.
     */
    look({ back = false } = {}) {
      if (!mcp || working) return;
      const [pace, moment] = [store.pace.value, now()];
      const { buffer: calendar, youtube: videos, sheets: records, tasks: routines } = store.sources;
      if (pace !== null && isDue(calendar.value, "buffer", back ? Math.min(pace, GLANCE) : pace)) {
        void (fromBuffer.ahead ?? fromBuffer.account)?.again();
        if (moment - sentAt > 6 * HOUR) void fromBuffer.sent?.again();
      }
      if (isDue(videos.value, "youtube", back ? GLANCE : HOUR / 2)) for (const part of fromYouTube.values()) void part.again();
      if (isDue(records.value, "sheets", GLANCE)) void call.forget("Google Sheets", "get_values");
      if (isDue(routines.value, "tasks", HOUR / 2)) void readTasks({ refresh: true });
    },

    stop() {
      for (const stop of stops.splice(0)) stop();
    },

    /** Reads the views by country of every directly connected channel. */
    async audiences() {
      for (const channel of store.directChannels.value) {
        if (channel.problem) continue;
        /** @type {import("../connectors/youtube.js").Audience | string} */
        const answer = await youtube.audience(channel).catch((error) => explain(error).text);
        store.audiences.value = new Map(store.audiences.value).set(channel.id, answer);
      }
    },

    takesFiles: () => call.takesFiles(),
    posts,
    jobs,
    records,
    automation,
    advice,
    drive,
  };
}
