/**
 * Everything the page knows, as signals. The upper half holds what others said, unchanged; the
 * lower half is worked out from it and never written to.
 */
import { computed, signal } from "@preact/signals-core";
import { readPosts } from "../connectors/buffer.js";
import { readVideos } from "../connectors/youtube.js";
import { paceOf, restOf, shortageOf } from "../domain/budget.js";
import { readRows } from "../domain/record.js";
import { channelTable, normals, weekOnWeek } from "../domain/stats.js";
import { moodOf, todoList } from "../domain/todo.js";
import { needsHelp } from "./publish.js";

/** @import { Task } from "../connectors/tasks.js" */
/** @import { Insight } from "../connectors/ask.js" */
/** @import { Audience, Direct, Line } from "../connectors/youtube.js" */
/** @import { Budget } from "../domain/budget.js" */
/** @import { Channel, Post, Translation, Video } from "../domain/types.js" */
/** @import { Job } from "./publish.js" */

/**
 * @typedef {object} Source   How a connector is doing.
 * @property {"waiting" | "loading" | "ok" | "error"} phase
 * @property {{ code: string, text: string, fix: "connect" | "allow" | "wait" | "retry" } | null} error
 * @property {number | null} at   When the shown answer was given.
 * @property {(() => void) | null} ask  Asks again by a press, which may show a permission question.
 *
 * @typedef {{ organizationId: string, zone: string, limit: number | null, channelLimit: number | null }} Account
 * @typedef {{ at: number, text: string, channelId: string | null }} LogLine
 * @typedef {{ title: string, link: string | null }} Known
 * @typedef {{ at: number, findings: Insight["findings"], next: Insight["next"] }} SavedInsight
 * @typedef {ReturnType<typeof createStore>} Store
 */

/** @type {Source} */
export const NOT_YET = { phase: "waiting", error: null, at: null, ask: null };

/** @param {{ bufferId?: string, youtubeId?: string, name: string }} found @param {number} order @returns {Channel} */
function discovered({ bufferId, youtubeId, name }, order) {
  const parts = name.trim().split(/\s+/);
  return {
    id: bufferId ? `b${bufferId.slice(-8)}` : `y${(youtubeId ?? "").slice(-8)}`,
    name,
    short: (parts.at(-1) ?? name).slice(0, 4),
    route: bufferId ? "buffer" : "youtube",
    bufferId: bufferId ?? null,
    youtubeId: youtubeId ?? null,
    order,
    categoryId: "27",
    record: null,
    makerTask: null,
    rule: null,
    voice: "",
  };
}

/** Finds one and takes it out, so that nobody else gets it. @template T @param {Set<T>} set @param {(item: T) => boolean} fits */
function take(set, fits) {
  const item = [...set].find(fits);
  if (item) set.delete(item);
  return item;
}

/**
 * Channels come and go in Buffer and on the direct connection. A saved channel is recognised by its
 * id there, or by its name when it was connected again or for the first time; one that nobody saved
 * yet joins at the end. A channel that both have stays where it was.
 * @param {Channel[]} saved
 * @param {{ bufferId: string, name: string, problem: boolean }[] | null} found  null before Buffer has answered.
 * @param {Line[] | null} [lines]  Direct connections, null while they are not known.
 * @returns {Channel[]}
 */
export function matchChannels(saved, found, lines = null) {
  const inBuffer = new Set(found ?? []);
  const direct = new Set(lines ?? []);
  const named = (/** @type {Channel} */ channel) => (/** @type {{ name: string }} */ { name }) => name.trim().toLowerCase() === channel.name.trim().toLowerCase();
  // Ids go first, so that a shared name never takes away what belongs to another channel.
  const pairs = saved.map((channel) => ({
    channel,
    item: channel.route === "buffer" ? take(inBuffer, (one) => one.bufferId === channel.bufferId) : undefined,
    line: channel.youtubeId ? take(direct, (one) => one.youtubeId === channel.youtubeId) : undefined,
  }));
  const known = pairs.map(({ channel, ...ids }) => {
    const item = ids.item ?? take(inBuffer, named(channel));
    const line = ids.line ?? (channel.youtubeId ? undefined : take(direct, named(channel)));
    const unsure = channel.route === "buffer" && found === null;
    if (line && !unsure && (channel.route === "youtube" || !item)) {
      return { ...channel, route: /** @type {const} */ ("youtube"), youtubeId: line.youtubeId, problem: line.trouble !== null, trouble: line.trouble, gone: false };
    }
    if (item) return { ...channel, route: /** @type {const} */ ("buffer"), bufferId: item.bufferId, problem: item.problem, gone: false };
    const gone = (channel.route === "buffer" && found !== null) || (channel.route === "youtube" && lines !== null);
    return { ...channel, problem: gone, gone };
  });
  const last = Math.max(0, ...saved.map((channel) => channel.order));
  const fresh = [...[...inBuffer].map((item) => ({ item, problem: item.problem, trouble: null })), ...[...direct].map((item) => ({ item, problem: item.trouble !== null, trouble: item.trouble }))];
  return [...known.filter((channel) => !(channel.gone && channel.hidden)), ...fresh.map(({ item, ...state }, i) => ({ ...discovered(item, last + i + 1), ...state, gone: false }))].sort((a, b) => a.order - b.order);
}

