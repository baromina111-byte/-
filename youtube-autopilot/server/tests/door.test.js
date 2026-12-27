/** Who gets in, how, and who does not. */
import assert from "node:assert/strict";
import test from "node:test";
import { createSlips, createVault, fingerprint, randomKey } from "../src/vault.js";
import { CLAUDE, createStudio, DAY, HOUR, MINUTE, ORIGIN, readyStudio } from "./world.js";

const DAYMOV = "UCdaymov0000000000000001";
const STORIES = "UCstories000000000000002";
const LIST = { jsonrpc: "2.0", id: 1, method: "tools/list" };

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

test("a slip is good for one purpose, for its time, and only as it was written", async () => {
  let time = 0;
  const [slips, others] = [1, 2].map((byte) => createSlips(createVault(Buffer.alloc(32, byte).toString("base64")), () => time));
  assert.ok(slips && others);
  const slip = await slips.write("google", { verifier: "비밀" }, 100);
  assert.deepEqual(await slips.read("google", slip), { verifier: "비밀", until: 100 });
  assert.equal(await slips.read("consent", slip), null);
  assert.equal(await others.read("google", slip), null);
  for (const text of ["", "x", "v1.a.b", slip.slice(0, -2), `${slip}A`]) assert.equal(await slips.read("google", text), null, text);
  time = 100;
  assert.equal(await slips.read("google", slip), null);
});

