/** The form for a new video: which one, its words, when, and a check before it goes. */
import { useEffect, useState } from "preact/hooks";
import { languageName } from "../connectors/ask.js";
import { downloadLink, FILE_LIMIT, viewLink } from "../connectors/drive.js";
import { BUFFER_FILE, checkCandidate, isReady } from "../domain/checks.js";
import { draftOf } from "../domain/planner.js";
import { readYoutubeId } from "../domain/record.js";
import { dayOf, sayDay, sayMoment } from "../domain/time.js";
import { defaultSettings } from "../state/publish.js";
import { wordsFor } from "./actions.js";
import { abroad } from "./jobs.js";
import { Action, Copy, emptyDraft, html, Issues, Mark, Out, Switch, useTools } from "./kit.js";
import { slotsFor, TimePicker } from "./time.js";
import { titleOf } from "./words.js";
import { WordsEditor } from "./words-editor.js";

/** @import { DriveFile } from "../connectors/drive.js" */
/** @import { Channel, Video } from "../domain/types.js" */

const megabytes = (/** @type {number} */ size) => `${(size / 1024 / 1024).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)}MB`;

export function ComposerBand() {
  const { store, ui } = useTools();
  const { videoKey, file } = ui.draft.value;
  const video = store.videos.value.find((item) => item.key === videoKey);
  const byHand = store.channelById.value.get(ui.draft.value.channelId)?.route === "studio";
  return html`<div class="band-text">
    <h1 tabindex="-1">${byHand && (video || file) ? "유튜브에 직접 올리기" : "새 영상 예약하기"}</h1>
    <p>${video || file ? (byHand ? "이 채널은 아래 순서대로 올리고, 주소를 적으면 기록까지 끝납니다." : "글과 시각을 확인하고 예약을 누르면 저절로 올라갑니다.") : "먼저 올릴 영상을 고르세요."}</p>
  </div>`;
}

/** Finished videos from the sheets, a list from Drive, or a file from this device. */
function VideoPicker() {
  const { store, service, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const [search, setSearch] = useState("");
  const [files, setFiles] = useState(/** @type {DriveFile[] | null} */ (null));
  const [takes, setTakes] = useState(false);
  const [sending, setSending] = useState("");
  useEffect(() => {
    void service.takesFiles().then(setTakes);
  }, [service]);
  // Only YouTube itself takes larger films than Buffer.
  const tooBig = (/** @type {number} */ size) => size > BUFFER_FILE && !store.directChannels.value.length;
  const waiting = store.waitingVideos.value.filter((video) => !ui.draft.value.channelId || video.channelId === ui.draft.value.channelId);
  const others = store.waitingVideos.value.length - waiting.length;
  /** @param {{ id: string, name: string, size: number }} file */
  const take = (file) => {
    const { channelId, at } = ui.draft.value;
    ui.draft.value = { ...emptyDraft(), channelId, at, file: { id: file.id, name: file.name, size: file.size } };
  };
  const look = async () => setFiles(await service.drive.videos(search));
  /** @param {any} event */
  const fromDevice = async (event) => {
    const [file] = event.currentTarget.files ?? [];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > FILE_LIMIT) {
      ui.warn(`이 화면에서는 ${megabytes(FILE_LIMIT)}까지 보낼 수 있습니다. 더 큰 영상은 드라이브 앱에 올린 뒤 "드라이브에서 찾기"로 골라 주세요.`);
      return;
    }
    setSending(`${file.name} (${megabytes(file.size)})을 드라이브에 저장하는 중입니다.`);
    try {
      take(await service.drive.add(file));
    } catch (error) {
      ui.fail(error);
    } finally {
      setSending("");
    }
  };
  return html`<div class="picker"><section>
    <h2>어떤 영상을 올릴까요?</h2>
    ${waiting.length
      ? html`<ul class="pick">${waiting.map((video) => {
          const channel = store.channelById.value.get(video.channelId);
          return html`<li key=${video.key}><button type="button" onClick=${() => (ui.draft.value = { ...emptyDraft(), at: ui.draft.value.at, videoKey: video.key, channelId: video.channelId })}>
            <${Mark} channel=${channel} /><span><b>${titleOf(video)}</b><small>${channel?.name} ${video.number}편 · 다 만들어진 영상</small></span>
          </button></li>`;
        })}</ul>`
      : html`<p>${store.sources.sheets.value.phase === "loading" ? "기록 시트를 읽는 중입니다." : "기록 시트에 승인을 기다리는 영상이 없습니다."}</p>`}
    ${others ? html`<button type="button" class="text-button" onClick=${() => (ui.draft.value = { ...ui.draft.value, channelId: "", at: null })}>다른 채널에서 기다리는 ${others}편도 보기</button>` : null}
    </section><section>
    <h2>다른 곳에서 고르기</h2>
    <h3>드라이브에서 찾기</h3>
    <form class="search" onSubmit=${(/** @type {Event} */ event) => {
      event.preventDefault();
      look().catch(ui.fail);
    }}>
      <label class="unseen" for="drive-search">파일 이름</label>
      <input id="drive-search" type="search" placeholder="파일 이름 (비우면 최근 영상)" value=${search} onInput=${(/** @type {any} */ event) => setSearch(event.currentTarget.value)} />
      <${Action} run=${look} busyText="찾는 중">찾기<//>
    </form>
    ${files
      ? files.length
        ? html`<ul class="pick">${files.map((file) => html`<li key=${file.id}><button type="button" disabled=${tooBig(file.size)} onClick=${() => take(file)}>
            <span><b>${file.name}</b><small>${megabytes(file.size)} · ${sayDay(dayOf(file.changedAt, zone), dayOf(now, zone))}${tooBig(file.size) ? " · 100MB가 넘어 Buffer로 보낼 수 없습니다" : ""}</small></span>
          </button></li>`)}</ul>`
        : html`<p>찾은 영상이 없습니다.</p>`
      : null}
    ${takes
      ? html`<h3>이 기기에서 고르기</h3>
          <p class="hint">고른 파일은 먼저 회원님의 드라이브에 저장됩니다. ${megabytes(FILE_LIMIT)}까지 됩니다.</p>
          <label class=${`button file${sending ? " busy" : ""}`}><input type="file" accept="video/mp4,video/quicktime,video/webm" disabled=${Boolean(sending)} onChange=${fromDevice} />영상 파일 고르기</label>
          ${sending ? html`<p role="status">${sending}</p>` : null}`
      : null}
  </section></div>`;
}

