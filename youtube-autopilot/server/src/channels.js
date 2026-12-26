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

  /** The Google client the person made, or null before that. @returns {Promise<GoogleClient | null>} */
  async function client() {
    const [id, secret] = await Promise.all([store.settings.get("google_id"), store.settings.get("google_secret")]);
    return id && secret ? { id, secret: await vault.open(secret, "google_secret") } : null;
  }

  /** @param {ChannelRow} row @param {{ renew?: boolean }} [options] */
  async function access(row, { renew = false } = {}) {
    // Five spare minutes: a token must outlive the piece of film that is sent with it.
    if (!renew && row.access && row.access_until > now() + SPARE) return vault.open(row.access, `access:${row.id}`);
    const known = await client();
    if (!known) throw new Problem("no-client", "구글 연결 정보가 없습니다. 설정 페이지에서 다시 넣어 주세요.", 409);
    try {
      const tokens = await freshAccess(fetch, known, await vault.open(row.refresh, `refresh:${row.id}`));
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

    /** A channel by its id, its handle or its name. @param {string} wanted @returns {Promise<ChannelRow>} */
    async find(wanted) {
      const rows = await store.channels.list();
      const text = wanted.trim().toLowerCase();
      const row =
        rows.find((channel) => channel.id === wanted.trim()) ??
        rows.find((channel) => channel.handle && channel.handle.toLowerCase().replace(/^@/, "") === text.replace(/^@/, "")) ??
        rows.find((channel) => channel.title.toLowerCase() === text);
      if (row) return row;
      const names = rows.map((channel) => channel.title).join(", ");
      throw new Problem("no-such-channel", names ? `연결된 채널이 아닙니다: ${wanted.slice(0, 60)}. 연결된 채널: ${names}` : "아직 연결된 채널이 없습니다. 설정 페이지에서 채널을 연결해 주세요.", 404);
    },
  };
}
