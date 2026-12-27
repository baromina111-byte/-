/**
 * Presses through the whole page in a real browser with the invented account: npm run e2e
 * Needs Playwright with Chromium. Pictures of a failed scene go to tests/e2e/shots.
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { serve } from "../../scripts/serve.mjs";

const { chromium } = /** @type {any} */ (createRequire(import.meta.url)("playwright"));
const shots = fileURLToPath(new URL("shots/", import.meta.url));

/** @typedef {any} Page */

/** @type {{ name: string, hash: string, scene: string, width: number, run: (page: Page) => Promise<void> }[]} */
const scenes = [];
/** @param {string} name @param {{ hash?: string, scene?: string, width?: number }} where @param {(page: Page) => Promise<void>} run */
const test = (name, { hash = "today", scene = "", width = 390 }, run) => scenes.push({ name, hash, scene, width, run });

const title = (/** @type {Page} */ page, /** @type {string | RegExp} */ text) => page.getByRole("heading", { level: 1, name: text }).waitFor();
const press = (/** @type {Page} */ page, /** @type {string | RegExp} */ name) => page.getByRole("button", { name }).first().click();
const inSheet = (/** @type {Page} */ page, /** @type {string | RegExp} */ name) => page.locator("dialog").getByRole("button", { name }).click();
const says = (/** @type {Page} */ page, /** @type {string | RegExp} */ text) => page.locator(".messages").getByText(text).waitFor();
/** Runs in the page, where the invented account lives. @param {Page} page @param {(fake: any, value: any) => unknown} look @param {unknown} [value] @returns {Promise<any>} */
const behind = (page, look, value) => page.evaluate(`(${look})(window.fake, ${JSON.stringify(value ?? null)})`);
const posts = (/** @type {Page} */ page, /** @type {string} */ words) => behind(page, (fake, text) => fake.world.posts.filter((/** @type {any} */ post) => post.title.includes(text)), words);

test("the first view reads everything and writes nothing", {}, async (page) => {
  await title(page, "승인할 영상이 3편 있습니다");
  assert.equal(await page.locator(".board li").count(), 5);
  await page.getByText("추천 ").first().waitFor();
  await page.locator(".strip").nth(2).waitFor();
  await page.getByText("열어 두면 약 1시간마다 새로 읽습니다.").waitFor();
  const calls = await behind(page, (fake) => fake.world.calls.map((/** @type {any} */ call) => call.tool));
  assert.deepEqual([...new Set(calls)].filter((tool) => !/^(get|list)_/.test(tool)), []);
});

test("one press checks and schedules every waiting video", {}, async (page) => {
  await press(page, "한 번에 예약하기");
  await inSheet(page, "2편 예약하기");
  await page.getByRole("heading", { name: "2편을 예약했습니다" }).waitFor({ timeout: 40_000 });
  for (const words of ["돌계단", "주전자"]) assert.equal((await posts(page, words)).filter((/** @type {any} */ post) => post.status === "scheduled").length, 1, words);
  const tabs = await behind(page, (fake) => [fake.world.tabs["역사"][2], fake.world.tabs["과학"][1]]);
  for (const row of tabs) {
    assert.match(row[6], /^buffer:[a-f\d]{24}$/);
    assert.equal(row[7], "공개 예약");
  }
  await inSheet(page, "달력에서 보기");
  await title(page, /9편이 예약돼 있습니다/);
  await page.getByRole("link", { name: "자동" }).last().click();
  await page.locator(".log li").nth(1).waitFor();
  assert.equal(await page.locator(".log li").count(), 2);
});

test("a refusal for lack of places leaves the other videos unsent", {}, async (page) => {
  await press(page, "한 번에 예약하기");
  await page.locator("dialog").getByRole("button", { name: "2편 예약하기" }).waitFor();
  await behind(page, ({ world }) => {
    world.settings.perAccount = true;
    for (let i = 0; world.posts.filter((/** @type {any} */ post) => post.status === "scheduled").length < 10; i += 1) world.addPost(0xa3, world.evening(20 + i), `다른 채널 ${i}`);
  });
  await inSheet(page, "2편 예약하기");
  await page.getByRole("heading", { name: "예약하지 못했습니다" }).waitFor({ timeout: 40_000 });
  await page.locator("dialog").getByText("모든 채널을 합쳐 10편이 예약돼 있어").waitFor();
  await page.locator("dialog").getByText("보내지 않고 그대로 두었습니다.").waitFor();
  const calls = await behind(page, ({ world }) => world.calls.map((/** @type {any} */ call) => call.tool));
  assert.deepEqual(["share_file", "upload_asset", "create_post"].map((tool) => calls.filter((/** @type {string} */ name) => name === tool).length), [1, 1, 1]);
});

