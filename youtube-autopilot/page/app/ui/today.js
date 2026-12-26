/** The first view: what needs the person, and the next departures. */
import { coverage, placeAll } from "../domain/planner.js";
import { sayCount } from "../domain/text.js";
import { addDays, clockOf, dayOf, sayDay, sayMoment, weekdayName, weekdayOf } from "../domain/time.js";
import { helpFor, startDraft } from "./actions.js";
import { Action, CONNECTORS, html, Mark, Out, useSlow, useTools } from "./kit.js";
import { sayAge, sayAhead, sayNearDay, sayPace, titleOf, todayHeadline } from "./words.js";

/** @import { Todo } from "../domain/todo.js" */

const BOARD_LENGTH = 5;

/** @param {{ todo: Todo, kind?: string }} props */
function Help({ todo, kind = "" }) {
  const help = helpFor(todo, useTools());
  return help.href ? html`<${Out} href=${help.href} kind=${kind}>${help.label}<//>` : html`<${Action} kind=${kind} run=${help.run}>${help.label}<//>`;
}

function Board() {
  const { store, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const list = store.upcoming.value.slice(0, BOARD_LENGTH);
  const more = store.upcoming.value.length - list.length;
  const loading = store.calendarSource.value.phase !== "error" && !store.hasCalendar.value;
  if (loading) {
    return html`<ol class="board waiting" aria-label="예약표를 읽는 중">
      ${[1, 2, 3, 4].map((row) => html`<li key=${row}><span></span></li>`)}
    </ol>`;
  }
  if (!list.length) return null;
  return html`<div class="departures">
    <h2>다음에 올라갈 영상</h2>
    <ol class="board">
      ${list.map((post) => {
        const channel = store.channelById.value.get(post.channelId);
        return html`<li key=${post.id}>
          <button type="button" onClick=${() => ui.open({ kind: "post", id: post.id })}>
            <time>${clockOf(post.at, zone)}</time>
            <span class="what"><b>${titleOf(post)}</b><small><${Mark} channel=${channel} />${channel?.name}</small></span>
            <span class="left"><b>${sayNearDay(post.at, zone, now)}</b><small>${sayAhead(post.at, now)}</small></span>
          </button>
        </li>`;
      })}
    </ol>
    ${more > 0 ? html`<button type="button" class="text-button" onClick=${() => ui.go("calendar")}>달력에서 ${more}편 더 보기</button>` : null}
  </div>`;
}

/** Three numbers under the finding. Each opens the view that explains it. */
function Figures() {
  const { store, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const week = store.week.value;
  const empty = store.boardChannels.value.flatMap((channel) => coverage(channel, store.posts.value, zone, now, 7).empty);
  if (!store.boardChannels.value.length) return null;
  return html`<ul class="figures">
    <li><button type="button" onClick=${() => ui.go("calendar")}><b>${store.upcoming.value.length}편</b><span>예약된 영상</span></button></li>
    <li><button type="button" onClick=${() => ui.go("calendar")}><b>${empty.length}칸</b><span>7일 안의 빈자리</span></button></li>
    ${!store.hasNumbers.value ? null : html`<li><button type="button" onClick=${() => ui.go("results")}><b>${sayCount(week.views)}</b><span>최근 7일 조회수</span></button></li>`}
  </ul>`;
}

export function TodayBand() {
  const tools = useTools();
  const { store, ui } = tools;
  const source = store.calendarSource.value;
  const waiting = source.phase === "loading" || source.phase === "waiting";
  const loading = waiting && !store.hasCalendar.value;
  const slow = useSlow(!loading, 7000);
  const todos = store.todos.value;
  if (loading) {
    return html`<div class="band-text"><h1 tabindex="-1">예약표를 읽고 있습니다</h1><p>${slow ? "허용할지 묻는 창이 떠 있으면 허용을 눌러 주세요. 처음 한 번만 묻습니다." : "Buffer와 구글 시트에서 가져오는 중입니다."}</p></div>
      <${Board} />`;
  }
  if (source.phase === "error" && !store.hasCalendar.value) {
    return html`<div class="band-text"><h1 tabindex="-1">예약표를 읽지 못했습니다</h1><p>${source.error?.text}</p>
      <div class="buttons">${source.ask ? html`<${Action} kind="primary" run=${source.ask}>${source.error?.fix === "allow" ? "허용하고 다시 읽기" : "다시 읽기"}<//>` : null}
        ${source.error?.fix === "connect" && source.ask ? html`<${Out} href=${CONNECTORS}>커넥터 설정 열기<//>` : null}</div></div>`;
  }
  const { title, text } = todayHeadline({ todos, upcoming: store.upcoming.value, now: store.clock.value });
  const [first] = todos;
  const [working] = store.atWork.value;
  const batch = store.waitingVideos.value.filter((video) => (store.channelById.value.get(video.channelId)?.route ?? "studio") !== "studio");
  return html`<div class="band-text">
      <h1 tabindex="-1">${title}</h1>
      <p>${text}</p>
      ${working ? html`<p class="working" role="status"><span class="turning" aria-hidden="true"></span>"${titleOf({ .../** @type {any} */ (working) })}" 예약하는 중 <button type="button" class="text-button" onClick=${() => ui.open({ kind: "job", id: working.id })}>진행 보기</button></p>` : null}
      <div class="buttons">
        ${first?.tone === "alarm"
          ? html`<${Help} todo=${first} kind="primary" />`
          : batch.length > 1
            ? html`<${Action} kind="primary" run=${() => ui.open({ kind: "batch" })}>한 번에 예약하기<//>`
            : first?.kind === "approve"
              ? html`<${Help} todo=${first} kind="primary" />`
              : html`<${Action} kind="primary" run=${() => startDraft(tools)}>새 영상 예약하기<//>`}
      </div>
    </div>
    <${Board} />
    <${Figures} />`;
}

function Todos() {
  const { store } = useTools();
  const todos = store.todos.value;
  if (!todos.length) return null;
  const [zone, now] = [store.zone.value, store.clock.value];
  const plan = placeAll({ videos: store.waitingVideos.value, channels: store.channels.value, posts: store.posts.value, limit: store.limit.value, zone, now });
  /** @param {Todo} todo */
  const detail = (todo) => {
    const at = todo.kind === "approve" && store.calendars.value.has(todo.channelId) ? plan.find(({ video }) => video.key === todo.videoKey)?.at : null;
    return at ? `${todo.detail} · 추천 ${sayMoment(at, zone, now)}` : todo.detail;
  };
  return html`<section class="todos">
    <h2>확인할 일 ${todos.length}가지</h2>
    <ul>
      ${todos.map((todo) => html`<li key=${todo.id} class=${todo.tone}>
        <${Mark} channel=${store.channelById.value.get(todo.channelId)} />
        <div><b>${todo.title}</b><small>${detail(todo)}</small></div>
        <${Help} todo=${todo} />
      </li>`)}
    </ul>
  </section>`;
}

/** Two weeks of each channel, one square a day. */
function Coverage() {
  const { store, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const today = dayOf(now, zone);
  const channels = store.boardChannels.value.filter((channel) => store.calendars.value.has(channel.id));
  if (!channels.length) return null;
  return html`<section class="coverage">
    <h2>앞으로 2주</h2>
    <div class="strips">
      ${channels.map((channel) => {
        const { rule, lastDay, empty, ahead } = coverage(channel, store.posts.value, zone, now);
        const note = !rule.sure ? "자동 화면에서 요일을 정하면 빈 날을 알려 드립니다." : empty[0] ? `비어 있는 날 ${empty.length}일, 가장 빠른 날은 ${sayDay(empty[0], today)}` : "빈 날이 없습니다.";
        const taken = new Set(ahead.map((post) => dayOf(post.at, zone)));
        const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
        const text = lastDay ? `${sayDay(lastDay, today)}까지 ${ahead.length}편 예약` : "예약 없음";
        return html`<div key=${channel.id} class="strip">
          <p><b>${channel.name}</b><span>${text}</span></p>
          <button type="button" onClick=${() => ui.go("calendar")} aria-label=${`${channel.name} ${text}, 비어 있는 날 ${empty.length}일. 달력 보기`}>
            ${days.map((day) => html`<i key=${day} class=${taken.has(day) ? "full" : day === empty[0] ? "empty first" : empty.includes(day) ? "empty" : "off"}><span>${weekdayName(weekdayOf(day))}</span></i>`)}
          </button>
          <small>${note}</small>
        </div>`;
      })}
    </div>
  </section>`;
}

export function Today() {
  const { store } = useTools();
  const { at } = store.calendarSource.value;
  const pace = store.pace.value;
  return html`<${Todos} /><${Coverage} />
    ${at === null ? null : html`<p class="hint">예약표는 ${sayAge(at, store.zone.value, store.clock.value)}했습니다. ${pace === null ? "Buffer 요청이 얼마 남지 않아 스스로 새로 읽지 않습니다." : `열어 두면 ${sayPace(pace)} 새로 읽습니다.`}</p>`}`;
}
