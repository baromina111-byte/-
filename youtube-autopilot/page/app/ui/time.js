/** Choosing when a video goes out: three good moments, or the person's own. */
import { useState } from "preact/hooks";
import { holdsPlace, nextSlots, ruleOf } from "../domain/planner.js";
import { withParticle } from "../domain/text.js";
import { clockOf, dayOf, instantAt, sayDays, sayMoment } from "../domain/time.js";
import { html, useTools } from "./kit.js";

/** @import { Channel } from "../domain/types.js" */

/**
 * The next good moments of a channel. A post that is being moved does not stand in its own way,
 * but the moment it already has is no suggestion.
 * @param {import("./kit.js").Tools["store"]} store @param {Channel} channel @param {string | null} [exceptId]
 */
export function slotsFor(store, channel, exceptId = null, count = 3) {
  const { value: posts } = store.posts;
  const [zone, now] = [store.zone.value, store.clock.value];
  const rule = ruleOf(channel, posts, zone, now);
  const taken = posts.filter((post) => post.channelId === channel.id && post.id !== exceptId && holdsPlace(post)).map((post) => post.at);
  const held = posts.find((post) => post.id === exceptId && holdsPlace(post))?.at;
  return { rule, slots: nextSlots({ rule, taken, zone, now, count: count + 1 }).filter((slot) => slot !== held).slice(0, count) };
}

/** Where the suggested moments come from. @param {Channel} channel @param {{ days: number[], time: string, sure: boolean }} rule */
function sayRule(channel, rule) {
  const when = `${sayDays(rule.days)} ${rule.time}`;
  if (channel.rule) return `${channel.name} 규칙은 ${when}입니다.`;
  return rule.sure ? `${withParticle(channel.name, "은는")} 지금까지 ${when}에 올렸습니다.` : `아직 올린 영상이 적어 비어 있는 날 ${rule.time}을 추천합니다.`;
}

/**
 * @param {{ channel: Channel, value: number | null, set: (at: number | null) => void, exceptId?: string | null }} props
 */
export function TimePicker({ channel, value, set, exceptId = null }) {
  const { store } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const { rule, slots } = slotsFor(store, channel, exceptId);
  const [own, setOwn] = useState(value !== null && !slots.includes(value));
  const day = value === null ? dayOf(slots[0] ?? now, zone) : dayOf(value, zone);
  const clock = value === null ? rule.time : clockOf(value, zone);
  /** @param {string} nextDay @param {string} nextClock */
  const choose = (nextDay, nextClock) => set(/^\d{4}-\d{2}-\d{2}$/.test(nextDay) && /^\d{2}:\d{2}/.test(nextClock) ? instantAt(nextDay, nextClock.slice(0, 5), zone) : null);
  return html`<fieldset class="choices">
    <legend>언제 올릴까요?</legend>
    <p class="hint">${sayRule(channel, rule)}</p>
    ${slots.map(
      (slot) => html`<label key=${slot} class="choice">
        <input type="radio" name="slot" checked=${!own && value === slot} onChange=${() => {
          setOwn(false);
          set(slot);
        }} />
        <span>${sayMoment(slot, zone, now)}</span>
      </label>`,
    )}
    <label class="choice">
      <input type="radio" name="slot" checked=${own} onChange=${() => {
        setOwn(true);
        choose(day, clock);
      }} />
      <span>직접 정하기</span>
    </label>
    ${own
      ? html`<div class="pair">
          <label>날짜<input id="own-day" type="date" value=${day} min=${dayOf(now, zone)} onInput=${(/** @type {any} */ event) => choose(event.currentTarget.value, clock)} /></label>
          <label>시각<input id="own-clock" type="time" value=${clock} onInput=${(/** @type {any} */ event) => choose(day, event.currentTarget.value)} /></label>
        </div>`
      : null}
  </fieldset>`;
}