/** @param {{ now?: () => number }} [options] */
export function createStore({ now = Date.now } = {}) {
  /** Moves on every half minute, so that countdowns do. */
  const clock = signal(now());
  /** Which capabilities this view has; null until the answer is known. @type {import("@preact/signals-core").Signal<{ mcp: boolean, db: boolean, sample: boolean } | null>} */
  const abilities = signal(null);
  const sources = { buffer: signal(NOT_YET), youtube: signal(NOT_YET), sheets: signal(NOT_YET), tasks: signal(NOT_YET), store: signal(NOT_YET) };

  /** @type {import("@preact/signals-core").Signal<Account | null>} */
  const account = signal(null);
  /** What is left of Buffer's request limit. @type {import("@preact/signals-core").Signal<Budget | null>} */
  const budget = signal(null);
  /** @type {import("@preact/signals-core").Signal<{ bufferId: string, name: string, problem: boolean }[] | null>} */
  const bufferChannels = signal(null);
  /** Kept as they came, because reading them needs the channels. @type {import("@preact/signals-core").Signal<unknown>} */
  const aheadAnswer = signal(null);
  /** @type {import("@preact/signals-core").Signal<unknown>} */
  const sentAnswer = signal(null);
  /** What the direct connection says of itself, null while there is none. @type {import("@preact/signals-core").Signal<Direct | null>} */
  const direct = signal(null);
  /** Each directly connected channel's videos as they came, by YouTube's channel id. @type {import("@preact/signals-core").Signal<Map<string, unknown>>} */
  const videoAnswers = signal(new Map());
  /** Views by country, by our channel id. @type {import("@preact/signals-core").Signal<Map<string, Audience | string>>} */
  const audiences = signal(new Map());
  /** Changes made here that the next answer will confirm. @type {import("@preact/signals-core").Signal<Map<string, Partial<Post>>>} */
  const changes = signal(new Map());
  /** @type {import("@preact/signals-core").Signal<Map<string, unknown>>} */
  const sheetAnswers = signal(new Map());
  /** @type {import("@preact/signals-core").Signal<Map<string, Task>>} */
  const tasks = signal(new Map());

  /** null until the page's memory has answered. @type {import("@preact/signals-core").Signal<Channel[] | null>} */
  const savedChannels = signal(null);
  /** @type {import("@preact/signals-core").Signal<{ watchTasks?: string[] }>} */
  const settings = signal({});
  /** @type {import("@preact/signals-core").Signal<Record<string, Known>>} */
  const known = signal({});
  /** @type {import("@preact/signals-core").Signal<LogLine[]>} */
  const log = signal([]);
  /** @type {import("@preact/signals-core").Signal<SavedInsight | null>} */
  const insight = signal(null);
  /** @type {import("@preact/signals-core").Signal<Record<string, Translation[]>>} */
  const translations = signal({});
  /** @type {import("@preact/signals-core").Signal<Job[]>} */
  const savedJobs = signal([]);
  /** Jobs at work in this very page, ahead of what is stored. @type {import("@preact/signals-core").Signal<Map<string, Job>>} */
  const liveJobs = signal(new Map());

  const zone = computed(() => account.value?.zone ?? "Asia/Seoul");
  const limit = computed(() => account.value?.limit ?? null);

  /** What the page's memory holds, brought in line with what Buffer lists today. */
  const channels = computed(() => {
    if (savedChannels.value === null && abilities.value?.db !== false) return [];
    return matchChannels(savedChannels.value ?? [], bufferChannels.value, direct.value?.lines ?? null);
  });
  const channelById = computed(() => new Map(channels.value.map((channel) => [channel.id, channel])));
  const channelIds = computed(() => new Map(channels.value.flatMap((channel) => (channel.bufferId ? [[channel.bufferId, channel.id]] : []))));

  const videos = computed(() => channels.value.flatMap((channel) => (sheetAnswers.value.has(channel.id) ? readRows(sheetAnswers.value.get(channel.id), channel.id) : [])));

  const posts = computed(() => {
    /** @type {Map<string, Post>} */
    const all = new Map();
    for (const answer of [aheadAnswer.value, sentAnswer.value]) {
      if (answer) for (const post of readPosts(answer, channelIds.value)) all.set(post.id, post);
    }
    for (const channel of channels.value) {
      const answer = channel.route === "youtube" ? videoAnswers.value.get(channel.youtubeId ?? "") : undefined;
      if (answer) for (const post of readVideos(answer, channel.id, now())) all.set(post.id, post);
    }
    const titles = new Map(videos.value.flatMap((video) => (video.posted?.kind === "buffer" ? [[video.posted.id, video.title]] : [])));
    return [...all.values()]
      .map((post) => {
        const memory = known.value[post.id];
        return { ...post, title: post.title ?? memory?.title ?? titles.get(post.id) ?? null, link: post.link ?? memory?.link ?? null, ...changes.value.get(post.id) };
      })
      .sort((a, b) => a.at - b.at);
  });

  const jobs = computed(() => {
    const all = new Map(savedJobs.value.map((job) => [job.id, job]));
    for (const [id, job] of liveJobs.value) {
      const stored = all.get(id);
      if (!stored || job.changedAt >= stored.changedAt) all.set(id, job);
    }
    return [...all.values()].sort((a, b) => b.startedAt - a.startedAt);
  });
  const stuck = computed(() => jobs.value.filter((job) => !(liveJobs.value.get(job.id)?.state === "running") && needsHelp(job, clock.value)));
  const atWork = computed(() => jobs.value.filter((job) => job.state === "running" && !stuck.value.includes(job)));

  const shownTasks = computed(() => {
    /** @type {(Task & { channelId: string })[]} */
    const list = [];
    for (const channel of channels.value) {
      const task = channel.makerTask ? tasks.value.get(channel.makerTask) : undefined;
      if (task) list.push({ ...task, channelId: channel.id });
    }
    for (const id of settings.value.watchTasks ?? []) {
      const task = tasks.value.get(id);
      if (task) list.push({ ...task, channelId: "" });
    }
    return list;
  });

  /** The channels whose calendar has been read. */
  const calendars = computed(() => {
    const isRead = (/** @type {Channel} */ channel) => (channel.route === "buffer" ? aheadAnswer.value !== null : channel.route === "youtube" && videoAnswers.value.has(channel.youtubeId ?? ""));
    return new Set(channels.value.filter(isRead).map((channel) => channel.id));
  });

  const todos = computed(() =>
    todoList({
      channels: channels.value,
      posts: posts.value,
      known: calendars.value,
      paused: direct.value?.paused === true,
      videos: videos.value,
      stuck: stuck.value.map((job) => ({ id: job.id, channelId: job.channelId, title: job.title, text: job.trouble?.text ?? "" })),
      busy: atWork.value.map((job) => job.id),
      tasks: shownTasks.value,
      shortage: shortageOf(budget.value, clock.value),
      limit: limit.value,
      zone: zone.value,
      now: clock.value,
    }),
  );

  const upcoming = computed(() => posts.value.filter((post) => post.status === "scheduled" && post.at > clock.value - 10 * 60_000));
  const boardChannels = computed(() => channels.value.filter((channel) => channel.route !== "studio"));
  const ids = computed(() => boardChannels.value.map((channel) => channel.id));
  /** Whether any calendar is there to be shown, and any number. */
  const hasCalendar = computed(() => aheadAnswer.value !== null || videoAnswers.value.size > 0);

  return {
    clock,
    abilities,
    sources,
    account,
    budget,
    bufferChannels,
    aheadAnswer,
    sentAnswer,
    direct,
    videoAnswers,
    audiences,
    changes,
    sheetAnswers,
    tasks,
    savedChannels,
    settings,
    known,
    log,
    insight,
    translations,
    savedJobs,
    liveJobs,

    zone,
    limit,
    pace: computed(() => paceOf(budget.value, clock.value)),
    requests: computed(() => restOf(budget.value, clock.value)),
    channels,
    channelById,
    channelIds,
    boardChannels,
    directChannels: computed(() => channels.value.filter((channel) => channel.route === "youtube")),
    calendars,
    hasCalendar,
    hasNumbers: computed(() => sentAnswer.value !== null || videoAnswers.value.size > 0),
    /** The connection whose state stands for the calendar: Buffer, unless only the direct one works. */
    calendarSource: computed(() => (aheadAnswer.value === null && videoAnswers.value.size > 0 ? sources.youtube.value : sources.buffer.value)),
    videos,
    waitingVideos: computed(() => videos.value.filter((video) => video.state === "waiting")),
    posts,
    upcoming,
    jobs,
    stuck,
    atWork,
    shownTasks,
    todos,
    mood: computed(() => moodOf(todos.value)),
    normals: computed(() => normals(posts.value, ids.value, clock.value)),
    week: computed(() => weekOnWeek(posts.value, clock.value)),
    table: computed(() => channelTable(posts.value, ids.value, clock.value)),
  };
}