test("a link lets one browser in, once", async () => {
  const studio = createStudio();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: false });
  assert.equal((await studio.page("enter", { key: "guess" })).status, 410);
  const [key, spare] = [await studio.link(), await studio.link()];
  const response = await studio.send("/api/enter", { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ key }) });
  const [session, browser] = response.headers.getSetCookie();
  assert.match(session ?? "", /^__Host-studio=[\w-]{43}; Max-Age=7776000; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  assert.match(browser ?? "", /^__Host-browser=v1\.[\w.-]+; Max-Age=31536000; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  studio.keepCookies(response);
  assert.equal((await studio.page("state")).body.signedIn, true);
  assert.equal((await studio.page("enter", { key })).status, 410);
  // A second link that was made and never used dies with the first one.
  assert.equal((await studio.page("enter", { key: spare })).status, 410);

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
  // Google takes its code only once, and the way back is open for a quarter of an hour.
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=google`);
  studio.pass(16 * MINUTE);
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

  // Another browser cannot finish what this one began, whether it is signed in or not.
  const back = studio.google.signIn(await address(), DAYMOV);
  studio.otherBrowser();
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=way-over`);
  await studio.page("enter", { key: await studio.link() });
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=way-over`);
  assert.equal((await studio.env.DB.prepare("SELECT COUNT(*) AS n FROM channels").first()).n, 0);
});

test("a browser that has been in before comes back with a connected channel, others need a link", async () => {
  const studio = await readyStudio();
  studio.google.addChannel("UCstranger00000000000003", "Stranger");
  const home = studio.otherBrowser();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: false });
  assert.deepEqual([(await studio.page("sign-in", {})).status, (await studio.page("sign-in", {})).body.location], [403, undefined]);
  home();

  await studio.page("leave", {});
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: true });
  const address = async () => (await studio.page("sign-in", {})).body.location;
  const asked = new URL(await address());
  assert.equal(asked.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");
  assert.equal(await studio.follow(studio.google.signIn(asked.href, "UCstranger00000000000003")), `${ORIGIN}/#problem=other-channel`);
  assert.equal((await studio.page("state")).body.signedIn, false);

  const back = studio.google.signIn(await address(), DAYMOV);
  const here = studio.otherBrowser();
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=way-over`);
  here();
  assert.equal(await studio.follow(back), `${ORIGIN}/`);
  const { body } = await studio.page("state");
  assert.equal(body.signedIn, true);
  assert.deepEqual([body.log[0].what, body.log[0].channel, body.log[0].detail], ["설정 페이지에 들어옴", "DAYMOV", "구글 계정"]);
});

test("another device gets in with a link made here, and all of them can be signed out", async () => {
  const studio = await readyStudio();
  const link = new URL((await studio.page("link", {})).body.link);
  assert.equal(link.origin, ORIGIN);
  const spare = new URL((await studio.page("link", {})).body.link);
  const computer = studio.otherBrowser();
  assert.equal((await studio.page("enter", { key: link.hash.replace("#k=", "") })).body.signedIn, true);
  const phone = studio.otherBrowser();
  assert.equal((await studio.page("enter", { key: spare.hash.replace("#k=", "") })).status, 410);

  studio.pass(MINUTE);
  computer();
  const { body } = await studio.page("others", {});
  assert.deepEqual([body.signedIn, body.log[0].what], [true, "다른 기기 모두 로그아웃"]);
  phone();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: false });
  computer();
  await studio.page("leave", {});
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: true });
});

test("taking a channel out signs other devices out: they may have come in with its account", async () => {
  const studio = await readyStudio();
  const computer = studio.otherBrowser();
  await studio.page("enter", { key: await studio.link() });
  const phone = studio.otherBrowser();
  computer();
  await studio.page("disconnect", { channel: STORIES });
  assert.equal((await studio.page("state")).body.signedIn, true);
  phone();
  assert.deepEqual((await studio.page("state")).body, { signedIn: false, canSignIn: true });
  // Its account does not open the page any more.
  const back = studio.google.signIn((await studio.page("sign-in", {})).body.location, STORIES);
  assert.equal(await studio.follow(back), `${ORIGIN}/#problem=other-channel`);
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

  const closed = await studio.rpc(LIST);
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
  assert.equal((await studio.rpc(LIST)).status, 200);
  assert.equal((await studio.page("state")).body.connector.connections, 1);

  studio.pass(HOUR + 1);
  assert.equal((await studio.rpc(LIST)).status, 401);
  const renew = (/** @type {string} */ refresh_token) => studio.token({ grant_type: "refresh_token", refresh_token, client_id });
  // The answer to this one is lost on the way, and Claude comes back with the old key much later.
  assert.equal((await renew(keys.refresh_token)).status, 200);
  studio.pass(5 * HOUR);
  const renewed = await renew(keys.refresh_token);
  studio.key = renewed.body.access_token;
  assert.equal((await studio.rpc(LIST)).status, 200);

  // Several of Claude's computers may renew at the same moment. Long after the new key was used, two hold the same one.
  assert.equal((await renew(keys.refresh_token)).status, 200);
  studio.pass(6 * MINUTE);
  assert.equal((await renew(keys.refresh_token)).body.error, "invalid_grant");
  assert.equal((await studio.rpc(LIST)).status, 401);
  assert.equal((await renew(renewed.body.refresh_token)).status, 400);
  assert.equal((await studio.token(form)).status, 400);
  // The person finds out why Claude is no longer connected.
  const { connector, log } = (await studio.page("state")).body;
  assert.deepEqual([connector.connections, log[0].what], [0, "Claude 연결 끊김"]);
  assert.match(log[0].detail, /다시 연결해 주세요/);
});

test("two who go on with the same key are both out by their second renewal", async () => {
  const studio = await readyStudio();
  const { keys, client_id } = await studio.letClaudeIn();
  const renew = async (/** @type {string} */ refresh_token) => (await studio.token({ grant_type: "refresh_token", refresh_token, client_id })).body;
  const works = async (/** @type {string} */ key) => (await studio.rpc(LIST, { Authorization: `Bearer ${key}` })).status === 200;
  studio.pass(30 * MINUTE);
  // Somebody has a copy, renews first, and waits until Claude has done the same.
  let [thief, claude] = [await renew(keys.refresh_token), await renew(keys.refresh_token)];
  assert.ok(await works(claude.access_token));
  studio.pass(20 * MINUTE);
  assert.ok(await works(thief.access_token));
  studio.pass(HOUR);
  [thief, claude] = [await renew(thief.refresh_token), await renew(claude.refresh_token)];
  assert.deepEqual([await works(thief.access_token), await works(claude.access_token), await works(thief.access_token)], [true, false, false]);
  assert.equal((await renew(claude.refresh_token)).error, "invalid_grant");
  assert.equal((await studio.page("state")).body.log[0].what, "Claude 연결 끊김");
});

