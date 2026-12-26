/**
 * Stands in for Claude's side of the page: the same `window.claude`, answered by the invented
 * account. `?scene=` picks a situation, and `window.fake` lets a test look behind it.
 */
import { CHANNELS, createDocuments, createWorld, refusal } from "./world.js";

const scene = new URLSearchParams(location.search).get("scene") ?? "";
const world = createWorld({ now: Date.now, pause: (ms) => new Promise((done) => setTimeout(done, ms)) });
const documents = createDocuments();

if (scene !== "first") {
  for (const channel of CHANNELS) await documents.doc(`channels/${channel.id}`).set(channel);
  await documents.doc("settings/main").set({ watchTasks: ["trig_approve"] });
}
if (scene === "failed") {
  world.addPost(0xa1, Date.now() - 5 * 3_600_000, "우물가 두레박이 뒤집히는 이유 #Shorts", { status: "error", error: "YouTube가 영상을 거절했습니다: 처리 중 오류" });
}
if (scene === "calm" || scene === "failed") {
  for (const rows of Object.values(world.tabs)) for (const row of rows) if (row[7] === "영상 완성(올려 대기)") row[7] = "공개 완료";
}
if (scene === "empty") world.posts.length = 0;
// "joining": the direct connection is there, and this page has not used it yet.
if (scene === "direct" || scene === "joining") world.settings.studio = scene === "direct" ? "connected" : "unknown";
if (scene === "refused") world.fail("Buffer", "get_account", refusal("needs_reauth", "expired"), { times: 99 });
if (scene === "sheets") world.fail("Google Sheets", "get_values", refusal("server_not_connected", "missing"), { times: 99 });
if (scene === "slow") world.hooks.before = () => new Promise((done) => setTimeout(done, 60_000));

const pause = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));
/** @type {string[]} */
const prompts = [];
const sample = {
  json: async (/** @type {string} */ prompt) => {
    prompts.push(prompt);
    await pause(400);
    if (scene === "noclaude") throw refusal("rate_limited", "later");
    if (prompt.includes('"titles"')) {
      return { titles: ["주전자 입구에 김이 안 보이는 이유 #Shorts", "김은 왜 1cm 떨어져야 보일까 #Shorts", "주전자 김의 정체는 물방울입니다 #Shorts"], description: "주전자 입구 바로 앞은 비어 보입니다.\n수증기는 투명하고, 식어서 물방울이 되면 하얗게 보입니다.\n\n#김 #수증기 #생활과학" };
    }
    if (prompt.includes('"translations"')) {
      return { translations: [{ code: "en", title: "Why the high threshold? #Shorts", description: "A short look at old gates. #history #house #korea" }, { code: "ja", title: "門の敷居が高かった理由 #Shorts", description: "昔の門を短く紹介します。" }, { code: "es", title: "¿Por qué el umbral era tan alto? #Shorts", description: "Una mirada breve a las puertas antiguas." }] };
    }
    return { findings: ["대문 문턱 영상이 평소의 4배로 가장 많이 재생됐습니다.", "부엌 과학은 영상이 적어 아직 단정할 수 없습니다."], next: [{ channel: "골목 역사", title: "마당에 나무를 심지 않은 까닭", why: "집 구조를 다룬 영상이 가장 잘됐습니다." }, { channel: "부엌 과학", title: "라면 면발이 꼬불꼬불한 이유", why: "부엌에서 늘 보는 물건이라 궁금해하기 쉽습니다." }] };
  },
};

/** @type {Record<string, unknown>} */
const abilities = scene === "outside" ? {} : { mcp: world.mcp, db: documents, sample };
Object.assign(window, {
  claude: { use: async (/** @type {string} */ name) => abilities[name] ?? null },
  fake: { world, documents, prompts },
});
