/**
 * Takes one video from the record sheet or Drive into Buffer's calendar. The work is a list of
 * small steps, and the job is saved before each of them, so it can go on after the page was
 * closed. Every step can be repeated without harm: before a post is made, the calendar is read
 * again for a post with this job's own video in it.
 */
import { ConnectorError, explain } from "../connectors/call.js";
import { findLost } from "../connectors/buffer.js";
import { downloadLink } from "../connectors/drive.js";
import { freeSeats, LEAD } from "../domain/planner.js";
import { STATUS } from "../domain/record.js";
import { MINUTE } from "../domain/time.js";

/** @import { Buffer } from "../connectors/buffer.js" */
/** @import { Drive } from "../connectors/drive.js" */
/** @import { Sheets } from "../connectors/sheets.js" */
/** @import { Channel, PostSettings, Video } from "../domain/types.js" */

/**
 * @typedef {"check" | "mark" | "share" | "upload" | "receive" | "create" | "confirm" | "record"} Step
 *
 * @typedef {object} Job
 * @property {string} id
 * @property {number} startedAt
 * @property {number} changedAt
 * @property {"running" | "stopped" | "done" | "cancelled"} state
 * @property {Step} step           The step that is next or under way.
 * @property {string} channelId
 * @property {string} title
 * @property {string} text
 * @property {number} at
 * @property {PostSettings} settings
 * @property {string | null} fileId
 * @property {string} fileName
 * @property {string | null} assetId
 * @property {string | null} postId
 * @property {boolean} draft       The video already waits in Buffer as a draft.
 * @property {{ number: string, title: string, statusBefore: string } | null} row
 * @property {{ code: string, text: string } | null} trouble
 *
 * @typedef {object} Tools
 * @property {Buffer} buffer
 * @property {Sheets} sheets
 * @property {Drive} drive
 * @property {{ organizationId: string, zone: string, limit: number | null }} account
 * @property {Channel} channel
 * @property {Map<string, string>} channelIds  Buffer's channel ids to ours.
 * @property {(job: Job) => Promise<void>} save
 * @property {() => number} now
 * @property {(ms: number) => Promise<void>} sleep
 */

/** What each step is called while it runs. @type {Record<Step, string>} */
export const STEP_NAMES = {
  check: "빈자리와 중복 확인",
  mark: "기록 시트에 작업 중 표시",
  share: "영상 파일을 Buffer가 받을 수 있게 열기",
  upload: "Buffer로 영상 보내기",
  receive: "Buffer가 영상을 받는 중",
  create: "예약 만들기",
  confirm: "예약이 맞는지 다시 확인",
  record: "기록 시트에 결과 적기",
};

/** @param {Job} job @returns {Step[]} */
export function stepsOf(job) {
  /** @type {Step[]} */
  const steps = job.draft ? ["check", "mark", "create", "confirm", "record"] : ["check", "mark", "share", "upload", "receive", "create", "confirm", "record"];
  return job.row ? steps : steps.filter((step) => step !== "mark" && step !== "record");
}

/**
 * What the sheet says while a job is at work. It carries the job's own name, so a mark whose
 * answer was lost can be told from another device's mark.
 * @param {Pick<Job, "id">} job
 */
export const markOf = (job) => `${STATUS.working} ${job.id}`;

class Stop extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Buffer refused while the account's count of scheduled videos had been reached. */
export const NO_PLACE = "no-place";

/**
 * Buffer's help page counts ten places for each channel, and the calendar follows it. Its page for
 * programs describes the same number for the whole account. So a refusal that comes with that many
 * videos ahead in all channels carries the likely reason beside Buffer's own words.
 * https://support.buffer.com/articles/how-many-posts-can-i-schedule-in-advance-Kmy2IEecqm
 * https://developers.buffer.com/types/OrganizationLimits.html
 * @param {unknown} error @param {Pick<Tools, "buffer" | "account" | "channelIds">} tools
 * @returns {Promise<unknown>} What to stop with.
 */
