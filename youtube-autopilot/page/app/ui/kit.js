/** Small parts that every view uses: buttons that wait, dialogs, notes and messages. */
import { createContext, h } from "preact";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { signal } from "@preact/signals";
import htm from "htm";
import { explain } from "../connectors/call.js";
import { markOf } from "./words.js";

/** @import { Channel, Issue } from "../domain/types.js" */
/** @import { Service } from "../state/service.js" */
/** @import { Store } from "../state/store.js" */

export const html = /** @type {(strings: TemplateStringsArray, ...values: any[]) => any} */ (/** @type {unknown} */ (htm.bind(h)));

/**
 * @typedef {"today" | "calendar" | "results" | "auto" | "new"} View
 *
 * @typedef {{ kind: "post", id: string, part?: "time" | "words" }
 *   | { kind: "job", id: string }
 *   | { kind: "batch" }
 *   | { kind: "translate", id: string }} Sheet
 *
 * @typedef {object} Message
 * @property {number} id
 * @property {string} text
 * @property {boolean} bad
 * @property {{ label: string, run: () => Promise<unknown> | void } | null} action
 *
 * @typedef {object} Draft   What was typed into the form for a new video.
 * @property {string | null} videoKey
 * @property {{ id: string, name: string, size: number } | null} file
 * @property {string} channelId
 * @property {string} title
 * @property {string} text
 * @property {number | null} at
 * @property {boolean} notify
 * @property {boolean} realAi
 * @property {boolean} abroad   Title and description in other languages too, where that is possible.
 *
 * @typedef {ReturnType<typeof createUi>} Ui
 * @typedef {{ store: Store, service: Service, ui: Ui }} Tools
 */

/** Where the person connects Buffer and Google to Claude. */
export const CONNECTORS = "https://claude.ai/settings/connectors";

/** @type {View[]} */
export const VIEWS = ["today", "calendar", "results", "auto", "new"];

/** @returns {Draft} */
export const emptyDraft = () => ({ videoKey: null, file: null, channelId: "", title: "", text: "", at: null, notify: true, realAi: false, abroad: true });

/** What is open and what was said, apart from the data. */
export function createUi() {
  let count = 0;
  /** @type {import("@preact/signals").Signal<View>} */
  const view = signal("today");
  /** @type {import("@preact/signals").Signal<Sheet | null>} */
  const sheet = signal(null);
  /** @type {import("@preact/signals").Signal<Message[]>} */
  const messages = signal([]);
  const draft = signal(emptyDraft());

  /** @param {string} text @param {Message["action"]} action @param {boolean} bad */
  const say = (text, action, bad) => {
    const id = (count += 1);
    messages.value = [...messages.value.slice(-2), { id, text, action, bad }];
    if (!bad) setTimeout(() => dismiss(id), action ? 12_000 : 5000);
  };
  /** @param {number} id */
  const dismiss = (id) => {
    messages.value = messages.value.filter((message) => message.id !== id);
  };

  return {
    view,
    sheet,
    messages,
    draft,
    dismiss,
    /** @param {string} text @param {Message["action"]} [action] */
    tell: (text, action = null) => say(text, action, false),
    /** @param {unknown} error */
    fail: (error) => say(explain(error).text, null, true),
    /** @param {string} text */
    warn: (text) => say(text, null, true),
    /** @param {View} next */
    go(next) {
      if (typeof location !== "undefined" && location.hash !== `#${next}`) location.hash = next;
      view.value = next;
    },
    /** @param {Sheet} next */
    open(next) {
      sheet.value = next;
    },
    close() {
      sheet.value = null;
    },
  };
}

export const ToolsContext = createContext(/** @type {Tools} */ (/** @type {unknown} */ (null)));
export const useTools = () => useContext(ToolsContext);

const PATHS = {
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  again: "M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6",
  out: "M14 5h5v5M19 5l-9 9M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  copy: "M9 9h10v10H9zM5 15V5h10",
  today: "M4 7h16M4 12h10M4 17h13",
  calendar: "M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4",
  results: "M5 20V11M12 20V4M19 20v-6",
  auto: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
};

/** @param {{ name: keyof typeof PATHS }} props */
export function Icon({ name }) {
  return html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
}

/**
 * A button that shows that it is working and says what went wrong.
 * @param {{ run: () => Promise<unknown> | unknown, kind?: string, disabled?: boolean, label?: string, children?: any, busyText?: string }} props
 */
