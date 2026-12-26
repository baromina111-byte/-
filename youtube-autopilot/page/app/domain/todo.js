/** The list of things that need the person, most pressing first. */
import { checkCandidate } from "./checks.js";
import { clashes, coverage } from "./planner.js";
import { shownTitle } from "./text.js";
import { DAY, dayOf, daysBetween, sayDay, sayMoment } from "./time.js";

/** @import { Channel, Post, Video } from "./types.js" */

/**
 * @typedef {"alarm" | "ask" | "tip"} Tone
 * @typedef {object} Todo
 * @property {string} id
 * @property {Tone} tone
 * @property {"failed" | "job" | "lost" | "gone" | "paused" | "left" | "approve" | "clash" | "fix" | "draft" | "thin" | "task" | "requests"} kind
 * @property {string} title
 * @property {string} detail
 * @property {string} channelId
 * @property {string} [postId]
 * @property {string} [jobId]
 * @property {string} [videoKey]
 * @property {string} [taskId]
 */

/** @type {Record<Tone, number>} */
const ORDER = { alarm: 0, ask: 1, tip: 2 };

/**
 * @param {object} state
 * @param {Channel[]} state.channels
 * @param {Post[]} state.posts
 * @param {Set<string>} state.known  Channels whose calendar has been read. Only those may be called empty.
 * @param {boolean} [state.paused]  The person has stopped everything on the direct connection.
 * @param {Video[]} state.videos
 * @param {{ id: string, channelId: string, title: string, text: string }[]} state.stuck  Jobs that stopped half way.
 * @param {string[]} state.busy  Jobs at work right now.
 * @param {{ id: string, name: string, on: boolean, result: string, channelId: string }[]} state.tasks
 * @param {{ left: number, until: number } | null} [state.shortage]  Few of Buffer's requests are left, or none.
 * @param {number | null} state.limit
 * @param {string} state.zone
 * @param {number} state.now
 * @returns {Todo[]}
 */
