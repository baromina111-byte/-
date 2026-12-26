/** One video: what is planned for it, how it did, and everything that can still be changed. */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { explainAsk, languageName, LANGUAGES, languagesFor } from "../connectors/ask.js";
import { ConnectorError, explain } from "../connectors/call.js";
import { checkCandidate, isReady } from "../domain/checks.js";
import { timesNormal } from "../domain/stats.js";
import { sayAgainstNormal, sayCount } from "../domain/text.js";
import { sayMoment } from "../domain/time.js";
import { Action, Copy, Dialog, html, Issues, Mark, Out, useTools } from "./kit.js";
import { TimePicker } from "./time.js";
import { titleOf } from "./words.js";
import { WordsEditor } from "./words-editor.js";

/** @import { Post } from "../domain/types.js" */

/** @type {Record<Post["status"], string>} */
const STATUS = { scheduled: "예약됨", sending: "올리는 중", sent: "올라감", error: "올라가지 못함", draft: "초안", approval: "승인 기다림" };

/** @param {{ id: string, part?: "time" | "words" | undefined }} props */
export function PostSheet({ id, part }) {
  const { store, service, ui } = useTools();
  const [zone, now] = [store.zone.value, store.clock.value];
  const listed = store.posts.value.find((item) => item.id === id);
  const [full, setFull] = useState(/** @type {Post | null} */ (null));
  const [trouble, setTrouble] = useState("");
  const [open, setOpen] = useState(part ?? null);
  const [at, setAt] = useState(/** @type {number | null} */ (null));
  const [words, setWords] = useState(/** @type {{ title: string, text: string } | null} */ (null));
  useEffect(() => {
    let here = true;
    service.posts.open(id).then(
      (post) => here && setFull(post),
      (error) => here && setTrouble(explain(error).text),
    );
    return () => {
      here = false;
    };
  }, [service, id]);
  const post = listed ? { ...listed, settings: full?.settings ?? listed.settings, title: listed.title ?? full?.title ?? null, link: listed.link ?? full?.link ?? null } : full;
  if (!post) return html`<${Dialog} title="영상"><p>${trouble || "불러오는 중입니다."}</p><//>`;

  const channel = store.channelById.value.get(post.channelId) ?? null;
  const direct = post.via === "youtube";
  const changeable = post.status !== "sent" && post.status !== "sending" && !(direct && post.status === "error");
  // What is on YouTube can still get other words, also when everyone already sees it.
  const writable = changeable || (direct && post.status !== "error");
  const planned = post.status === "scheduled";
  const typed = words ?? { title: post.title ?? "", text: post.text };
  const context = { channel, posts: store.posts.value, limit: store.limit.value, zone, now };
  const issues = checkCandidate({ id: post.id, title: typed.title, text: typed.text, at: open === "time" ? at : post.at, durationMs: post.durationMs, type: post.settings?.type ?? "short", hasVideo: true }, context);
  const times = timesNormal(post, store.normals.value);

  const move = async () => {
    if (at === null) return;
    const before = post;
    await service.posts.move(post, at);
    ui.close();
    ui.tell(`${sayMoment(at, zone, now)}에 올라갑니다.`, planned ? { label: "되돌리기", run: () => service.posts.move({ ...before, at }, before.at) } : null);
  };
  const rewrite = async () => {
    const { settings } = full ?? {};
    if (!settings) throw new Error("not read yet");
    const before = { title: post.title ?? "", text: post.text, settings };
    await service.posts.rewrite(post, { title: typed.title.trim(), text: typed.text.trim(), settings });
    ui.close();
    ui.tell("제목과 설명을 고쳤습니다.", { label: "되돌리기", run: () => service.posts.rewrite(post, before) });
  };
  const toDraft = async () => {
    await service.posts.toDraft(post);
    ui.close();
    ui.tell(`예약을 풀고 ${direct ? "비공개로" : "초안으로"} 내렸습니다.`, { label: "되돌리기", run: () => service.posts.move({ ...post, status: "draft" }, post.at) });
  };

  if (open === "time") {
    const timeIssues = issues.filter((issue) => issue.field === "time" || issue.field === "channel");
    return html`<${Dialog} title=${planned ? "시각 바꾸기" : "올릴 시각 정하기"} actions=${html`<${Action} kind="primary" disabled=${at === null || timeIssues.some((issue) => issue.level === "stop")} run=${move}>${planned ? "이 시각으로 바꾸기" : "이 시각에 예약하기"}<//><button type="button" class="button quiet" onClick=${() => (part ? ui.close() : setOpen(null))}>취소</button>`}>
      <p class="subject"><${Mark} channel=${channel} /><b>${titleOf(post)}</b></p>
      ${planned ? html`<p>지금은 ${sayMoment(post.at, zone, now)}입니다.</p>` : null}
      ${channel ? html`<${TimePicker} channel=${channel} value=${at} set=${setAt} exceptId=${post.id} />` : null}
      ${at !== null ? html`<${Issues} issues=${timeIssues} good="겹치는 영상이 없습니다." />` : null}
    <//>`;
  }
  if (open === "words") {
    const wordIssues = issues.filter((issue) => issue.field === "title" || issue.field === "text");
    return html`<${Dialog} title="제목과 설명 고치기" actions=${html`<${Action} kind="primary" disabled=${!full || !isReady(wordIssues) || (typed.title === post.title && typed.text === post.text)} run=${rewrite}>${full ? "고친 내용 저장" : "불러오는 중"}<//><button type="button" class="button quiet" onClick=${() => (part ? ui.close() : setOpen(null))}>취소</button>`}>
      <${WordsEditor} channel=${channel} title=${typed.title} text=${typed.text} topic=${titleOf(post)} facts=${post.text} set=${(/** @type {any} */ next) => setWords({ ...typed, ...next })} />
      <${Issues} issues=${wordIssues} />
    <//>`;
  }
  return html`<${Dialog} title=${titleOf(post)} actions=${html`
    ${changeable ? html`<button type="button" class="button primary" onClick=${() => setOpen("time")}>${planned ? "시각 바꾸기" : "시각 정하기"}</button>` : null}
    ${post.link ? html`<${Out} href=${post.link} kind=${changeable ? "" : "primary"}>${direct && post.status !== "sent" ? "스튜디오에서 보기" : "유튜브에서 보기"}<//>` : null}
    ${writable ? html`<button type="button" class="button" onClick=${() => setOpen("words")}>제목과 설명 고치기</button>` : null}
    ${(direct ? writable : post.status === "sent") && store.abilities.value?.sample ? html`<button type="button" class="button" onClick=${() => ui.open({ kind: "translate", id: post.id })}>${direct ? "다른 나라 말 제목 넣기" : "다른 나라 말 만들기"}</button>` : null}
    ${planned ? html`<${Action} kind="quiet" run=${toDraft}>${direct ? "비공개로 내리기" : "초안으로 내리기"}<//>` : null}`}>
    <dl class="facts">
      <div><dt>채널</dt><dd>${channel?.name ?? "알 수 없음"}</dd></div>
      <div><dt>상태</dt><dd>${direct && post.status === "draft" ? "비공개" : STATUS[post.status]}</dd></div>
      <div><dt>${post.status === "sent" ? "올라간 때" : "올라갈 때"}</dt><dd>${sayMoment(post.at, zone, now)}</dd></div>
      ${post.status === "sent" ? html`<div><dt>조회수</dt><dd>${post.views === null ? "아직 집계 전" : sayCount(post.views)}${times === null ? "" : `, ${sayAgainstNormal(times)}`}</dd></div>` : null}
      ${post.likes ? html`<div><dt>좋아요</dt><dd>${sayCount(post.likes)}</dd></div>` : null}
      ${full?.translations?.length ? html`<div><dt>다른 나라 말</dt><dd>${full.translations.map(({ code }) => languageName(code)).join(", ")}</dd></div>` : null}
      ${full?.settings && !direct ? html`<div><dt>구독자 알림</dt><dd>${full.settings.notifySubscribers ? "보냄" : "보내지 않음"}</dd></div>` : null}
    </dl>
    ${post.error ? html`<p class="wrong">${post.error}</p>` : null}
    ${post.note ? html`<p class="wrong">${post.note}</p>` : null}
    ${changeable ? html`<${Issues} issues=${issues.filter((issue) => issue.id !== "time-past" || planned)} />` : null}
    <p class="full-text">${post.text || "설명이 없습니다."}</p>
    ${trouble ? html`<p class="hint">자세한 설정은 읽지 못했습니다. ${trouble}</p>` : null}
  <//>`;
}

