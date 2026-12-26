/**
 * What is looked at before a video goes out. The limits come from YouTube's own pages (read on
 * 2026-12-27): title at most 100 characters and description at most 5,000, both without < and >;
 * more than 60 hashtags are all ignored; a Short lasts up to three minutes; links in a Short's
 * description cannot be tapped.
 */
import { freeSeats, holdsPlace, keepsDistance, LEAD, ruleOf } from "./planner.js";
import { countCharacters, hashtagsIn, hasLink, likeness, shownTitle, titleKey } from "./text.js";
import { sayMoment } from "./time.js";

/** @import { Channel, Issue, IssueLevel, Post } from "./types.js" */

export const TITLE_LIMIT = 100;
export const TEXT_LIMIT = 5000;
export const HASHTAG_LIMIT = 60;
export const SHORT_LIMIT_MS = 180_000;
/** Buffer takes no larger file. */
export const BUFFER_FILE = 100 * 1024 * 1024;
const TITLE_COMFORT = 50;
const TOO_ALIKE = 0.55;

/** @type {Record<IssueLevel, number>} */
const WEIGHT = { stop: 0, warn: 1, note: 2 };

/**
 * @typedef {object} Candidate
 * @property {string | null} id        The post's own id when it already exists.
 * @property {string} title
 * @property {string} text
 * @property {number | null} at
 * @property {number | null} durationMs
 * @property {"short" | "regularVideo"} type
 * @property {boolean} hasVideo
 * @property {number} [size]            In bytes, where it is known.
 */

/**
 * @param {Candidate} candidate
 * @param {{ channel: Channel | null, posts: Post[], limit: number | null, zone: string, now: number }} context
 * @returns {Issue[]}
 */
export function checkCandidate(candidate, { channel, posts, limit, zone, now }) {
  /** @type {Issue[]} */
  const issues = [];
  const add = (
    /** @type {IssueLevel} */ level,
    /** @type {Issue["field"]} */ field,
    /** @type {string} */ id,
    /** @type {string} */ message,
  ) => issues.push({ id, level, field, message });

  const title = candidate.title.trim();
  const length = countCharacters(title);
  if (!title) add("stop", "title", "title-empty", "제목을 적어 주세요.");
  if (length > TITLE_LIMIT) add("stop", "title", "title-long", `제목은 100자까지입니다. 지금 ${length}자입니다.`);
  else if (length > TITLE_COMFORT) add("note", "title", "title-wide", `제목이 ${length}자입니다. 휴대폰에서는 뒤쪽이 잘릴 수 있습니다.`);
  if (/[<>]/.test(title)) add("stop", "title", "title-marks", "제목에 < 나 > 를 쓸 수 없습니다.");

  const textLength = countCharacters(candidate.text);
  if (!candidate.text.trim()) add("warn", "text", "text-empty", "설명이 비어 있습니다. 검색에 걸리려면 두 줄은 적는 편이 좋습니다.");
  if (textLength > TEXT_LIMIT) add("stop", "text", "text-long", `설명은 5,000자까지입니다. 지금 ${textLength.toLocaleString("ko-KR")}자입니다.`);
  if (/[<>]/.test(candidate.text)) add("stop", "text", "text-marks", "설명에 < 나 > 를 쓸 수 없습니다.");

  const tags = hashtagsIn(`${title} ${candidate.text}`).length;
  if (tags > HASHTAG_LIMIT) add("stop", "text", "tags-many", `해시태그가 ${tags}개입니다. 60개를 넘으면 유튜브가 모두 무시합니다.`);
  else if (candidate.text.trim() && tags === 0) add("note", "text", "tags-none", "해시태그가 없습니다. 3~5개를 넣으면 좋습니다.");
  if (candidate.type === "short" && hasLink(candidate.text)) add("note", "text", "link-dead", "쇼츠 설명에 넣은 링크는 눌리지 않습니다. 보여 주기만 합니다.");

  if (!candidate.hasVideo) add("stop", "video", "video-none", "영상을 골라 주세요.");
  if (candidate.type === "short" && candidate.durationMs !== null && candidate.durationMs > SHORT_LIMIT_MS) {
    add("stop", "video", "video-long", "쇼츠는 3분까지입니다.");
  }

  if (!channel) {
    add("stop", "channel", "channel-none", "채널을 골라 주세요.");
    return sortIssues(issues);
  }

  const others = posts.filter((post) => post.id !== candidate.id);
  const key = titleKey(title);
  const twin = key ? others.find((post) => post.title && titleKey(post.title) === key) : undefined;
  if (twin) {
    const same = twin.channelId === channel.id;
    add(same ? "stop" : "warn", "title", "title-twin", same ? "이 채널에 같은 제목의 영상이 이미 있습니다." : "다른 채널에 같은 제목의 영상이 있습니다.");
  } else if (candidate.text.trim()) {
    const alike = others.find((post) => post.channelId === channel.id && likeness(post.text, candidate.text) > TOO_ALIKE);
    if (alike) add("warn", "text", "text-alike", `설명이 "${shownTitle(alike.title, alike.text)}"과 거의 같습니다. 비슷한 글이 반복되면 유튜브가 대량 제작으로 볼 수 있습니다.`);
  }

  if (candidate.at !== null) {
    if (candidate.at < now + LEAD / 2) add("stop", "time", "time-past", "올릴 시각이 이미 지났거나 너무 가깝습니다.");
    const rule = ruleOf(channel, posts, zone, now);
    const own = others.filter((post) => post.channelId === channel.id && holdsPlace(post));
    const near = own.find((post) => !keepsDistance(candidate.at ?? 0, [post.at], rule.minGapHours));
    if (near) add("warn", "time", "time-near", `${sayMoment(near.at, zone, now)}에 같은 채널 영상이 있습니다. 하루 이상 띄우는 편이 좋습니다.`);
  } else {
    add("stop", "time", "time-none", "올릴 시각을 정해 주세요.");
  }

  if (channel.route === "youtube" && channel.problem) add("stop", "channel", "channel-lost", channel.trouble ?? "이 채널의 유튜브 연결이 끊겼습니다. 설정 페이지에서 다시 연결해 주세요.");
  if (channel.route === "buffer") {
    if (channel.problem) add("stop", "channel", "channel-lost", "Buffer에서 이 채널의 연결이 끊겼습니다. Buffer에서 다시 연결해 주세요.");
    if ((candidate.size ?? 0) > BUFFER_FILE) add("stop", "video", "video-big", "이 영상은 100MB가 넘어 Buffer로 보낼 수 없습니다.");
    const already = posts.some((post) => post.id === candidate.id && post.status === "scheduled");
    if (!already && freeSeats(posts, channel.id, limit) < 1) {
      add("stop", "channel", "channel-full", `Buffer 무료 요금제는 채널마다 ${limit}편까지 예약됩니다. 한 편이 올라가면 자리가 납니다.`);
    }
  }
  return sortIssues(issues);
}

/** @param {Issue[]} issues */
function sortIssues(issues) {
  return issues.sort((a, b) => WEIGHT[a.level] - WEIGHT[b.level]);
}

/** @param {Issue[]} issues */
export function isReady(issues) {
  return issues.every((issue) => issue.level !== "stop");
}
