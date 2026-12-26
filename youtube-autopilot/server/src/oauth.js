/**
 * Letting Claude in. Claude registers itself, the person says yes on the settings page, and Claude
 * gets a key that lasts an hour and one to renew it with. OAuth 2.1 with PKCE, as the protocol asks:
 * https://modelcontextprotocol.io/specification/latest/basic/authorization
 */
import { json, Problem, redirect } from "./http.js";
import { fingerprint, randomKey } from "./vault.js";

/** @import { Store } from "./store.js" */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LIFE = { consent: 15 * MINUTE, code: 5 * MINUTE, access: HOUR, refresh: 90 * DAY };
/** An answer can get lost on the way: for this long the same renewal may be asked for again. */
const GRACE = MINUTE;
const SCOPE = "youtube";
const MOST_CLIENTS = 500;

/** The only places a key is ever handed to. https://claude.com/docs/connectors/building/authentication */
const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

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

/** @param {{ store: Store, now: () => number, origin: string }} tools */
export function createOAuth({ store, now, origin }) {
  const resource = `${origin}/mcp`;
  const described = `${origin}/.well-known/oauth-protected-resource/mcp`;

  /** @param {string} client @param {string} family */
  async function newKeys(client, family) {
    const [access, refresh] = [randomKey(), randomKey()];
    await store.keys.add(await fingerprint(access), "access", now() + LIFE.access, { client }, family);
    await store.keys.add(await fingerprint(refresh), "refresh", now() + LIFE.refresh, { client }, family);
    return json({ access_token: access, token_type: "Bearer", expires_in: LIFE.access / 1000, refresh_token: refresh, scope: SCOPE });
  }

  /** @param {URLSearchParams} form */
  async function exchangeCode(form) {
    const hash = await fingerprint(form.get("code") ?? "");
    const code = await store.keys.one(hash, "code");
    if (!code) throw new Refused("invalid_grant", "Unknown code");
    if (!(await store.keys.use(hash, "code", now()))) {
      // Used twice: somebody else may hold it, so what came out of it ends too.
      if (code.used_at && code.family) await store.keys.dropFamily(code.family);
      throw new Refused("invalid_grant", "The code has expired or was used before");
    }
    const { client, address, challenge } = code.data;
    if (form.get("client_id") !== client || form.get("redirect_uri") !== address) throw new Refused("invalid_grant", "The code belongs to another client");
    if ((await fingerprint(form.get("code_verifier") ?? "")) !== challenge) throw new Refused("invalid_grant", "code_verifier does not match");
    await store.log.add(now(), "Claude 연결", null, "");
    return newKeys(client, /** @type {string} */ (code.family));
  }

  /** @param {URLSearchParams} form */
  async function renew(form) {
    const hash = await fingerprint(form.get("refresh_token") ?? "");
    const key = await store.keys.one(hash, "refresh");
    if (!key || key.until < now() || !key.family) throw new Refused("invalid_grant", "The refresh token is not valid");
    if (form.get("client_id") && form.get("client_id") !== key.data.client) throw new Refused("invalid_grant", "The refresh token belongs to another client");
    if (key.used_at && now() - key.used_at > GRACE) {
      await store.keys.dropFamily(key.family);
      throw new Refused("invalid_grant", "The refresh token was used before");
    }
    if (!key.used_at) await store.keys.count(hash, now());
    return newKeys(key.data.client, key.family);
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
        const text = await request.text();
        /** @type {any} */
        let wanted;
        try {
          wanted = text.length < 20_000 ? JSON.parse(text) : null;
        } catch {
          wanted = null;
        }
        const redirects = wanted?.redirect_uris;
        if (!Array.isArray(redirects) || !redirects.length) throw new Refused("invalid_client_metadata", "redirect_uris is missing");
        if (!redirects.every((address) => CALLBACKS.includes(address))) throw new Refused("invalid_redirect_uri", "This server connects to Claude only");
        await store.clients.sweep(now());
        if ((await store.clients.count()) >= MOST_CLIENTS) throw new Refused("temporarily_unavailable", "Too many registrations. Try again in an hour.", 503);
        const [id, name] = [randomKey(), String(wanted.client_name ?? "Claude").slice(0, 80)];
        await store.clients.add(id, name, redirects, now());
        return json(
          {
            client_id: id,
            client_id_issued_at: Math.floor(now() / 1000),
            client_name: name,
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
      const client = await store.clients.one(asked.get("client_id") ?? "");
      const address = asked.get("redirect_uri") ?? "";
      // Without a known place to return to, nothing may be sent anywhere.
      if (!client || !client.redirects.includes(address)) return redirect(`${origin}/#problem=unknown-client`);
      const back = { state: asked.get("state"), iss: origin };
      try {
        if (asked.get("response_type") !== "code") throw new Refused("unsupported_response_type", "Only code is supported");
        const challenge = asked.get("code_challenge") ?? "";
        if (asked.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) throw new Refused("invalid_request", "PKCE with S256 is required");
        checkResource(asked.get("resource"));
        const key = randomKey();
        await store.keys.add(await fingerprint(key), "consent", now() + LIFE.consent, { client: client.id, address, challenge, state: back.state });
        return redirect(`${origin}/#ask=${key}`);
      } catch (error) {
        if (error instanceof Refused) return redirect(withFields(address, { error: error.error, error_description: error.message, ...back }));
        throw error;
      }
    },

    /** The person's answer. Returns the address that leads back to Claude. @param {string} ask @param {boolean} allowed */
    async decide(ask, allowed) {
      const hash = await fingerprint(ask);
      const question = await store.keys.one(hash, "consent");
      if (!question || !(await store.keys.use(hash, "consent", now()))) throw new Problem("ask-expired", "연결 요청이 오래됐습니다. Claude에서 연결을 다시 눌러 주세요.", 410);
      const { client, address, challenge, state } = question.data;
      if (!allowed) return withFields(address, { error: "access_denied", error_description: "The person said no", state, iss: origin });
      const code = randomKey();
      await store.keys.add(await fingerprint(code), "code", now() + LIFE.code, { client, address, challenge }, randomKey());
      return withFields(address, { code, state, iss: origin });
    },

    /** @param {Request} request */
    async token(request) {
      try {
        const form = new URLSearchParams((await request.text()).slice(0, 10_000));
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
      const token = new URLSearchParams((await request.text()).slice(0, 10_000)).get("token") ?? "";
      const hash = await fingerprint(token);
      const key = (await store.keys.one(hash, "refresh")) ?? (await store.keys.one(hash, "access"));
      if (key?.family) await store.keys.dropFamily(key.family);
      return json({});
    },

    /** Lets a request with a valid key through; anything else learns where to get one. @param {Request} request @returns {Promise<Response | null>} */
    async guard(request) {
      const key = /^Bearer\s+([\w-]{20,200})$/i.exec(request.headers.get("authorization")?.trim() ?? "")?.[1];
      const known = key ? await store.keys.one(await fingerprint(key), "access") : null;
      if (known && known.until > now()) return null;
      const why = key ? `error="invalid_token", error_description="The access token is not valid", ` : "";
      return json({ error: key ? "invalid_token" : "unauthorized", error_description: "Connect this server in Claude" }, 401, { "WWW-Authenticate": `Bearer ${why}resource_metadata="${described}", scope="${SCOPE}"` });
    },
  };
}
