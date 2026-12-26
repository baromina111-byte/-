/**
 * Keeps the store current and does what the person asks for. Reading runs by itself, one
 * connector after another so that permission questions never overlap; writing only follows a press.
 */
import { batch } from "@preact/signals-core";
import { createAsk } from "../connectors/ask.js";
import { calendarQueries, createBuffer, readAccount, readChannels } from "../connectors/buffer.js";
import { asConnectorError, ConnectorError, createCaller, explain } from "../connectors/call.js";
import { createDrive } from "../connectors/drive.js";
import { createSheets } from "../connectors/sheets.js";
import { createTasks } from "../connectors/tasks.js";
import { STATUS } from "../domain/record.js";
import { shownTitle, withParticle } from "../domain/text.js";
import { DAY, dayOf, HOUR, MINUTE, sayMoment } from "../domain/time.js";
import { cancelJob, newJob, runJob, SILENT } from "./publish.js";
import { createStorage } from "./storage.js";

/** @import { Channel, Post, PostSettings, Rule, Video } from "../domain/types.js" */
/** @import { Job, Tools } from "./publish.js" */
/** @import { Source, Store } from "./store.js" */

/** After these, what was shown may no longer be shown. */
const DENIALS = new Set(["needs_reauth", "server_not_connected", "server_not_found", "selection_required", "blocked_by_policy", "approval_required", "not_in_manifest", "not_granted", "capability_disabled", "held_export"]);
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
  const call = createCaller(mcp, { sleep, random });
  const buffer = createBuffer(call);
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
   * Keeps one answer current. Resolves at the first news, good or bad.
   * @param {ReturnType<typeof gauge>} report @param {string} name
   * @param {[server: string, tool: string, input: unknown]} query
   * @param {(result: unknown, at: number) => void} take
   * @param {{ fresh: number, every?: number }} timing
   * @returns {Promise<void>}
   */
  function live(report, name, [server, tool, input], take, timing) {
    return new Promise((heard) => {
      let retried = false;
      /** @param {{ result?: any, error?: ConnectorError }} event */
      const hear = ({ result, error }) => {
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
            report(name, { phase: "error", error: { code: problem.code, ...explain(problem) }, at: null, ask: () => void askAgain() });
            if (problem.retryable && !retried) {
              retried = true;
              void sleep((problem.waitMs || 3000) + random() * 1500).then(() => call.forget(server, tool));
            }
          }
        });
        heard();
      };
      const askAgain = async () => {
        report(name, { phase: "loading", error: null, at: null, ask: null });
        try {
          hear({ result: await call.read(server, tool, input, { refresh: true, keep: 7 * DAY }) });
        } catch (error) {
          hear({ error: asConnectorError(error, server) });
        }
      };
      report(name, { phase: "loading", error: null, at: null, ask: null });
      stops.push(call.watch(server, tool, input, hear, { fresh: timing.fresh, keep: 7 * DAY, ...(timing.every ? { every: timing.every } : {}) }));
    });
  }

  const reportBuffer = gauge(store.sources.buffer, "ahead");
  const reportSheets = gauge(store.sources.sheets);

  async function readBuffer() {
    /** @type {Promise<unknown>[]} */
    let calendar = [];
    let organization = "";
    const account = live(reportBuffer, "account", ["Buffer", "get_account", {}], (result) => {
      const next = result ? readAccount(result) : null;
      store.account.value = next;
      if (!next || organization === next.organizationId) return;
      organization = next.organizationId;
      const { ahead, sent } = calendarQueries(organization);
      calendar = [
        live(reportBuffer, "ahead", ["Buffer", "list_posts", ahead], (answer, at) => {
          store.aheadAnswer.value = answer;
          forgetChanges(at);
        }, { fresh: MINUTE, every: 5 * MINUTE }),
        live(reportBuffer, "sent", ["Buffer", "list_posts", sent], (answer) => {
          store.sentAnswer.value = answer;
        }, { fresh: 10 * MINUTE, every: 30 * MINUTE }),
        live(reportBuffer, "channels", ["Buffer", "list_channels", { organizationId: organization }], (answer) => {
          store.bufferChannels.value = answer ? readChannels(answer) : null;
        }, { fresh: HOUR, every: 2 * HOUR }),
      ];
    }, { fresh: 6 * HOUR });
    await account;
    await Promise.all(calendar);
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
      }, { fresh: MINUTE, every: 5 * MINUTE });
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
    const missing = store.posts.value.filter((post) => post.title === null && now() - post.at < 45 * DAY).slice(-25);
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
    const alive = new Set(store.posts.value.map((post) => post.id));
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

  /** @type {Map<string, number>} */
  const changedAt = new Map();
  /** Shows a change at once; the next answer from Buffer takes over. @param {string} id @param {Partial<Post>} change */
  function show(id, change) {
    changedAt.set(id, now());
    store.changes.value = new Map(store.changes.value).set(id, { ...store.changes.value.get(id), ...change });
  }

  /** @param {number} at When the new answer was given. */
  function forgetChanges(at) {
    const left = new Map([...store.changes.value].filter(([id]) => (changedAt.get(id) ?? 0) >= at));
    if (left.size !== store.changes.value.size) store.changes.value = left;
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

  /** @param {string} id */
  const freshPost = (id) => buffer.post(id, store.channelIds.value, { refresh: true });

  /** @param {Post} post @param {string} status */
  async function markRow(post, status) {
    const video = store.videos.value.find((item) => item.posted?.kind === "buffer" && item.posted.id === post.id);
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
      const post = await freshPost(id);
      remember(post);
      void saveKnown();
      return post;
    },

    /** @param {Post} post @param {number} at */
    async move(post, at) {
      const wasDraft = post.status === "draft" || post.status === "approval";
      await surely(
        () => buffer.move(post.id, at, store.zone.value),
        async () => {
          const found = await freshPost(post.id);
          return found.status === "scheduled" && Math.abs(found.at - at) < MINUTE;
        },
      );
      show(post.id, { at, status: "scheduled", error: null });
      writeLog(`"${shownTitle(post.title, post.text)}" 시각을 ${say(at)}로 바꿨습니다.`, post.channelId);
      await buffer.refresh();
      if (wasDraft) await markRow(post, STATUS.scheduled);
    },

    /** @param {Post} post @param {{ title: string, text: string, settings: PostSettings }} words */
    async rewrite(post, { title, text, settings }) {
      await surely(
        () => buffer.rewrite(post.id, title, text, settings),
        async () => {
          const found = await freshPost(post.id);
          return found.title === title && found.text.trim() === text.trim();
        },
      );
      show(post.id, { title, text });
      remember({ ...post, title });
      writeLog(`"${shownTitle(title)}" 제목과 설명을 고쳤습니다.`, post.channelId);
      await Promise.all([buffer.refresh(), saveKnown()]);
    },

    /** @param {Post} post */
    async toDraft(post) {
      await surely(
        () => buffer.toDraft(post.id),
        async () => (await freshPost(post.id)).status === "draft",
      );
      show(post.id, { status: "draft" });
      writeLog(`"${shownTitle(post.title, post.text)}" 예약을 풀고 초안으로 내렸습니다.`, post.channelId);
      await buffer.refresh();
      await markRow(post, STATUS.draft);
    },
  };

  // ---------------------------------------------------------------- jobs

  let working = false;

  /** @param {Channel} channel @returns {Tools} */
  function toolsFor(channel) {
    const { account } = store;
    if (!account.value) throw new ConnectorError("server_not_connected", "Buffer", "no account");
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
      sheets,
      drive,
      account: account.value,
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
      void buffer.refresh();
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
        if (done.postId) store.known.value = { ...store.known.value, [done.postId]: { title: done.title, link: null } };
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
      await sheets.mark(recordOf(video), row.row, { status: row.posted?.kind === "buffer" ? STATUS.draft : STATUS.waiting });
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
    async setRule(channelId, rule) {
      // Channels found in Buffer are only stored once the person changes one.
      const { savedChannels, channels } = store;
      const list = savedChannels.value?.length ? savedChannels.value : channels.value;
      const next = list.map((channel) => (channel.id === channelId ? { ...channel, rule } : channel));
      const before = savedChannels.value;
      savedChannels.value = next;
      try {
        for (const channel of before?.length ? next.filter((item) => item.id === channelId) : next) {
          // Whether the connection works is Buffer's to say, not a setting.
          await storage.save(`channels/${channel.id}`, { ...channel, problem: undefined });
        }
      } catch (error) {
        savedChannels.value = before;
        throw error;
      }
    },
  };

  const advice = {
    ...ask,
    /** @param {import("./store.js").SavedInsight} insight */
    async keepInsight(insight) {
      store.insight.value = insight;
      await storage.save("memory/insight", insight).catch(() => {});
    },
    /** @param {string} postId @param {import("../connectors/ask.js").Translation[]} items */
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
        for (const source of [store.sources.buffer, store.sources.sheets, store.sources.tasks]) source.value = { phase: "error", error, at: null, ask: null };
        return;
      }
      await readBuffer();
      await Promise.race([memory, sleep(10_000)]);
      await readSheets();
      await readTasks();
      await learnTitles();
      void memory.then(async () => {
        await readSheets();
        if (store.sources.tasks.value.phase === "ok" && !store.tasks.value.size) await readTasks();
      });
    },

    /** Reads everything again. */
    async refresh() {
      store.clock.value = now();
      await Promise.all([call.forget("Buffer"), call.forget("Google Sheets")]);
      await readTasks({ refresh: true });
      await learnTitles();
    },

    stop() {
      for (const stop of stops.splice(0)) stop();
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