test("whoever comes back now and then stays signed in", async () => {
  const studio = await readyStudio();
  const visit = async () => {
    const response = await studio.send("/api/state", { headers: { Cookie: studio.cookies() } });
    studio.keepCookies(response);
    return { signedIn: (await response.json()).signedIn, cookies: response.headers.getSetCookie().map((cookie) => /^([^=]+)=.*; Max-Age=(\d+)/.exec(cookie)?.slice(1).join(" ")) };
  };
  assert.deepEqual(await visit(), { signedIn: true, cookies: [] });
  for (let i = 0; i < 5; i += 1) {
    studio.pass(60 * DAY);
    assert.deepEqual(await visit(), { signedIn: true, cookies: [`__Host-studio ${(90 * DAY) / 1000}`, `__Host-browser ${(365 * DAY) / 1000}`] });
  }
  studio.pass(91 * DAY);
  assert.equal((await visit()).signedIn, false);
});

test("with another VAULT_KEY the person still gets in, and can give everything again", async () => {
  const studio = await readyStudio();
  studio.env.VAULT_KEY = Buffer.alloc(32, 8).toString("base64");
  const { status, body } = await studio.page("state");
  assert.deepEqual([status, body.signedIn, body.google.ready, body.channels.length], [200, true, false, 2]);
  assert.match((await studio.tool("list_channels")).channels[0].trouble, /설정 페이지에서 다시/);
  assert.equal((await studio.page("google", studio.google.client)).body.google.ready, true);
  assert.match((await studio.tool("list_channels")).channels[0].trouble, /채널을 다시 연결해 주세요/);
  // Channels can be taken out as well, also the last one.
  for (const channel of [STORIES, DAYMOV]) assert.equal((await studio.page("disconnect", { channel })).status, 200);

  studio.otherBrowser();
  await studio.setUp(DAYMOV);
  assert.deepEqual((await studio.tool("list_channels")).channels.map((/** @type {any} */ channel) => [channel.title, channel.trouble]), [["DAYMOV", null]]);
});

