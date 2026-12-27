/** Watching a scheduling job at work, picking up one that stopped, and approving several at once. */
import { useEffect, useState } from "preact/hooks";
import { languagesFor } from "../connectors/ask.js";
import { checkCandidate, isReady } from "../domain/checks.js";
import { draftOf, placeAll } from "../domain/planner.js";
import { sayMoment } from "../domain/time.js";
import { defaultSettings, NO_PLACE, STEP_NAMES, stepsOf } from "../state/publish.js";
import { startDraft, wordsFor } from "./actions.js";
import { Action, Dialog, html, Icon, Issues, Mark, useTools } from "./kit.js";
import { TimePicker } from "./time.js";
import { titleOf } from "./words.js";

/** @import { Issue, Video } from "../domain/types.js" */
/** @import { Job } from "../state/publish.js" */

/** Troubles that go away when another moment is chosen. */
const TIME_TROUBLE = new Set(["late", "taken", "post-error", "other-time"]);

/** @param {{ job: Job }} props */
export function Steps({ job }) {
  const steps = stepsOf(job);
  const at = steps.indexOf(job.step);
  return html`<ol class="steps">
    ${steps.map((step, index) => {
      const state = job.state === "done" || index < at ? "done" : index > at ? "later" : job.state === "running" ? "now" : "stopped";
      return html`<li key=${step} class=${state} aria-current=${state === "now" ? "step" : undefined}>
        <span aria-hidden="true">${state === "done" ? html`<${Icon} name="check" />` : state === "now" ? html`<i class="turning"></i>` : null}</span>${STEP_NAMES[step]}
      </li>`;
    })}
  </ol>`;
}