test("one video with Claude's words, an own time and own settings", {}, async (page) => {
  await page.locator(".todos li", { hasText: "주전자 김은" }).getByRole("button", { name: "예약하기" }).click();
  await page.waitForFunction(() => /** @type {any} */ (document.getElementById("text")).value.includes("물방울이 되어야"));
  await press(page, "Claude에게 제목과 설명 맡기기");
  await press(page, "김은 왜 1cm 떨어져야 보일까 #Shorts");
  await press(page, "이 설명 쓰기");
  await page.getByText("직접 정하기").click();
  const day = await page.evaluate(() => new Date(Date.now() + 9 * 86_400_000 + 9 * 3_600_000).toISOString().slice(0, 10));
  await page.locator("#own-day").fill(day);
  await page.locator("#own-clock").fill("08:05");
  await page.getByRole("switch", { name: /구독자에게 알림/ }).click();
  await page.getByRole("switch", { name: /실제처럼 보이는/ }).click();
  await page.locator(".verdict").getByRole("button", { name: "예약하기" }).click();
  await page.getByRole("heading", { name: "예약했습니다" }).waitFor({ timeout: 25_000 });
  const [post] = await posts(page, "1cm");
  assert.equal(new Date(post.at + 9 * 3_600_000).toISOString().slice(0, 16), `${day}T08:05`);
  assert.deepEqual([post.notifySubscribers, post.isAiGenerated, post.privacy, post.madeForKids, post.status], [false, true, "public", false, "scheduled"]);
  assert.match(post.text, /^주전자 입구 바로 앞은 비어/);
  assert.equal(await behind(page, (fake) => fake.world.tabs["과학"][1][4]), "김은 왜 1cm 떨어져야 보일까 #Shorts");
  const [prompt] = await behind(page, (fake) => fake.prompts);
  assert.match(prompt, /수증기는 투명하고/);
});

test("a time is changed and taken back", { hash: "calendar" }, async (page) => {
  await page.getByRole("button", { name: /^골목길이 구불구불한/ }).click();
  await inSheet(page, "시각 바꾸기");
  await page.locator("dialog .choice").nth(1).click();
  const before = (await posts(page, "골목길이"))[0].at;
  await inSheet(page, "이 시각으로 바꾸기");
  await says(page, /에 올라갑니다/);
  const after = (await posts(page, "골목길이"))[0].at;
  assert.notEqual(after, before);
  await press(page, "되돌리기");
  await page.waitForFunction((/** @type {number} */ at) => /** @type {any} */ (window).fake.world.posts.find((/** @type {any} */ post) => post.title.includes("골목길이")).at === at, before);
});

test("words are changed, too long ones are refused", { hash: "calendar" }, async (page) => {
  await page.getByRole("button", { name: /^골목길이 구불구불한/ }).click();
  await inSheet(page, "제목과 설명 고치기");
  await page.locator("#title").fill("가".repeat(101));
  await page.getByText("제목은 100자까지입니다. 지금 101자입니다.").waitFor();
  assert.ok(await page.locator("dialog").getByRole("button", { name: "고친 내용 저장" }).isDisabled());
  await page.locator("#title").fill("골목길은 왜 곧지 않을까 #Shorts");
  await inSheet(page, "고친 내용 저장");
  await says(page, "제목과 설명을 고쳤습니다.");
  assert.equal((await posts(page, "곧지 않을까")).length, 1);
  await page.getByRole("button", { name: /^골목길은 왜 곧지/ }).waitFor();
});

