/** Title and description with their counters, and Claude's suggestions beside them. */
import { useEffect, useRef, useState } from "preact/hooks";
import { explainAsk } from "../connectors/ask.js";
import { TEXT_LIMIT, TITLE_LIMIT } from "../domain/checks.js";
import { countCharacters, sayCount } from "../domain/text.js";
import { Action, html, useTools } from "./kit.js";

/** @import { Channel } from "../domain/types.js" */

/**
 * @param {{ channel: Channel | null, title: string, text: string, topic: string, facts: string, set: (words: { title?: string, text?: string }) => void }} props
 */
export function WordsEditor({ channel, title, text, topic, facts, set }) {
  const { store, service, ui } = useTools();
  const [ideas, setIdeas] = useState(/** @type {{ titles: string[], description: string, before: { title: string, text: string } } | null} */ (null));
  const running = useRef(/** @type {AbortController | null} */ (null));
  useEffect(() => () => running.current?.abort(), []);
  const ask = async () => {
    if (!channel) return;
    running.current = new AbortController();
    try {
      const words = await service.advice.words({ channel, topic, facts, title, text }, running.current.signal);
      setIdeas({ ...words, before: { title, text } });
    } catch (error) {
      if (!running.current.signal.aborted) ui.warn(explainAsk(error));
    }
  };
  return html`<div class="words">
    <label for="title">제목 <span class=${countCharacters(title) > TITLE_LIMIT ? "count over" : "count"}>${countCharacters(title)}/${TITLE_LIMIT}</span></label>
    <input id="title" type="text" autocomplete="off" value=${title} onInput=${(/** @type {any} */ event) => set({ title: event.currentTarget.value })} />
    <label for="text">설명 <span class=${countCharacters(text) > TEXT_LIMIT ? "count over" : "count"}>${sayCount(countCharacters(text))}/${sayCount(TEXT_LIMIT)}</span></label>
    <textarea id="text" rows="7" value=${text} onInput=${(/** @type {any} */ event) => set({ text: event.currentTarget.value })}></textarea>
    ${store.abilities.value?.sample ? html`<div class="buttons"><${Action} disabled=${!channel || !(title || text || topic)} run=${ask} busyText="Claude가 쓰는 중">Claude에게 제목과 설명 맡기기<//></div>` : null}
    ${ideas
      ? html`<div class="ideas" role="group" aria-label="Claude의 제안">
          <p><b>제목을 하나 골라 누르세요.</b> 숫자와 이름이 맞는지 꼭 확인해 주세요.</p>
          ${ideas.titles.map((idea) => html`<button type="button" key=${idea} class="idea" aria-pressed=${title === idea ? "true" : "false"} onClick=${() => set({ title: idea })}>${idea}</button>`)}
          ${ideas.description ? html`<p class="proposal">${ideas.description}</p>` : null}
          <div class="buttons">
            ${ideas.description ? html`<button type="button" class="button" onClick=${() => set({ text: ideas.description })}>이 설명 쓰기</button>` : null}
            <button type="button" class="button quiet" onClick=${() => {
              set(ideas.before);
              setIdeas(null);
            }}>원래대로</button>
          </div>
        </div>`
      : null}
  </div>`;
}
