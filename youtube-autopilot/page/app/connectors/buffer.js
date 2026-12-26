/** Buffer: channels, calendar, uploads and posts. Only YouTube channels are used. */
import { isoWithOffset, MINUTE } from "../domain/time.js";
import { ConnectorError, pick } from "./call.js";

/** @import { Caller, ReadOptions } from "./call.js" */
/** @import { Channel, Post, PostSettings, PostStatus } from "../domain/types.js" */

const SERVER = "Buffer";
const AHEAD = ["scheduled", "sending", "error", "draft", "needs_approval"];

/** @type {Record<string, PostStatus>} */
const STATUS = {
  scheduled: "scheduled",
  sending: "sending",
  sent: "sent",
  error: "error",
  draft: "draft",
  needs_approval: "approval",
};

/** @param {unknown} value */
const when = (value) => (typeof value === "string" ? Date.parse(value) || 0 : 0);

/** @param {any} error @returns {string | null} */
function sayError(error) {
  if (!error) return null;
  return typeof error === "string" ? error : String(error.message ?? JSON.stringify(error));
}

/** @param {any} node @param {Map<string, string>} channelIds Buffer's channel id to ours. @returns {Post | null} */
export function readPost(node, channelIds) {
  const channelId = channelIds.get(node?.channelId);
  const status = STATUS[node?.status];
  if (!channelId || !status) return null;
  const asset = Array.isArray(node.assets) ? node.assets.find((/** @type {any} */ a) => a?.type === "video") : null;
  const metric = (/** @type {string} */ type) => {
    const found = Array.isArray(node.metrics) ? node.metrics.find((/** @type {any} */ m) => m?.type === type) : null;
    return typeof found?.value === "number" ? found.value : null;
  };
  return {
    id: String(node.id),
    channelId,
    via: "buffer",
    status,
    at: when(status === "sent" ? node.sentAt : node.dueAt) || when(node.dueAt) || when(node.createdAt),
    text: String(node.text ?? ""),
    title: typeof node.metadata?.title === "string" ? node.metadata.title : null,
    link: safeLink(node.externalLink),
    assetId: asset?.id ? String(asset.id) : null,
    durationMs: typeof asset?.video?.durationMs === "number" ? asset.video.durationMs : null,
    views: metric("views"),
    likes: metric("reactions"),
    comments: metric("comments"),
    countedAt: when(node.metricsUpdatedAt) || null,
    error: sayError(node.error),
    settings: readSettings(node.metadata),
  };
}

/** @param {unknown} link */
function safeLink(link) {
  return typeof link === "string" && link.startsWith("https://") ? link : null;
}

/** @param {any} metadata @returns {PostSettings | null} */
function readSettings(metadata) {
  if (!metadata || typeof metadata.title !== "string") return null;
  return {
    type: metadata.type === "regularVideo" ? "regularVideo" : "short",
    categoryId: String(metadata.category?.categoryId ?? metadata.categoryId ?? "27"),
    privacy: String(metadata.privacy ?? "public"),
    license: String(metadata.license ?? "youtube"),
    notifySubscribers: metadata.notifySubscribers !== false,
    madeForKids: metadata.madeForKids === true,
    embeddable: metadata.embeddable !== false,
    isAiGenerated: metadata.isAiGenerated === true,
  };
}

/** @param {any} result @param {Map<string, string>} channelIds @returns {Post[]} */
export function readPosts(result, channelIds) {
  const page = /** @type {{ edges: any[] }} */ (pick(result, (value) => Array.isArray(value.edges), SERVER));
  return page.edges.map((edge) => readPost(edge?.node, channelIds)).filter((post) => post !== null);
}

/** @param {any} result @returns {{ bufferId: string, name: string, problem: boolean }[]} */
export function readChannels(result) {
  const list = /** @type {any[]} */ (pick(result, Array.isArray, SERVER));
  return list
    .filter((channel) => channel?.service === "youtube" && channel.id)
    .map((channel) => ({
      bufferId: String(channel.id),
      name: String(channel.displayName || channel.name || "이름 없는 채널"),
      problem: channel.isDisconnected === true || channel.isLocked === true,
    }));
}

/** @param {any} result */
export function readAccount(result) {
  const account = /** @type {any} */ (pick(result, (value) => Array.isArray(value.organizations), SERVER));
  const organization = account.organizations[0];
  if (!organization) throw new ConnectorError("unexpected_answer", SERVER, "Buffer에 작업 공간이 없습니다.");
  const limit = organization.limits?.scheduledPosts;
  return {
    organizationId: String(organization.organizationId),
    zone: typeof account.timezone === "string" ? account.timezone : "Asia/Seoul",
    limit: typeof limit === "number" && limit > 0 ? limit : null,
    channelLimit: typeof organization.limits?.channels === "number" ? organization.limits.channels : null,
  };
}

/**
 * The questions behind the calendar. They hold no dates, so a stored answer can be shown at once.
 * Numbers make an answer long: when it is refused for its size, the next question asks for fewer.
 * @param {string} organizationId
 */
