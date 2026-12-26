/**
 * Channels connected straight to YouTube, through the owner's own small server (../../../server).
 * A film goes out together with its publishing time, and YouTube does the rest.
 */
import { languageOf } from "../domain/text.js";
import { DAY, isoWithOffset } from "../domain/time.js";
import { ConnectorError, pick } from "./call.js";

/** @import { Caller } from "./call.js" */
/** @import { Channel, Post, PostSettings, PostStatus, Translation } from "../domain/types.js" */

const SERVER = "DAYMOV Studio";
/** Where the owner connects channels, and pauses everything. */
export const STUDIO_PAGE = "https://daymov-studio.pages.dev/";
/** How many of a channel's newest videos are looked at. */
const NEWEST = 50;
/** A private video older than this was put away on purpose: no draft that waits for its time. */
const DRAFT_LIFE = 14 * DAY;
/** From here on a video is no Short. */
const LONGEST_SHORT = 180;

/** Unlisted videos are left out: they are neither planned nor seen. @type {Record<string, PostStatus>} */
const STATUS = { scheduled: "scheduled", processing: "sending", public: "sent", private: "draft", failed: "error" };

/**
 * @typedef {{ youtubeId: string, name: string, trouble: string | null }} Line  A channel with a direct connection.
 * @typedef {{ paused: boolean, lines: Line[] }} Direct
 * @typedef {{ code: string, views: number, share: number }} Country
 * @typedef {{ from: string, to: string, views: number, countries: Country[] }} Audience
 * @typedef {{ state: string, videoId: string | null, note: string | null }} Progress
 * @typedef {ReturnType<typeof createYouTube>} YouTube
 */

const when = (/** @type {unknown} */ value) => (typeof value === "string" ? Date.parse(value) || 0 : 0);
const count = (/** @type {unknown} */ value) => (typeof value === "number" ? value : null);
const words = (/** @type {unknown} */ value) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** @param {unknown} result @returns {Direct} */
export function readDirect(result) {
  const answer = /** @type {{ channels: any[], paused?: boolean }} */ (pick(result, (value) => Array.isArray(value.channels), SERVER));
  return {
    paused: answer.paused === true,
    lines: answer.channels.filter((channel) => channel?.channel_id).map((channel) => ({ youtubeId: String(channel.channel_id), name: String(channel.title || "이름 없는 채널"), trouble: words(channel.trouble) })),
  };
}

/** @param {any} video @param {string} channelId Ours. @returns {Post | null} */
export function readVideo(video, channelId) {
  const status = STATUS[video?.status];
  if (!status || !video.video_id) return null;
  const id = String(video.video_id);
  const seconds = count(video.duration_seconds);
  const isOut = status === "sent";
  return {
    id,
    channelId,
    via: "youtube",
    status,
    at: when(video.publish_at) || when(video.published_at) || when(video.uploaded_at),
    text: String(video.description ?? ""),
    title: String(video.title ?? ""),
    link: isOut ? `https://www.youtube.com/watch?v=${id}` : `https://studio.youtube.com/video/${id}/edit`,
    assetId: null,
    durationMs: seconds ? seconds * 1000 : null,
    views: isOut ? count(video.views) : null,
    likes: isOut ? count(video.likes) : null,
    comments: isOut ? count(video.comments) : null,
    countedAt: null,
    error: status === "error" ? words(video.trouble) : null,
    note: words(video.note),
    language: words(video.language),
    translations: readTranslations(video.translations),
    settings: {
      type: seconds !== null && seconds > LONGEST_SHORT ? "regularVideo" : "short",
      categoryId: String(video.category_id || "22"),
      privacy: "public",
      license: "youtube",
      notifySubscribers: true,
      madeForKids: video.made_for_kids === true,
      embeddable: true,
      isAiGenerated: false,
    },
  };
}

/** Only an answer about single videos carries the words themselves. @param {any} value @returns {Translation[]} */
function readTranslations(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).map(([code, item]) => ({ code, title: String(item?.title ?? ""), description: String(item?.description ?? "") }));
}

/** @param {unknown} result @param {string} channelId @param {number} now @returns {Post[]} */
export function readVideos(result, channelId, now) {
  const { videos } = /** @type {{ videos: any[] }} */ (pick(result, (value) => Array.isArray(value.videos), SERVER));
  return videos.map((video) => readVideo(video, channelId)).filter((post) => post !== null && !(post.status === "draft" && now - post.at > DRAFT_LIFE)).map((post) => /** @type {Post} */ (post));
}

/** @param {unknown} result @returns {Audience} */
export function readAudience(result) {
  const found = /** @type {any} */ (pick(result, (value) => Array.isArray(value.countries), SERVER));
  return {
    from: String(found.from ?? ""),
    to: String(found.to ?? ""),
    views: count(found.views) ?? 0,
    countries: found.countries.map((/** @type {any} */ item) => ({ code: String(item.country), views: count(item.views) ?? 0, share: count(item.share) ?? 0 })),
  };
}