test("a post becomes a draft, the sheet follows, and it comes back", {}, async (page) => {
  await page.locator(".board button").first().click();
  await inSheet(page, "초안으로 내리기");
  await says(page, /초안으로 내렸습니다/);
  assert.equal(await behind(page, (fake) => fake.world.tabs["역사"][1][7]), "초안(올려 대기)");
  await press(page, "되돌리기");
  await page.waitForFunction(() => /** @type {any} */ (window).fake.world.tabs["역사"][1][7] === "공개 예약");
  assert.equal((await posts(page, "지붕 기와"))[0].status, "scheduled");
});

test("a job that stops can be continued from the first view", {}, async (page) => {
  await behind(page, (fake) => fake.world.fail("Buffer", "upload_asset", { code: "tool_error", message: "too busy" }));
  await page.locator(".todos li", { hasText: "돌계단" }).getByRole("button", { name: "예약하기" }).click();
  await page.locator(".verdict").getByRole("button", { name: "예약하기" }).click();
  await page.getByRole("heading", { name: "예약이 멈췄습니다" }).waitFor({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.getByRole("link", { name: "오늘" }).last().click();
  await title(page, "예약이 중간에 멈췄습니다");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mood), "alarm");
  await press(page, "이어서 하기");
  await inSheet(page, "이어서 하기");
  await page.getByRole("heading", { name: "예약했습니다" }).waitFor({ timeout: 25_000 });
  assert.equal((await posts(page, "돌계단")).length, 1);
});

test("a video for a channel without a tool is put up by hand and noted", {}, async (page) => {
  await page.locator(".todos li", { hasText: "돌다리" }).getByRole("button", { name: "올리기" }).click();
  await title(page, "유튜브에 직접 올리기");
  assert.match(await page.getByRole("link", { name: "영상 내려받기" }).getAttribute("href"), /uc\?export=download&id=video-arch/);
  await page.locator("#address").fill("https://example.com/shorts/a1B2-c3_D4e");
  await page.getByText("유튜브 영상 주소가 아닙니다").waitFor();
  await page.locator("#address").fill("https://youtube.com/shorts/a1B2-c3_D4e?feature=share");
  await press(page, "기록하고 끝내기");
  await says(page, /이 영상은 끝났습니다/);
  assert.deepEqual(await behind(page, (fake) => fake.world.tabs["다리"][2].slice(6, 8)), ["youtube:a1B2-c3_D4e", "공개 완료"]);
});

