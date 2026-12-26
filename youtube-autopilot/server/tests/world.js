/**
 * A small Google and a small Cloudflare for the tests. Google's part keeps to what its documents
 * say, above all where that is inconvenient: parts are replaced whole, sessions want exact ranges,
 * and an answer can get lost after the work is done.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handle } from "../src/app.js";
import { fingerprint, randomKey } from "../src/vault.js";

/** @import { Statement } from "../src/store.js" */

export const ORIGIN = "https://studio.test";
export const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** Monday, 10:00 in Seoul. */
export const START = Date.parse("2027-01-04T10:00:00+09:00");
export const KIB = 1024;

const answer = (/** @type {unknown} */ value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...headers } });
const refuse = (/** @type {number} */ status, /** @type {string} */ reason, message = reason) => answer({ error: { code: status, message, errors: [{ reason, message }] } }, status);

/** Cloudflare D1, played by SQLite. */
export function createDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const database = {
    /** How often it was asked: strangers must not use up the day's allowance. */
    asked: 0,
    /** Lets something else happen just before a statement runs. @type {(sql: string) => Promise<void> | void} */
    meddle: () => {},
    /** @param {string} sql */
    prepare: (sql) => statement(sql, []),
    /** Everything in it, to compare. */
    dump: () => JSON.stringify(["settings", "channels", "uploads", "keys", "log"].map((table) => sqlite.prepare(`SELECT * FROM ${table}`).all())),
  };
  /** @param {string} sql @param {any[]} values @returns {Statement} */
  const statement = (sql, values) => {
    const ask = async (/** @type {(ready: import("node:sqlite").StatementSync) => any} */ way) => {
      database.asked += 1;
      await database.meddle(sql);
      return way(sqlite.prepare(sql));
    };
    return {
      bind: (...given) => statement(sql, given),
      first: () => ask((ready) => ready.get(...values) ?? null),
      all: () => ask((ready) => ({ results: ready.all(...values) })),
      run: () => ask((ready) => ({ meta: { changes: Number(ready.run(...values).changes) } })),
    };
  };
  return database;
}

/**
 * @typedef {{ id: string, title: string, handle: string, videos: Map<string, any> }} Channel
 * @typedef {{ bytes: Uint8Array, type?: string, ranges?: boolean, closed?: boolean }} File
 */