async function withReason(error, { buffer, account, channelIds }) {
  if (!(error instanceof ConnectorError) || error.code !== "tool_error" || account.limit === null) return error;
  const ahead = await buffer.ahead(account.organizationId, channelIds).catch(() => []);
  const held = ahead.filter((post) => post.status === "scheduled").length;
  if (held < account.limit) return error;
  return new Stop(NO_PLACE, `Buffer가 예약을 받지 않았습니다. 지금 모든 채널을 합쳐 ${held}편이 예약돼 있어 자리가 없는 것으로 보입니다. 한 편이 올라간 뒤 이어서 하면 됩니다. (${explain(error).text})`);
}

/** Each look costs one of Buffer's requests, so the waits grow: about three and a half minutes in all. */
const RECEIVE_TRIES = 14;
const receivePause = (/** @type {number} */ tries) => Math.min(20_000, 3000 * 1.5 ** tries);

/** @typedef {(job: Job, tools: Tools) => Promise<Partial<Job>>} Work */

/** The job's row in the sheet, under its old or its new title. @param {Job} job @param {Pick<Tools, "sheets" | "channel">} tools */
async function rowOf(job, { sheets, channel }) {
  if (!job.row || !channel.record) return null;
  return sheets.find(channel.record, { channelId: channel.id, number: job.row.number, titles: [job.row.title, job.title] });
}

