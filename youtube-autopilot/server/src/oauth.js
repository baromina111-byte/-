/**
 * Letting Claude in. Claude registers itself, the person says yes on the settings page, and Claude
 * gets a key that lasts an hour and one to renew it with. OAuth 2.1 with PKCE, as the protocol asks:
 * https://modelcontextprotocol.io/specification/latest/basic/authorization
 */
import { json, Problem, redirect, textOf } from "./http.js";
import { fingerprint, randomKey } from "./vault.js";

/** @import { Store } from "./store.js" */
/** @import { Slips } from "./vault.js" */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LIFE = { consent: 15 * MINUTE, code: 5 * MINUTE, access: HOUR, refresh: 90 * DAY };
/** Several of Claude's computers may renew at once: for this long the same renewal is answered again. */
const GRACE = 5 * MINUTE;
const SCOPE = "youtube";

/** The only places a key is ever handed to. https://claude.com/docs/connectors/building/authentication */
const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
/**
 * Claude is the only program this server talks to, so whoever registers is told the same name and
 * nothing has to be written down. What protects a connection is the callback, the challenge and the person's yes.
 */
const CLIENT = "claude";
/** Far more than Claude sends along. It comes back in the address of the settings page. */
const MOST_STATE = 2000;
/** Anybody may send something to these doors, so little is read. */
const MOST_BYTES = 20_000;

class Refused extends Error {
  /** @param {string} error @param {string} description @param {number} [status] */
  constructor(error, description, status = 400) {
    super(description);
    this.error = error;
    this.status = status;
  }
}

/** @param {unknown} error */
function refusal(error) {
  if (error instanceof Refused) return json({ error: error.error, error_description: error.message }, error.status);
  throw error;
}

/** @param {string} address @param {Record<string, string | null | undefined>} fields */
function withFields(address, fields) {
  const url = new URL(address);
  for (const [name, value] of Object.entries(fields)) if (value) url.searchParams.set(name, value);
  return url.href;
}

/** @typedef {ReturnType<typeof createOAuth>} OAuth */