export function Action({ run, kind = "", disabled = false, label, children, busyText }) {
  const { ui } = useTools();
  const [busy, setBusy] = useState(false);
  const press = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await run();
    } catch (error) {
      ui.fail(error);
    } finally {
      setBusy(false);
    }
  };
  return html`<button type="button" class=${`button ${kind}`} disabled=${disabled} aria-busy=${busy ? "true" : "false"} aria-label=${label} onClick=${press}>
    ${busy ? html`<span class="turning" aria-hidden="true"></span>` : null}${busy && busyText ? busyText : children}
  </button>`;
}

/** @param {{ href: string, kind?: string, children?: any }} props */
export function Out({ href, kind = "", children }) {
  return html`<a class=${`button ${kind}`} href=${href} target="_blank" rel="noopener noreferrer">${children}<${Icon} name="out" /></a>`;
}

/** @param {{ text: string, children?: any, kind?: string }} props */
export function Copy({ text, children, kind = "" }) {
  const { ui } = useTools();
  const [done, setDone] = useState(false);
  const press = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch {
      ui.warn("복사가 막혀 있습니다. 글을 길게 눌러 직접 복사해 주세요.");
    }
  };
  return html`<button type="button" class=${`button ${kind}`} onClick=${press}><${Icon} name=${done ? "check" : "copy"} />${done ? "복사됨" : children}</button>`;
}

/** @param {{ channel: Channel | null | undefined }} props */
export function Mark({ channel }) {
  return html`<span class="mark" aria-hidden="true">${channel ? markOf(channel) : "?"}</span>`;
}

/**
 * @param {{ title: string, children?: any, actions?: any, onClose?: () => void }} props
 */
export function Dialog({ title, children, actions, onClose }) {
  const { ui } = useTools();
  const close = onClose ?? ui.close;
  const id = useId();
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Closing it by its own means gives the focus back to where it was.
    return () => dialog?.close();
  }, []);
  /** @param {Event} event */
  const cancel = (event) => {
    event.preventDefault();
    close();
  };
  /** @param {MouseEvent} event */
  const outside = (event) => {
    if (event.target === ref.current) close();
  };
  return html`<dialog ref=${ref} aria-labelledby=${id} onCancel=${cancel} onMouseDown=${outside}>
    <div class="sheet">
      <header><h2 id=${id}>${title}</h2><button type="button" class="round" aria-label="닫기" onClick=${close}><${Icon} name="close" /></button></header>
      <div class="sheet-body">${children}</div>
      ${actions ? html`<footer>${actions}</footer>` : null}
    </div>
  </dialog>`;
}

export function Messages() {
  const { ui } = useTools();
  return html`<div class="messages" role="status" aria-live="polite">
    ${ui.messages.value.map(
      (message) => html`<div key=${message.id} class=${message.bad ? "message bad" : "message"}>
        <p>${message.text}</p>
        ${message.action
          ? html`<${Action} kind="on-ink" run=${async () => {
              ui.dismiss(message.id);
              await message.action?.run();
            }}>${message.action.label}<//>`
          : null}
        <button type="button" class="round" aria-label="알림 닫기" onClick=${() => ui.dismiss(message.id)}><${Icon} name="close" /></button>
      </div>`,
    )}
  </div>`;
}

/** What the checks found, most serious first. @param {{ issues: Issue[], good?: string }} props */
export function Issues({ issues, good = "검사를 모두 통과했습니다." }) {
  if (!issues.length) return html`<p class="passed"><${Icon} name="check" />${good}</p>`;
  return html`<ul class="issues">
    ${issues.map((issue) => html`<li key=${issue.id} class=${issue.level}><b>${issue.level === "stop" ? "고쳐야 함" : issue.level === "warn" ? "살펴보기" : "참고"}</b>${issue.message}</li>`)}
  </ul>`;
}

/** A switch with its own words. @param {{ on: boolean, set: (on: boolean) => unknown, children?: any, hint?: string, disabled?: boolean }} props */
export function Switch({ on, set, children, hint, disabled = false }) {
  const id = useId();
  return html`<div class="switch-row">
    <button type="button" role="switch" class="switch" aria-checked=${on ? "true" : "false"} aria-labelledby=${id} disabled=${disabled} onClick=${() => set(!on)}><i></i></button>
    <span id=${id}>${children}${hint ? html`<small>${hint}</small>` : null}</span>
  </div>`;
}

/** True once `ready` has stayed false for that long. @param {boolean} ready @param {number} ms */
export function useSlow(ready, ms) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (ready) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [ready, ms]);
  return slow;
}
