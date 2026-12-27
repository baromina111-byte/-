/**
 * The YouTube Data and Analytics APIs, as far as this server uses them.
 * https://developers.google.com/youtube/v3/docs
 */
import { Problem } from "./http.js";

/** @import { Fetch } from "./google.js" */

const DATA = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3";
const NUMBERS = "https://youtubeanalytics.googleapis.com/v2/reports";

/**
 * @typedef {"scheduled" | "public" | "unlisted" | "private" | "processing" | "failed"} VideoStatus
 *
 * @typedef {object} VideoShape
 * @property {string} video_id
 * @property {string} channel_id
 * @property {string} title
 * @property {string} description
 * @property {string[]} tags
 * @property {string} category_id
 * @property {string | null} language
 * @property {VideoStatus} status
 * @property {string | null} trouble        Why YouTube refused the video.
 * @property {string | null} publish_at
 * @property {string | null} published_at
 * @property {string | null} uploaded_at
 * @property {number | null} duration_seconds
 * @property {number | null} views
 * @property {number | null} likes
 * @property {number | null} comments
 * @property {boolean} made_for_kids
 * @property {string | null} thumbnail_url
 * @property {string} url
 */

/** What the person can do about the refusals that happen. @type {Record<string, string>} */
const REFUSALS = {
  quotaExceeded: "오늘 쓸 수 있는 유튜브 요청을 다 썼습니다. 한국 시간 오후 4~5시쯤 다시 채워집니다.",
  rateLimitExceeded: "유튜브 요청이 잠시 몰렸습니다. 1분 뒤 다시 시도해 주세요.",
  userRateLimitExceeded: "유튜브 요청이 잠시 몰렸습니다. 1분 뒤 다시 시도해 주세요.",
  uploadLimitExceeded: "이 채널이 하루에 올릴 수 있는 영상 수를 넘었습니다. 내일 다시 올려 주세요.",
  uploadRateLimitExceeded: "이 채널에 짧은 시간에 너무 많이 올렸습니다. 잠시 뒤 다시 시도해 주세요.",
  invalidTitle: "유튜브가 제목을 받지 않았습니다. 100자 이내인지, < > 기호가 없는지 확인해 주세요.",
  invalidDescription: "유튜브가 설명을 받지 않았습니다. 설명을 줄이거나 < > 기호를 빼 주세요.",
  defaultLanguageNotSet: "번역을 넣으려면 원래 제목의 언어를 먼저 정해야 합니다.",
  UPDATE_TITLE_NOT_ALLOWED_DURING_TEST_AND_COMPARE: "유튜브에서 제목 비교 시험을 하는 동안에는 제목을 바꿀 수 없습니다.",
  conflict: "유튜브가 같은 영상의 다른 변경을 처리하고 있습니다. 잠시 뒤 다시 시도해 주세요.",
  invalidTags: "유튜브가 태그를 받지 않았습니다. 모두 합쳐 500자 이내여야 합니다.",
  invalidCategoryId: "유튜브에 없는 카테고리입니다.",
  invalidPublishAt: "유튜브가 이 공개 시각을 받지 않았습니다. 앞으로 올 시각인지 확인해 주세요.",
  videoNotFound: "유튜브에서 이 영상을 찾지 못했습니다. 지웠거나 다른 채널의 영상일 수 있습니다.",
  youtubeSignupRequired: "이 구글 계정에는 유튜브 채널이 없습니다.",
  accessNotConfigured: "구글 클라우드에서 이 프로젝트의 YouTube Data API v3를 켜 주세요. 켠 뒤 몇 분 걸릴 수 있습니다.",
  SERVICE_DISABLED: "구글 클라우드에서 이 프로젝트의 YouTube API를 켜 주세요. 켠 뒤 몇 분 걸릴 수 있습니다.",
  insufficientPermissions: "연결할 때 필요한 권한에 체크하지 않았습니다. 채널을 다시 연결하고 모두 체크해 주세요.",
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: "연결할 때 필요한 권한에 체크하지 않았습니다. 채널을 다시 연결하고 모두 체크해 주세요.",
  forbiddenPrivacySetting: "유튜브가 이 공개 설정을 허락하지 않았습니다. 유튜브 스튜디오에서 이 영상의 상태를 확인해 주세요.",
};