test("a film from Drive, and one from this device", { hash: "new" }, async (page) => {
  await page.locator("#drive-search").fill("EN_");
  await press(page, "찾기");
  await page.getByRole("button", { name: /EN_001_stone_steps/ }).click();
  await page.getByRole("radio", { name: "부엌 과학" }).check();
  await page.locator("#title").fill("Why are old steps worn in the middle? #Shorts");
  await page.locator("#text").fill("Everyone walked in the middle. #history #stone #steps");
  await page.locator(".verdict").getByRole("button", { name: "예약하기" }).click();
  await page.getByRole("heading", { name: "예약했습니다" }).waitFor({ timeout: 25_000 });
  await page.keyboard.press("Escape");
  assert.equal((await posts(page, "Why are old steps")).length, 1);
  await page.locator('input[type="file"]').setInputFiles({ name: "내 영상.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2000) });
  await page.locator(".subject", { hasText: "내 영상.mp4" }).waitFor();
  assert.equal(await behind(page, (fake) => fake.world.count("create_file")), 1);
});

test("Claude reads the results, and a topic goes into the sheet", { hash: "results" }, async (page) => {
  await title(page, /번 재생됐습니다/);
  await press(page, "Claude에게 물어보기");
  await page.getByText("대문 문턱 영상이 평소의 4배로").waitFor();
  await press(page, "시트에 메모");
  await says(page, /기록 시트에 적었습니다/);
  assert.equal(await behind(page, (fake) => fake.world.tabs["역사"].at(-1)[7]), "메모(영상 아님)");
  await page.locator(".bars button").first().click();
  await inSheet(page, "다른 나라 말 만들기");
  await inSheet(page, "3개 나라 말로 만들기");
  await page.locator('.translation[lang="ja"]').waitFor();
  assert.match(await page.getByRole("link", { name: "유튜브 스튜디오에서 붙여넣기" }).getAttribute("href"), /^https:\/\/studio\.youtube\.com\/video\/[\w-]{11}\/translations$/);
});

test("a task is switched, a rule is kept", { hash: "auto" }, async (page) => {
  await title(page, "자동 작업 5개 중 4개가 켜져 있습니다");
  const machine = page.getByRole("switch", { name: /기계 해부 만들기/ });
  await machine.click();
  await title(page, "자동 작업 5개가 돌고 있습니다");
  assert.equal(await behind(page, (fake) => fake.world.tasks.find((/** @type {any} */ task) => task.id === "trig_machine").enabled), true);
  const card = page.locator(".rules li", { hasText: "기계 해부" });
  await card.getByRole("checkbox", { name: "토" }).check();
  await card.locator('input[type="time"]').fill("20:00");
  await card.getByRole("button", { name: "규칙 저장" }).click();
  await card.getByText("정한 규칙: 토 20:00").waitFor();
  assert.deepEqual(await behind(page, (fake) => fake.documents.store.get("channels/machine").rule), { days: [6], time: "20:00", minGapHours: 24 });
});

const films = (/** @type {Page} */ page, /** @type {string} */ words) => behind(page, (fake, text) => fake.world.tube.videos.filter((/** @type {any} */ video) => video.title.includes(text)).map((/** @type {any} */ video) => ({ ...video, order: null, codes: Object.keys(video.translations) })), words);

test("a channel is connected straight to YouTube", { scene: "joining", hash: "auto" }, async (page) => {
  const card = page.locator("section", { has: page.getByRole("heading", { name: "유튜브 직접 연결" }) });
  await card.getByText("다리 이야기처럼 Buffer에 없는 채널도").waitFor();
  assert.match(await card.getByRole("link", { name: "설정 페이지 열기" }).getAttribute("href"), /^https:\/\//);
  assert.equal(await behind(page, ({ world }) => world.count("list_channels") - world.calls.filter((/** @type {any} */ call) => call.server === "Buffer" && call.tool === "list_channels").length), 0, "nobody is asked before the press");
  await press(page, "연결 확인");
  await says(page, "연결을 확인했습니다.");
  await card.locator(".lines li", { hasText: "다리 이야기" }).getByText("연결됨").waitFor();
  await page.getByRole("link", { name: "오늘" }).last().click();
  await page.locator(".todos li", { hasText: "돌다리" }).getByRole("button", { name: "예약하기" }).waitFor();
  assert.equal(await page.locator(".strip").count(), 4);
});

test("without a direct connection the page says so once it is asked", { hash: "auto" }, async (page) => {
  await press(page, "연결 확인");
  await says(page, /아직 연결된 채널이 없습니다/);
  assert.equal(await page.locator(".troubles").count(), 0);
});

test("a video goes straight to YouTube, with titles for other countries", { scene: "direct" }, async (page) => {
  await page.locator(".todos li", { hasText: "돌다리" }).getByRole("button", { name: "예약하기" }).click();
  await page.waitForFunction(() => /** @type {any} */ (document.getElementById("title"))?.value.includes("돌다리"));
  assert.equal(await page.getByRole("switch", { name: /나라 말 제목과 설명도 넣기/ }).getAttribute("aria-checked"), "true");
  await page.locator(".verdict").getByRole("button", { name: "예약하기" }).click();
  await page.getByRole("heading", { name: "예약했습니다" }).waitFor({ timeout: 25_000 });
  await page.locator("dialog").getByText("3개 나라 말 제목도 함께 넣었습니다.").waitFor();
  const [film, ...more] = await films(page, "돌다리");
  assert.equal(more.length, 0);
  assert.deepEqual([film.codes, film.language, film.privacy, film.kids], [["en", "ja", "es"], "ko", "private", false]);
  assert.ok(film.publishAt > Date.now());
  assert.deepEqual(await behind(page, (fake) => fake.world.tabs["다리"][2].slice(6, 8)), [`youtube:${film.id}`, "공개 예약"]);
  assert.equal((await posts(page, "돌다리")).length, 0, "nothing goes through Buffer");
  await inSheet(page, "달력에서 보기");
  await page.getByRole("button", { name: /^.*돌다리/ }).first().waitFor();
});

test("all waiting videos go out together, each its own way", { scene: "direct" }, async (page) => {
  await press(page, "한 번에 예약하기");
  await inSheet(page, "3편 예약하기");
  await page.getByRole("heading", { name: "3편을 예약했습니다" }).waitFor({ timeout: 40_000 });
  assert.deepEqual([(await films(page, "돌다리")).length, (await posts(page, "돌계단")).length, (await posts(page, "주전자")).length], [1, 1, 1]);
});

test("a planned video on YouTube is moved, translated and taken back", { scene: "direct", hash: "calendar" }, async (page) => {
  const open = () => page.getByRole("button", { name: /물에 뜬 다리의 비밀/ }).first().click();
  await open();
  await inSheet(page, "시각 바꾸기");
  await page.locator("dialog .choice").nth(1).click();
  const [before] = await films(page, "물에 뜬");
  await inSheet(page, "이 시각으로 바꾸기");
  await says(page, /에 올라갑니다/);
  assert.notEqual((await films(page, "물에 뜬"))[0].publishAt, before.publishAt);
  await open();
  assert.match(await page.locator("dialog").getByRole("link", { name: "스튜디오에서 보기" }).getAttribute("href"), /^https:\/\/studio\.youtube\.com\/video\//);
  await inSheet(page, "다른 나라 말 제목 넣기");
  await page.locator("dialog").getByText("아직 다른 나라 말 제목이 없습니다.").waitFor();
  await page.locator("dialog").getByRole("button", { name: /개 나라 말 넣기/ }).click();
  await page.locator('.translation[lang="ja"]').waitFor();
  assert.deepEqual((await films(page, "물에 뜬"))[0].codes, ["en", "ja", "es"]);
  await page.keyboard.press("Escape");
  await open();
  await inSheet(page, "비공개로 내리기");
  await says(page, /비공개로 내렸습니다/);
  assert.equal((await films(page, "물에 뜬"))[0].publishAt, null);
  await press(page, "되돌리기");
  await page.waitForFunction(() => /** @type {any} */ (window).fake.world.tube.videos.find((/** @type {any} */ video) => video.title.includes("물에 뜬")).publishAt !== null);
});

test("the countries that watch are shown", { scene: "direct", hash: "results" }, async (page) => {
  const list = page.locator(".countries li");
  await list.nth(7).waitFor();
  assert.match(await list.first().innerText(), /대한민국[\s\S]*1,190[\s\S]*44%/);
  await page.getByText("최근 28일 동안 8개 나라에서 2,725번 봤습니다.").waitFor();
});

test("a paused and a broken direct connection say what helps", { scene: "direct" }, async (page) => {
  await page.locator(".todos li", { hasText: "돌다리" }).waitFor();
  await behind(page, ({ world }) => (world.tube.settings.paused = true));
  await press(page, "새로 읽기");
  await page.locator(".todos li", { hasText: "유튜브 직접 연결을 멈춰 두었습니다" }).getByRole("link").waitFor();
  await page.locator(".todos li", { hasText: "돌다리" }).getByRole("button", { name: "예약하기" }).click();
  await page.locator(".verdict").getByRole("button", { name: "예약하기" }).click();
  await page.getByRole("heading", { name: "예약이 멈췄습니다" }).waitFor({ timeout: 15_000 });
  await page.locator("dialog").getByText(/'잠시 멈춤'을 켜 두어/).waitFor();
  await page.keyboard.press("Escape");
  await behind(page, ({ world }) => Object.assign(world.tube.settings, { paused: false, trouble: "유튜브 연결이 풀렸습니다. 설정 페이지에서 채널을 다시 연결해 주세요." }));
  await page.getByRole("link", { name: "오늘" }).last().click();
  await press(page, "새로 읽기");
  await page.locator(".todos li.alarm", { hasText: "유튜브 연결이 풀렸습니다" }).getByRole("link").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mood), "alarm");
});

test("a window gives the focus back, and a typed draft survives", {}, async (page) => {
  const first = page.locator(".board button").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await page.locator("dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.ok(await first.evaluate((/** @type {any} */ button) => button === document.activeElement));
  await page.locator(".todos li", { hasText: "돌계단" }).getByRole("button", { name: "예약하기" }).click();
  await page.locator("#title").fill("쓰다 만 제목");
  await page.reload();
  await page.waitForFunction(() => /** @type {any} */ (document.getElementById("title"))?.value === "쓰다 만 제목");
});

test("without Buffer the page says what helps and claims nothing", { scene: "refused" }, async (page) => {
  await title(page, "예약표를 읽지 못했습니다");
  await page.getByText("Buffer 로그인이 풀렸습니다").first().waitFor();
  await page.getByRole("link", { name: /커넥터 설정 열기/ }).waitFor();
  assert.equal(await page.getByText("예약된 영상이 없습니다").count(), 0);
});

test("without the sheets the calendar still works", { scene: "sheets" }, async (page) => {
  await title(page, "급한 일은 없습니다");
  await page.locator(".troubles", { hasText: "Google Sheets가 연결돼 있지 않습니다" }).waitFor();
  assert.equal(await page.locator(".board li").count(), 5);
});

test("a failed upload turns the page orange", { scene: "failed" }, async (page) => {
  await title(page, "영상 1편이 올라가지 못했습니다");
  await press(page, "다시 예약하기");
  await page.locator("dialog .choice").first().click();
  await inSheet(page, "이 시각에 예약하기");
  await title(page, "급한 일은 없습니다");
  assert.equal((await posts(page, "두레박"))[0].status, "scheduled");
});

test("Claude being busy is said in plain words", { scene: "noclaude", hash: "results" }, async (page) => {
  await press(page, "Claude에게 물어보기");
  await says(page, /몇 분 뒤에 다시 눌러 주세요/);
});

test("a first visit finds the channels by itself", { scene: "first" }, async (page) => {
  await title(page, "급한 일은 없습니다");
  assert.equal(await page.locator(".strip").count(), 3);
});

test("an empty account and a view outside Claude", { scene: "empty", hash: "today" }, async (page) => {
  await title(page, /승인할 영상이 3편/);
  await page.goto(`${page.url().split("?")[0]}?scene=outside#today`);
  await page.getByText("Claude 앱이나 claude.ai에서 열어 주세요").first().waitFor();
});

for (const theme of ["light", "dark"]) {
  for (const width of [360, 768, 1280]) {
    test(`everything fits and reads well at ${width}px, ${theme}`, { width }, async (page) => {
      await page.emulateMedia({ colorScheme: theme });
      await title(page, "승인할 영상이 3편 있습니다");
      for (const view of ["today", "calendar", "results", "auto", "new"]) {
        await page.evaluate((/** @type {string} */ name) => (location.hash = name), view);
        await page.waitForTimeout(250);
        await inspect(page, `${view} ${width} ${theme}`);
      }
      await page.evaluate(() => (location.hash = "calendar"));
      await page.locator(".slot.planned").first().click();
      await page.locator("dialog .passed, dialog .issues").first().waitFor();
      await inspect(page, `post ${width} ${theme}`, "dialog");
      await inSheet(page, "시각 바꾸기");
      await inspect(page, `time ${width} ${theme}`, "dialog");
    });
  }
  test(`the parts for a direct connection fit and read well, ${theme}`, { width: 360, scene: "direct" }, async (page) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.locator(".todos li", { hasText: "돌다리" }).waitFor();
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      for (const [view, sign] of /** @type {const} */ ([["today", ".todos li"], ["auto", ".lines .good"], ["results", ".countries li"], ["calendar", ".slot"]])) {
        await page.evaluate((/** @type {string} */ name) => (location.hash = name), view);
        await page.locator(sign).first().waitFor();
        await page.waitForTimeout(250);
        await inspect(page, `${view} ${width} ${theme}`);
      }
      await page.getByRole("button", { name: /물에 뜬 다리의 비밀/ }).first().click();
      await inspect(page, `video ${width} ${theme}`, "dialog");
      await inSheet(page, "다른 나라 말 제목 넣기");
      await page.locator("dialog").getByRole("button", { name: /개 나라 말 넣기/ }).click();
      await page.locator('.translation[lang="ja"]').waitFor();
      await inspect(page, `languages ${width} ${theme}`, "dialog");
      await page.keyboard.press("Escape");
      await page.locator("dialog").waitFor({ state: "detached" });
    }
  });
}

/** Nothing wider than the screen, no tiny text or targets, enough contrast. @param {Page} page @param {string} where @param {string} [root] */
async function inspect(page, where, root = "body") {
  const found = await page.evaluate((/** @type {string} */ selector) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!canvas) throw new Error("no canvas");
    /** @param {string} colour @returns {number[]} */
    const rgba = (colour) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const light = (/** @type {number[]} */ rgb) => {
      const [r = 0, g = 0, b = 0] = rgb.map((value) => ((value / 255) <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** The colour behind an element, with see-through layers put together. @param {Element | null} element @returns {number[]} */
    const behindOf = (element) => {
      if (!element) return [255, 255, 255];
      const [r = 0, g = 0, b = 0, a = 0] = rgba(getComputedStyle(element).backgroundColor);
      if (a === 255) return [r, g, b];
      const under = behindOf(element.parentElement);
      return a === 0 ? under : [r, g, b].map((value, i) => (value * a + (under[i] ?? 0) * (255 - a)) / 255);
    };
    /** @type {string[]} */
    const bad = [];
    if (document.documentElement.scrollWidth > innerWidth) bad.push(`wider than the screen: ${document.documentElement.scrollWidth}`);
    const scope = document.querySelector(selector);
    if (!scope) return ["nothing here"];
    for (const element of scope.querySelectorAll("*")) {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height || style.visibility === "hidden" || element.closest(".unseen, [disabled], [aria-hidden=true]:not(.mark)")) continue;
      const name = `${element.tagName.toLowerCase()}.${element.className} "${(element.textContent ?? "").trim().slice(0, 24)}"`;
      const words = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());
      if (words) {
        const size = parseFloat(style.fontSize);
        if (size < 13) bad.push(`tiny ${size}: ${name}`);
        const [front, back] = [light(rgba(style.color)), light(behindOf(element))];
        const ratio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
        if (ratio < (size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700) ? 3 : 4.5)) bad.push(`contrast ${ratio.toFixed(2)}: ${name}`);
      }
      if (element.matches("button, a.button, input:not([type=radio], [type=checkbox], [type=file])") && box.height < 43.5) bad.push(`low target ${Math.round(box.height)}: ${name}`);
      if (box.right > innerWidth + 1 && !element.closest(".scroll")) bad.push(`sticks out ${Math.round(box.right)}: ${name}`);
    }
    return [...new Set(bad)].slice(0, 12);
  }, root);
  assert.deepEqual(found, [], where);
}