/** For channels that no tool can post to yet. @param {{ channel: Channel, video: Video | undefined, fileId: string | null, title: string, text: string }} props */
function ByHand({ channel, video, fileId, title, text }) {
  const { service, ui } = useTools();
  const [address, setAddress] = useState("");
  const [isPublic, setPublic] = useState(true);
  const id = readYoutubeId(address);
  return html`<section class="by-hand">
    <h2>올리는 순서</h2>
    <ol>
      <li><b>영상 파일을 받습니다.</b><div class="buttons">${fileId ? html`<${Out} href=${downloadLink(fileId)}>영상 내려받기<//><${Out} href=${viewLink(fileId)} kind="quiet">드라이브에서 보기<//>` : "시트에 영상 파일이 없습니다."}</div></li>
      <li><b>유튜브 스튜디오에서 파일을 올립니다.</b><div class="buttons"><${Out} href=${channel.youtubeId ? `https://studio.youtube.com/channel/${encodeURIComponent(channel.youtubeId)}` : "https://studio.youtube.com"}>스튜디오 열기<//></div></li>
      <li><b>제목과 설명을 붙여넣습니다.</b><div class="buttons"><${Copy} text=${title}>제목 복사<//><${Copy} text=${text}>설명 복사<//></div></li>
      ${video
        ? html`<li><b>올린 영상의 주소를 적습니다.</b>
            <label class="unseen" for="address">유튜브 주소</label>
            <input id="address" type="url" inputmode="url" placeholder="https://youtube.com/shorts/…" value=${address} onInput=${(/** @type {any} */ event) => setAddress(event.currentTarget.value)} />
            ${address && !id ? html`<p class="wrong">유튜브 영상 주소가 아닙니다. 영상의 공유 버튼에서 복사한 주소를 붙여넣어 주세요.</p>` : null}
            <${Switch} on=${isPublic} set=${setPublic} hint="예약으로 올렸으면 꺼 주세요.">지금 공개됐습니다<//>
            <div class="buttons"><${Action} kind="primary" disabled=${!id} run=${async () => {
              await service.records.byHand(video, id ?? "", isPublic);
              ui.draft.value = emptyDraft();
              ui.go("today");
              ui.tell("기록 시트에 적었습니다. 이 영상은 끝났습니다.");
            }}>기록하고 끝내기<//></div></li>`
        : null}
    </ol>
    <p class="hint">유튜브를 직접 연결하면 이 채널도 저절로 올라갑니다. <button type="button" class="text-button" onClick=${() => ui.go("auto")}>연결 방법 보기</button></p>
  </section>`;
}

/**
 * Reads the words that came with a video, once, and never over something already typed.
 * @param {import("./kit.js").Tools} tools @param {string | undefined} key
 * @param {(reading: boolean, found: boolean) => void} say
 */
function readWords(tools, key, say) {
  const { store, ui } = tools;
  const video = store.videos.value.find((item) => item.key === key);
  const typed = () => Boolean(ui.draft.value.title || ui.draft.value.text);
  if (!video || typed()) return undefined;
  let here = true;
  say(true, true);
  void wordsFor(tools, video).then(({ title, text, found }) => {
    if (!here) return;
    const wanted = ui.draft.value.videoKey === key && !typed();
    if (wanted) ui.draft.value = { ...ui.draft.value, title, text };
    say(false, found || !wanted);
  });
  return () => {
    here = false;
  };
}

/** Puts the best free moment into a draft that has none yet; the person may take another. @param {import("./kit.js").Tools} tools */
function suggestTime({ store, ui }) {
  const { channelId, videoKey, at } = ui.draft.value;
  const channel = store.channelById.value.get(channelId);
  if (at !== null || !channel || channel.route === "studio") return;
  const video = store.videos.value.find((item) => item.key === videoKey);
  ui.draft.value = { ...ui.draft.value, at: slotsFor(store, channel, video ? draftOf(video, channel) : null, 1).slots[0] ?? null };
}

export function Composer() {
  const tools = useTools();
  const { store, service, ui } = tools;
  const [zone, now] = [store.zone.value, store.clock.value];
  const draft = ui.draft.value;
  const video = store.videos.value.find((item) => item.key === draft.videoKey);
  const channel = store.channelById.value.get(draft.channelId) ?? null;
  const [reading, setReading] = useState(false);
  const [noKit, setNoKit] = useState(false);
  const set = (/** @type {Partial<import("./kit.js").Draft>} */ change) => {
    ui.draft.value = { ...ui.draft.value, ...change };
  };
  const [videoId, channelId] = [video?.key, channel?.id];
  useEffect(
    () =>
      readWords(tools, videoId, (busy, found) => {
        setReading(busy);
        setNoKit(!found);
      }),
    [tools, videoId],
  );
  const ready = store.calendars.value.has(draft.channelId) && Boolean(video || draft.file);
  useEffect(() => {
    if (ready) suggestTime(tools);
  }, [tools, ready, channelId, videoId]);

  if (!video && !draft.file) return html`<${VideoPicker} />`;

  const draftId = video ? draftOf(video, channel) : null;
  const fileId = draft.file?.id ?? video?.fileId ?? null;
  const issues = checkCandidate(
    { id: draftId, title: draft.title, text: draft.text, at: draft.at, durationMs: null, type: "short", hasVideo: Boolean(fileId || draftId), size: draft.file?.size ?? 0 },
    { channel, posts: store.posts.value, limit: store.limit.value, zone, now },
  );
  const send = async () => {
    if (!channel || draft.at === null) return;
    const job = service.jobs.prepare({
      channel,
      title: draft.title,
      text: draft.text,
      at: draft.at,
      settings: { ...defaultSettings(channel), notifySubscribers: draft.notify, isAiGenerated: draft.realAi },
      video: video ?? null,
      file: draft.file,
      languages: draft.abroad ? abroad(store, draft.title) : [],
    });
    ui.open({ kind: "job", id: job.id });
    try {
      await service.jobs.run(job);
    } catch (error) {
      ui.close();
      throw error;
    }
    // From here on the job holds everything, also when it stopped half way.
    ui.draft.value = emptyDraft();
  };
  const hold = async () => {
    if (!video) return;
    await service.records.hold(video);
    ui.draft.value = emptyDraft();
    ui.go("today");
    ui.tell("보류했습니다. 다시 묻지 않습니다.", { label: "되돌리기", run: () => service.records.unhold(video) });
  };
  const byHand = channel?.route === "studio";
  const languages = channel?.route === "youtube" && !draftId ? abroad(store, draft.title) : [];
  return html`<div class="form">
    <div>
      <section class="chosen">
        <h2>올릴 영상</h2>
        <p class="subject"><${Mark} channel=${channel} /><span><b>${video ? titleOf(video) : draft.file?.name}</b><small>${video ? `${channel?.name} ${video.number}편` : megabytes(draft.file?.size ?? 0)}</small></span></p>
        <div class="buttons">
          ${fileId ? html`<${Out} href=${viewLink(fileId)}>영상 보기<//>` : null}
          <button type="button" class="button quiet" onClick=${() => (ui.draft.value = { ...emptyDraft(), at: draft.at })}>다른 영상 고르기</button>
        </div>
      </section>
      ${video
        ? null
        : html`<section><fieldset class="chips"><legend>어느 채널에 올릴까요?</legend>
            ${store.channels.value.map((item) => html`<label key=${item.id}><input type="radio" name="channel" checked=${draft.channelId === item.id} onChange=${() => set({ channelId: item.id, at: null })} /><span>${item.name}</span></label>`)}
          </fieldset></section>`}
      <section>
        <h2>제목과 설명</h2>
        ${reading ? html`<p role="status">영상과 함께 만든 글을 읽는 중입니다.</p>` : null}
        ${noKit && !reading ? html`<p class="hint">이 영상에는 따로 만든 설명이 없어 시트의 주제와 출처만 넣었습니다.</p>` : null}
        <${WordsEditor} channel=${channel} title=${draft.title} text=${draft.text} topic=${video?.topic ?? draft.file?.name ?? ""} facts=${video?.facts ?? ""} set=${set} />
      </section>
      ${byHand && channel
        ? html`<${ByHand} channel=${channel} video=${video} fileId=${fileId} title=${draft.title} text=${draft.text} />`
        : html`${channel ? html`<section><h2>올리는 시각</h2><${TimePicker} key=${channel.id} channel=${channel} value=${draft.at} set=${(/** @type {number | null} */ at) => set({ at })} exceptId=${draftId} /></section>` : null}
            <section><h2>설정</h2>
              <${Switch} on=${draft.notify} set=${(/** @type {boolean} */ notify) => set({ notify })} hint="하루에 여러 편 올릴 때는 꺼 두는 편이 좋습니다.">구독자에게 알림 보내기<//>
              <${Switch} on=${draft.realAi} set=${(/** @type {boolean} */ realAi) => set({ realAi })} hint="진짜 사람, 장소, 사건으로 보일 만한 AI 장면이 있으면 켜세요. 유튜브가 표시를 요구합니다.">실제처럼 보이는 AI 영상<//>
              ${languages.length ? html`<${Switch} on=${draft.abroad} set=${(/** @type {boolean} */ value) => set({ abroad: value })} hint=${`${languages.map(languageName).join(", ")}. Claude가 옮기고, 그 나라 사람에게는 그 말로 보입니다.`}>${languages.length}개 나라 말 제목과 설명도 넣기<//>` : null}
            </section>`}
    </div>
    <aside>
      <section class="verdict" aria-live="polite">
        <h2>검사 결과</h2>
        <${Issues} issues=${byHand ? issues.filter((issue) => issue.field === "title" || issue.field === "text") : issues} />
        ${byHand
          ? null
          : html`${channel && draft.at !== null ? html`<p><b>${channel.name}</b>에 <b>${sayMoment(draft.at, zone, now)}</b>, <b>전체 공개</b>로 올라갑니다. 아동용이 아닌 영상으로 표시합니다.${draftId ? "" : " 파일을 보낼 수 있게 드라이브의 영상 파일을 링크가 있는 사람은 볼 수 있게 바꿉니다."}</p>` : null}
              <div class="buttons"><${Action} kind="primary big" disabled=${reading || !isReady(issues)} run=${send}>예약하기<//></div>`}
        ${video ? html`<div class="buttons"><${Action} kind="quiet" run=${hold}>이 영상은 보류<//></div>` : null}
      </section>
    </aside>
  </div>`;
}
