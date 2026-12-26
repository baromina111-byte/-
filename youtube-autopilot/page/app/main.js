/** Starts the page: gets the connections, brings back what was typed, and shows the first view. */
import { effect } from "@preact/signals";
import { render } from "preact";
import { MINUTE } from "./domain/time.js";
import { createService } from "./state/service.js";
import { createStore } from "./state/store.js";
import { createUi, emptyDraft, html, ToolsContext, VIEWS } from "./ui/kit.js";
import { HeaderTools, Shell } from "./ui/shell.js";

/** @import { Draft, View } from "./ui/kit.js" */

const DRAFT_KEY = "draft";
const DRAFT_LIFE = 24 * 60 * MINUTE;
const claude = /** @type {any} */ (window).claude;

/** A capability, or null where this view has none. @param {string} name */
async function capability(name) {
  try {
    return (await claude?.use?.(name)) ?? null;
  } catch {
    return null;
  }
}

/** @param {unknown} name @returns {View} */
const viewNamed = (name) => VIEWS.find((view) => view === name) ?? "today";

/** @param {any} value @returns {Draft | null} */
function readDraft(value) {
  if (typeof value !== "object" || value === null) return null;
  const clean = emptyDraft();
  const word = (/** @type {unknown} */ item) => (typeof item === "string" ? item : "");
  return {
    ...clean,
    videoKey: typeof value.videoKey === "string" ? value.videoKey : null,
    file: typeof value.file?.id === "string" ? { id: value.file.id, name: word(value.file.name), size: Number(value.file.size) || 0 } : null,
    channelId: word(value.channelId),
    title: word(value.title),
    text: word(value.text),
    at: typeof value.at === "number" && value.at > Date.now() ? value.at : null,
    notify: value.notify !== false,
    realAi: value.realAi === true,
    abroad: value.abroad !== false,
  };
}

function storedDraft() {
  try {
    const { at, draft } = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}");
    return Date.now() - at < DRAFT_LIFE ? readDraft(draft) : null;
  } catch {
    return null;
  }
}

/** @param {{ draft?: unknown }} [kept] What the page held before a new version of it was loaded. */
async function start(kept = {}) {
  const ui = createUi();
  const store = createStore();
  ui.draft.value = readDraft(kept.draft) ?? storedDraft() ?? emptyDraft();
  ui.view.value = viewNamed(location.hash.slice(1));
  addEventListener("hashchange", () => {
    ui.close();
    ui.view.value = viewNamed(location.hash.slice(1));
  });
  claude?.hot?.snapshot?.(() => ({ draft: ui.draft.value }));
  effect(() => {
    const draft = ui.draft.value;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), draft }));
    } catch {
      // Without storage a draft lives as long as the page.
    }
  });

  const waiting = setTimeout(() => {
    const note = document.getElementById("first-note");
    if (note) note.textContent = "연결을 기다리고 있습니다. 오래 걸리면 Claude 앱이나 claude.ai에서 이 페이지를 다시 열어 주세요.";
  }, 8000);
  const sampleReady = capability("sample");
  const [mcp, db] = await Promise.all([capability("mcp"), capability("db")]);
  clearTimeout(waiting);
  // Claude is only asked on a press, so its part may arrive later than the first view.
  const sample = {
    json: async (/** @type {unknown[]} */ ...args) => {
      const real = await sampleReady;
      if (!real) throw { code: "not_granted" };
      return real.json(...args);
    },
  };
  const service = createService(store, { mcp, db, sample });
  void sampleReady.then((real) => {
    if (!real && store.abilities.value) store.abilities.value = { ...store.abilities.value, sample: false };
  });

  const tick = (/** @type {boolean} */ back) => {
    if (document.hidden) return;
    store.clock.value = Date.now();
    service.look({ back });
  };
  setInterval(() => tick(false), MINUTE / 2);
  document.addEventListener("visibilitychange", () => tick(true));

  const tools = { store, service, ui };
  const place = (/** @type {string} */ id, /** @type {any} */ View) => {
    const root = document.getElementById(id);
    if (!root) return;
    root.textContent = "";
    render(html`<${ToolsContext.Provider} value=${tools}><${View} /><//>`, root);
  };
  place("header-tools", HeaderTools);
  place("app", Shell);
  await service.start();
}

if (claude?.hot?.ready) claude.hot.ready(start);
else void start(claude?.hot?.data ?? {});
