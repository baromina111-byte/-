/** The tasks that run without this page, each channel's rule, and what this page has done. */
import { useState } from "preact/hooks";
import { freeSeats, ruleOf } from "../domain/planner.js";
import { sayCount } from "../domain/text.js";
import { clockOf, dayOf, sayDay, sayDays, sayMoment, weekdayName } from "../domain/time.js";
import { Action, html, Mark, Switch, useTools } from "./kit.js";
import { sayPace, tasksHeadline } from "./words.js";

/** @import { Channel } from "../domain/types.js" */
/** @import { Task } from "../connectors/tasks.js" */

const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function AutoBand() {
  const { store, service } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const source = store.sources.tasks.value;
  const tasks = store.shownTasks.value;
  if (!tasks.length && source.phase !== "ok") {
    return html`<div class="band-text"><h1 tabindex="-1">${source.phase === "error" ? "자동 작업을 읽지 못했습니다" : "자동 작업을 읽고 있습니다"}</h1><p>${source.error?.text}</p>
      ${source.ask ? html`<div class="buttons"><${Action} kind="primary" run=${source.ask}>다시 읽기<//></div>` : null}</div>`;
  }
  const { title, text } = tasksHeadline(tasks, zone, now);
  return html`<div class="band-text"><h1 tabindex="-1">${title}</h1><p>${text}</p></div>
    ${tasks.length
      ? html`<div class="departures"><h2>저절로 도는 작업</h2><ul class="tasks">${tasks.map((task) => html`<${TaskRow} key=${task.id} task=${task} turn=${service.automation.turn} />`)}</ul></div>`
      : null}
    <${Limits} />`;
}

/** What Buffer's plan leaves: places in each channel's queue, and requests, which the scheduled tasks share. */
function Limits() {
  const { store } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const [limit, requests, pace] = [store.limit.value, store.requests.value, store.pace.value];
  if (store.aheadAnswer.value === null) return null;
  const seats = limit === null ? [] : store.boardChannels.value.map((channel) => ({ channel, used: limit - freeSeats(store.posts.value, channel.id, limit) }));
  if (!seats.length && !requests) return null;
  return html`<div class="normals"><h2>Buffer에 남은 여유</h2><ul class="figures">
    ${seats.map(({ channel, used }) => html`<li key=${channel.id}><b>${used}/${limit}</b><span>${channel.name} 예약</span></li>`)}
    ${requests ? html`<li key="requests"><b>${sayCount(requests.left)}번</b><span>${sayDay(dayOf(requests.until, zone), dayOf(now, zone))}까지 남은 요청</span></li>` : null}
  </ul><p class="note">${seats.length ? "한 편이 올라가면 한 자리가 다시 납니다. " : ""}${requests ? `요청은 Claude의 자동 작업도 함께 씁니다. 그 몫이 모자라지 않게 이 앱은 ${pace === null ? "지금 스스로 새로 읽지 않습니다" : `${sayPace(pace)} 스스로 새로 읽습니다`}.` : ""}</p></div>`;
}

