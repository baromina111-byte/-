/** Days down, channels across. Past days carry views, future days carry what is planned. */
import { useState } from "preact/hooks";
import { ruleOf } from "../domain/planner.js";
import { heatPaint, timesNormal, warmth } from "../domain/stats.js";
import { sayAgainstNormal, sayCountShort, withParticle } from "../domain/text.js";
import { addDays, clockOf, dayOf, instantAt, sayMoment, weekdayName, weekdayOf } from "../domain/time.js";
import { startDraft } from "./actions.js";
import { html, Icon, Mark, useTools } from "./kit.js";
import { titleOf } from "./words.js";

/** @import { Channel, Post } from "../domain/types.js" */

const BACK = 4;
const AHEAD = 14;

/** @param {{ post: Post }} props */
function Cell({ post }) {
  const { store, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const open = () => ui.open({ kind: "post", id: post.id });
  const title = titleOf(post);
  if (post.status === "sent") {
    const times = timesNormal(post, store.normals.value);
    const paint = times === null ? null : heatPaint(warmth(times));
    const said = post.views === null ? "아직 집계 전" : `조회 ${sayCountShort(post.views)}${times === null ? "" : `, ${sayAgainstNormal(times)}`}`;
    return html`<button type="button" class="slot sent" style=${paint ? `--fill:${paint.fill};--on-fill:${paint.ink}` : ""} aria-label=${`${title}, ${said}`} onClick=${open}>
      <b>${post.views === null ? "집계 전" : sayCountShort(post.views)}</b><span>${title}</span>
    </button>`;
  }
  const words = post.status === "error" ? "실패" : post.status === "draft" || post.status === "approval" ? "초안" : post.status === "sending" ? "올리는 중" : clockOf(post.at, zone);
  return html`<button type="button" class=${`slot ${post.status === "error" ? "failed" : post.status === "scheduled" || post.status === "sending" ? "planned" : "draft"}`} aria-label=${`${title}, ${words}, ${sayMoment(post.at, zone, now)}`} onClick=${open}>
    <b>${words}</b><span>${title}</span>
  </button>`;
}

export function CalendarBand() {
  const { store } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const list = store.upcoming.value;
  const last = list.at(-1);
  return html`<div class="band-text">
    <h1 tabindex="-1">${last ? `${sayMoment(last.at, zone, now).replace(/ (오전|오후).*/, "")}까지 ${list.length}편이 예약돼 있습니다` : store.aheadAnswer.value === null ? "달력을 읽고 있습니다" : "예약된 영상이 없습니다"}</h1>
    <p>칸을 누르면 시각과 제목을 고칠 수 있습니다. 빈칸의 +를 누르면 그날에 새 영상을 예약합니다.</p>
  </div>`;
}

export function Calendar() {
  const tools = useTools();
  const { store } = tools;
  const [back, setBack] = useState(BACK);
  const [zone, now] = [store.zone.value, store.clock.value];
  const channels = store.boardChannels.value;
  const today = dayOf(now, zone);
  const byDay = new Map();
  for (const post of store.posts.value) {
    const key = `${post.channelId} ${dayOf(post.at, zone)}`;
    byDay.set(key, [...(byDay.get(key) ?? []), post]);
  }
  const last = store.upcoming.value.at(-1);
  const length = Math.max(AHEAD, last ? Math.round((instantAt(dayOf(last.at, zone), "00:00", zone) - instantAt(today, "00:00", zone)) / 86_400_000) + 1 : 0);
  const days = Array.from({ length: back + length + 1 }, (_, i) => addDays(today, i - back));
  const oldest = store.posts.value[0];
  const byHand = store.channels.value.filter((channel) => channel.route === "studio");
  if (!channels.length) return html`<p class="empty">${store.sources.buffer.value.phase === "error" ? store.sources.buffer.value.error?.text : "Buffer에 연결된 유튜브 채널을 찾고 있습니다."}</p>`;

  /** @param {Channel} channel @param {string} day */
  const cell = (channel, day) => {
    /** @type {Post[]} */
    const posts = byDay.get(`${channel.id} ${day}`) ?? [];
    if (posts.length) return posts.map((post) => html`<${Cell} key=${post.id} post=${post} />`);
    const rule = ruleOf(channel, store.posts.value, zone, now);
    const at = instantAt(day, rule.time, zone);
    if (at < now + 20 * 60_000) return null;
    const wanted = rule.sure && rule.days.includes(weekdayOf(day));
    return html`<button type="button" class=${wanted ? "slot free" : "slot free off"} aria-label=${`${channel.name} ${sayMoment(at, zone, now)}에 새 영상 예약`} onClick=${() => startDraft(tools, { channelId: channel.id, at })}><${Icon} name="plus" /></button>`;
  };

  return html`<section class="calendar">
    <div class="calendar-top">
      <button type="button" class="button" disabled=${!oldest || oldest.at > instantAt(days[0] ?? today, "00:00", zone)} onClick=${() => setBack(back + 7)}>지난 7일 더 보기</button>
      <p class="legend" aria-hidden="true"><span>평소보다 적음</span><span class="steps-of-heat">${[0, 1, 2, 3, 4, 5, 6].map((step) => html`<i key=${step} style=${`--fill:${heatPaint(step / 6).fill}`}></i>`)}</span><span>많음</span></p>
    </div>
    <div class="scroll"><table style=${`--channels:${channels.length}`}>
      <thead><tr><th scope="col"><span class="unseen">날짜</span></th>${channels.map((channel) => html`<th scope="col" key=${channel.id}><${Mark} channel=${channel} /><span>${channel.name}</span></th>`)}</tr></thead>
      <tbody>${days.map((day) => {
        const weekday = weekdayOf(day);
        const [, month = "", date = ""] = day.split("-").map((part) => String(Number(part)));
        return html`<tr key=${day} class=${day === today ? "today" : day < today ? "past" : ""}>
          <th scope="row">${date === "1" || day === days[0] ? html`<span class="month">${month}월</span>` : null}<b>${date}</b><span class=${weekday === 0 ? "sunday" : ""}>${day === today ? "오늘" : weekdayName(weekday)}</span></th>
          ${channels.map((channel) => html`<td key=${channel.id}>${cell(channel, day)}</td>`)}
        </tr>`;
      })}</tbody>
    </table></div>
    ${byHand.length ? html`<p class="hint">${withParticle(byHand.map((channel) => channel.name).join(", "), "은는")} 유튜브 스튜디오에서 직접 올리는 채널이라 이 달력에 나오지 않습니다.</p>` : null}
  </section>`;
}