/** @param {{ id: string }} props */
export function JobSheet({ id }) {
  const { store, service, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const job = store.jobs.value.find((item) => item.id === id);
  const [at, setAt] = useState(/** @type {number | null} */ (null));
  if (!job) return html`<${Dialog} title="예약"><p>이 예약 작업을 찾지 못했습니다.</p><//>`;
  const channel = store.channelById.value.get(job.channelId);
  const running = job.state === "running" && !store.stuck.value.includes(job);
  const needsTime = job.state === "stopped" && TIME_TROUBLE.has(job.trouble?.code ?? "") && (!job.postId || job.draft);
  const title = job.state === "done" ? "예약했습니다" : job.state === "cancelled" ? "예약을 그만뒀습니다" : running ? "예약하는 중입니다" : "예약이 멈췄습니다";
  const resume = () => service.jobs.run(at === null ? job : { ...job, at });
  const actions =
    job.state === "done"
      ? html`<button type="button" class="button primary" onClick=${() => {
          ui.close();
          ui.go("calendar");
        }}>달력에서 보기</button>`
      : running || job.state === "cancelled"
        ? null
        : html`<${Action} kind="primary" disabled=${needsTime && at === null} run=${resume}>${needsTime ? "이 시각으로 이어서 하기" : "이어서 하기"}<//>
            <${Action} kind="quiet" run=${async () => {
              await service.jobs.drop(job);
              ui.close();
              ui.tell("예약을 그만뒀습니다. 영상은 그대로 남아 있습니다.");
            }}>그만두기<//>`;
  return html`<${Dialog} title=${title} actions=${actions}>
    <p class="subject"><${Mark} channel=${channel} /><b>${titleOf({ .../** @type {any} */ (job), text: job.text })}</b></p>
    <p>${channel?.name} · ${sayMoment(at ?? job.at, zone, now)} · 전체 공개</p>
    ${job.trouble ? html`<p class="wrong">${job.trouble.text}</p>` : !running && job.state === "running" ? html`<p class="wrong">앱이 닫혀서 멈춘 것 같습니다. 이어서 하면 멈춘 곳부터 다시 합니다.</p>` : null}
    ${needsTime && channel ? html`<${TimePicker} channel=${channel} value=${at} set=${setAt} exceptId=${job.postId} />` : null}
    <div aria-live="polite"><${Steps} job=${job} /></div>
    ${job.state === "done" && job.languages?.length ? html`<p class="hint">${job.translations?.length ? `${job.translations.length}개 나라 말 제목도 함께 넣었습니다.` : "다른 나라 말 제목은 만들지 못했습니다. 달력에서 이 영상을 열면 다시 만들 수 있습니다."}</p>` : null}
    ${running ? html`<p class="hint">이 창은 닫아도 됩니다. 앱을 아예 끄면 멈추고, 다시 열면 멈춘 곳부터 이어서 할 수 있습니다.</p>` : null}
  <//>`;
}

/**
 * @typedef {object} Row
 * @property {Video} video
 * @property {number | null} at
 * @property {string} why      Why it cannot go along, if so.
 * @property {string} title
 * @property {string} text
 * @property {Issue[]} issues
 * @property {boolean} on
 */

const WAITS = { full: "예약 자리가 가득 찼습니다. 한 편이 올라가면 자리가 납니다.", "no-file": "시트에 영상 파일이 없습니다.", studio: "", "": "" };

/** The other languages a video's words are written in, where Claude is there to do it. @param {import("./kit.js").Tools["store"]} store @param {string} title */
export const abroad = (store, title) => (store.abilities.value?.sample ? languagesFor(title).map(({ code }) => code) : []);

/**
 * Gives every waiting video a moment, reads its words and checks both.
 * @param {import("./kit.js").Tools} tools @param {(done: number) => boolean} goOn Told after each one; false stops.
 * @returns {Promise<Row[]>}
 */
async function prepareRows(tools, goOn) {
  const { store } = tools;
  const [posts, limit, zone, now] = [store.posts.value, store.limit.value, store.zone.value, store.clock.value];
  const plan = placeAll({ videos: store.waitingVideos.value, channels: store.channels.value, posts, limit, zone, now }).filter(({ waits }) => waits !== "studio");
  /** @type {Row[]} */
  const list = [];
  for (const { video, at, waits } of plan) {
    const words = await wordsFor(tools, video);
    const channel = store.channelById.value.get(video.channelId) ?? null;
    const issues = at === null ? [] : checkCandidate({ id: draftOf(video, channel), ...words, at, durationMs: null, type: "short", hasVideo: true }, { channel, posts, limit, zone, now });
    list.push({ video, at, why: WAITS[waits], title: words.title, text: words.text, issues, on: at !== null && isReady(issues) });
    if (!goOn(list.length)) break;
  }
  return list;
}

/** Every waiting video with its own moment, checked, for one press. */
export function BatchSheet() {
  const tools = useTools();
  const { store, service, ui } = tools;
  const [zone, now] = [store.zone.value, store.clock.value];
  const [rows, setRows] = useState(/** @type {Row[] | null} */ (null));
  const [read, setRead] = useState(0);
  const [jobs, setJobs] = useState(/** @type {Record<string, string>} */ ({}));
  const [phase, setPhase] = useState(/** @type {"choose" | "work" | "end"} */ ("choose"));
  const total = store.waitingVideos.value.filter((video) => (store.channelById.value.get(video.channelId)?.route ?? "studio") !== "studio").length;

  useEffect(() => {
    let here = true;
    void prepareRows(tools, (done) => {
      if (here) setRead(done);
      return here;
    }).then((list) => here && setRows(list));
    return () => {
      here = false;
    };
  }, [tools]);

  if (!rows) return html`<${Dialog} title="한 번에 예약하기"><p role="status">제목과 설명을 읽고 검사하는 중입니다. ${read}/${total}</p><//>`;
  const chosen = rows.filter((row) => row.on);
  const start = async () => {
    setPhase("work");
    for (const row of chosen) {
      const channel = store.channelById.value.get(row.video.channelId);
      if (!channel || row.at === null) continue;
      const job = service.jobs.prepare({ channel, title: row.title, text: row.text, at: row.at, settings: defaultSettings(channel), video: row.video, file: null, languages: abroad(store, row.title) });
      setJobs((before) => ({ ...before, [row.video.key]: job.id }));
      try {
        const { trouble } = await service.jobs.run(job);
        // The next file would be opened and sent only to be refused as well.
        if (trouble?.code === NO_PLACE) break;
      } catch (error) {
        ui.fail(error);
        break;
      }
    }
    setPhase("end");
  };
  const jobOf = (/** @type {Row} */ row) => store.jobs.value.find((job) => job.id === jobs[row.video.key]);
  const finished = rows.filter((row) => jobOf(row)?.state === "done").length;
  const heading = phase === "choose" ? "한 번에 예약하기" : phase === "work" ? "예약하는 중입니다" : finished ? `${finished}편을 예약했습니다` : "예약하지 못했습니다";
  return html`<${Dialog} title=${heading} actions=${
    phase === "choose"
      ? html`<${Action} kind="primary" disabled=${!chosen.length} run=${start}>${chosen.length}편 예약하기<//><button type="button" class="button quiet" onClick=${ui.close}>취소</button>`
      : phase === "end"
        ? html`<button type="button" class="button primary" onClick=${() => {
            ui.close();
            ui.go("calendar");
          }}>달력에서 보기</button>`
        : null
  }>
    ${phase === "choose" ? html`<p>고른 영상이 정한 시각에 유튜브에 <b>전체 공개</b>로 올라갑니다. 파일을 보낼 수 있게 드라이브의 영상 파일을 링크가 있는 사람은 볼 수 있게 바꿉니다.</p>` : null}
    <ul class="batch">
      ${rows.map((row) => {
        const channel = store.channelById.value.get(row.video.channelId);
        const job = jobOf(row);
        const serious = row.issues.filter((issue) => issue.level !== "note");
        return html`<li key=${row.video.key}>
          <label>
            <input type="checkbox" checked=${row.on} disabled=${phase !== "choose" || row.at === null || !isReady(row.issues)} onChange=${() => setRows(rows.map((item) => (item === row ? { ...item, on: !item.on } : item)))} />
            <span><b>${titleOf({ ...row.video, title: row.title })}</b><small>${channel?.name}${row.at === null ? "" : ` · ${sayMoment(row.at, zone, now)}`}</small></span>
          </label>
          ${job
            ? html`<p class=${job.state === "stopped" ? "wrong" : "state"} role="status">${job.state === "done" ? "예약됨" : job.state === "stopped" ? job.trouble?.text : `${STEP_NAMES[job.step]}`}</p>`
            : html`${phase === "end" && row.on ? html`<p class="state">보내지 않고 그대로 두었습니다.</p>` : null}${row.why ? html`<p class="wrong">${row.why}</p>` : null}${serious.length ? html`<${Issues} issues=${serious} />` : null}
                ${phase === "choose" ? html`<button type="button" class="text-button" onClick=${() => startDraft(tools, { videoKey: row.video.key, channelId: row.video.channelId, title: row.title, text: row.text, at: row.at })}>제목이나 시각 고치기</button>` : null}`}
        </li>`;
      })}
    </ul>
    ${phase === "work" ? html`<p class="hint">이 창은 닫아도 됩니다. 앱을 아예 끄면 멈추고, 다시 열면 이어서 할 수 있습니다.</p>` : null}
  <//>`;
}