/** Google's answer to a request it refused. @param {Response} response @returns {Promise<Problem>} */
export async function refusal(response) {
  const answer = /** @type {any} */ (await response.json().catch(() => ({})));
  const error = answer?.error ?? {};
  const reasons = [
    ...(Array.isArray(error.errors) ? error.errors.map((/** @type {any} */ item) => item?.reason) : []),
    ...(Array.isArray(error.details) ? error.details.map((/** @type {any} */ item) => item?.reason) : []),
  ].filter((reason) => typeof reason === "string");
  const known = reasons.find((reason) => reason in REFUSALS);
  const reason = known ?? reasons[0] ?? String(error.status ?? response.status);
  if (response.status === 401) return new Problem("signed-out", "유튜브 연결이 풀렸습니다. 설정 페이지에서 채널을 다시 연결해 주세요.", 401);
  const words = known ? REFUSALS[known] : `유튜브의 답: ${String(error.message ?? "이유를 알려 주지 않았습니다").replace(/<[^>]*>/g, "").slice(0, 200)}`;
  return new Problem(reason, /** @type {string} */ (words), response.status);
}

/** @param {unknown} value */
const count = (value) => (value === undefined || value === null || value === "" ? null : Number(value));

/** "PT1M3S" in seconds. @param {unknown} text */
export function secondsOf(text) {
  const found = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(text ?? ""));
  if (!found) return null;
  const [, days, hours, minutes, seconds] = found.map((part) => Number(part ?? 0));
  return (((days ?? 0) * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0);
}

/** @param {any} status @param {any} processing @returns {{ status: VideoStatus, trouble: string | null }} */
function stateOf(status, processing) {
  const upload = status?.uploadStatus;
  if (upload === "failed" || upload === "rejected" || upload === "deleted") {
    const why = status.failureReason ?? status.rejectionReason ?? upload;
    /** @type {Record<string, string>} */
    const words = {
      duplicate: "같은 영상이 이미 올라가 있습니다",
      copyright: "저작권 문제",
      claim: "저작권 신고",
      trademark: "상표권 문제",
      inappropriate: "커뮤니티 가이드 위반",
      termsOfUse: "이용 약관 위반",
      length: "영상이 너무 깁니다",
      codec: "읽을 수 없는 영상 형식",
      conversion: "변환하지 못했습니다",
      emptyFile: "빈 파일",
      invalidFile: "영상 파일이 아닙니다",
      tooSmall: "파일이 너무 작습니다",
      uploadAborted: "업로드가 중간에 멈췄습니다",
      deleted: "지운 영상",
    };
    return { status: "failed", trouble: words[why] ?? String(why) };
  }
  if (status?.privacyStatus === "private" && status.publishAt) return { status: "scheduled", trouble: null };
  if (processing?.processingStatus === "processing" || upload === "uploaded") return { status: "processing", trouble: null };
  const privacy = status?.privacyStatus;
  return { status: privacy === "public" || privacy === "unlisted" ? privacy : "private", trouble: null };
}

/** @param {any} video A video resource. @returns {VideoShape} */
export function shapeOf(video) {
  const { snippet = {}, status = {}, statistics = {}, contentDetails = {}, processingDetails } = video;
  const pictures = snippet.thumbnails ?? {};
  const picture = (pictures.medium ?? pictures.high ?? pictures.default)?.url;
  return {
    video_id: String(video.id),
    channel_id: String(snippet.channelId ?? ""),
    title: String(snippet.title ?? ""),
    description: String(snippet.description ?? ""),
    tags: Array.isArray(snippet.tags) ? snippet.tags.map(String) : [],
    category_id: String(snippet.categoryId ?? ""),
    language: snippet.defaultLanguage ?? null,
    ...stateOf(status, processingDetails),
    publish_at: status.publishAt ?? null,
    published_at: status.privacyStatus === "private" ? null : (snippet.publishedAt ?? null),
    uploaded_at: snippet.publishedAt ?? null,
    duration_seconds: secondsOf(contentDetails.duration),
    views: count(statistics.viewCount),
    likes: count(statistics.likeCount),
    comments: count(statistics.commentCount),
    made_for_kids: (status.selfDeclaredMadeForKids ?? status.madeForKids) === true,
    thumbnail_url: typeof picture === "string" && picture.startsWith("https://") ? picture : null,
    url: `https://www.youtube.com/watch?v=${video.id}`,
  };
}