/** The questions behind the calendar. They hold no dates, so that a stored answer can be shown at once. */
export const QUERIES = {
  channels: {},
  /** @param {string} youtubeId */
  videos: (youtubeId) => ({ channel: youtubeId, limit: NEWEST }),
  /** @param {string} youtubeId */
  audience: (youtubeId) => ({ channel: youtubeId, days: 28 }),
};

/** @param {Caller} call */
export function createYouTube(call) {
  const idOf = (/** @type {Channel} */ channel) => channel.youtubeId ?? "";

  /** @param {unknown} result @returns {Progress} */
  function progress(result) {
    const upload = /** @type {any} */ (pick(result, (value) => typeof value.upload_id === "string", SERVER));
    return { state: String(upload.state), videoId: words(upload.video_id), note: words(upload.note) };
  }

  /** Goes on with an upload that takes more than one call. @param {string} name */
  const goOn = async (name) => progress(await call.write(SERVER, "get_upload", { upload_id: name }));

  /** @param {Channel} channel @param {string} id @param {object} change */
  const update = (channel, id, change) => call.write(SERVER, "update_video", { channel: idOf(channel), video_id: id, ...change });

  return {
    server: SERVER,
    isAllowed: () => call.isAllowed(SERVER),

    /** What is on the channel, read now and not from a stored answer. @param {Channel} channel @param {number} now */
    async videos(channel, now) {
      return readVideos(await call.read(SERVER, "list_videos", QUERIES.videos(idOf(channel)), { refresh: true, keep: 7 * DAY }), channel.id, now);
    },

    /** One video with its translations, read now. @param {Channel} channel @param {string} id */
    async post(channel, id) {
      const result = await call.read(SERVER, "list_videos", { channel: idOf(channel), video_ids: [id] }, { refresh: true });
      const { videos } = /** @type {{ videos: any[] }} */ (pick(result, (value) => Array.isArray(value.videos), SERVER));
      const post = readVideo(videos.find((video) => video?.video_id === id), channel.id);
      if (!post) throw new ConnectorError("tool_error", SERVER, "유튜브에서 이 영상을 찾지 못했습니다. 지웠거나 일부 공개로 바꿨을 수 있습니다.");
      return post;
    },

    /**
     * Sends a film with its words and its time. `name` is this order's own: the same one again finds
     * the upload that was begun, so a repeated call never makes a second copy. When the film had
     * arrived before the order was changed, it is found as it is, and moving it is up to the caller.
     * @param {{ name: string, channel: Channel, title: string, text: string, at: number, zone: string, settings: PostSettings, film: string, picture: string | null, translations: Translation[] }} order
     */
    async schedule({ name, channel, title, text, at, zone, settings, film, picture, translations }) {
      const language = languageOf(title);
      const order = {
        channel: idOf(channel),
        upload_id: name,
        title,
        description: text,
        category_id: settings.categoryId,
        ...(language ? { language, translations: wordsByCode(translations, language) } : {}),
        publish_at: isoWithOffset(at, zone),
        made_for_kids: settings.madeForKids,
        ai_generated: settings.isAiGenerated,
        notify_subscribers: settings.notifySubscribers,
        video_link: film,
        ...(picture ? { thumbnail_link: picture } : {}),
      };
      try {
        return progress(await call.write(SERVER, "schedule_video", order));
      } catch (error) {
        if (error instanceof ConnectorError && error.code === "tool_error" && error.message.includes('"already-up"')) return goOn(name);
        throw error;
      }
    },

    goOn,

    /** Also puts a private video back on the schedule. @param {Channel} channel @param {string} id @param {number} at @param {string} zone */
    async move(channel, id, at, zone) {
      await update(channel, id, { publish_at: isoWithOffset(at, zone) });
    },

    /** @param {Channel} channel @param {string} id @param {string} title @param {string} text */
    async rewrite(channel, id, title, text) {
      await update(channel, id, { title, description: text });
    },

    /** Takes a video off the schedule and keeps it as private. @param {Channel} channel @param {string} id */
    async toDraft(channel, id) {
      await update(channel, id, { visibility: "private" });
    },

    /** @param {Channel} channel @param {Post} post @param {Translation[]} items */
    async translate(channel, post, items) {
      const language = post.language ?? languageOf(post.title ?? "") ?? "ko";
      await update(channel, post.id, { ...(post.language ? {} : { language }), translations: wordsByCode(items, language) });
    },

    /** Views by country. YouTube counts them once a day. @param {Channel} channel */
    async audience(channel) {
      return readAudience(await call.read(SERVER, "get_audience", QUERIES.audience(idOf(channel)), { fresh: DAY / 2, keep: 7 * DAY }));
    },
  };
}

/** @param {Translation[]} items @param {string} language The original's, which is no translation. */
const wordsByCode = (items, language) => Object.fromEntries(items.filter(({ code }) => code !== language).map(({ code, title, description }) => [code, { title, description }]));