export function createGoogle({ now = () => START } = {}) {
  const client = { id: "1234567890-abcdefghijklmnop.apps.googleusercontent.com", secret: "GOCSPX-abcdefghijklmnopqrstuvwx" };
  /** @type {Map<string, Channel>} */
  const channels = new Map();
  /** @type {Map<string, File>} */
  const files = new Map();
  /** @type {Map<string, any>} */
  const codes = new Map();
  /** @type {Map<string, { channel: Channel | null, scopes: string[], over?: boolean }>} */
  const refreshTokens = new Map();
  /** @type {Map<string, { channel: Channel | null, scopes: string[], until: number }>} */
  const accessTokens = new Map();
  /** @type {Map<string, any>} */
  const sessions = new Map();
  /** @type {{ method: string, url: URL, headers: Headers, signal?: AbortSignal }[]} */
  const calls = [];
  let serial = 0;

  const world = {
    client,
    channels,
    files,
    calls,
    refreshTokens,
    accessTokens,
    sessions,
    /**
     * Looks at a request before Google does: may answer it itself, break the line, or do something
     * between Google's work and its answer.
     * @type {(request: { method: string, url: URL, headers: Headers }) => Response | "cut" | "cut after" | (() => unknown) | void}
     */
    meddle: () => {},
    /** Whether films are worked on at once. */
    quick: true,
    phoneVerified: true,
    /** What the person does on Google's page: chooses a channel and ticks boxes. @param {string} address @param {string} channelId @param {{ untick?: string }} [choice] */
    signIn(address, channelId, { untick } = {}) {
      const url = new URL(address);
      const query = Object.fromEntries(url.searchParams);
      const code = `4/code-${(serial += 1)}`;
      const scopes = String(query["scope"]).split(" ").filter((scope) => !untick || !scope.endsWith(untick));
      codes.set(code, { channel: channels.get(channelId) ?? null, scopes, challenge: query["code_challenge"], redirect: query["redirect_uri"], offline: query["access_type"] === "offline" && String(query["prompt"]).includes("consent") });
      const back = new URL(String(query["redirect_uri"]));
      back.search = new URLSearchParams({ state: String(query["state"]), code, scope: scopes.join(" ") }).toString();
      return back.href;
    },
    /** @param {string} id @param {string} title */
    addChannel(id, title) {
      const channel = { id, title, handle: `@${title.toLowerCase().replaceAll(" ", ".")}`, videos: new Map() };
      channels.set(id, channel);
      return channel;
    },
    /** @param {string} id @param {number} size @param {Partial<File>} [more] */
    addFile(id, size, more = {}) {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + (i >> 8)) % 251;
      files.set(id, { bytes, type: "video/mp4", ranges: true, ...more });
      return `https://drive.google.com/file/d/${id}/view?usp=sharing`;
    },
    /** YouTube finishes working on every film. */
    finish() {
      for (const channel of channels.values()) for (const video of channel.videos.values()) finished(video);
    },
    /** @param {string} input @param {any} [init] */
    fetch: async (input, init = {}) => {
      const url = new URL(input);
      const headers = new Headers(init.headers);
      const method = init.method ?? "GET";
      calls.push({ method, url, headers, signal: init.signal });
      const meddled = world.meddle({ method, url, headers });
      if (meddled === "cut" || meddled instanceof Response || init.signal?.aborted) {
        await init.body?.cancel?.();
        if (meddled instanceof Response) return meddled;
        throw init.signal?.reason ?? new TypeError("network connection lost");
      }
      const response = await route(method, url, headers, init.body);
      // What a function gives back takes the place of Google's own answer, after the work was done.
      const instead = typeof meddled === "function" ? await meddled() : null;
      if (instead instanceof Response) return instead;
      if (meddled === "cut after") throw new TypeError("network connection lost");
      // Whoever has stopped waiting never sees the answer.
      init.signal?.throwIfAborted();
      return response;
    },
  };

  /** @param {any} video */
  function finished(video) {
    if (video.status.uploadStatus !== "uploaded") return;
    video.status.uploadStatus = "processed";
    video.processingDetails = { processingStatus: "succeeded" };
  }

  /** @param {Headers} headers */
  function who(headers) {
    const token = accessTokens.get((headers.get("authorization") ?? "").replace("Bearer ", ""));
    return token && token.until > now() ? token : null;
  }

  /** @param {any} body @returns {Promise<Uint8Array>} */
  const bytesOf = async (body) => (body ? new Uint8Array(await new Response(body).arrayBuffer()) : new Uint8Array(0));

  /** @param {string} method @param {URL} url @param {Headers} headers @param {any} body @returns {Promise<Response>} */
  async function route(method, url, headers, body) {
    if (url.hostname === "drive.usercontent.google.com") return download(url, headers);
    if (url.href === "https://oauth2.googleapis.com/token") return tokens(new URLSearchParams(body));
    if (url.href === "https://oauth2.googleapis.com/revoke") {
      const token = refreshTokens.get(new URLSearchParams(body).get("token") ?? "");
      if (token) token.over = true;
      return answer({}, token ? 200 : 400);
    }
    const token = who(headers);
    if (!token) return refuse(401, "authError", "Invalid Credentials");
    const can = (/** @type {string} */ name) => token.scopes.some((scope) => scope.endsWith(name));
    if (!token.channel) return url.pathname.endsWith("/channels") ? answer({ items: [] }) : refuse(401, "youtubeSignupRequired");
    const { channel } = token;
    const writes = can("/auth/youtube");

    if (url.hostname === "youtubeanalytics.googleapis.com") return can("yt-analytics.readonly") ? report(url) : refuse(403, "insufficientPermissions");
    const route = `${method} ${url.pathname}`;
    if (route === "GET /youtube/v3/channels") {
      return answer({ items: [{ id: channel.id, snippet: { title: channel.title, customUrl: channel.handle, thumbnails: { default: { url: "https://yt3.ggpht.com/x" } } }, contentDetails: { relatedPlaylists: { uploads: `UU${channel.id.slice(2)}` } }, statistics: { subscriberCount: "120", viewCount: "4500", videoCount: String(channel.videos.size) } }] });
    }
    if (route === "GET /youtube/v3/playlistItems") {
      if (!channel.videos.size) return refuse(404, "playlistNotFound");
      const newest = [...channel.videos.values()].reverse().slice(0, Number(url.searchParams.get("maxResults")));
      return answer({ items: newest.map((video) => ({ contentDetails: { videoId: video.id } })) });
    }
    if (route === "GET /youtube/v3/videos") {
      const parts = (url.searchParams.get("part") ?? "").split(",");
      const found = (url.searchParams.get("id") ?? "").split(",").flatMap((id) => [...channels.values()].map((one) => one.videos.get(id)).filter(Boolean));
      return answer({ items: found.map((video) => shown(video, parts)) });
    }
    if (!writes) return refuse(403, "insufficientPermissions");
    if (route === "PUT /youtube/v3/videos") return update(channel, (url.searchParams.get("part") ?? "").split(","), JSON.parse(body));
    if (route === "POST /upload/youtube/v3/videos") return openSession(channel, url, headers, JSON.parse(body));
    if (route === "PUT /upload/youtube/v3/videos") return receive(url, headers, await bytesOf(body));
    if (route === "POST /upload/youtube/v3/thumbnails/set") {
      const video = channel.videos.get(url.searchParams.get("videoId") ?? "");
      if (!video) return refuse(404, "videoNotFound");
      if (!world.phoneVerified) return refuse(403, "forbidden", "The authenticated user doesn't have permissions to upload and set custom video thumbnails.");
      video.picture = { type: headers.get("content-type"), size: (await bytesOf(body)).length, early: video.status.uploadStatus !== "processed" };
      return answer({ items: [{}] });
    }
    throw new Error(`the fake Google does not know ${route}`);
  }

  /** @param {any} video @param {string[]} parts */
  function shown(video, parts) {
    /** @type {any} */
    const copy = { id: video.id };
    for (const part of parts) if (video[part]) copy[part] = structuredClone(video[part]);
    // YouTube tells this in the answer to a change only.
    if (copy.status) delete copy.status.containsSyntheticMedia;
    return copy;
  }

  /** @param {URL} url @param {Headers} headers */
  function download(url, headers) {
    const file = files.get(url.searchParams.get("id") ?? "");
    if (!file || file.closed) return new Response("<html>Sign in</html>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.get("range") ?? "");
    const type = { "Content-Type": file.type ?? "video/mp4" };
    if (!range || !file.ranges) return new Response(/** @type {any} */ (file.bytes), { headers: { ...type, "Content-Length": String(file.bytes.length) } });
    const [from, to] = [Number(range[1]), Math.min(Number(range[2]), file.bytes.length - 1)];
    if (from >= file.bytes.length) return new Response(null, { status: 416 });
    return new Response(/** @type {any} */ (file.bytes.slice(from, to + 1)), { status: 206, headers: { ...type, "Content-Range": `bytes ${from}-${to}/${file.bytes.length}` } });
  }

  /** @param {URLSearchParams} form */
  async function tokens(form) {
    if (form.get("client_id") !== client.id || form.get("client_secret") !== client.secret) return answer({ error: "invalid_client" }, 401);
    /** @type {{ channel: Channel | null, scopes: string[] }} */
    let grant;
    /** @type {any} */
    const extra = {};
    if (form.get("grant_type") === "refresh_token") {
      const known = refreshTokens.get(form.get("refresh_token") ?? "");
      if (!known || known.over) return answer({ error: "invalid_grant" }, 400);
      grant = known;
    } else {
      const code = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      if (!code || code.redirect !== form.get("redirect_uri") || code.challenge !== (await fingerprint(form.get("code_verifier") ?? ""))) return answer({ error: "invalid_grant" }, 400);
      grant = { channel: code.channel, scopes: code.scopes };
      if (code.offline) {
        extra.refresh_token = `1//refresh-${(serial += 1)}`;
        refreshTokens.set(extra.refresh_token, grant);
      }
    }
    const access = `ya29.access-${(serial += 1)}`;
    accessTokens.set(access, { ...grant, until: now() + HOUR });
    return answer({ access_token: access, expires_in: 3599, scope: grant.scopes.join(" "), token_type: "Bearer", ...extra });
  }

  /** @param {any} resource @returns {Response | null} */
  function faulty(resource) {
    const { snippet, status, localizations } = resource;
    if (snippet && (!snippet.title || snippet.title.length > 100 || /[<>]/.test(snippet.title))) return refuse(400, "invalidTitle");
    if (snippet && !/^\d+$/.test(snippet.categoryId ?? "")) return refuse(400, "invalidCategoryId");
    if (status?.publishAt && (status.privacyStatus !== "private" || Date.parse(status.publishAt) <= now())) return refuse(400, "invalidPublishAt");
    if (localizations && Object.keys(localizations).length && !resource.language) return refuse(400, "defaultLanguageNotSet");
    return null;
  }

  /** Each part is replaced whole, and what was left out goes back to its default. @param {Channel} channel @param {string[]} parts @param {any} given */
  function update(channel, parts, given) {
    const video = channel.videos.get(given.id);
    if (!video) return refuse(404, "videoNotFound");
    const language = given.snippet?.defaultLanguage ?? video.snippet.defaultLanguage;
    const fault = faulty({ ...given, language });
    if (fault) return fault;
    if (parts.includes("snippet")) video.snippet = { description: "", tags: undefined, ...given.snippet, channelId: channel.id, publishedAt: video.snippet.publishedAt, thumbnails: video.snippet.thumbnails };
    if (parts.includes("status")) {
      if (given.status.publishAt && video.wasPublic) return refuse(400, "invalidPublishAt");
      video.status = { uploadStatus: video.status.uploadStatus, embeddable: false, publicStatsViewable: false, license: "youtube", ...given.status };
      if (video.status.privacyStatus === "public") video.wasPublic = true;
    }
    if (parts.includes("localizations")) video.localizations = given.localizations;
    return answer({ ...shown(video, parts), status: parts.includes("status") ? video.status : undefined });
  }

  /** @param {Channel} channel @param {URL} url @param {Headers} headers @param {any} resource */
  function openSession(channel, url, headers, resource) {
    const fault = faulty({ ...resource, language: resource.snippet?.defaultLanguage });
    if (fault) return fault;
    const id = `session-${(serial += 1)}`;
    sessions.set(id, { channel, resource, size: Number(headers.get("x-upload-content-length")), type: headers.get("x-upload-content-type"), notify: url.searchParams.get("notifySubscribers"), got: [], length: 0, video: null });
    return new Response(null, { headers: { Location: `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=${id}` } });
  }

  /** @param {URL} url @param {Headers} headers @param {Uint8Array} bytes */
  function receive(url, headers, bytes) {
    const session = sessions.get(url.searchParams.get("upload_id") ?? "");
    if (!session) return new Response("Not Found", { status: 404 });
    const more = () => new Response(null, { status: 308, headers: session.length ? { Range: `bytes=0-${session.length - 1}` } : {} });
    const range = headers.get("content-range") ?? "";
    if (/^bytes \*\/\d+$/.test(range)) return session.video ? answer(shown(session.video, Object.keys(session.resource))) : more();
    const [, from, to, total] = (/^bytes (\d+)-(\d+)\/(\d+)$/.exec(range) ?? []).map(Number);
    if (total !== session.size || from !== session.length || Number(to) - Number(from) + 1 !== bytes.length) return refuse(400, "badContentRange");
    if (Number(to) + 1 < Number(total) && bytes.length % (256 * KIB)) return refuse(400, "badChunkSize");
    session.got.push(bytes);
    session.length += bytes.length;
    if (session.length < session.size) return more();
    const id = `video-${String((serial += 1)).padStart(5, "0")}`;
    const { snippet, status, localizations } = session.resource;
    session.video = {
      id,
      bytes: Buffer.concat(session.got),
      snippet: { ...snippet, channelId: session.channel.id, publishedAt: new Date(now()).toISOString(), thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } } },
      status: { ...status, uploadStatus: "uploaded" },
      statistics: { viewCount: "0", likeCount: "0", commentCount: "0" },
      contentDetails: { duration: "PT15S" },
      processingDetails: { processingStatus: "processing" },
      ...(localizations ? { localizations } : {}),
    };
    // A film that comes after its time is public at that moment.
    if (Date.parse(status.publishAt) <= now()) {
      delete session.video.status.publishAt;
      session.video.status.privacyStatus = "public";
    } else if (status.publishAt) session.video.status.publishAt = new Date(status.publishAt).toISOString().replace(".000Z", "Z");
    session.channel.videos.set(id, session.video);
    if (world.quick) finished(session.video);
    return answer({ ...shown(session.video, Object.keys(session.resource)), status: session.video.status });
  }

  /** @param {URL} url */
  function report(url) {
    if (url.searchParams.get("dimensions") === "country") return answer({ rows: [["KR", 60, 30], ["US", 30, 20], ["JP", 10, 5]] });
    return answer({ rows: [["2027-01-01", 40, 20, 1], ["2027-01-02", 60, 35, 2]] });
  }

  return world;
}

