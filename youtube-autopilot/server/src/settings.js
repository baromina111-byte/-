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
/** @import { Slips, Vault } from "./vault.js" */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LIFE = { session: 90 * DAY, browser: 365 * DAY, way: HOUR / 4, link: HOUR };

const SESSION = "__Host-studio";
/**
 * Kept by a browser that has been in once, also after it signed out. Only such a browser may start a
 * Google sign-in, so nobody else learns the Google client or uses up its daily requests.
 */
const BROWSER = "__Host-browser";

/** The name the person gives the connection in Claude. The management page looks for exactly this one. */
export const CONNECTION = "DAYMOV Studio";

/** @param {string} name @param {string} value @param {number} life */
const cookie = (name, value, life) => `${name}=${value}; Max-Age=${life / 1000}; Path=/; Secure; HttpOnly; SameSite=Lax`;

/** @param {Response} response @param {string[]} cookies */
function withCookies(response, cookies) {
  for (const one of cookies) response.headers.append("Set-Cookie", one);
  return response;
}

/** @param {{ fetch: Fetch, store: Store, vault: Vault, slips: Slips, channels: Channels, oauth: OAuth, now: () => number, origin: string }} tools */
export function createSettings({ fetch, store, vault, slips, channels, oauth, now, origin }) {
  const callback = `${origin}/google/callback`;

  const browserCookie = async () => cookie(BROWSER, await slips.write("browser", { since: now() }, LIFE.browser), LIFE.browser);

  /** @param {string} how For the list of what was done. @param {string | null} channel */
  async function newSession(how, channel) {
    const key = randomKey();
    await store.keys.add(await fingerprint(key), "session", now() + LIFE.session);
    await store.log.add(now(), "설정 페이지에 들어옴", channel, how);
    return [cookie(SESSION, key, LIFE.session), await browserCookie()];
  }

  /** This browser's session, if it has one: its fingerprint and its end. @param {Request} request */
  async function sessionOf(request) {
    const key = cookieOf(request, SESSION);
    const session = key ? await store.keys.one(await fingerprint(key), "session") : null;
    return key && session && session.until > now() ? { key, hash: session.hash, until: session.until } : null;
  }

  /** The fingerprint of a browser that has been in before, or null. @param {Request} request */
  async function browserOf(request) {
    const text = cookieOf(request, BROWSER);
    const slip = text ? await slips.read("browser", text) : null;
    if (!text || !slip || slip.since < Number((await store.settings.get("known_since")) ?? 0)) return null;
    return fingerprint(text);
  }

  /** @param {"connect" | "enter"} purpose @param {string} from The session or browser that begins, and the only one that can finish. */
  async function toGoogle(purpose, from) {
    const client = await channels.client();
    if (!client) throw new Problem("no-client", "먼저 구글 클라이언트 정보를 넣어 주세요.", 409);
    const verifier = randomKey();
    const connecting = purpose === "connect";
    return signInAddress({
      client,
      redirectUri: callback,
      state: await slips.write("google", { purpose, from, verifier }, LIFE.way),
      challenge: await fingerprint(verifier),
      scopes: connecting ? [SCOPE.manage, SCOPE.numbers] : [SCOPE.read],
      // Consent is asked each time a channel is connected: only then does Google hand out a lasting key.
      prompt: connecting ? "consent select_account" : "select_account",
    });
  }

  async function everything() {
    const [client, rows, paused, connections, log] = await Promise.all([channels.client(), store.channels.list(), store.settings.get("paused"), store.keys.families("refresh", now()), store.log.recent(12)]);
    const names = new Map(rows.map((row) => [row.id, row.title]));
    return {
      signedIn: true,
      redirect: callback,
      connector: { name: CONNECTION, url: `${origin}/mcp`, connections },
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

    connect: async (_, session) => json({ location: await toGoogle("connect", session) }),

    async disconnect({ channel }, session) {
      const row = await store.channels.one(String(channel ?? ""));
      if (!row) throw new Problem("no-such-channel", "이미 빠진 채널입니다.", 404);
      const others = (await store.channels.list()).length > 1;
      await store.channels.drop(row.id);
      // Somebody may have come in with this channel's account.
      await store.keys.dropOthers(session);
      await store.log.add(now(), "채널 연결 해제", null, row.title);
      // Taking the permission back at Google may end it for other channels of the same account, so
      // that is done with the last one only. The key itself is gone either way.
      if (!others) await vault.open(row.refresh, `refresh:${row.id}`).then((token) => revoke(fetch, token)).catch(() => {});
      return json(await everything());
    },

    async pause({ paused }) {
      await store.settings.set("paused", paused === true ? "1" : "0");
      await store.log.add(now(), paused === true ? "잠시 멈춤" : "다시 시작", null, "");
      return json(await everything());
    },

    consent: async ({ ask, allow }) => json({ location: await oauth.decide(String(ask ?? ""), allow === true) }),

    async "forget-claude"() {
      await store.settings.set("forgotten_at", String(now()));
      await store.keys.dropKinds(["code", "access", "refresh", "push"]);
      await store.log.add(now(), "Claude 연결 해제", null, "");
      return json(await everything());
    },

    /** A link that lets one more browser in, for the person's phone or other computer. */
    async link() {
      const key = randomKey();
      await store.keys.add(await fingerprint(key), "link", now() + LIFE.link);
      await store.log.add(now(), "다른 기기용 링크 만듦", null, "");
      return json({ link: `${origin}/#k=${key}` });
    },

    /** Signs every other browser out, and forgets that it has ever been here. */
    async others(_, session) {
      await store.keys.dropOthers(session);
      await store.settings.set("known_since", String(now()));
      await store.log.add(now(), "다른 기기 모두 로그아웃", null, "");
      return withCookies(json(await everything()), [await browserCookie()]);
    },

    async leave(_, session) {
      await store.keys.drop(session);
      return withCookies(json({ signedIn: false }), [cookie(SESSION, "", 0)]);
    },
  };

  return {
    /** @param {Request} request */
    async state(request) {
      const session = await sessionOf(request);
      if (session) {
        const answer = json(await everything());
        if (session.until > now() + LIFE.session / 2) return answer;
        // Whoever comes back now and then stays signed in: here, and in the browser too.
        await store.keys.extend(session.hash, now() + LIFE.session);
        return withCookies(answer, [cookie(SESSION, session.key, LIFE.session), await browserCookie()]);
      }
      const canSignIn = (await browserOf(request)) !== null && (await store.settings.get("google_id")) !== null && (await store.channels.list()).length > 0;
      return json({ signedIn: false, canSignIn });
    },

    /** @param {string} name @param {Request} request */
    async act(name, request) {
      // Another site could make this browser send a request, but not one that says it comes from here.
      if (request.headers.get("origin") !== origin) throw new Problem("elsewhere", "이 페이지에서 보낸 요청이 아닙니다.", 403);
      const input = (await bodyOf(request)) ?? {};
      if (name === "enter") {
        if (!(await store.keys.use(await fingerprint(String(input.key ?? "")), "link", now()))) throw new Problem("link-over", "이미 썼거나 만료된 링크입니다. 새 링크를 받아 주세요.", 410);
        // One link was enough. Others that were made and not used are over.
        await store.keys.dropKinds(["link"]);
        const cookies = await newSession("링크", null);
        return withCookies(json(await everything()), cookies);
      }
      if (name === "sign-in") {
        const browser = await browserOf(request);
        if (!browser) throw new Problem("unknown-browser", "이 기기로는 처음입니다. 받은 링크로 먼저 들어와 주세요.", 403);
        return json({ location: await toGoogle("enter", browser) });
      }
      const session = await sessionOf(request);
      if (!session) throw new Problem("signed-out", "로그인이 풀렸습니다. 페이지를 새로 고쳐 주세요.", 401);
      if (!Object.hasOwn(actions, name)) return empty(404);
      return /** @type {(input: any, session: string) => Promise<Response>} */ (actions[name])(input, session.hash);
    },

    /** Google sends the person back here. @param {URL} url @param {Request} request */
    async returned(url, request) {
      const home = (/** @type {string} */ fragment, /** @type {string[]} */ cookies = []) => withCookies(redirect(`${origin}/${fragment}`), cookies);
      const way = await slips.read("google", url.searchParams.get("state") ?? "");
      if (!way) return home("#problem=way-over");
      const connecting = way.purpose === "connect";
      const here = connecting ? (await sessionOf(request))?.hash : await browserOf(request);
      if (!here || here !== way.from) return home("#problem=way-over");
      const code = url.searchParams.get("code");
      if (!code) return home(url.searchParams.get("error") === "access_denied" ? "#problem=said-no" : "#problem=google");

      try {
        const client = await channels.client();
        if (!client) return home("#problem=google");
        const tokens = await tokensFor(fetch, client, { code, redirectUri: callback, verifier: way.verifier });
        const granted = (tokens.scope ?? "").split(" ");
        if (!granted.includes(connecting ? SCOPE.manage : SCOPE.read)) return home("#problem=unchecked");
        const me = await createYouTube({ fetch, access: async () => tokens.access_token }).me();
        if (!me) return home("#problem=no-channel");

        if (!connecting) {
          if (!(await store.channels.one(me.id))) return home("#problem=other-channel");
          return home("", await newSession("구글 계정", me.id));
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
