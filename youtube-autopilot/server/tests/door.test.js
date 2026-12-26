/** Who gets in, how, and who does not. */
import assert from "node:assert/strict";
import test from "node:test";
import { createVault, fingerprint, randomKey } from "../src/vault.js";
import { CLAUDE, createStudio, DAY, HOUR, MINUTE, ORIGIN, readyStudio } from "./world.js";

test("sealed text opens only in its own place and with its own key", async () => {
  const vault = createVault(Buffer.alloc(32, 1).toString("base64"));
  const sealed = await vault.seal("열쇠", "refresh:a");
  assert.equal(await vault.open(sealed, "refresh:a"), "열쇠");
  assert.ok(!sealed.includes("열쇠"));
  assert.notEqual(sealed, await vault.seal("열쇠", "refresh:a"));
  await assert.rejects(vault.open(sealed, "refresh:b"));
  await assert.rejects(createVault(Buffer.alloc(32, 2).toString("base64")).open(sealed, "refresh:a"));
  await assert.rejects(createVault("c2hvcnQ=").seal("x", "y"), /32 bytes/);
  await assert.rejects(createVault(undefined).seal("x", "y"), /32 bytes/);
});

test("a link lets one browser in, once", async () => {
  const studio = createStudio();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: false });
  assert.equal((await studio.page("enter", { key: "guess" })).status, 410);
  const key = await studio.link();
  const response = await studio.send("/api/enter", { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ key }) });
  assert.match(response.headers.get("set-cookie") ?? "", /^__Host-studio=[\w-]{43}; Max-Age=7776000; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  studio.keepCookie(response);
  assert.equal((await studio.page("state")).body.signedIn, true);
  assert.equal((await studio.page("enter", { key })).status, 410);

  const late = await studio.link(HOUR);
  studio.pass(2 * HOUR);
  assert.equal((await studio.page("enter", { key: late })).status, 410);
});

test("a session ends after three months without a visit, and at once when asked", async () => {
  const studio = createStudio();
  await studio.page("enter", { key: await studio.link() });
  studio.pass(60 * DAY);
  assert.equal((await studio.page("state")).body.signedIn, true);
  studio.pass(60 * DAY);
  assert.equal((await studio.page("state")).body.signedIn, true);
  studio.pass(91 * DAY);
  assert.equal((await studio.page("state")).body.signedIn, false);

  await studio.page("enter", { key: await studio.link() });
  await studio.page("leave", {});
  assert.equal((await studio.page("state")).body.signedIn, false);
});

test("requests from other sites and without a session are refused", async () => {
  const studio = createStudio();
  assert.equal((await studio.page("pause", { paused: true })).status, 401);
  const key = await studio.link();
  for (const from of [undefined, "https://evil.example"]) {
    const response = await studio.send("/api/enter", { method: "POST", headers: from ? { Origin: from } : {}, body: JSON.stringify({ key }) });
    assert.equal(response.status, 403);
  }
  await studio.page("enter", { key });
  assert.equal((await studio.send("/api/nothing", { method: "POST", headers: { Origin: ORIGIN }, body: "{}" })).status, 401);
  assert.equal((await studio.send("/api/state", { method: "DELETE" })).status, 404);
  assert.equal((await studio.send("/api/enter", { method: "POST", headers: { Origin: ORIGIN }, body: "x".repeat(300_000) })).status, 413);
});

test("only the real address is answered", async () => {
  const studio = createStudio();
  const response = await studio.send("https://a1b2c3.studio.test/api/state?x=1");
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), `${ORIGIN}/api/state?x=1`);
  assert.equal((await studio.send("https://a1b2c3.studio.test/mcp", { method: "POST", body: "{}" })).status, 404);
});

test("the Google client is proved before it is kept, and never shown again", async () => {
  const studio = createStudio();
  await studio.page("enter", { key: await studio.link() });
  const { id, secret } = studio.google.client;
  assert.equal((await studio.page("connect", {})).status, 409);
  assert.equal((await studio.page("google", { id: "me@example.com", secret })).body.error, "client-id");
  assert.equal((await studio.page("google", { id, secret: "short" })).body.error, "client-secret");
  assert.equal((await studio.page("google", { id, secret: "GOCSPX-wrongwrongwrongwrongwr" })).body.error, "client-refused");
  assert.equal((await studio.page("state")).body.google.ready, false);

  const saved = await studio.page("google", { id: ` ${id} `, secret: `${secret}\n` });
  assert.deepEqual(saved.body.google, { ready: true, id });
  assert.ok(!JSON.stringify(saved.body).includes(secret));
  const row = await studio.env.DB.prepare("SELECT value FROM settings WHERE name = 'google_secret'").first();
  assert.match(row.value, /^v1\./);
});

