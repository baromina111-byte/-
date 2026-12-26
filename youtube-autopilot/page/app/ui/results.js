/** How the videos did, against each channel's own normal, and what to make next. */
import { useEffect, useRef } from "preact/hooks";
import { explainAsk } from "../connectors/ask.js";
import { isCounted, timesNormal } from "../domain/stats.js";
import { sayAgainstNormal, sayCount } from "../domain/text.js";
import { DAY, dayOf, sayDay } from "../domain/time.js";
import { Action, html, Mark, useTools } from "./kit.js";
import { titleOf, weekHeadline } from "./words.js";

/** @import { Post } from "../domain/types.js" */

const SPAN = 30 * DAY;
const BARS = 6;

/** @param {import("./kit.js").Tools["store"]} store @returns {Post[]} */
function best(store) {
  const now = store.clock.value;
  return store.posts.value.filter((post) => isCounted(post) && now - post.at < SPAN).sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
}

export function ResultsBand() {
  const { store, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  if (!store.hasNumbers.value) {
    const source = store.calendarSource.value;
    return html`<div class="band-text"><h1 tabindex="-1">${source.phase === "error" ? "성과를 읽지 못했습니다" : "성과를 읽고 있습니다"}</h1><p>${source.error?.text}</p></div>`;
  }
  const { title, text } = weekHeadline(store.week.value);
  const list = best(store).slice(0, BARS);
  const most = list[0]?.views ?? 1;
  return html`<div class="band-text"><h1 tabindex="-1">${title}</h1><p>${text}</p></div>
    ${list.length
      ? html`<div class="departures"><h2>최근 30일에 많이 본 영상</h2><ol class="bars">
          ${list.map((post, index) => {
            const channel = store.channelById.value.get(post.channelId);
            const times = timesNormal(post, store.normals.value);
            return html`<li key=${post.id} class=${index === 0 ? "first" : ""}>
              <button type="button" onClick=${() => ui.open({ kind: "post", id: post.id })}>
                <span class="what"><b>${titleOf(post)}</b><small><${Mark} channel=${channel} />${channel?.name} · ${sayDay(dayOf(post.at, zone), dayOf(now, zone))}${times === null ? "" : ` · ${sayAgainstNormal(times)}`}</small></span>
                <span class="bar" aria-hidden="true"><i style=${`--share:${((post.views ?? 0) / most) * 100}%`}></i></span>
                <span class="value">${sayCount(post.views ?? 0)}</span>
              </button>
            </li>`;
          })}
        </ol></div>`
      : null}
    <${Normals} />`;
}

/** What each channel usually gets, the measure for everything else on this view. */
function Normals() {
  const { store } = useTools();
  const rows = store.table.value.filter((row) => row.normal !== null);
  if (!rows.length) return null;
  return html`<div class="normals"><h2>채널마다 평소 조회수</h2><ul class="figures">
    ${rows.map((row) => html`<li key=${row.channelId}><b>${sayCount(row.normal ?? 0)}</b><span>${store.channelById.value.get(row.channelId)?.name}</span></li>`)}
  </ul><p class="note">올린 지 하루가 넘은 영상들의 가운데 값입니다.</p></div>`;
}

function Channels() {
  const { store, ui } = useTools();
  const table = store.table.value.filter((row) => row.videos);
  if (!table.length) return null;
  return html`<section><h2>채널별 성과</h2>
    <table class="plain stack">
      <thead><tr><th scope="col">채널</th><th scope="col">영상</th><th scope="col">조회수 합</th><th scope="col">가장 많이 본 영상</th></tr></thead>
      <tbody>${table.map((row) => {
        const channel = store.channelById.value.get(row.channelId);
        const top = row.best;
        return html`<tr key=${row.channelId}>
          <th scope="row"><${Mark} channel=${channel} />${channel?.name}</th>
          <td data-l="영상">${row.videos}편</td>
          <td data-l="조회수 합">${sayCount(row.views)}</td>
          <td data-l="가장 많이 본 영상">${top ? html`<button type="button" class="text-button" onClick=${() => ui.open({ kind: "post", id: top.id })}>${titleOf(top)}</button>` : "없음"}</td>
        </tr>`;
      })}</tbody>
    </table>
    <p class="hint">조회수는 Buffer가 하루에 한 번 새로 가져옵니다.${store.directChannels.value.length ? " 유튜브에 직접 연결한 채널은 지금 숫자입니다." : ""}</p>
  </section>`;
}

const PLACES = 8;
/** What YouTube calls viewers whose country it does not know. */
const NOWHERE = "ZZ";
const placeNames = new Intl.DisplayNames("ko", { type: "region" });
/** @param {string} code */
function placeName(code) {
  try {
    return code === NOWHERE ? "알 수 없는 곳" : (placeNames.of(code) ?? code);
  } catch {
    return code;
  }
}

/** Where the directly connected channels are seen. */
function Countries() {
  const { store, service } = useTools();
  const channels = store.directChannels.value.filter((channel) => !channel.problem);
  const names = channels.map(({ id }) => id).join(" ");
  useEffect(() => {
    if (names) void service.audiences();
  }, [service, names]);
  if (!channels.length) return null;
  return html`<section><h2>어느 나라에서 보고 있을까요?</h2>
    <div class="abroad">${channels.map((channel) => {
      const audience = store.audiences.value.get(channel.id);
      const all = typeof audience === "object" ? audience.countries : [];
      const list = all.slice(0, PLACES);
      const most = list[0]?.views || 1;
      return html`<div key=${channel.id}>
        <h3><${Mark} channel=${channel} />${channel.name}</h3>
        ${audience === undefined
          ? html`<p role="status">읽는 중입니다.</p>`
          : typeof audience === "string"
            ? html`<p class="wrong">${audience}</p>`
            : !list.length
              ? html`<p>아직 나라별 숫자가 없습니다. 유튜브는 이틀이나 사흘 뒤에 숫자를 줍니다.</p>`
              : html`<p>최근 28일 동안 ${all.length === 50 ? "50개가 넘는" : `${all.filter(({ code }) => code !== NOWHERE).length}개`} 나라에서 ${sayCount(audience.views)}번 봤습니다.</p>
                <ol class="countries">${list.map((item) => html`<li key=${item.code}>
                  <span>${placeName(item.code)}</span>
                  <span class="bar" aria-hidden="true"><i style=${`--share:${(item.views / most) * 100}%`}></i></span>
                  <span class="value">${sayCount(item.views)}<small>${item.share < 1 ? "1% 미만" : `${Math.round(item.share)}%`}</small></span>
                </li>`)}</ol>`}
      </div>`;
    })}</div>
  </section>`;
}

function Advice() {
  const { store, service, ui } = useTools();
  const controller = useRef(new AbortController());
  useEffect(() => () => controller.current.abort(), []);
  const rows = best(store).slice(0, 30);
  if (!store.abilities.value?.sample || !rows.length) return null;
  const insight = store.insight.value;
  const make = async () => {
    controller.current = new AbortController();
    try {
      const answer = await service.advice.insight(
        { rows: rows.map((post) => ({ channel: store.channelById.value.get(post.channelId)?.name ?? "", post, times: timesNormal(post, store.normals.value) })), channels: store.channels.value },
        controller.current.signal,
      );
      await service.advice.keepInsight({ at: store.clock.value, ...answer });
    } catch (error) {
      if (!controller.current.signal.aborted) ui.warn(explainAsk(error));
    }
  };
  return html`<section class="advice"><h2>다음에 무엇을 만들까요?</h2>
    ${insight
      ? html`<p class="hint">${sayDay(dayOf(insight.at, store.zone.value), dayOf(store.clock.value, store.zone.value))} Claude가 숫자를 보고 쓴 의견입니다. 사실은 만들기 전에 확인해 주세요.</p>
          <ul class="findings">${insight.findings.map((finding) => html`<li key=${finding}>${finding}</li>`)}</ul>
          <ul class="topics">${insight.next.map((topic) => {
            const channel = store.channels.value.find((item) => item.name === topic.channel);
            return html`<li key=${topic.title}><${Mark} channel=${channel} /><div><b>${topic.title}</b><small>${topic.channel} · ${topic.why}</small></div>
              ${channel?.record
                ? html`<${Action} run=${async () => {
                    await service.records.suggest(channel, topic);
                    ui.tell("기록 시트에 적었습니다. 영상을 만드는 작업이 시트를 읽을 때 참고할 수 있습니다.");
                  }}>시트에 메모<//>`
                : null}</li>`;
          })}</ul>`
      : html`<p>Claude가 위 숫자를 보고 잘된 까닭과 다음 주제 5개를 제안합니다.</p>`}
    <div class="buttons"><${Action} kind=${insight ? "" : "primary"} run=${make} busyText="Claude가 보는 중">${insight ? "다시 물어보기" : "Claude에게 물어보기"}<//></div>
  </section>`;
}

export function Results() {
  return html`<${Channels} /><${Countries} /><${Advice} />`;
}