export function calendarQueries(organizationId) {
  return {
    ahead: { organizationId, status: AHEAD, first: 100, sort: [{ field: "dueAt", direction: "asc" }] },
    sent: [80, 40, 20].map((first) => ({ organizationId, status: ["sent"], first, includeMetrics: true, sort: [{ field: "dueAt", direction: "desc" }] })),
  };
}

/** @typedef {ReturnType<typeof createBuffer>} Buffer */

/** @param {Caller} call */
export function createBuffer(call) {
  /** @param {string} title @param {PostSettings} settings */
  const youtube = (title, settings) => ({ youtube: { title, ...settings } });

  return {
    server: SERVER,

    /** @param {ReadOptions} [options] */
    async account(options) {
      return readAccount(await call.read(SERVER, "get_account", {}, options));
    },

    /** @param {string} organizationId @param {ReadOptions} [options] */
    async channels(organizationId, options) {
      return readChannels(await call.read(SERVER, "list_channels", { organizationId }, options));
    },

    /** What is ahead, read now and not from a stored answer. @param {string} organizationId @param {Map<string, string>} channelIds */
    async ahead(organizationId, channelIds) {
      return readPosts(await call.read(SERVER, "list_posts", calendarQueries(organizationId).ahead, { refresh: true, keep: 86_400_000 }), channelIds);
    },

    /** @param {string} postId @param {Map<string, string>} channelIds @param {ReadOptions} [options] */
    async post(postId, channelIds, options) {
      const node = /** @type {any} */ (pick(await call.read(SERVER, "get_post", { postId }, options), (value) => value.id === postId, SERVER));
      const post = readPost(node, channelIds);
      if (!post) throw new ConnectorError("unexpected_answer", SERVER, "이 글의 채널을 찾지 못했습니다.");
      return post;
    },

    /** Buffer fetches the file from a public link. @param {string} organizationId @param {string} url @param {string} name */
    async upload(organizationId, url, name) {
      const asset = /** @type {any} */ (pick(await call.write(SERVER, "upload_asset", { organizationId, url, name }), (value) => Boolean(value.id ?? value.asset?.id), SERVER));
      const body = asset.asset ?? asset;
      return { assetId: String(body.id), status: String(body.status ?? "processing") };
    },

    /** @param {string} organizationId @param {string} assetId @returns {Promise<"ready" | "processing" | "failed" | "missing">} */
    async assetState(organizationId, assetId) {
      const result = await call.read(SERVER, "list_assets", { organizationId, ids: [assetId] }, { refresh: true });
      const answer = /** @type {any} */ (pick(result, (value) => Array.isArray(value) || Array.isArray(value.assets), SERVER));
      const asset = (Array.isArray(answer) ? answer : answer.assets).find((/** @type {any} */ item) => item?.id === assetId);
      if (!asset) return "missing";
      return asset.status === "ready" || asset.status === "failed" ? asset.status : "processing";
    },

    /**
     * @param {{ channel: Channel, assetId: string, title: string, text: string, at: number, zone: string, settings: PostSettings }} post
     * @returns {Promise<string>} The new post's id.
     */
    async create({ channel, assetId, title, text, at, zone, settings }) {
      const result = await call.write(SERVER, "create_post", {
        channelId: channel.bufferId,
        schedulingType: "automatic",
        mode: "customScheduled",
        dueAt: isoWithOffset(at, zone),
        text,
        assets: [{ video: { id: assetId } }],
        metadata: youtube(title, settings),
      });
      const created = /** @type {any} */ (pick(result, (value) => Boolean(value.id ?? value.post?.id), SERVER));
      return String(created.id ?? created.post.id);
    },

    /** Also turns a draft into a scheduled post. @param {string} postId @param {number} at @param {string} zone */
    async move(postId, at, zone) {
      await call.write(SERVER, "edit_post", { postId, mode: "customScheduled", dueAt: isoWithOffset(at, zone), saveToDraft: false });
    },

    /** @param {string} postId @param {string} title @param {string} text @param {PostSettings} settings */
    async rewrite(postId, title, text, settings) {
      await call.write(SERVER, "edit_post", { postId, text, metadata: youtube(title, settings) });
    },

    /** Takes a post out of the calendar without deleting it. @param {string} postId */
    async toDraft(postId) {
      await call.write(SERVER, "edit_post", { postId, saveToDraft: true });
    },
  };
}

/**
 * Looks for a post that a write may have made although its answer was lost: same video, or the
 * same words at the same minute.
 * @param {Post[]} posts @param {{ channelId: string, assetId: string | null, text: string, at: number }} sought
 */
export function findLost(posts, { channelId, assetId, text, at }) {
  const own = posts.filter((post) => post.channelId === channelId);
  return (
    own.find((post) => assetId !== null && post.assetId === assetId) ??
    own.find((post) => Math.abs(post.at - at) < MINUTE && post.text.trim() === text.trim()) ??
    null
  );
}