test("a channel is connected on Google's page, with its lasting key sealed", async () => {
  const studio = createStudio();
  studio.google.addChannel("UCdaymov0000000000000001", "DAYMOV");
  await studio.page("enter", { key: await studio.link() });
  await studio.page("google", studio.google.client);
  const address = new URL((await studio.page("connect", {})).body.location);
  assert.equal(address.origin, "https://accounts.google.com");
  assert.equal(address.searchParams.get("redirect_uri"), `${ORIGIN}/google/callback`);
  assert.equal(address.searchParams.get("access_type"), "offline");
  assert.equal(address.searchParams.get("prompt"), "consent select_account");
  assert.equal(address.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/yt-analytics.readonly");

  const back = studio.google.signIn(address.href, "UCdaymov0000000000000001");
  assert.equal(await studio.follow(back), `${ORIGIN}/#connected=UCdaymov0000000000000001`);
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=way-over`);
  const { body } = await studio.page("state");
  assert.deepEqual(body.channels, [{ id: "UCdaymov0000000000000001", title: "DAYMOV", handle: "@daymov", picture: "https://yt3.ggpht.com/x", numbers: true, trouble: null }]);
  const row = await studio.env.DB.prepare("SELECT refresh, access FROM channels").first();
  assert.match(`${row.refresh} ${row.access}`, /^v1\.\S+ v1\.\S+$/);
});

test("what goes wrong on Google's page is told, and nothing is kept", async () => {
  const studio = createStudio();
  studio.google.addChannel("UCdaymov0000000000000001", "DAYMOV");
  await studio.setUp();
  const address = async () => (await studio.page("connect", {})).body.location;
  const state = async () => new URL(await address()).searchParams.get("state") ?? "";

  assert.equal(await studio.follow(studio.google.signIn(await address(), "UCdaymov0000000000000001", { untick: "/auth/youtube" })), `${ORIGIN}/#problem=unchecked`);
  assert.equal(await studio.follow(studio.google.signIn(await address(), "nobody")), `${ORIGIN}/#problem=no-channel`);
  assert.equal(await studio.follow(`${ORIGIN}/google/callback?error=access_denied&state=${await state()}`), `${ORIGIN}/#problem=said-no`);
  assert.equal(await studio.follow(`${ORIGIN}/google/callback?code=x&state=${await state()}`), `${ORIGIN}/#problem=google`);
  assert.equal(await studio.follow(`${ORIGIN}/google/callback?code=x&state=made-up`), `${ORIGIN}/#problem=way-over`);

  studio.google.meddle = ({ url }) => (url.pathname === "/youtube/v3/channels" ? new Response(JSON.stringify({ error: { errors: [{ reason: "accessNotConfigured" }] } }), { status: 403 }) : undefined);
  assert.equal(await studio.follow(studio.google.signIn(await address(), "UCdaymov0000000000000001")), `${ORIGIN}/#problem=accessNotConfigured`);
  studio.google.meddle = () => {};

  // Somebody else's browser cannot finish what this one began.
  const back = studio.google.signIn(await address(), "UCdaymov0000000000000001");
  studio.forgetCookie();
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=way-over`);
  assert.equal((await studio.env.DB.prepare("SELECT COUNT(*) AS n FROM channels").first()).n, 0);
});

test("a connected channel's account opens the page in a new browser, another does not", async () => {
  const studio = await readyStudio();
  studio.google.addChannel("UCstranger00000000000003", "Stranger");
  studio.forgetCookie();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: true });
  const address = async (body = {}) => (await studio.page("sign-in", body)).body.location;
  assert.equal(new URL(await address()).searchParams.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");

  assert.equal(await studio.follow(studio.google.signIn(await address(), "UCstranger00000000000003")), `${ORIGIN}/#problem=other-channel`);
  assert.equal((await studio.page("state")).body.signedIn, false);
  assert.equal(await studio.follow(studio.google.signIn(await address({ ask: "question" }), "UCdaymov0000000000000001")), `${ORIGIN}/#ask=question`);
  assert.equal((await studio.page("state")).body.signedIn, true);
});

test("channels can be taken out, and a new Google client asks for them again", async () => {
  const studio = await readyStudio();
  let { body } = await studio.page("disconnect", { channel: "UCstories000000000000002" });
  assert.deepEqual(body.channels.map((/** @type {any} */ channel) => channel.title), ["DAYMOV"]);
  // The other channel may belong to the same Google account: its permission must survive.
  assert.ok([...studio.google.refreshTokens.values()].every((token) => !token.over));
  assert.equal((await studio.page("disconnect", { channel: "UCstories000000000000002" })).status, 404);

  studio.google.client.id = "999-zyx.apps.googleusercontent.com";
  body = (await studio.page("google", studio.google.client)).body;
  assert.match(body.channels[0].trouble, /다시 연결/);
  body = (await studio.page("disconnect", { channel: "UCdaymov0000000000000001" })).body;
  assert.deepEqual(body.channels, []);
  assert.ok([...studio.google.refreshTokens.values()].some((token) => token.over));
});

test("Claude is let in after a yes, and gets keys that are renewed", async () => {
  const studio = createStudio();
  studio.google.addChannel("UCdaymov0000000000000001", "DAYMOV");
  await studio.setUp("UCdaymov0000000000000001");

  const closed = await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(closed.status, 401);
  assert.match(closed.headers.get("www-authenticate") ?? "", /resource_metadata="https:\/\/studio\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
  const resource = /** @type {any} */ (await (await studio.send("/.well-known/oauth-protected-resource/mcp")).json());
  assert.deepEqual([resource.resource, resource.authorization_servers], [`${ORIGIN}/mcp`, [ORIGIN]]);
  const server = /** @type {any} */ (await (await studio.send("/.well-known/oauth-authorization-server")).json());
  assert.equal(server.issuer, ORIGIN);
  assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);

  const { client_id, form, back, keys } = await studio.letClaudeIn();
  assert.equal(`${back.origin}${back.pathname}`, CLAUDE);
  assert.deepEqual([back.searchParams.get("state"), back.searchParams.get("iss")], ["abc", ORIGIN]);
  assert.equal(keys.expires_in, 3600);
  studio.key = keys.access_token;
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 200);
  assert.equal((await studio.page("state")).body.connector.connected, true);

  studio.pass(HOUR + 1);
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
  const renewed = await studio.token({ grant_type: "refresh_token", refresh_token: keys.refresh_token, client_id });
  studio.key = renewed.body.access_token;
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 200);

  // The answer was lost and Claude asks once more: fine for a minute, a theft after that.
  assert.equal((await studio.token({ grant_type: "refresh_token", refresh_token: keys.refresh_token, client_id })).status, 200);
  studio.pass(2 * MINUTE);
  assert.deepEqual((await studio.token({ grant_type: "refresh_token", refresh_token: keys.refresh_token, client_id })).body.error, "invalid_grant");
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
  assert.equal((await studio.token({ grant_type: "refresh_token", refresh_token: renewed.body.refresh_token, client_id })).status, 400);
  assert.equal((await studio.token(form)).status, 400);
});