/** @typedef {ReturnType<typeof createYouTube>} YouTube */

/**
 * @param {object} tools
 * @param {Fetch} tools.fetch
 * @param {(options?: { renew?: boolean }) => Promise<string>} tools.access  The channel's access token.
 */
export function createYouTube({ fetch, access }) {
  /** One request, with one new token if Google says the old one is over. @param {string} address @param {any} [init] @returns {Promise<Response>} */
  async function send(address, init = {}) {
    const go = async (/** @type {string} */ token) => fetch(address, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    const response = await go(await access());
    if (response.status !== 401 || init.once) return response;
    return go(await access({ renew: true }));
  }

  /** @param {string} path @param {Record<string, string>} query @param {any} [init] @returns {Promise<any>} */
  async function call(path, query, init) {
    const response = await send(`${path}?${new URLSearchParams(query)}`, init);
    if (!response.ok) throw await refusal(response);
    return response.json();
  }

  return {
    send,

    /** The channel behind this sign-in. */
    async me() {
      const { items = [] } = await call(`${DATA}/channels`, { part: "snippet,contentDetails,statistics,status", mine: "true" });
      return items[0] ?? null;
    },

    /** Ids of the newest uploads, private ones included for the owner. @param {string} playlist @param {number} most @returns {Promise<string[]>} */
    async newest(playlist, most) {
      try {
        const { items = [] } = await call(`${DATA}/playlistItems`, { part: "contentDetails", playlistId: playlist, maxResults: String(Math.min(50, most)) });
        return items.map((/** @type {any} */ item) => String(item.contentDetails?.videoId ?? "")).filter(Boolean);
      } catch (error) {
        // A channel without a single upload has no such list yet.
        if (error instanceof Problem && error.status === 404) return [];
        throw error;
      }
    },

    /** @param {string[]} ids @param {string} [part] @returns {Promise<any[]>} */
    async videos(ids, part = "snippet,status,statistics,contentDetails,processingDetails,localizations") {
      const unique = [...new Set(ids)];
      /** @type {any[]} */
      const found = [];
      for (let i = 0; i < unique.length; i += 50) {
        found.push(...((await call(`${DATA}/videos`, { part, id: unique.slice(i, i + 50).join(","), maxResults: "50" })).items ?? []));
      }
      return found;
    },

    /** Replaces whole parts of a video: what is left out of a part is erased. @param {string} part @param {any} resource */
    replace(part, resource) {
      return call(`${DATA}/videos`, { part }, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(resource) });
    },

    /** Opens a resumable upload and returns its address. @param {any} resource @param {{ size: number, type: string, notify: boolean, signal: AbortSignal }} file */
    async open(resource, { size, type, notify, signal }) {
      const query = new URLSearchParams({ uploadType: "resumable", part: Object.keys(resource).join(","), notifySubscribers: String(notify) });
      const response = await send(`${UPLOAD}/videos?${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(size), "X-Upload-Content-Type": type },
        body: JSON.stringify(resource),
        signal,
      });
      if (!response.ok) throw await refusal(response);
      const address = response.headers.get("location");
      if (!address?.startsWith("https://")) throw new Problem("no-session", "유튜브가 업로드 주소를 주지 않았습니다. 잠시 뒤 다시 시도해 주세요.", 502);
      return address;
    },

    /** @param {string} video @param {Uint8Array} picture @param {string} type */
    async setPicture(video, picture, type) {
      const response = await send(`${UPLOAD}/thumbnails/set?${new URLSearchParams({ videoId: video, uploadType: "media" })}`, { method: "POST", headers: { "Content-Type": type }, body: picture });
      if (!response.ok) throw await refusal(response);
    },

    /** @param {Record<string, string>} query @returns {Promise<any[][]>} */
    async report(query) {
      return (await call(NUMBERS, { ids: "channel==MINE", ...query })).rows ?? [];
    },
  };
}