/** @param {{ codes: string[], set: (codes: string[]) => void, languages: { code: string, name: string }[] }} props */
function LanguageChips({ codes, set, languages }) {
  return html`<fieldset class="chips"><legend>어떤 말로 만들까요?</legend>
    ${languages.map(({ code, name }) => html`<label key=${code}><input type="checkbox" checked=${codes.includes(code)} onChange=${() => set(codes.includes(code) ? codes.filter((item) => item !== code) : [...codes, code])} /><span>${name}</span></label>`)}
  </fieldset>`;
}

/** Titles and descriptions for viewers in other countries, put on YouTube with one press. @param {{ post: Post }} props */
function AbroadSheet({ post }) {
  const { service, ui } = useTools();
  const languages = languagesFor(post.title ?? "");
  const [codes, setCodes] = useState(languages.map(({ code }) => code));
  const [full, setFull] = useState(/** @type {Post | null} */ (null));
  const [trouble, setTrouble] = useState("");
  const controller = useRef(new AbortController());
  const id = post.id;
  useEffect(() => {
    let here = true;
    service.posts.open(id).then(
      (found) => here && setFull(found),
      (error) => here && setTrouble(explain(error).text),
    );
    return () => {
      here = false;
      controller.current.abort();
    };
  }, [service, id]);
  const make = async () => {
    if (!full) return;
    controller.current = new AbortController();
    const { signal } = controller.current;
    try {
      setFull(await service.posts.translate(full, codes, signal));
      ui.tell("유튜브에 넣었습니다. 그 나라 사람에게는 그 말로 보입니다.");
    } catch (error) {
      if (error instanceof ConnectorError) ui.fail(error);
      else if (!signal.aborted) ui.warn(explainAsk(error));
    }
  };
  const items = full?.translations ?? [];
  return html`<${Dialog} title="다른 나라 말 제목 넣기" actions=${html`<${Action} kind="primary" disabled=${!full || !codes.length} run=${make} busyText="Claude가 옮겨서 유튜브에 넣는 중">${codes.length}개 나라 말 넣기<//>`}>
    <p>유튜브는 보는 사람의 언어에 맞는 제목을 보여 줍니다. Claude가 "${titleOf(post)}"의 제목과 설명을 옮겨 바로 유튜브에 넣습니다.</p>
    <${LanguageChips} codes=${codes} set=${setCodes} languages=${languages} />
    ${trouble ? html`<p class="wrong">${trouble}</p>` : !full ? html`<p role="status">유튜브에 들어 있는 글을 읽는 중입니다.</p>` : items.length ? html`<h3>지금 유튜브에 들어 있는 글</h3>` : html`<p class="hint">아직 다른 나라 말 제목이 없습니다.</p>`}
    ${items.map((item) => html`<section key=${item.code} class="translation" lang=${item.code}>
      <h3 lang="ko">${languageName(item.code)}</h3>
      <p><b>${item.title}</b></p><p class="full-text">${item.description}</p>
    </section>`)}
  <//>`;
}