test("a code works once, for the one who asked", async () => {
  const studio = await readyStudio();
  const first = await studio.letClaudeIn();
  studio.key = first.keys.access_token;
  assert.equal((await studio.token(first.form)).body.error, "invalid_grant");
  // Used twice: what came out of it is worth nothing any more.
  assert.equal((await studio.rpc(LIST)).status, 401);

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

  assert.match(await ask({ state: "s".repeat(2001) }), /error=invalid_request/);

  // The question waits for a quarter of an hour, and only a signed-in browser can answer it.
  const late = await ask();
  studio.pass(16 * MINUTE);
  assert.equal((await say(late, true)).status, 410);
  assert.equal((await say("#ask=made-up", true)).status, 410);
  studio.otherBrowser();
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

test("what a stranger sends without end is not read to the end", async () => {
  const studio = await readyStudio();
  for (const [path, most] of /** @type {const} */ ([["/oauth/register", 20_000], ["/oauth/token", 20_000], ["/oauth/revoke", 20_000], ["/api/enter", 262_144]])) {
    let sent = 0;
    const endless = new ReadableStream({ pull: (stream) => ((sent += 5000), stream.enqueue(new Uint8Array(5000).fill(97))) }, { highWaterMark: 0 });
    const told = await studio.send(path, /** @type {any} */ ({ method: "POST", headers: { Origin: ORIGIN }, body: endless, duplex: "half" }));
    assert.deepEqual([told.status, sent <= most + 10_000], [413, true], `${path}: ${sent}`);
    // One that says how long it is, is not read at all.
    sent = 0;
    const honest = new ReadableStream({ pull: (stream) => ((sent += 5000), stream.enqueue(new Uint8Array(5000).fill(97))) }, { highWaterMark: 0 });
    const refused = await studio.send(path, /** @type {any} */ ({ method: "POST", headers: { Origin: ORIGIN, "Content-Length": "60000000" }, body: honest, duplex: "half" }));
    assert.deepEqual([refused.status, sent], [413, 0], path);
  }
});

test("strangers leave nothing in the database and hardly ask it anything", async () => {
  const studio = await readyStudio();
  const { client_id } = await studio.letClaudeIn();
  await studio.settle();
  studio.otherBrowser();
  studio.google.calls.length = 0;
  const [before, query] = [studio.env.DB.dump(), new URLSearchParams({ response_type: "code", client_id, redirect_uri: CLAUDE, code_challenge: await fingerprint("x"), code_challenge_method: "S256", state: "s" })];
  const post = (/** @type {string} */ body, headers = {}) => ({ method: "POST", headers: { Origin: ORIGIN, ...headers }, body });
  /** What a stranger can send, and how often the database may be asked for it. @type {[number, string, any?][]} */
  const knocks = [
    [0, "/api/state"],
    [0, "/api/sign-in", post("{}")],
    [0, "/api/pause", post(`{"paused":true}`)],
    [0, "/oauth/register", post(JSON.stringify({ redirect_uris: [CLAUDE] }))],
    [0, `/authorize?${query}`],
    [0, "/google/callback?code=x&state=y"],
    [0, "/mcp", post(JSON.stringify(LIST), { Origin: "https://claude.ai" })],
    [1, "/mcp", post(JSON.stringify(LIST), { Origin: "https://claude.ai", Authorization: `Bearer ${randomKey()}` })],
    [1, "/api/state", { headers: { Cookie: `__Host-studio=${randomKey()}; __Host-browser=v1.a.b` } }],
    [1, "/api/enter", post(`{"key":"guess"}`)],
    [1, "/oauth/token", post(new URLSearchParams({ grant_type: "refresh_token", refresh_token: randomKey() }).toString())],
    [1, "/oauth/token", post(new URLSearchParams({ grant_type: "authorization_code", code: randomKey(), client_id }).toString())],
    [1, "/push/guess", { method: "PUT", body: "film" }],
  ];
  for (const [most, path, init] of knocks) {
    studio.env.DB.asked = 0;
    const response = await studio.send(path, init);
    await studio.settle();
    assert.ok(studio.env.DB.asked <= most, `${path}: ${studio.env.DB.asked}`);
    assert.ok(response.status < 500, path);
  }
  assert.equal(studio.env.DB.dump(), before);
  assert.equal(studio.google.calls.length, 0);
});

test("the person can end Claude's access, also in the middle of a renewal", async () => {
  const studio = await readyStudio();
  const { body } = await studio.page("forget-claude", {});
  assert.equal(body.connector.connections, 0);
  assert.equal((await studio.rpc(LIST)).status, 401);

  for (const kind of ["authorization_code", "refresh_token"]) {
    const { client_id, keys } = await studio.letClaudeIn();
    const claude = kind === "refresh_token" ? () => studio.token({ grant_type: "refresh_token", refresh_token: keys.refresh_token, client_id }) : () => studio.letClaudeIn();
    // Just before the new keys are written down, the person presses the button.
    let once = true;
    studio.env.DB.meddle = async (sql) => {
      if (!once || !sql.includes("INSERT INTO keys (hash, kind, family, parent")) return;
      once = false;
      await studio.page("forget-claude", {});
    };
    const late = /** @type {any} */ (await claude());
    studio.env.DB.meddle = () => {};
    assert.equal((late.body ?? late.keys).error, "invalid_grant", kind);
    assert.equal((await studio.page("state")).body.connector.connections, 0);
  }

  const { keys } = await studio.letClaudeIn();
  studio.key = keys.access_token;
  await studio.send("/oauth/revoke", { method: "POST", body: new URLSearchParams({ token: keys.refresh_token }).toString() });
  assert.equal((await studio.rpc(LIST)).status, 401);
});
