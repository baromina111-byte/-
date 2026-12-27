/** The frame: band, view, tabs, the open window and messages. */
import { useEffect, useRef } from "preact/hooks";
import { Auto, AutoBand } from "./auto.js";
import { Calendar, CalendarBand } from "./calendar.js";
import { Composer, ComposerBand } from "./composer.js";
import { BatchSheet, JobSheet } from "./jobs.js";
import { Action, CONNECTORS, html, Icon, Messages, Out, useTools } from "./kit.js";
import { PostSheet, TranslateSheet } from "./post.js";
import { Results, ResultsBand } from "./results.js";
import { Today, TodayBand } from "./today.js";
import { sayAge } from "./words.js";

/** @import { View } from "./kit.js" */

/** @type {Record<View, { name: string, icon: any, band: any, body: any }>} */
const PAGES = {
  today: { name: "오늘", icon: "today", band: TodayBand, body: Today },
  calendar: { name: "달력", icon: "calendar", band: CalendarBand, body: Calendar },
  new: { name: "예약", icon: "plus", band: ComposerBand, body: Composer },
  results: { name: "성과", icon: "results", band: ResultsBand, body: Results },
  auto: { name: "자동", icon: "auto", band: AutoBand, body: Auto },
};
const TABS = /** @type {View[]} */ (["today", "calendar", "new", "results", "auto"]);

/** @param {{ place: "top" | "bottom" }} props */
function Tabs({ place }) {
  const { store, ui } = useTools();
  const pressing = store.todos.value.filter((todo) => todo.tone !== "tip").length;
  return html`<nav class=${`tabs ${place}`} aria-label=${place === "top" ? "화면" : "화면 고르기"}>
    ${TABS.map((view) => html`<a key=${view} href=${`#${view}`} class=${view === "new" ? "make" : ""} aria-current=${ui.view.value === view ? "page" : undefined}>
      <span class="tab-icon"><${Icon} name=${PAGES[view].icon} />${view === "today" && pressing ? html`<i class="badge">${pressing}</i>` : null}</span><span>${PAGES[view].name}</span>
    </a>`)}
  </nav>`;
}

/** Beside the page's name, in the row that Claude shares with the page. */
export function HeaderTools() {
  const { store, service } = useTools();
  const { at, phase } = store.calendarSource.value;
  return html`<${Tabs} place="top" />
    <span class="age">${phase === "loading" ? "읽는 중" : at === null ? "" : sayAge(at, store.zone.value, store.clock.value)}</span>
    <${Action} kind="round" label="새로 읽기" run=${service.refresh}><${Icon} name="again" /><//>`;
}

/** Connectors in trouble, each with the one thing that helps. */
function Troubles() {
  const { store, ui } = useTools();
  const { buffer, youtube, sheets, tasks, store: memory } = store.sources;
  // The first view says it itself when there is no calendar at all.
  const calendars = store.hasCalendar.value ? [buffer.value, ...(store.directChannels.value.length ? [youtube.value] : [])] : [];
  const shown = [
    ...calendars,
    ...(ui.view.value === "auto" && !store.shownTasks.value.length ? [] : [tasks.value]),
    sheets.value,
    memory.value,
  ].filter((source) => source.phase === "error" && source.error);
  const texts = new Set();
  const list = shown.filter((source) => !texts.has(source.error?.text) && texts.add(source.error?.text));
  if (!list.length || (buffer.value.error?.code === "none" && list.length)) return null;
  return html`<div class="troubles" role="status">${list.map((source) => html`<div key=${source.error?.text}><p>${source.error?.text}</p>
    ${source.error?.fix === "connect" ? html`<${Out} href=${CONNECTORS}>커넥터 설정 열기<//>` : null}
    ${source.ask ? html`<${Action} run=${source.ask}>${source.error?.fix === "allow" ? "허용하기" : "다시 읽기"}<//>` : null}
  </div>`)}</div>`;
}

function OpenSheet() {
  const { ui } = useTools();
  const sheet = ui.sheet.value;
  if (!sheet) return null;
  if (sheet.kind === "post") return html`<${PostSheet} key=${`${sheet.id}${sheet.part}`} id=${sheet.id} part=${sheet.part} />`;
  if (sheet.kind === "job") return html`<${JobSheet} key=${sheet.id} id=${sheet.id} />`;
  if (sheet.kind === "translate") return html`<${TranslateSheet} key=${sheet.id} id=${sheet.id} />`;
  return html`<${BatchSheet} />`;
}

export function Shell() {
  const { store, ui } = useTools();
  const view = ui.view.value;
  const { band: Band, body: Body } = PAGES[view];
  const mood = view === "today" ? store.mood.value : "calm";
  useEffect(() => {
    document.documentElement.dataset.mood = mood;
  }, [mood]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    /** @type {HTMLElement | null} */ (document.querySelector("h1"))?.focus({ preventScroll: true });
  }, [view]);
  return html`<main data-view=${view}>
      <div class="band"><div class="wide"><${Band} key=${view} /></div></div>
      <${Troubles} />
      <div class="wide body"><${Body} key=${view} /></div>
    </main>
    <${Tabs} place="bottom" />
    <${OpenSheet} />
    <${Messages} />`;
}
