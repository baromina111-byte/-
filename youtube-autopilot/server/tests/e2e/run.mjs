/**
 * The server in Cloudflare's own runtime, with a real browser and the official clients in front of
 * it and the invented Google behind it: npm run e2e:server
 * Needs: npm install --no-save playwright miniflare @modelcontextprotocol/client @modelcontextprotocol/sdk
 */
import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprint, randomKey } from "../../src/vault.js";
import { createGoogle } from "../world.js";

const here = createRequire(import.meta.url);
/** @param {string} name @returns {Promise<any>} */
const tool = (name) => import(here.resolve(name));
const { chromium } = /** @type {any} */ (here("playwright"));
const { convertV4MiniflareOptions, Miniflare, Response: Answer } = await tool("miniflare");

const PORT = 8799;
const ORIGIN = `http://localhost:${PORT}`;
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const DAYMOV = "UCdaymov0000000000000001";
const server = new URL("../../", import.meta.url);
const shots = fileURLToPath(new URL("shots/", import.meta.url));
await mkdir(shots, { recursive: true });

const google = createGoogle({ now: Date.now });
google.addChannel(DAYMOV, "DAYMOV");
google.addChannel("UCstories000000000000002", "다리 이야기");

const TYPES = /** @type {Record<string, string>} */ ({ ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" });
const headers = Object.fromEntries((await readFile(new URL("site/_headers", server), "utf8")).split("\n").slice(1).filter(Boolean).map((line) => /** @type {[string, string]} */ (line.trim().split(/: (.*)/).slice(0, 2))));
delete headers["Strict-Transport-Security"];

const cloudflare = new Miniflare(convertV4MiniflareOptions({
  port: PORT,
  modulesRoot: fileURLToPath(server),
  modules: ["tests/e2e/worker.js", ...(await readdir(new URL("src", server))).map((name) => `src/${name}`)].map((name) => ({ type: "ESModule", path: fileURLToPath(new URL(name, server)) })),
  compatibilityDate: "2026-12-17",
  bindings: { ORIGIN, VAULT_KEY: Buffer.alloc(32, 9).toString("base64") },
  d1Databases: ["DB"],
  serviceBindings: {
    async FILES(/** @type {Request} */ request) {
      const path = new URL(request.url).pathname;
      // As Cloudflare Pages does: "/privacy" is the file privacy.html.
      const name = path === "/" ? "/index.html" : extname(path) ? path : `${path}.html`;
      try {
        return new Answer(await readFile(new URL(`site${name}`, server)), { headers: { ...headers, "Content-Type": TYPES[extname(name)] ?? "text/plain" } });
      } catch {
        return new Answer("", { status: 404 });
      }
    },
  },
  /** Everything the server asks of the world. */
  async outboundService(/** @type {Request} */ request) {
    const answer = await google.fetch(request.url, { method: request.method, headers: Object.fromEntries(request.headers), body: request.method === "POST" && !request.url.includes("/thumbnails/") ? await request.text() : request.body });
    return new Answer(answer.body, { status: answer.status, headers: Object.fromEntries(answer.headers) });
  },
}));
await cloudflare.ready;
const database = await cloudflare.getD1Database("DB");
const schema = (await readFile(new URL("schema.sql", server), "utf8")).replace(/--.*$/gm, "");
for (const statement of schema.split(";")) if (statement.trim()) await database.prepare(statement).run();

const browser = await chromium.launch();
let done = 0;
/** @param {string} name @param {() => Promise<void>} run */
async function scene(name, run) {
  await run();
  done += 1;
  console.log(`ok ${done} - ${name}`);
}

/** Google's page and Claude's, played for one browser. @param {any} context @param {{ channel: string }} choice */
async function outside(context, choice) {
  /** @type {string[]} */
  const returned = [];
  await context.route("https://accounts.google.com/**", (/** @type {any} */ route) => route.fulfill({ status: 302, headers: { Location: google.signIn(route.request().url(), choice.channel) } }));
  await context.route("https://claude.ai/**", (/** @type {any} */ route) => (returned.push(route.request().url()), route.fulfill({ contentType: "text/html", body: "<h1>Claude</h1>" })));
  await context.route("https://yt3.ggpht.com/**", (/** @type {any} */ route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#ff7a1a"/></svg>' }));
  return returned;
}

/** @type {string[]} */
const complaints = [];
/** @param {any} options @param {{ channel: string }} choice */
async function newBrowser(options, choice) {
  const context = await browser.newContext({ locale: "ko-KR", ...options });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
  const returned = await outside(context, choice);
  const page = await context.newPage();
  page.on("console", (/** @type {any} */ message) => message.type() === "error" && !/status of 4\d\d/.test(message.text()) && complaints.push(message.text()));
  page.on("pageerror", (/** @type {any} */ error) => complaints.push(String(error)));
  return { context, page, returned };
}
const title = (/** @type {any} */ page, /** @type {string} */ name) => page.getByRole("heading", { level: 1, name }).waitFor();
const press = (/** @type {any} */ page, /** @type {string} */ name) => page.getByRole("button", { name, exact: true }).first().click();
const said = (/** @type {any} */ page, /** @type {string | RegExp} */ words) => page.locator("#say").getByText(words).waitFor();
const shoot = async (/** @type {any} */ page, /** @type {string} */ name) => {
  await page.locator("#say p").evaluateAll((/** @type {any[]} */ all) => all.forEach((one) => one.remove()));
  await page.screenshot({ path: `${shots}${name}.png`, fullPage: true });
};
/** @param {any} answer */
const inside = (answer) => answer.structuredContent ?? JSON.parse(answer.content[0].text);

try {
  const choice = { channel: DAYMOV };
  const { page, context, returned } = await newBrowser({ viewport: { width: 1280, height: 900 } }, choice);
  const client = { web: { client_id: google.client.id, client_secret: google.client.secret, redirect_uris: [`${ORIGIN}/google/callback`] } };
  const jsonFile = (/** @type {unknown} */ content) => ({ name: "client_secret_1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(content)) });

  await scene("a body that is too large is refused, whether it says so or not", async () => {
    // Just over the limit: of much more than that the server closes the line in the middle.
    for (const [path, size] of /** @type {const} */ ([["/oauth/register", 24_000], ["/oauth/token", 24_000], ["/oauth/revoke", 24_000], ["/api/enter", 264_000]])) {
      let left = size;
      const silent = new ReadableStream({ pull: (stream) => (left > 0 ? ((left -= 8000), stream.enqueue(new Uint8Array(8000).fill(97))) : stream.close()) });
      const post = async (/** @type {any} */ body, more = {}) => (await fetch(`${ORIGIN}${path}`, /** @type {any} */ ({ method: "POST", headers: { Origin: ORIGIN }, body, ...more }))).status;
      assert.deepEqual([await post(silent, { duplex: "half" }), await post("x".repeat(size))], [413, 413], path);
    }
  });

  await scene("without a link the door stays shut", async () => {
    await page.goto(`${ORIGIN}/`);
    await title(page, "받은 링크로 들어와 주세요");
    await page.goto(`${ORIGIN}/#k=guess`);
    await page.reload();
    await said(page, /이미 썼거나 만료된 링크/);
  });

  await scene("the link opens the three steps and disappears from the address", async () => {
    const key = randomKey();
    await database.prepare("INSERT INTO keys (hash, kind, until) VALUES (?, 'link', ?)").bind(await fingerprint(key), Date.now() + 60_000).run();
    await page.goto(`${ORIGIN}/robots.txt`);
    await page.goto(`${ORIGIN}/#k=${key}`);
    await title(page, "유튜브를 직접 연결합니다");
    assert.equal(page.url(), `${ORIGIN}/`);
    await shoot(page, "1-start");
    await page.reload();
    await title(page, "유튜브를 직접 연결합니다");
  });

  await scene("the guide lists the five things to do on Google's side", async () => {
    assert.deepEqual(await page.locator(".task h3").allTextContents(), ["① 새 프로젝트 만들기", "② 앱 정보 넣기", "③ 앱 게시하기", "④ 클라이언트 만들기", "⑤ 받은 파일 넣기"]);
    assert.equal(await page.getByRole("link", { name: "프로젝트 만들기 열기" }).getAttribute("href"), "https://console.cloud.google.com/projectcreate?hl=en");
    await shoot(page, "1-guide");
  });

  await scene("the privacy policy that Google asks for opens without signing in", async () => {
    const { page: visitor, context: visit } = await newBrowser({ viewport: { width: 390, height: 844 } }, choice);
    await visitor.goto(`${ORIGIN}/`);
    await visitor.getByRole("link", { name: "개인정보처리방침" }).click();
    await title(visitor, "개인정보처리방침");
    assert.equal(visitor.url(), `${ORIGIN}/privacy`);
    assert.equal(await visitor.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    assert.deepEqual(await visit.cookies(), []);
    await shoot(visitor, "0-privacy");
    await visit.close();
    for (const path of ["/", "/privacy"]) await page.getByText(`${ORIGIN}${path}`, { exact: true }).waitFor();
  });

  await scene("mistakes with the file are explained", async () => {
    const input = page.locator("input[type=file]");
    await input.setInputFiles(jsonFile({ installed: {} }));
    await said(page, /Web application/);
    await input.setInputFiles(jsonFile({ web: { ...client.web, redirect_uris: [] } }));
    await said(page, /주소가 빠져 있습니다/);
    await input.setInputFiles({ name: "a.json", mimeType: "application/json", buffer: Buffer.from("hello") });
    await said(page, /JSON 파일이 아닙니다/);
    await input.setInputFiles(jsonFile({ web: { ...client.web, client_secret: "GOCSPX-wrongwrongwrongwrongwr" } }));
    await said(page, /받지 않았습니다/);
    await page.locator(".copy", { hasText: "/google/callback" }).getByRole("button").click();
    assert.equal(await page.evaluate("navigator.clipboard.readText()"), `${ORIGIN}/google/callback`);
    await input.setInputFiles(jsonFile(client));
    await title(page, "이제 채널을 연결하세요");
    assert.equal(await page.getByRole("link", { name: "두 기능 켜기" }).getAttribute("href"), "https://console.cloud.google.com/flows/enableapi?apiid=youtube.googleapis.com%2Cyoutubeanalytics.googleapis.com&project=1234567890&hl=en");
    await shoot(page, "2-channel");
  });

  await scene("two channels are connected on Google's page", async () => {
    await press(page, "채널 연결하기");
    await title(page, "마지막으로 Claude에 붙이세요");
    await said(page, "DAYMOV 채널을 연결했습니다.");
    choice.channel = "UCstories000000000000002";
    await press(page, "다른 채널 연결하기");
    await said(page, "다리 이야기 채널을 연결했습니다.");
    assert.equal(await page.locator(".channels li").count(), 2);
    assert.equal(await page.locator(".channels img").first().evaluate((/** @type {any} */ image) => image.complete && image.naturalWidth > 0), true);
    choice.channel = "nobody";
    await press(page, "다른 채널 연결하기");
    await said(page, /유튜브 채널이 없습니다/);
    await shoot(page, "3-claude");
  });

  await scene("a changed client asks for the functions and the channels again", async () => {
    await page.goto(`${ORIGIN}/robots.txt`);
    await page.goto(`${ORIGIN}/#google`);
    const guide = page.locator("details[open] .task h3");
    await guide.nth(4).waitFor();
    assert.equal(await guide.count(), 5);
    assert.equal(page.url(), `${ORIGIN}/`);
    /** @type {string[]} */
    const asked = [];
    page.once("dialog", (/** @type {any} */ dialog) => (asked.push(dialog.message()), dialog.dismiss()));
    await page.locator("input[type=file]").setInputFiles(jsonFile(client));
    await page.waitForFunction("!document.querySelector('input[type=file]').value");
    assert.match(asked.join(), /같은 구글 프로젝트/);
    await title(page, "마지막으로 Claude에 붙이세요");

    await database.prepare("UPDATE channels SET trouble = '구글 클라이언트가 바뀌었습니다. 채널을 다시 연결해 주세요.', access = NULL, access_until = 0").run();
    await page.reload();
    await title(page, "이제 채널을 연결하세요");
    assert.equal(await page.locator("details[open]").count(), 0);
    assert.equal(await page.locator(".channels .wrong").count(), 2);
    await page.getByRole("link", { name: "두 기능 켜기" }).waitFor();
    await shoot(page, "3-again");
    choice.channel = DAYMOV;
    await press(page, "채널 연결하기");
    await said(page, "DAYMOV 채널을 연결했습니다.");
    choice.channel = "UCstories000000000000002";
    await press(page, "다른 채널 연결하기");
    await said(page, "다리 이야기 채널을 연결했습니다.");
    assert.equal(await page.locator(".channels .wrong").count(), 0);
    assert.equal(await page.getByRole("link", { name: "Claude에 추가하기" }).getAttribute("href"), `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=DAYMOV%20Studio&connectorUrl=${encodeURIComponent(`${ORIGIN}/mcp`)}`);
  });

  // Both official clients go through the whole sign-in by themselves, as Claude does.
  /** @type {any} */
  let caller;
  for (const { name, load, version } of [
    { name: "@modelcontextprotocol/sdk (2025-11-25)", load: async () => ({ ...(await tool("@modelcontextprotocol/sdk/client/index.js")), ...(await tool("@modelcontextprotocol/sdk/client/streamableHttp.js")) }), version: "1" },
    { name: "@modelcontextprotocol/client (2026-07-28)", load: () => tool("@modelcontextprotocol/client"), version: "2" },
  ]) {
    await scene(`${name} signs in and works`, async () => {
      const { Client, StreamableHTTPClientTransport } = await load();
      /** @type {any} */
      const kept = {};
      const provider = {
        redirectUrl: CLAUDE,
        clientMetadata: { client_name: "Claude", redirect_uris: [CLAUDE], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
        state: () => "state-1",
        clientInformation: () => kept.client,
        saveClientInformation: (/** @type {any} */ value) => void (kept.client = value),
        tokens: () => kept.tokens,
        saveTokens: (/** @type {any} */ value) => void (kept.tokens = value),
        redirectToAuthorization: (/** @type {URL} */ url) => void (kept.address = url.href),
        saveCodeVerifier: (/** @type {string} */ value) => void (kept.verifier = value),
        codeVerifier: () => kept.verifier,
      };
      const connect = async () => {
        const options = version === "2" ? { versionNegotiation: { mode: "auto" } } : {};
        const one = new Client({ name: "Claude", version: "1.0.0" }, options);
        const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { authProvider: provider });
        try {
          await one.connect(transport);
        } catch (error) {
          if (!kept.address) throw error;
          return { one: null, transport };
        }
        return { one, transport };
      };
      const first = await connect();
      assert.equal(first.one, null, "the server asked for a sign-in");
      await page.goto(kept.address);
      await title(page, "Claude가 연결하려고 합니다");
      if (version === "1") await shoot(page, "4-allow");
      // A click that was meant for the window in front must not say yes the moment that one closes.
      await page.getByRole("button", { name: "허용", exact: true }).click({ trial: true });
      assert.equal(await page.evaluate("dispatchEvent(new Event('focus')), [...document.querySelectorAll('button')].find((one) => one.textContent === '허용').disabled"), true);
      returned.length = 0;
      await press(page, "허용");
      await page.getByRole("heading", { name: "Claude", exact: true }).waitFor();
      const back = new URL(String(returned[0]));
      assert.equal(back.searchParams.get("state"), "state-1");
      await (version === "2" ? first.transport.finishAuth(back.searchParams) : first.transport.finishAuth(back.searchParams.get("code")));
      kept.address = null;
      const { one } = await connect();
      const { tools } = await one.listTools();
      assert.equal(tools.length, 7);
      const answer = inside(await one.callTool({ name: "list_channels", arguments: {} }));
      assert.deepEqual(answer.channels.map((/** @type {any} */ channel) => channel.title), ["DAYMOV", "다리 이야기"]);
      if (version === "2") assert.equal(one.getProtocolEra?.() ?? one.getNegotiatedProtocolVersion?.(), one.getProtocolEra ? "modern" : "2026-07-28");
      caller = one;
    });
  }

  await scene("a film of 80 MB streams through Cloudflare's runtime and arrives unchanged", async () => {
    const link = google.addFile("film-large-0001", 80 * 1024 * 1024 + 17);
    const publish_at = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 86_400_000).toISOString();
    const order = { channel: "DAYMOV", title: "큰 영상", publish_at, video_link: link };
    const film = inside(await caller.callTool({ name: "schedule_video", arguments: order }));
    assert.deepEqual([film.state, film.note], ["ready", null]);
    const stored = google.channels.get(DAYMOV)?.videos.get(film.video_id);
    assert.ok(Buffer.from(google.files.get("film-large-0001")?.bytes ?? []).equals(stored.bytes));
    const pieces = google.calls.filter((call) => call.method === "PUT" && call.headers.get("content-range")).map((call) => Number(call.headers.get("content-length")));
    assert.deepEqual(pieces, [33_554_432, 33_554_432, 80 * 1024 * 1024 + 17 - 2 * 33_554_432]);
    const listed = inside(await caller.callTool({ name: "list_videos", arguments: { channel: "DAYMOV" } }));
    assert.deepEqual(listed.videos.map((/** @type {any} */ video) => [video.title, video.status]), [["큰 영상", "scheduled"]]);
  });

  await scene("an order that failed is begun again, and a changed one is refused once its film is there", async () => {
    const video_link = google.addFile("film-again-0001", 300_000, { closed: true });
    const order = { channel: "DAYMOV", title: "다시 주문한 영상", video_link, upload_id: "ordered-again" };
    const call = async (/** @type {object} */ change = {}) => inside(await caller.callTool({ name: "schedule_video", arguments: { ...order, ...change } }));
    assert.equal((await call()).state, "failed");
    Object.assign(google.files.get("film-again-0001") ?? {}, { closed: false });
    const [one, two] = await Promise.all([call(), call()]);
    assert.ok([one, two].some((answer) => answer.state === "ready"), JSON.stringify([one, two]));
    const refused = await call({ title: "바뀐 제목" });
    assert.deepEqual([refused.error, refused.video_id], ["already-up", (await call()).video_id]);
    assert.equal((await call({ upload_id: "another-name" })).error, "twin");
    assert.equal([...(google.channels.get(DAYMOV)?.videos.values() ?? [])].filter((video) => video.snippet.title === order.title).length, 1);
  });

  await scene("a file that is pushed arrives too", async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const begun = inside(await caller.callTool({ name: "schedule_video", arguments: { channel: "DAYMOV", title: "보낸 영상" } }));
    const answer = await (await fetch(begun.put_file_to, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: bytes })).json();
    assert.equal(answer.state, "processing");
    assert.ok(google.channels.get(DAYMOV)?.videos.get(answer.video_id).bytes.equals(Buffer.from(bytes)));
  });

  await scene("everything is connected; pausing stops Claude", async () => {
    await page.goto(`${ORIGIN}/`);
    await title(page, "모두 연결됐습니다");
    await shoot(page, "5-ready");
    await press(page, "잠시 멈춤");
    await title(page, "잠시 멈춰 두었습니다");
    const refused = await caller.callTool({ name: "schedule_video", arguments: { channel: "DAYMOV", title: "멈춘 영상" } });
    assert.equal(refused.isError, true);
    await press(page, "다시 시작");
    await title(page, "모두 연결됐습니다");
  });

  await scene("a phone gets in with a link from the computer, later with Google, and answers Claude", async () => {
    const other = await newBrowser({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, colorScheme: "dark" }, { channel: DAYMOV });
    const question = new URLSearchParams({ response_type: "code", client_id: "claude", redirect_uri: CLAUDE, code_challenge: await fingerprint("x"), code_challenge_method: "S256", state: "from-the-phone" });
    await other.page.goto(`${ORIGIN}/authorize?${question}`);
    await title(other.page, "먼저 설정 링크로 들어와 주세요");
    await press(other.page, "들어왔어요, 계속하기");
    await said(other.page, /아직 들어오지 않았습니다/);
    await shoot(other.page, "6-door");

    await press(page, "다른 기기용 링크 만들기");
    const link = await page.locator("code", { hasText: "#k=" }).textContent();
    await shoot(page, "6-link");
    const tab = await other.context.newPage();
    await tab.goto(String(link));
    await title(tab, "모두 연결됐습니다");
    await tab.close();
    await press(other.page, "들어왔어요, 계속하기");
    await title(other.page, "Claude가 연결하려고 합니다");
    await press(other.page, "거절");
    await other.page.getByRole("heading", { name: "Claude", exact: true }).waitFor();
    assert.match(String(other.returned.at(-1)), /error=access_denied.*state=from-the-phone/);

    await other.page.goto(`${ORIGIN}/`);
    await title(other.page, "모두 연결됐습니다");
    assert.equal(await other.page.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    await shoot(other.page, "6-phone");
    await press(other.page, "로그아웃");
    await title(other.page, "DAYMOV Studio");
    // Claude asks once more: this time the person signs in with Google first, and the question waits.
    await other.page.goto(`${ORIGIN}/authorize?${question}`);
    await title(other.page, "먼저 회원님인지 확인합니다");
    await press(other.page, "구글로 들어가기");
    await title(other.page, "Claude가 연결하려고 합니다");

    page.once("dialog", (/** @type {any} */ dialog) => dialog.accept());
    await press(page, "다른 기기 모두 로그아웃");
    await said(page, /모두 로그아웃했습니다/);
    await other.page.goto(`${ORIGIN}/robots.txt`);
    await other.page.goto(`${ORIGIN}/`);
    await title(other.page, "먼저 설정 링크로 들어와 주세요");
    await other.context.close();
  });

  await scene("a channel is taken out after a question", async () => {
    page.once("dialog", (/** @type {any} */ dialog) => dialog.accept());
    await page.locator(".channels li").nth(1).getByRole("button", { name: "빼기" }).click();
    await page.locator(".channels li").nth(1).waitFor({ state: "detached" });
    assert.equal(await page.locator(".channels li").count(), 1);
  });

  await context.close();
  assert.deepEqual(complaints, []);
  console.log(`${done} scenes passed`);
} finally {
  await browser.close();
  await cloudflare.dispose();
}