/** @type {Record<Step, Work>} */
const WORK = {
  async check(job, { buffer, sheets, account, channel, channelIds, now }) {
    if (!channel.bufferId) throw new Stop("channel-lost", "이 채널은 Buffer에 연결돼 있지 않습니다.");
    if (channel.problem) throw new Stop("channel-lost", "Buffer에서 이 채널의 연결이 끊겼습니다. Buffer에서 다시 연결해 주세요.");
    if (job.at < now() + LEAD / 2) throw new Stop("late", "올릴 시각이 지났거나 너무 가깝습니다. 시각을 다시 골라 주세요.");
    const ahead = await buffer.ahead(account.organizationId, channelIds);
    if (!job.draft && freeSeats(ahead, channel.id, account.limit) < 1) {
      throw new Stop("full", `Buffer에 이 채널의 예약이 ${account.limit}편 있어 자리가 없습니다. 한 편이 올라간 뒤 이어서 해 주세요.`);
    }
    const taken = ahead.find((post) => post.id !== job.postId && post.channelId === channel.id && post.status === "scheduled" && Math.abs(post.at - job.at) < 30 * MINUTE);
    if (taken) throw new Stop("taken", "그 시각에 이 채널의 다른 영상이 방금 예약됐습니다. 시각을 다시 골라 주세요.");
    const row = await rowOf(job, { sheets, channel });
    if (row) {
      if (row.state !== "waiting" && row.status !== markOf(job)) {
        throw new Stop("already", `기록 시트에 "${row.status || "빈칸"}"으로 적혀 있습니다. 다른 곳에서 이미 처리하고 있는 것 같습니다.`);
      }
    }
    return {};
  },

  async mark(job, { sheets, channel }) {
    const row = await rowOf(job, { sheets, channel });
    if (row && channel.record) await sheets.mark(channel.record, row.row, { status: markOf(job) });
    return {};
  },

  async share(job, { drive }) {
    if (!job.fileId) throw new Stop("no-file", "영상 파일을 찾지 못했습니다.");
    try {
      await drive.shareByLink(job.fileId);
    } catch (error) {
      // Drive only shares files that came through this connector. The person may have opened it by hand.
      if (!(error instanceof ConnectorError) || error.code !== "tool_error") throw error;
      if (!(await drive.isOpen(job.fileId))) {
        throw new Stop("not-shared", "드라이브가 이 파일의 공유를 허락하지 않았습니다. 드라이브에서 이 영상을 '링크가 있는 모든 사용자'에게 공개한 뒤 이어서 해 주세요.");
      }
    }
    return {};
  },

  async upload(job, { buffer, account }) {
    if (job.assetId) return {};
    if (!job.fileId) throw new Stop("no-file", "영상 파일을 찾지 못했습니다.");
    const { assetId } = await buffer.upload(account.organizationId, downloadLink(job.fileId), job.fileName);
    return { assetId };
  },

  async receive(job, { buffer, account, sleep }) {
    const assetId = job.assetId ?? "";
    for (let i = 0; i < RECEIVE_TRIES; i += 1) {
      const state = await buffer.assetState(account.organizationId, assetId);
      if (state === "ready") return {};
      if (state === "failed" || state === "missing") {
        throw new Stop("not-received", "Buffer가 영상을 받지 못했습니다. 파일이 100MB를 넘거나 드라이브 공유가 막혀 있을 수 있습니다. 이어서 하면 처음부터 다시 보냅니다.");
      }
      await sleep(receivePause(i));
    }
    throw new Stop("slow", "Buffer가 영상을 받는 데 오래 걸립니다. 잠시 뒤 이어서 해 주세요.");
  },

  async create(job, { buffer, account, channel, channelIds, sleep }) {
    if (job.draft && job.postId) {
      await buffer.rewrite(job.postId, job.title, job.text, job.settings);
      try {
        await buffer.move(job.postId, job.at, account.zone);
      } catch (error) {
        throw await withReason(error, { buffer, account, channelIds });
      }
      return {};
    }
    const sought = { channelId: channel.id, assetId: job.assetId, text: job.text, at: job.at };
    const before = findLost(await buffer.ahead(account.organizationId, channelIds), sought);
    if (before) return { postId: before.id };
    try {
      const postId = await buffer.create({
        channel,
        assetId: job.assetId ?? "",
        title: job.title,
        text: job.text,
        at: job.at,
        zone: account.zone,
        settings: job.settings,
      });
      return { postId };
    } catch (error) {
      if (!(error instanceof ConnectorError) || !(error.unsure || error.code === "unexpected_answer")) throw await withReason(error, { buffer, account, channelIds });
      // The answer was lost, not necessarily the post.
      await sleep(3000);
      const after = findLost(await buffer.ahead(account.organizationId, channelIds), sought);
      if (after) return { postId: after.id };
      throw new Stop("unsure", "Buffer의 답이 끊겨 예약됐는지 확인하지 못했습니다. 이어서 하면 먼저 달력을 확인하고, 없을 때만 다시 만듭니다.");
    }
  },

  async confirm(job, { buffer, channelIds }) {
    const post = await buffer.post(job.postId ?? "", channelIds, { refresh: true });
    if (post.status === "error") throw new Stop("post-error", `Buffer가 이 예약을 받지 않았습니다. ${post.error ?? ""}`.trim());
    if (post.status === "draft" || post.status === "approval") throw new Stop("still-draft", "Buffer에 초안으로 남아 있습니다. 이어서 하면 다시 예약합니다.");
    if (post.status === "scheduled" && Math.abs(post.at - job.at) > MINUTE) {
      throw new Stop("other-time", "Buffer에 다른 시각으로 잡혔습니다. 달력에서 시각을 확인해 주세요.");
    }
    return {};
  },

  async record(job, { sheets, channel }) {
    const row = await rowOf(job, { sheets, channel });
    if (!row || !channel.record || !job.postId) return {};
    await sheets.mark(channel.record, row.row, { posted: `buffer:${job.postId}`, status: STATUS.scheduled });
    if (row.title !== job.title) await sheets.retitle(channel.record, row.row, job.title);
    return {};
  },
};

/** Where to begin again after a stop. @param {Job} job @returns {Partial<Job>} */
function restart(job) {
  if (job.trouble?.code === "not-received") return { step: "share", assetId: null };
  if (job.trouble?.code === "still-draft") return { step: "create", draft: true };
  if (job.step === "create" || job.step === "confirm" || job.step === "record") return {};
  return { step: "check" };
}

