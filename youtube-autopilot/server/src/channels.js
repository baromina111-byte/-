/** The connected channels and the keys to them. */
import { freshAccess } from "./google.js";
import { Problem } from "./http.js";
import { createYouTube } from "./youtube.js";

/** @import { Fetch, GoogleClient } from "./google.js" */
/** @import { ChannelRow, Store } from "./store.js" */
/** @import { Vault } from "./vault.js" */
/** @import { YouTube } from "./youtube.js" */

const SPARE = 5 * 60_000;

/** @typedef {ReturnType<typeof createChannels>} Channels */

/** @param {{ fetch: Fetch, store: Store, vault: Vault, now: () => number }} tools */
export function createChannels({ fetch, store, vault, now }) {
  /** @type {Map<string, YouTube>} */
  const opened = new Map();

  /** Null for what was sealed with another VAULT_KEY: the person can then give it again. @param {string} sealed @param {string} place */
  const open = (sealed, place) => vault.open(sealed, place).catch(() => null);

  /** The Google client the person made, or null before that. @returns {Promise<GoogleClient | null>} */
  async function client() {
    const [id, sealed] = await Promise.all([store.settings.get("google_id"), store.settings.get("google_secret")]);
    const secret = sealed && (await open(sealed, "google_secret"));
    return id && secret ? { id, secret } : null;
  }

  /** @param {ChannelRow} row @param {{ renew?: boolean }} [options] */
  async function access(row, { renew = false } = {}) {
    // Five spare minutes: a token must outlive the piece of film that is sent with it.
    const kept = !renew && row.access && row.access_until > now() + SPARE ? await open(row.access, `access:${row.id}`) : null;
    if (kept) return kept;
    const known = await client();
    if (!known) throw new Problem("no-client", "구글 연결 정보가 없습니다. 설정 페이지에서 다시 넣어 주세요.", 409);
    const refresh = await open(row.refresh, `refresh:${row.id}`);
    if (!refresh) {
      const words = "이 채널의 연결 열쇠를 열지 못했습니다. 채널을 다시 연결해 주세요.";
      await store.channels.trouble(row.id, words);
      throw new Problem("grant-refused", words, 409);
    }
    try {
      const tokens = await freshAccess(fetch, known, refresh);
      row.access = await vault.seal(tokens.access_token, `access:${row.id}`);
      row.access_until = now() + tokens.expires_in * 1000;
      await store.channels.access(row.id, row.access, row.access_until);
      return tokens.access_token;
    } catch (error) {
      if (error instanceof Problem && error.code === "grant-refused") await store.channels.trouble(row.id, "구글이 연결을 끊었습니다. 채널을 다시 연결해 주세요.");
      throw error;
    }
  }

  return {
    client,

    /** @param {ChannelRow} row */
    youtube(row) {
      let found = opened.get(row.id);
      if (!found) opened.set(row.id, (found = createYouTube({ fetch, access: (options) => access(row, options) })));
      return found;
    },

    /** Keeps the name that YouTube shows now: a channel may have been renamed since it was connected. @param {ChannelRow} row @param {any} me The channel as YouTube tells it. */
    async rename(row, me) {
      const [title, handle] = [String(me.snippet?.title ?? row.title), me.snippet?.customUrl ?? row.handle];
      if (title === row.title && handle === row.handle) return;
      Object.assign(row, { title, handle });
      await store.channels.name(row.id, title, handle);
    },

    /** A channel by its id, its handle or its name. Never a guess between two. @param {string} wanted @returns {Promise<ChannelRow>} */
    async find(wanted) {
      const rows = await store.channels.list();
      const exact = rows.find((channel) => channel.id === wanted.trim());
      if (exact) return exact;
      const text = wanted.trim().toLowerCase();
      const name = text.replace(/^@/, "");
      const found = rows.filter((channel) => channel.handle?.toLowerCase().replace(/^@/, "") === name || (text === name && channel.title.toLowerCase() === name));
      if (found.length === 1) return /** @type {ChannelRow} */ (found[0]);
      const listed = (found.length ? found : rows).map((channel) => `${channel.title} (${channel.handle ?? channel.id})`).join(", ");
      if (found.length) throw new Problem("which-channel", `'${wanted.slice(0, 60)}'에 맞는 채널이 둘 이상입니다: ${listed}. @핸들이나 채널 id로 다시 알려 주세요.`, 409, { channel_ids: found.map((channel) => channel.id) });
      throw new Problem("no-such-channel", rows.length ? `연결된 채널이 아닙니다: ${wanted.slice(0, 60)}. 연결된 채널: ${listed}` : "아직 연결된 채널이 없습니다. 설정 페이지에서 채널을 연결해 주세요.", 404);
    },
  };
}
