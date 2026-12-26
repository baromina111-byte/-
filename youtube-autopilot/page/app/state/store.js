/**
 * Everything the page knows, as signals. The upper half holds what others said, unchanged; the
 * lower half is worked out from it and never written to.
 */
import { computed, signal } from "@preact/signals-core";
import { readPosts } from "../connectors/buffer.js";
import { paceOf, restOf, shortageOf } from "../domain/budget.js";
import { readRows } from "../domain/record.js";
import { channelTable, normals, weekOnWeek } from "../domain/stats.js";
import { moodOf, todoList } from "../domain/todo.js";
import { needsHelp } from "./publish.js";

/** @import { Task } from "../connectors/tasks.js" */
/** @import { Insight, Translation } from "../connectors/ask.js" */
/** @import { Budget } from "../domain/budget.js" */
/** @import { Channel, Post, Video } from "../domain/types.js" */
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

/** @param {{ bufferId: string, name: string }} found @param {number} order @returns {Channel} */
function discovered({ bufferId, name }, order) {
  const parts = name.trim().split(/\s+/);
  return {
    id: `b${bufferId.slice(-8)}`,
    name,
    short: (parts.at(-1) ?? name).slice(0, 4),
    route: "buffer",
    bufferId,
    youtubeId: null,
    order,
    categoryId: "27",
    record: null,
    makerTask: null,
    rule: null,
    voice: "",
  };
}

/**
 * Channels come and go in Buffer. A saved channel is recognised by Buffer's id, or by its name when
 * it was connected again or for the first time; one that nobody saved yet joins at the end.
 * @param {Channel[]} saved @param {{ bufferId: string, name: string, problem: boolean }[] | null} found  null before Buffer has answered.
 * @returns {Channel[]}
 */
export function matchChannels(saved, found) {
  const free = new Set(found ?? []);
  const take = (/** @type {(item: { bufferId: string, name: string }) => boolean} */ fits) => {
    const item = [...free].find(fits);
    if (item) free.delete(item);
    return item;
  };
  const byId = new Map(saved.map((channel) => [channel.id, channel.route === "buffer" ? take((item) => item.bufferId === channel.bufferId) : undefined]));
  const known = saved.map((channel) => {
    const item = byId.get(channel.id) ?? take(({ name }) => name.trim().toLowerCase() === channel.name.trim().toLowerCase());
    if (item) return { ...channel, route: /** @type {const} */ ("buffer"), bufferId: item.bufferId, problem: item.problem, gone: false };
    const gone = channel.route === "buffer" && found !== null;
    return { ...channel, problem: gone, gone };
  });
  const last = Math.max(0, ...saved.map((channel) => channel.order));
  return [...known.filter((channel) => !(channel.gone && channel.hidden)), ...[...free].map((item, i) => ({ ...discovered(item, last + i + 1), problem: item.problem, gone: false }))].sort((a, b) => a.order - b.order);
}

/** @param {{ now?: () => number }} [options] */
export function createStore({ now = Date.now } = {}) {
  /** Moves on every half minute, so that countdowns do. */
  const clock = signal(now());
  /** Which capabilities this view has; null until the answer is known. @type {import("@preact/signals-core").Signal<{ mcp: boolean, db: boolean, sample: boolean } | null>} */
  const abilities = signal(null);
  const sources = { buffer: signal(NOT_YET), sheets: signal(NOT_YET), tasks: signal(NOT_YET), store: signal(NOT_YET) };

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
    return matchChannels(savedChannels.value ?? [], bufferChannels.value);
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

  const todos = computed(() =>
    todoList({
      channels: channels.value,
      posts: posts.value,
      calendarKnown: aheadAnswer.value !== null,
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
  const ids = computed(() => channels.value.filter((channel) => channel.route === "buffer").map((channel) => channel.id));

  return {
    clock,
    abilities,
    sources,
    account,
    budget,
    bufferChannels,
    aheadAnswer,
    sentAnswer,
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
    boardChannels: computed(() => channels.value.filter((channel) => channel.route === "buffer")),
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