/** The server with a browser and a Claude in front of it. */
export function createStudio() {
  let time = START;
  const now = () => time;
  const google = createGoogle({ now });
  const env = { DB: createDatabase(), VAULT_KEY: Buffer.alloc(32, 7).toString("base64"), ORIGIN };
  /** @type {Promise<unknown>[]} */
  const waiting = [];
  /** @type {Map<string, string>} */
  let jar = new Map();
  /** @type {Set<{ at: number, stop: AbortController }>} */
  const clocks = new Set();
  const timeout = (/** @type {number} */ ms) => {
    const stop = new AbortController();
    clocks.add({ at: time + ms, stop });
    return stop.signal;
  };

  const studio = {
    google,
    env,
    /** Time passes, and whoever has waited too long gives up. @param {number} ms */
    pass(ms) {
      time += ms;
      for (const clock of clocks) {
        if (clock.at > time) continue;
        clocks.delete(clock);
        clock.stop.abort(new DOMException("The operation timed out", "TimeoutError"));
      }
    },
    now,
    /** Lets everything end that was left for after the answer. */
    async settle() {
      while (waiting.length) await waiting.shift();
    },

    /** @param {string} path @param {any} [init] */
    send(path, init = {}) {
      const request = new Request(path.startsWith("https:") ? path : `${ORIGIN}${path}`, { redirect: "manual", ...init, ...(init.body && typeof init.body !== "string" ? { duplex: "half" } : {}) });
      return handle(request, env, { waitUntil: (work) => void waiting.push(work) }, { fetch: /** @type {any} */ (google.fetch), now, timeout });
    },

    /** The settings page's requests, from one browser. @param {string} name @param {unknown} [body] */
    async page(name, body) {
      const headers = { Cookie: studio.cookies() };
      const response = await studio.send(`/api/${name}`, body === undefined ? { headers } : { method: "POST", headers: { ...headers, Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      studio.keepCookies(response);
      return { status: response.status, body: /** @type {any} */ (await response.json()) };
    },
    cookies: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
    /** @param {Response} response */
    keepCookies(response) {
      for (const set of response.headers.getSetCookie()) {
        const [, name = "", value = "", life] = /^([^=]+)=([^;]*); Max-Age=(\d+)/.exec(set) ?? [];
        if (life === "0") jar.delete(name);
        else jar.set(name, value);
      }
    },
    /** From here on the person sits at another device. @returns {() => void} Goes back to the one before. */
    otherBrowser() {
      const before = jar;
      jar = new Map();
      return () => void (jar = before);
    },
    /** @param {string} address */
    async follow(address) {
      const response = await studio.send(address, { headers: { Cookie: studio.cookies() } });
      studio.keepCookies(response);
      return response.headers.get("location") ?? "";
    },

    /** A link into the settings page, as it is made for the person. */
    async link(life = DAY) {
      const key = randomKey();
      await env.DB.prepare("INSERT INTO keys (hash, kind, until) VALUES (?, 'link', ?)").bind(await fingerprint(key), time + life).run();
      return key;
    },

    /** Everything the person does once. @param {...string} ids */
    async setUp(...ids) {
      await studio.page("enter", { key: await studio.link() });
      await studio.page("google", google.client);
      for (const id of ids) {
        const { body } = await studio.page("connect", {});
        await studio.follow(google.signIn(body.location, id));
      }
    },

    /** Claude asks to be let in, and the person says yes. */
    async letClaudeIn() {
      const verifier = randomKey();
      const { client_id } = /** @type {any} */ (await (await studio.send("/oauth/register", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE] }) })).json());
      const query = new URLSearchParams({ response_type: "code", client_id, redirect_uri: CLAUDE, code_challenge: await fingerprint(verifier), code_challenge_method: "S256", state: "abc", resource: `${ORIGIN}/mcp`, scope: "youtube" });
      const asked = await studio.follow(`/authorize?${query}`);
      const { body } = await studio.page("consent", { ask: new URL(asked).hash.replace("#ask=", ""), allow: true });
      const back = new URL(body.location);
      const form = { grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", client_id, redirect_uri: CLAUDE, code_verifier: verifier };
      const keys = await studio.token(form);
      return { client_id, form, back, keys: keys.body };
    },
    /** Time passes, and Claude's key with it. @param {number} ms */
    async wait(ms) {
      studio.pass(ms);
      studio.key = (await studio.letClaudeIn()).keys.access_token;
    },
    /** @param {Record<string, string>} form */
    async token(form) {
      const response = await studio.send("/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
      return { status: response.status, body: /** @type {any} */ (await response.json()) };
    },

    key: "",
    /** @param {any} message @param {Record<string, string>} [headers] */
    async rpc(message, headers = {}) {
      const response = await studio.send("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${studio.key}`, ...headers }, body: typeof message === "string" ? message : JSON.stringify(message) });
      const text = await response.text();
      return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
    },
    /** One tool, as Claude calls it. @param {string} name @param {any} [input] */
    async tool(name, input = {}) {
      const { body } = await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } });
      await studio.settle();
      if (body.error) throw new Error(body.error.message);
      return { failed: body.result.isError, ...body.result.structuredContent };
    },
  };
  return studio;
}

/** Ready to use: two channels connected, Claude let in. */
export async function readyStudio() {
  const studio = createStudio();
  studio.google.addChannel("UCdaymov0000000000000001", "DAYMOV");
  studio.google.addChannel("UCstories000000000000002", "Fun Stories");
  await studio.setUp("UCdaymov0000000000000001", "UCstories000000000000002");
  studio.key = (await studio.letClaudeIn()).keys.access_token;
  return studio;
}
