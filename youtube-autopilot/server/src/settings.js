/**
 * The settings page's side of the server: letting the person in, keeping the Google client, and
 * connecting channels. A browser gets in once with a link made for it, and later by signing in
 * with a channel that is connected here.
 */
import { checkClient, proveClient, revoke, SCOPE, signInAddress, tokensFor } from "./google.js";
import { bodyOf, cookieOf, empty, json, Problem, redirect } from "./http.js";
import { fingerprint, randomKey } from "./vault.js";
import { createYouTube } from "./youtube.js";

/** @import { Channels } from "./channels.js" */
/** @import { Fetch } from "./google.js" */
/** @import { OAuth } from "./oauth.js" */
/** @import { Store } from "./store.js" */
/** @import { Vault } from "./vault.js" */

const DAY = 86_400_000;
const SESSION = 90 * DAY;
const WAY = 15 * 60_000;
const COOKIE = "__Host-studio";

/** The name the person gives the connection in Claude. The management page looks for exactly this one. */
export const CONNECTION = "DAYMOV Studio";

/** @param {{ fetch: Fetch, store: Store, vault: Vault, channels: Channels, oauth: OAuth, now: () => number, origin: string }} tools */
export function createSettings({ fetch, store, vault, channels, oauth, now, origin }) {
  const callback = `${origin}/google/callback`;

  /** @param {string} key @param {number} seconds */
  const cookie = (key, seconds) => ({ "Set-Cookie": `${COOKIE}=${key}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax` });

  async function newSession() {
    const key = randomKey();
    await store.keys.add(await fingerprint(key), "session", now() + SESSION);
    return cookie(key, SESSION / 1000);
  }

  /** The fingerprint of this browser's session, if it has one. @param {Request} request */
  async function sessionOf(request) {
    const key = cookieOf(request, COOKIE);
    if (!key) return null;
    const hash = await fingerprint(key);
    const session = await store.keys.one(hash, "session");
    if (!session || session.until < now()) return null;
    if (session.until < now() + SESSION / 2) await store.keys.extend(hash, now() + SESSION);
    return hash;
  }

  /** @param {{ purpose: "connect" | "enter", session?: string, ask?: string }} way */
  async function toGoogle(way) {
    const client = await channels.client();
    if (!client) throw new Problem("no-client", "먼저 구글 클라이언트 정보를 넣어 주세요.", 409);
    const [state, verifier] = [randomKey(), randomKey()];
    await store.keys.add(await fingerprint(state), "google", now() + WAY, { ...way, verifier });
    const connecting = way.purpose === "connect";
    return signInAddress({
      client,
      redirectUri: callback,
      state,
      challenge: await fingerprint(verifier),
      scopes: connecting ? [SCOPE.manage, SCOPE.numbers] : [SCOPE.read],
      // Consent is asked each time a channel is connected: only then does Google hand out a lasting key.
      prompt: connecting ? "consent select_account" : "select_account",
    });
  }

  async function everything() {
    const [client, rows, paused, claude, log] = await Promise.all([channels.client(), store.channels.list(), store.settings.get("paused"), store.keys.seen("refresh", now()), store.log.recent(12)]);
    const names = new Map(rows.map((row) => [row.id, row.title]));
    return {
      signedIn: true,
      redirect: callback,
      connector: { name: CONNECTION, url: `${origin}/mcp`, connected: claude.families > 0 },
      google: { ready: client !== null, id: client?.id ?? null },
      channels: rows.map((row) => ({ id: row.id, title: row.title, handle: row.handle, picture: row.picture, numbers: row.scopes.split(" ").includes(SCOPE.numbers), trouble: row.trouble })),
      paused: paused === "1",
      log: log.map((entry) => ({ at: entry.at, what: entry.what, channel: entry.channel ? (names.get(entry.channel) ?? null) : null, detail: entry.detail })),
    };
  }

  /** What a signed-in person can press. @type {Record<string, (input: any, session: string) => Promise<Response>>} */
  const actions = {
    async google({ id, secret }) {
      const client = { id: String(id ?? "").trim(), secret: String(secret ?? "").trim() };
      checkClient(client.id, client.secret);
      await proveClient(fetch, client, callback);
      const before = await store.settings.get("google_id");
      await store.settings.set("google_id", client.id);
      await store.settings.set("google_secret", await vault.seal(client.secret, "google_secret"));
      // Google ties a channel's key to the client it was given to.
      if (before && before !== client.id) for (const row of await store.channels.list()) await store.channels.trouble(row.id, "구글 클라이언트가 바뀌었습니다. 채널을 다시 연결해 주세요.");
      await store.log.add(now(), "구글 연결 정보 저장", null, "");
      return json(await everything());
    },

    connect: async (_, session) => json({ location: await toGoogle({ purpose: "connect", session }) }),

    async disconnect({ channel }) {
      const row = await store.channels.one(String(channel ?? ""));
      if (!row) throw new Problem("no-such-channel", "이미 빠진 채널입니다.", 404);
      const others = (await store.channels.list()).length > 1;
      await store.channels.drop(row.id);
      await store.log.add(now(), "채널 연결 해제", null, row.title);
      // Taking the permission back at Google may end it for other channels of the same account, so
      // that is done with the last one only. The key itself is gone either way.
      if (!others) await revoke(fetch, await vault.open(row.refresh, `refresh:${row.id}`)).catch(() => {});
      return json(await everything());
    },

    async pause({ paused }) {
      await store.settings.set("paused", paused === true ? "1" : "0");
      await store.log.add(now(), paused === true ? "잠시 멈춤" : "다시 시작", null, "");
      return json(await everything());
    },

    consent: async ({ ask, allow }) => json({ location: await oauth.decide(String(ask ?? ""), allow === true) }),

    async "forget-claude"() {
      await store.keys.dropKinds(["code", "access", "refresh"]);
      await store.log.add(now(), "Claude 연결 해제", null, "");
      return json(await everything());
    },

    async leave({ everywhere }, session) {
      if (everywhere === true) await store.keys.dropKinds(["session", "link"]);
      else await store.keys.drop(session);
      return json({ signedIn: false }, 200, cookie("", 0));
    },
  };

  return {
    /** @param {Request} request */
    async state(request) {
      if (await sessionOf(request)) return json(await everything());
      const [client, rows] = await Promise.all([store.settings.get("google_id"), store.channels.list()]);
      return json({ signedIn: false, canSignIn: client !== null && rows.length > 0 });
    },

    /** @param {string} name @param {Request} request */
    async act(name, request) {
      // Another site could make this browser send a request, but not one that says it comes from here.
      if (request.headers.get("origin") !== origin) throw new Problem("elsewhere", "이 페이지에서 보낸 요청이 아닙니다.", 403);
      const input = (await bodyOf(request)) ?? {};
      if (name === "enter") {
        if (!(await store.keys.use(await fingerprint(String(input.key ?? "")), "link", now()))) throw new Problem("link-over", "이미 썼거나 만료된 링크입니다. Claude에게 새 링크를 달라고 해 주세요.", 410);
        return json(await everything(), 200, await newSession());
      }
      if (name === "sign-in") return json({ location: await toGoogle({ purpose: "enter", ...(input.ask ? { ask: String(input.ask).slice(0, 100) } : {}) }) });
      const session = await sessionOf(request);
      if (!session) throw new Problem("signed-out", "로그인이 풀렸습니다. 페이지를 새로 고쳐 주세요.", 401);
      if (!Object.hasOwn(actions, name)) return empty(404);
      return /** @type {(input: any, session: string) => Promise<Response>} */ (actions[name])(input, session);
    },

    /** Google sends the person back here. @param {URL} url @param {Request} request */
    async returned(url, request) {
      const home = (/** @type {string} */ fragment, headers = {}) => {
        const response = redirect(`${origin}/${fragment}`);
        for (const [name, value] of Object.entries(headers)) response.headers.append(name, value);
        return response;
      };
      const hash = await fingerprint(url.searchParams.get("state") ?? "");
      const way = await store.keys.one(hash, "google");
      if (!way || !(await store.keys.use(hash, "google", now()))) return home("#problem=way-over");
      const { purpose, verifier, session, ask } = way.data;
      const code = url.searchParams.get("code");
      if (!code) return home(url.searchParams.get("error") === "access_denied" ? "#problem=said-no" : "#problem=google");
      if (purpose === "connect" && (await sessionOf(request)) !== session) return home("#problem=way-over");

      try {
        const client = await channels.client();
        if (!client) return home("#problem=google");
        const tokens = await tokensFor(fetch, client, { code, redirectUri: callback, verifier });
        const granted = (tokens.scope ?? "").split(" ");
        if (!granted.includes(purpose === "connect" ? SCOPE.manage : SCOPE.read)) return home("#problem=unchecked");
        const me = await createYouTube({ fetch, access: async () => tokens.access_token }).me();
        if (!me) return home("#problem=no-channel");

        if (purpose === "enter") {
          if (!(await store.channels.one(me.id))) return home("#problem=other-channel");
          return home(ask ? `#ask=${encodeURIComponent(ask)}` : "", await newSession());
        }
        if (!tokens.refresh_token) return home("#problem=no-key");
        const picture = me.snippet?.thumbnails?.default?.url;
        await store.channels.save({
          id: me.id,
          title: String(me.snippet?.title ?? me.id),
          handle: me.snippet?.customUrl ?? null,
          picture: typeof picture === "string" && picture.startsWith("https://") ? picture : null,
          playlist: String(me.contentDetails?.relatedPlaylists?.uploads ?? `UU${String(me.id).slice(2)}`),
          refresh: await vault.seal(tokens.refresh_token, `refresh:${me.id}`),
          access: await vault.seal(tokens.access_token, `access:${me.id}`),
          access_until: now() + tokens.expires_in * 1000,
          scopes: granted.join(" "),
          trouble: null,
          added_at: now(),
        });
        await store.log.add(now(), "채널 연결", me.id, "");
        return home(`#connected=${encodeURIComponent(me.id)}`);
      } catch (error) {
        if (!(error instanceof Problem)) throw error;
        console.warn("sign-in refused", error.code, error.message);
        const known = ["accessNotConfigured", "SERVICE_DISABLED", "client-refused", "redirect-refused", "youtubeSignupRequired", "quotaExceeded"];
        return home(`#problem=${known.includes(error.code) ? error.code : "google"}`);
      }
    },
  };
}