const only = process.argv[2];
const chosen = scenes.filter(({ name }) => !only || name.includes(only));
await mkdir(shots, { recursive: true });
const server = await serve();
const browser = await chromium.launch();
let failed = 0;
const queue = [...chosen];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let scene = queue.shift(); scene; scene = queue.shift()) {
      const page = await browser.newPage({ viewport: { width: scene.width, height: scene.width < 700 ? 800 : 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
      page.setDefaultTimeout(9000);
      /** @type {string[]} */
      const errors = [];
      page.on("pageerror", (/** @type {Error} */ error) => errors.push(error.message));
      page.on("console", (/** @type {any} */ message) => message.type() === "error" && !/ERR_FAILED|ERR_BLOCKED/.test(message.text()) && errors.push(message.text()));
      // Fonts from the web are not part of what is tested here.
      await page.route(/^https:/, (/** @type {any} */ route) => route.abort());
      try {
        await page.goto(`${server.url}${scene.scene ? `?scene=${scene.scene}` : ""}#${scene.hash}`);
        await scene.run(page);
        assert.deepEqual(errors, [], "errors on the page");
        console.log(`ok   ${scene.name}`);
      } catch (error) {
        failed += 1;
        await page.screenshot({ path: `${shots}${scene.name.replace(/[^\w]+/g, "-")}.png` }).catch(() => {});
        console.log(`FAIL ${scene.name}\n     ${String(/** @type {Error} */ (error).message ?? error).split("\n").slice(0, 16).join("\n     ")}\n     ${errors.join(" | ")}`);
      } finally {
        await page.close();
      }
    }
  }),
);
await browser.close();
server.close();
console.log(`${chosen.length - failed} of ${chosen.length} passed`);
process.exitCode = failed ? 1 : 0;