/**
 * Runs the job from its current step to the end or to the first problem.
 * @param {Job} job @param {Tools} tools @param {(job: Job) => void} [tell]
 * @returns {Promise<Job>}
 */
export async function runJob(job, tools, tell = () => {}) {
  let current = { ...job };
  const put = async (/** @type {Partial<Job>} */ change) => {
    current = { ...current, ...change, changedAt: tools.now() };
    tell(current);
    await tools.save(current);
  };
  await put({ ...(job.state === "stopped" ? restart(job) : {}), state: "running", trouble: null });
  const steps = stepsOf(current);
  for (let i = Math.max(0, steps.indexOf(current.step)); i < steps.length; i += 1) {
    const step = /** @type {Step} */ (steps[i]);
    if (current.step !== step) await put({ step });
    try {
      const change = await WORK[step](current, tools);
      if (Object.keys(change).length) await put(change);
    } catch (error) {
      const code = error instanceof Stop || error instanceof ConnectorError ? error.code : "bug";
      const text = error instanceof Stop ? error.message : explain(error).text;
      await put({ state: "stopped", trouble: { code, text } });
      return current;
    }
  }
  await put({ state: "done" });
  return current;
}

/**
 * Gives up on a job that made no post, and puts the sheet's status back.
 * @param {Job} job @param {Tools} tools @returns {Promise<Job>}
 */
export async function cancelJob(job, tools) {
  if (!job.postId || job.draft) {
    const row = await rowOf(job, tools);
    if (row && job.row && tools.channel.record && row.status === markOf(job)) {
      await tools.sheets.mark(tools.channel.record, row.row, { status: job.row.statusBefore });
    }
  }
  /** @type {Job} */
  const cancelled = { ...job, state: "cancelled", trouble: null, changedAt: tools.now() };
  await tools.save(cancelled);
  return cancelled;
}

/** A running job that has said nothing for this long was cut off. */
export const SILENT = 3 * MINUTE;

/** @param {Job} job @param {number} now */
export function needsHelp(job, now) {
  return job.state === "stopped" || (job.state === "running" && now - job.changedAt > SILENT);
}

/** The settings used so far for the channels, with only the category differing. @param {Channel} channel @returns {PostSettings} */
export function defaultSettings(channel) {
  return {
    type: "short",
    categoryId: channel.categoryId,
    privacy: "public",
    license: "youtube",
    notifySubscribers: true,
    madeForKids: false,
    embeddable: true,
    isAiGenerated: false,
  };
}

/**
 * @param {object} order
 * @param {string} order.id
 * @param {Channel} order.channel
 * @param {string} order.title
 * @param {string} order.text
 * @param {number} order.at
 * @param {PostSettings} order.settings
 * @param {Video | null} order.video
 * @param {{ id: string, name: string } | null} order.file
 * @param {number} order.now
 * @returns {Job}
 */
export function newJob({ id, channel, title, text, at, settings, video, file, now }) {
  const draft = video?.posted?.kind === "buffer";
  return {
    id,
    startedAt: now,
    changedAt: now,
    state: "running",
    step: "check",
    channelId: channel.id,
    title: title.trim(),
    text: text.trim(),
    at,
    settings,
    fileId: file?.id ?? video?.fileId ?? null,
    fileName: fileNameOf(file?.name ?? video?.topic ?? title),
    assetId: null,
    postId: draft ? (video?.posted?.id ?? null) : null,
    draft,
    row: video ? { number: video.number, title: video.title, statusBefore: video.status } : null,
    trouble: null,
  };
}

/** Buffer reads the format from the name's ending. @param {string} name */
function fileNameOf(name) {
  const clean = name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "video";
  return /\.(mp4|mov|webm|mpe?g|avi)$/i.test(clean) ? clean : `${clean}.mp4`;
}