/** @param {{ id: string }} props */
export function TranslateSheet({ id }) {
  const { store } = useTools();
  const post = store.posts.value.find((item) => item.id === id);
  return post?.via === "youtube" ? html`<${AbroadSheet} post=${post} />` : html`<${PasteSheet} id=${id} />`;
}

/** Titles and descriptions for viewers in other countries, to paste into YouTube Studio. @param {{ id: string }} props */
function PasteSheet({ id }) {
  const { store, service, ui } = useTools();
  const post = store.posts.value.find((item) => item.id === id);
  const saved = store.translations.value[id] ?? [];
  const [codes, setCodes] = useState(["en", "ja", "es"]);
  const controller = useRef(new AbortController());
  useEffect(() => () => controller.current.abort(), []);
  const youtubeId = useMemo(() => post?.link?.match(/(?:shorts\/|v=|youtu\.be\/)([\w-]{11})/)?.[1] ?? null, [post?.link]);
  if (!post) return html`<${Dialog} title="다른 나라 말 만들기"><p>영상을 찾지 못했습니다.</p><//>`;
  const make = async () => {
    controller.current = new AbortController();
    try {
      const items = await service.advice.translate({ title: post.title ?? titleOf(post), text: post.text, codes }, controller.current.signal);
      const kept = saved.filter((item) => !items.some((other) => other.code === item.code));
      await service.advice.keepTranslations(id, [...items, ...kept]);
    } catch (error) {
      if (!controller.current.signal.aborted) ui.warn(explainAsk(error));
    }
  };
  return html`<${Dialog} title="다른 나라 말 만들기" actions=${html`<${Action} kind=${saved.length ? "" : "primary"} disabled=${!codes.length} run=${make} busyText="Claude가 옮기는 중">${saved.length ? "다시 만들기" : `${codes.length}개 나라 말로 만들기`}<//>${youtubeId && saved.length ? html`<${Out} href=${`https://studio.youtube.com/video/${youtubeId}/translations`} kind="primary">유튜브 스튜디오에서 붙여넣기<//>` : null}`}>
    <p>유튜브는 보는 사람의 언어에 맞는 제목을 보여 줍니다. 만든 글을 복사해 스튜디오의 자막 화면에 붙여넣으면 됩니다.</p>
    <${LanguageChips} codes=${codes} set=${setCodes} languages=${LANGUAGES} />
    ${saved.map((item) => html`<section key=${item.code} class="translation" lang=${item.code}>
      <h3 lang="ko">${languageName(item.code)}</h3>
      <p><b>${item.title}</b></p><p class="full-text">${item.description}</p>
      <div class="buttons" lang="ko"><${Copy} text=${item.title}>제목 복사<//><${Copy} text=${item.description}>설명 복사<//></div>
    </section>`)}
  <//>`;
}