/** @param {{ store: Store, slips: Slips, now: () => number, origin: string }} tools */
export function createOAuth({ store, slips, now, origin }) {
  const resource = `${origin}/mcp`;
  const described = `${origin}/.well-known/oauth-protected-resource/mcp`;

  /** @param {string} parent What they are given for: the fingerprint of a code or of the last refresh token. @param {string} family */
  async function newKeys(parent, family) {
    const [access, refresh] = [randomKey(), randomKey()];
    const given =
      (await store.keys.addFrom(parent, await fingerprint(access), "access", now() + LIFE.access, family)) &&
      (await store.keys.addFrom(parent, await fingerprint(refresh), "refresh", now() + LIFE.refresh, family));
    if (!given) throw new Refused("invalid_grant", "The connection has just been ended");
    return json({ access_token: access, token_type: "Bearer", expires_in: LIFE.access / 1000, refresh_token: refresh, scope: SCOPE });
  }

  /** Two hold the same key, and nobody can say which of them is Claude: both are out. The person is told why. @param {string} family */
  async function end(family) {
    await store.keys.dropFamily(family);
    await store.log.add(now(), "Claude 연결 끊김", null, "같은 연결 열쇠를 두 곳에서 썼습니다. Claude에서 다시 연결해 주세요.");
  }

  /** @param {URLSearchParams} form */
  async function exchangeCode(form) {
    const hash = await fingerprint(form.get("code") ?? "");
    const code = await store.keys.one(hash, "code");
    if (!code) throw new Refused("invalid_grant", "Unknown code");
    if (!(await store.keys.use(hash, "code", now()))) {
      // Used twice: somebody else may hold it, so what came out of it ends too.
      if (code.used_at && code.family) await end(code.family);
      throw new Refused("invalid_grant", "The code has expired or was used before");
    }
    const { address, challenge } = code.data;
    if (form.get("client_id") !== CLIENT || form.get("redirect_uri") !== address) throw new Refused("invalid_grant", "The code belongs to another client");
    if ((await fingerprint(form.get("code_verifier") ?? "")) !== challenge) throw new Refused("invalid_grant", "code_verifier does not match");
    const keys = await newKeys(hash, /** @type {string} */ (code.family));
    await store.log.add(now(), "Claude 연결", null, "");
    return keys;
  }

  /** @param {URLSearchParams} form */
  async function renew(form) {
    const hash = await fingerprint(form.get("refresh_token") ?? "");
    const key = await store.keys.one(hash, "refresh");
    if (!key || key.until < now() || !key.family) throw new Refused("invalid_grant", "The refresh token is not valid");
    if (form.get("client_id") && form.get("client_id") !== CLIENT) throw new Refused("invalid_grant", "The refresh token belongs to another client");
    // An answer can get lost on the way, and then Claude comes back with the old key, maybe hours later.
    // That is fine as long as nobody has used what the answer brought. Afterwards two hold the same key.
    if (key.followed_at && now() - key.followed_at > GRACE) {
      await end(key.family);
      throw new Refused("invalid_grant", "The refresh token was used before");
    }
    if (!key.used_at && !(await store.keys.arrived(hash, now()))) {
      await end(key.family);
      throw new Refused("invalid_grant", "The connection is held twice");
    }
    return newKeys(hash, key.family);
  }

  /** @param {string | null} wanted */
  function checkResource(wanted) {
    if (wanted && ![resource, origin].includes(wanted.replace(/\/$/, ""))) throw new Refused("invalid_target", `This server gives keys for ${resource} only`);
  }

  return {
    /** @param {string} path */
    metadata(path) {
      const open = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" };
      if (path.startsWith("/.well-known/oauth-protected-resource")) {
        return json({ resource, authorization_servers: [origin], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "DAYMOV Studio" }, 200, open);
      }
      return json(
        {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/oauth/token`,
          registration_endpoint: `${origin}/oauth/register`,
          revocation_endpoint: `${origin}/oauth/revoke`,
          response_types_supported: ["code"],
          response_modes_supported: ["query"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          token_endpoint_auth_methods_supported: ["none"],
          revocation_endpoint_auth_methods_supported: ["none"],
          code_challenge_methods_supported: ["S256"],
          scopes_supported: [SCOPE, "offline_access"],
          authorization_response_iss_parameter_supported: true,
        },
        200,
        open,
      );
    },

    /** @param {Request} request */
    async register(request) {
      try {
        const text = await textOf(request, MOST_BYTES);
        /** @type {any} */
        let wanted;
        try {
          wanted = JSON.parse(text);
        } catch {
          wanted = null;
        }
        const redirects = wanted?.redirect_uris;
        if (!Array.isArray(redirects) || !redirects.length) throw new Refused("invalid_client_metadata", "redirect_uris is missing");
        if (!redirects.every((address) => CALLBACKS.includes(address))) throw new Refused("invalid_redirect_uri", "This server connects to Claude only");
        return json(
          {
            client_id: CLIENT,
            client_id_issued_at: Math.floor(now() / 1000),
            client_name: "Claude",
            redirect_uris: redirects,
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
            scope: SCOPE,
          },
          201,
        );
      } catch (error) {
        return refusal(error);
      }
    },

    /** Claude sends the person here. The question itself is asked on the settings page. @param {URL} url */
    async authorize(url) {
      const asked = url.searchParams;
      const address = asked.get("redirect_uri") ?? "";
      // Without a known place to return to, nothing may be sent anywhere.
      if (asked.get("client_id") !== CLIENT || !CALLBACKS.includes(address)) return redirect(`${origin}/#problem=unknown-client`);
      const back = { state: asked.get("state"), iss: origin };
      try {
        if ((back.state ?? "").length > MOST_STATE) throw new Refused("invalid_request", "state is too long");
        if (asked.get("response_type") !== "code") throw new Refused("unsupported_response_type", "Only code is supported");
        const challenge = asked.get("code_challenge") ?? "";
        if (asked.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) throw new Refused("invalid_request", "PKCE with S256 is required");
        checkResource(asked.get("resource"));
        return redirect(`${origin}/#ask=${await slips.write("consent", { id: randomKey(), address, challenge, state: back.state }, LIFE.consent)}`);
      } catch (error) {
        if (error instanceof Refused) return redirect(withFields(address, { error: error.error, error_description: error.message, ...back }));
        throw error;
      }
    },

    /** The person's answer. Returns the address that leads back to Claude. @param {string} ask @param {boolean} allowed */
    async decide(ask, allowed) {
      const question = await slips.read("consent", ask);
      if (!question || !(await store.keys.once(await fingerprint(question.id), "consent", question.until, now()))) throw new Problem("ask-expired", "연결 요청이 오래됐습니다. Claude에서 연결을 다시 눌러 주세요.", 410);
      const { address, challenge, state } = question;
      if (!allowed) return withFields(address, { error: "access_denied", error_description: "The person said no", state, iss: origin });
      const code = randomKey();
      await store.keys.add(await fingerprint(code), "code", now() + LIFE.code, { address, challenge }, randomKey());
      return withFields(address, { code, state, iss: origin });
    },

    /** @param {Request} request */
    async token(request) {
      try {
        const form = new URLSearchParams(await textOf(request, MOST_BYTES));
        checkResource(form.get("resource"));
        const kind = form.get("grant_type");
        if (kind === "authorization_code") return await exchangeCode(form);
        if (kind === "refresh_token") return await renew(form);
        throw new Refused("unsupported_grant_type", "Use authorization_code or refresh_token");
      } catch (error) {
        return refusal(error);
      }
    },

    /** @param {Request} request */
    async revoke(request) {
      const token = new URLSearchParams(await textOf(request, MOST_BYTES)).get("token") ?? "";
      const hash = await fingerprint(token);
      const key = (await store.keys.one(hash, "refresh")) ?? (await store.keys.one(hash, "access"));
      if (key?.family) await store.keys.dropFamily(key.family);
      return json({});
    },

    /** Lets a request with a valid key through; anything else learns where to get one. @param {Request} request @returns {Promise<Response | null>} */
    async guard(request) {
      const key = /^Bearer\s+([\w-]{20,200})$/i.exec(request.headers.get("authorization")?.trim() ?? "")?.[1];
      const known = key ? await store.keys.one(await fingerprint(key), "access") : null;
      if (known && known.until > now()) {
        if (known.used_at || (await store.keys.arrived(known.hash, now()))) return null;
        await end(/** @type {string} */ (known.family));
      }
      const why = key ? `error="invalid_token", error_description="The access token is not valid", ` : "";
      return json({ error: key ? "invalid_token" : "unauthorized", error_description: "Connect this server in Claude" }, 401, { "WWW-Authenticate": `Bearer ${why}resource_metadata="${described}", scope="${SCOPE}"` });
    },
  };
}
