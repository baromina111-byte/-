/** Every request comes in here. What it needs is put together for it, and nothing is kept between two of them. */
import { createChannels } from "./channels.js";
import { empty, json, Problem } from "./http.js";
import { answerMcp } from "./mcp.js";
import { createOAuth } from "./oauth.js";
import { CONNECTION, createSettings } from "./settings.js";
import { createStore } from "./store.js";
import { createTools } from "./tools.js";
import { createUploads, uploadShape } from "./uploads.js";
import { createSlips, createVault } from "./vault.js";

/** @import { Database } from "./store.js" */
/** @import { Fetch } from "./google.js" */

/**
 * @typedef {object} Env
 * @property {Database} DB
 * @property {string} VAULT_KEY     32 random bytes in base64, a secret of the deployment.
 * @property {string} ORIGIN        "https://…", the one address this server answers at.
 *
 * @typedef {{ waitUntil: (promise: Promise<unknown>) => void }} Context
 */

const INFO = { name: "daymov-studio", title: CONNECTION, version: "1.0.0" };
const INSTRUCTIONS =
  "Manages the YouTube channels that the person connected: uploads films, schedules them, changes titles, translations, times and thumbnails, and shows counts and countries. Start with list_channels. Times always carry a time zone; people here mostly mean Asia/Seoul. Before a video is made public or a schedule is changed, the person should have agreed to exactly that. Messages in answers are Korean and meant to be passed on.";

/** Browsers that may talk to the connector. Claude itself asks from its servers and names no origin. */
const BROWSERS = ["https://claude.ai", "https://claude.com"];

/** @param {Request} request @param {Env} env @param {Context} context @param {{ fetch?: Fetch, now?: () => number, timeout?: (ms: number) => AbortSignal }} [world] */
export async function handle(request, env, context, { fetch = (input, init) => globalThis.fetch(input, init), now = Date.now, timeout = (ms) => AbortSignal.timeout(ms) } = {}) {
  const url = new URL(request.url);
  const origin = env.ORIGIN;
  // Every version ever deployed keeps an address of its own. Only the real one is answered.
  if (url.origin !== origin) return request.method === "GET" ? empty(308, { Location: `${origin}${url.pathname}${url.search}` }) : empty(404);

  const later = (/** @type {Promise<unknown>} */ work) => context.waitUntil(work.catch((error) => console.error("left undone", error)));
  const store = createStore(env.DB);
  const vault = createVault(env.VAULT_KEY);
  const slips = createSlips(vault, now);
  const paused = async () => (await store.settings.get("paused")) === "1";
  const channels = createChannels({ fetch, store, vault, now });
  const uploads = createUploads({ fetch, store, vault, channels, paused, now, timeout, origin });
  const oauth = createOAuth({ store, slips, now, origin });
  const path = url.pathname;
  const route = `${request.method} ${path}`;

  try {
    if (path === "/mcp") {
      const from = request.headers.get("origin");
      if (from && from !== origin && !BROWSERS.includes(from)) return empty(403);
      const locked = await oauth.guard(request);
      if (locked) return locked;
      const tools = createTools({ fetch, store, channels, uploads, paused, now, timeout, origin, later });
      return await answerMcp(request, { tools, paused, info: INFO, instructions: INSTRUCTIONS });
    }

    if (/^\/\.well-known\/oauth-(protected-resource|authorization-server)(\/mcp)?$/.test(path)) return request.method === "GET" ? oauth.metadata(path) : empty(405);
    if (route === "POST /oauth/register") return await oauth.register(request);
    if (route === "POST /oauth/token") {
      const answer = await oauth.token(request);
      // About once an hour, and never for a stranger: the database counts every row that is looked at.
      if (answer.ok) later(tidyUp());
      return answer;
    }
    if (route === "POST /oauth/revoke") return await oauth.revoke(request);
    if (route === "GET /authorize") return await oauth.authorize(url);

    if (request.method === "PUT" && path.startsWith("/push/")) {
      const row = await uploads.receive(path.slice("/push/".length), request);
      return json({ ...uploadShape(row), next_byte: row.sent });
    }

    const settings = createSettings({ fetch, store, vault, slips, channels, oauth, now, origin });
    if (route === "GET /google/callback") return await settings.returned(url, request);
    if (route === "GET /api/state") return await settings.state(request);
    if (request.method === "POST" && path.startsWith("/api/")) return await settings.act(path.slice("/api/".length), request);
    return empty(404);
  } catch (error) {
    if (error instanceof Problem) return json({ error: error.code, message: error.message }, error.status);
    console.error(route.replace(/\/push\/.*/, "/push/…"), error);
    return json({ error: "broken", message: "서버에서 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요." }, 500);
  }

  /** Throws away what has expired. */
  async function tidyUp() {
    await store.keys.sweep(now());
    await store.uploads.sweep(now());
    await store.log.sweep();
  }
}