export function todoList({ channels, posts, known, paused = false, videos, stuck, busy, tasks, shortage = null, limit, zone, now }) {
  /** @type {Todo[]} */
  const list = [];
  const channelOf = (/** @type {string} */ id) => channels.find((channel) => channel.id === id);
  const nameOf = (/** @type {string} */ id) => channelOf(id)?.name ?? "";

  for (const post of posts) {
    if (post.status === "error" && now - post.at < 7 * DAY) {
      list.push({ id: `failed:${post.id}`, tone: "alarm", kind: "failed", title: `올라가지 못했습니다: ${shownTitle(post.title, post.text)}`, detail: `${nameOf(post.channelId)} · ${post.error ?? `${post.via === "youtube" ? "유튜브" : "Buffer"}가 이유를 알려 주지 않았습니다.`}`, channelId: post.channelId, postId: post.id });
    }
  }
  for (const job of stuck) {
    list.push({ id: `job:${job.id}`, tone: "alarm", kind: "job", title: `예약이 중간에 멈췄습니다: ${shownTitle(job.title)}`, detail: job.text || "앱이 닫혀서 멈춘 것 같습니다.", channelId: job.channelId, jobId: job.id });
  }
  const held = [...stuck.map((job) => job.id), ...busy];
  for (const video of videos) {
    if (video.state === "working" && !held.some((id) => video.status.endsWith(` ${id}`))) {
      list.push({ id: `left:${video.key}`, tone: "ask", kind: "left", title: `작업 표시가 남아 있습니다: ${shownTitle(video.title, video.topic)}`, detail: `${nameOf(video.channelId)} ${video.number}편 · 예약된 것이 없으면 대기로 되돌려 주세요.`, channelId: video.channelId, videoKey: video.key });
    }
  }
  for (const channel of channels) {
    const direct = channel.route === "youtube";
    if (channel.gone) {
      list.push({ id: `gone:${channel.id}`, tone: "ask", kind: "gone", title: direct ? `${channel.name}의 유튜브 직접 연결이 빠졌습니다` : `Buffer에 ${channel.name} 채널이 없습니다`, detail: "일부러 뺐다면 이 앱에서도 빼 주세요. 다시 연결하면 저절로 돌아옵니다.", channelId: channel.id });
    } else if (channel.route !== "studio" && channel.problem) {
      list.push({ id: `lost:${channel.id}`, tone: "alarm", kind: "lost", title: `${channel.name} 연결이 끊겼습니다`, detail: direct ? (channel.trouble ?? "설정 페이지에서 채널을 다시 연결해 주세요.") : "Buffer에서 채널을 다시 연결해야 예약된 영상이 올라갑니다.", channelId: channel.id });
    }
  }
  if (paused) {
    list.push({ id: "paused", tone: "ask", kind: "paused", title: "유튜브 직접 연결을 멈춰 두었습니다", detail: "이미 예약한 영상은 그대로 공개됩니다. 새로 올리거나 고치려면 설정 페이지에서 다시 시작해 주세요.", channelId: "" });
  }
  for (const video of videos) {
    if (video.state === "waiting") {
      list.push({ id: `approve:${video.key}`, tone: "ask", kind: "approve", title: shownTitle(video.title, video.topic), detail: `${nameOf(video.channelId)} ${video.number}편 · 승인 기다림`, channelId: video.channelId, videoKey: video.key });
    }
  }
  for (const { channelId, first, second } of clashes(posts, channels, zone, now)) {
    list.push({ id: `clash:${second.id}`, tone: "ask", kind: "clash", title: `${nameOf(channelId)} 영상 2편이 가깝습니다`, detail: `${sayMoment(first.at, zone, now)}, ${sayMoment(second.at, zone, now)}. 하루 이상 띄우는 편이 좋습니다.`, channelId, postId: second.id });
  }
  for (const post of posts) {
    if (post.status !== "scheduled" || post.title === null || post.at < now) continue;
    const channel = channelOf(post.channelId) ?? null;
    const issue = checkCandidate(
      { id: post.id, title: post.title, text: post.text, at: post.at, durationMs: post.durationMs, type: post.settings?.type ?? "short", hasVideo: true },
      { channel, posts, limit, zone, now },
    ).find((found) => (found.level === "stop" && found.field !== "channel" && found.field !== "time") || found.id === "text-alike");
    if (issue) {
      list.push({ id: `fix:${post.id}`, tone: "ask", kind: "fix", title: `고칠 점: ${shownTitle(post.title, post.text)}`, detail: issue.message, channelId: post.channelId, postId: post.id });
    }
  }
  const listed = new Set(videos.map((video) => video.posted?.id));
  for (const post of posts) {
    if ((post.status === "draft" || post.status === "approval") && !listed.has(post.id)) {
      list.push({ id: `draft:${post.id}`, tone: "tip", kind: "draft", title: `${post.via === "youtube" ? "비공개" : "초안"}: ${shownTitle(post.title, post.text)}`, detail: `${nameOf(post.channelId)} · 시각을 정하면 예약됩니다.`, channelId: post.channelId, postId: post.id });
    }
  }
  const today = dayOf(now, zone);
  for (const channel of channels) {
    if (!known.has(channel.id) || channel.route === "studio" || channel.problem) continue;
    const { lastDay } = coverage(channel, posts, zone, now);
    if (videos.some((video) => video.channelId === channel.id && video.state === "waiting")) continue;
    if (lastDay === null) {
      list.push({ id: `thin:${channel.id}`, tone: "tip", kind: "thin", title: `${channel.name}에 예약된 영상이 없습니다`, detail: "새 영상을 예약하면 채널이 쉬지 않습니다.", channelId: channel.id });
    } else if (daysBetween(today, lastDay) <= 2) {
      list.push({ id: `thin:${channel.id}`, tone: "tip", kind: "thin", title: `${channel.name} 예약이 ${sayDay(lastDay, today)}까지입니다`, detail: "그 뒤로 비어 있습니다.", channelId: channel.id });
    }
  }
  for (const task of tasks) {
    if (task.on && task.result !== "failed") continue;
    list.push({ id: `task:${task.id}`, tone: task.on ? "alarm" : "tip", kind: "task", title: task.on ? `자동 작업이 실패했습니다: ${task.name}` : `자동 작업이 꺼져 있습니다: ${task.name}`, detail: task.on ? "자동 화면에서 다시 실행할 수 있습니다." : "자동 화면에서 켤 수 있습니다.", channelId: task.channelId, taskId: task.id });
  }
  if (shortage) {
    const refill = `${sayMoment(shortage.until, zone, now)}에 다시 채워집니다.`;
    list.push(
      shortage.left === 0
        ? { id: "requests", tone: "ask", kind: "requests", title: "Buffer에 보낼 수 있는 요청을 다 썼습니다", detail: `${refill} 이미 예약한 영상은 그대로 올라갑니다.`, channelId: "" }
        : { id: "requests", tone: "tip", kind: "requests", title: `Buffer 요청이 ${shortage.left}번 남았습니다`, detail: `${refill} 그때까지 앱이 덜 읽습니다.`, channelId: "" },
    );
  }
  return list.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}

/** The most pressing tone, for the colour of the top band. @param {Todo[]} list @returns {"alarm" | "ask" | "calm"} */
export function moodOf(list) {
  if (list.some((todo) => todo.tone === "alarm")) return "alarm";
  if (list.some((todo) => todo.tone === "ask")) return "ask";
  return "calm";
}