/** @param {{ task: Task & { channelId: string }, turn: (id: string, on: boolean) => Promise<void> }} props */
function TaskRow({ task, turn }) {
  const { store, service, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const [busy, setBusy] = useState(false);
  const flip = async (/** @type {boolean} */ on) => {
    setBusy(true);
    try {
      await turn(task.id, on);
      ui.tell(on ? "켰습니다." : "껐습니다. 다시 켤 때까지 돌지 않습니다.", { label: "되돌리기", run: () => turn(task.id, !on) });
    } catch (error) {
      ui.fail(error);
    } finally {
      setBusy(false);
    }
  };
  const last = task.last === null ? "아직 돈 적 없음" : `지난번 ${sayDay(dayOf(task.last, zone), dayOf(now, zone))} ${clockOf(task.last, zone)}${task.result === "failed" ? ", 실패" : ""}`;
  return html`<li class=${task.on && task.result === "failed" ? "failed" : ""}>
    <${Switch} on=${task.on} set=${flip} disabled=${busy} hint=${`${task.schedule || "정해진 시각"} · ${last}`}>${task.name}<//>
    <${Action} run=${async () => {
      await service.automation.runNow(task.id);
      ui.tell("시작했습니다. 결과는 Claude 앱의 예약된 작업에서 볼 수 있습니다.");
    }}>지금 실행<//>
  </li>`;
}

/** @param {{ channel: Channel }} props */
function RuleCard({ channel }) {
  const { store, service, ui } = useTools();
  const found = ruleOf(channel, store.posts.value, store.zone.value, store.clock.value);
  const current = found.sure ? found : { ...found, days: [] };
  const [edited, setEdited] = useState(/** @type {{ days: number[], time: string } | null} */ (null));
  const shown = edited ?? current;
  const save = async (/** @type {import("../domain/types.js").Rule | null} */ rule) => {
    await service.automation.setRule(channel.id, rule);
    setEdited(null);
    ui.tell(rule ? `${channel.name} 규칙을 저장했습니다.` : "지금까지 올린 습관을 따릅니다.");
  };
  return html`<li>
    <h3><${Mark} channel=${channel} />${channel.name}</h3>
    <p class="hint">${channel.rule ? `정한 규칙: ${sayDays(current.days)} ${current.time}` : found.sure ? `지금까지의 습관: ${sayDays(current.days)} ${current.time}` : "아직 올린 영상이 적습니다. 요일을 정하면 빈 날을 알려 드립니다."}</p>
    <fieldset class="days"><legend class="unseen">${channel.name} 올리는 요일</legend>
      ${WEEK.map((day) => html`<label key=${day}><input type="checkbox" checked=${shown.days.includes(day)} onChange=${() => setEdited({ time: shown.time, days: shown.days.includes(day) ? shown.days.filter((item) => item !== day) : [...shown.days, day] })} /><span>${weekdayName(day)}</span></label>`)}
    </fieldset>
    <label class="time-of-day">올리는 시각<input type="time" value=${shown.time} onInput=${(/** @type {any} */ event) => /^\d{2}:\d{2}/.test(event.currentTarget.value) && setEdited({ days: shown.days, time: event.currentTarget.value.slice(0, 5) })} /></label>
    <div class="buttons">
      <${Action} kind=${edited ? "primary" : ""} disabled=${!edited || !edited.days.length} run=${() => save({ ...shown, days: [...shown.days].sort(), minGapHours: current.minGapHours })}>규칙 저장<//>
      ${channel.rule ? html`<${Action} kind="quiet" run=${() => save(null)}>습관 따르기<//>` : null}
    </div>
  </li>`;
}

export function Auto() {
  const { store } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const [all, setAll] = useState(false);
  const log = store.log.value;
  return html`<section><h2>채널마다 올리는 요일과 시각</h2>
      <p>앱이 새 영상의 시각을 추천하고 빈 날을 찾을 때 씁니다. 이미 예약한 영상은 바뀌지 않습니다.</p>
      <ul class="rules">${store.channels.value.map((channel) => html`<${RuleCard} key=${channel.id} channel=${channel} />`)}</ul>
    </section>
    <section><h2>이 앱이 한 일</h2>
      ${log.length ? html`<ol class="log">${log.slice(0, all ? log.length : 8).map((line) => html`<li key=${`${line.at}${line.text}`}><time>${sayMoment(line.at, zone, now)}</time><span>${line.text}</span></li>`)}</ol>` : html`<p class="hint">아직 한 일이 없습니다. 예약하거나 고치면 여기에 남습니다.</p>`}
      ${log.length > 8 && !all ? html`<button type="button" class="text-button" onClick=${() => setAll(true)}>${log.length - 8}개 더 보기</button>` : null}
    </section>`;
}