test("a code works once, for the one who asked", async () => {
  const studio = await readyStudio();
  const first = await studio.letClaudeIn();
  studio.key = first.keys.access_token;
  assert.equal((await studio.token(first.form)).body.error, "invalid_grant");
  // Used twice: what came out of it is worth nothing any more.
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);

  const verifier = randomKey();
  const ask = async (/** @type {Record<string, string>} */ change = {}) => {
    const query = new URLSearchParams({ response_type: "code", client_id: first.client_id, redirect_uri: CLAUDE, code_challenge: await fingerprint(verifier), code_challenge_method: "S256", state: "s", ...change });
    return studio.follow(`/authorize?${query}`);
  };
  const say = async (/** @type {string} */ asked, /** @type {boolean} */ allow) => studio.page("consent", { ask: asked.split("#ask=")[1], allow });
  const code = new URL((await say(await ask(), true)).body.location).searchParams.get("code") ?? "";
  const form = { grant_type: "authorization_code", code, client_id: first.client_id, redirect_uri: CLAUDE };
  assert.equal((await studio.token({ ...form, code_verifier: randomKey() })).body.error, "invalid_grant");

  const refused = new URL((await say(await ask(), false)).body.location);
  assert.deepEqual([refused.searchParams.get("error"), refused.searchParams.get("code")], ["access_denied", null]);
  const asked = await ask();
  await say(asked, true);
  assert.equal((await say(asked, true)).status, 410);

  assert.equal(await ask({ redirect_uri: "https://evil.example/" }), `${ORIGIN}/#problem=unknown-client`);
  assert.equal(await ask({ client_id: "nobody" }), `${ORIGIN}/#problem=unknown-client`);
  assert.match(await ask({ code_challenge_method: "plain" }), /^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=invalid_request/);
  assert.match(await ask({ resource: "https://other.example/mcp" }), /error=invalid_target/);
  assert.match(await ask({ resource: `${ORIGIN}/mcp/` }), /#ask=/);

  studio.forgetCookie();
  assert.equal((await say(await ask(), true)).status, 401);
});

test("nobody but Claude can register", async () => {
  const studio = createStudio();
  const register = async (/** @type {unknown} */ body) => {
    const response = await studio.send("/oauth/register", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: response.status, body: /** @type {any} */ (await response.json()) };
  };
  assert.equal((await register({ redirect_uris: ["https://evil.example/callback"] })).body.error, "invalid_redirect_uri");
  assert.equal((await register({ redirect_uris: [CLAUDE, "https://evil.example/callback"] })).status, 400);
  assert.equal((await register("not json")).status, 400);
  const fine = await register({ client_name: "Claude", redirect_uris: [CLAUDE], token_endpoint_auth_method: "client_secret_post" });
  assert.equal(fine.status, 201);
  assert.equal(fine.body.token_endpoint_auth_method, "none");
});

test("the person can end Claude's access", async () => {
  const studio = await readyStudio();
  const { body } = await studio.page("forget-claude", {});
  assert.equal(body.connector.connected, false);
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);

  const { keys } = await studio.letClaudeIn();
  studio.key = keys.access_token;
  await studio.send("/oauth/revoke", { method: "POST", body: new URLSearchParams({ token: keys.refresh_token }).toString() });
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
});
