/** What a video says about itself: turning an order into YouTube's form, and changing one part without losing the rest. */
import { Problem } from "./http.js";

/**
 * @typedef {"private" | "unlisted" | "public"} Visibility
 *
 * @typedef {object} Words
 * @property {string} [title]
 * @property {string} [description]
 * @property {string[]} [tags]
 * @property {string} [category_id]
 * @property {string} [language]
 * @property {Record<string, { title: string, description?: string } | null>} [translations]
 *
 * @typedef {object} Terms
 * @property {string} [publish_at]
 * @property {Visibility} [visibility]
 * @property {boolean} [made_for_kids]
 * @property {boolean} [ai_generated]
 */

const SOONEST = 5 * 60_000;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

/** @param {unknown} text @param {string} what @param {number} most */
function plain(text, what, most) {
  const words = String(text ?? "").trim();
  if (words.length > most) throw new Problem("too-long", `${what}은 ${most.toLocaleString("en-US")}자 이내여야 합니다(지금 ${words.length.toLocaleString("en-US")}자).`);
  if (/[<>]/.test(words)) throw new Problem("angle-brackets", `${what}에 < 와 > 기호는 쓸 수 없습니다.`);
  return words;
}

/** @param {unknown} text */
function titleOf(text) {
  const title = plain(text, "제목", 100);
  if (!title) throw new Problem("no-title", "제목이 비어 있습니다.");
  return title;
}

/** @param {unknown} text */
const descriptionOf = (text) => plain(text, "설명", 5000);

/** YouTube counts commas, and quotes around tags with spaces. @param {string[]} tags */
function tagsOf(tags) {
  const clean = [...new Set(tags.map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean))];
  const length = clean.reduce((sum, tag) => sum + tag.length + (tag.includes(" ") ? 2 : 0) + 1, -1);
  if (length > 500) throw new Problem("too-many-tags", `태그는 모두 합쳐 500자 이내여야 합니다(지금 ${length}자).`);
  if (clean.some((tag) => /[<>]/.test(tag))) throw new Problem("angle-brackets", "태그에 < 와 > 기호는 쓸 수 없습니다.");
  return clean;
}

/** @param {string} code */
function languageOf(code) {
  if (!LANGUAGE.test(code)) throw new Problem("bad-language", `언어 코드가 아닙니다: ${code.slice(0, 20)}. ko, en, ja, pt-BR처럼 적어 주세요.`);
  return code;
}

/** @param {unknown} text */
export function publishTimeOf(text) {
  const parts = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-](\d\d):\d\d)$/.exec(String(text));
  const [, year, month, day, hour, zone] = (parts ?? []).map(Number);
  const at = parts ? Date.parse(String(text)) : Number.NaN;
  if (Number.isNaN(at) || /** @type {number} */ (hour) > 23 || (zone ?? 0) > 14) throw new Problem("bad-time", "공개 시각은 2027-01-04T10:00:00+09:00처럼 시간대까지 적어 주세요.");
  // The clock would quietly make the 2nd of March out of the 30th of February.
  if (new Date(Date.UTC(/** @type {number} */ (year), /** @type {number} */ (month) - 1, day)).getUTCDate() !== day) throw new Problem("bad-time", `달력에 없는 날짜입니다: ${year}년 ${month}월 ${day}일.`);
  return Math.floor(at / 1000) * 1000;
}

/** Whether a time can still be promised. @param {number} at @param {number} now */
export function checkAhead(at, now) {
  if (at < now + SOONEST) throw new Problem("too-soon", "공개 시각은 지금부터 5분 뒤보다 늦어야 합니다.");
  if (at > now + 2 * 365 * 86_400_000) throw new Problem("too-far", "공개 시각이 2년보다 멀리 있습니다. 연도를 확인해 주세요.");
}

/** @param {Words["translations"]} given @param {string | undefined} language @param {any} [current] */
function translationsOf(given, language, current = {}) {
  if (!language) throw new Problem("no-language", "번역을 넣으려면 원래 제목의 언어(language)를 함께 알려 주세요. 예: ko");
  /** @type {Record<string, { title: string, description: string }>} */
  const all = {};
  for (const [code, words] of Object.entries(current)) all[code] = { title: String(words?.title ?? ""), description: String(words?.description ?? "") };
  for (const [code, words] of Object.entries(given ?? {})) {
    languageOf(code);
    if (words === null) delete all[code];
    else all[code] = { title: titleOf(words.title), description: descriptionOf(words.description ?? all[code]?.description) };
  }
  delete all[language];
  return all;
}

/** @param {Terms} terms @returns {{ privacyStatus: Visibility, publishAt?: string, at: number | null }} */
function visibilityOf({ publish_at, visibility }) {
  if (publish_at === undefined) return { privacyStatus: visibility ?? "private", at: null };
  if (visibility && visibility !== "private") throw new Problem("two-answers", "공개 시각을 정한 영상은 그때까지 비공개입니다. visibility를 빼 주세요.");
  const at = publishTimeOf(publish_at);
  return { privacyStatus: "private", publishAt: new Date(at).toISOString(), at };
}

/**
 * A new video. Whether its time is still ahead is for the caller to check: an order that is repeated
 * describes the same video as before, also when its time has come close.
 * @param {Words & Terms} order
 * @returns {{ resource: any, title: string, at: number | null }}
 */
export function describe(order) {
  const { at, ...privacy } = visibilityOf(order);
  const title = titleOf(order.title);
  const language = order.language === undefined ? undefined : languageOf(order.language);
  /** @type {any} */
  const resource = {
    snippet: {
      title,
      description: descriptionOf(order.description),
      tags: tagsOf(order.tags ?? []),
      categoryId: order.category_id ?? "22",
      ...(language ? { defaultLanguage: language, defaultAudioLanguage: language } : {}),
    },
    status: {
      ...privacy,
      license: "youtube",
      embeddable: true,
      publicStatsViewable: true,
      selfDeclaredMadeForKids: order.made_for_kids === true,
      containsSyntheticMedia: order.ai_generated === true,
    },
  };
  const translations = order.translations ? translationsOf(order.translations, language) : {};
  if (Object.keys(translations).length) resource.localizations = translations;
  return { resource, title, at };
}

/**
 * A change to a video. YouTube replaces whole parts, so each part that is touched is sent back in
 * full with only the wanted fields different.
 * @param {any} current The video as YouTube has it, with snippet, status and localizations.
 * @param {Words & Terms} change @param {number} now
 * @param {boolean | null} synthetic What was declared at the upload: YouTube does not tell it again.
 * @returns {{ part: string, resource: any, at: number | null | undefined }} "at" is undefined when the time stays as it was.
 */
export function amend(current, change, now, synthetic) {
  const { snippet, status } = current;
  /** @type {any} */
  const resource = { id: current.id };
  /** @type {number | null | undefined} */
  let at;

  const language = change.language === undefined ? snippet.defaultLanguage : languageOf(change.language);
  if (["title", "description", "tags", "category_id", "language"].some((name) => name in change)) {
    resource.snippet = {
      title: change.title === undefined ? snippet.title : titleOf(change.title),
      description: change.description === undefined ? (snippet.description ?? "") : descriptionOf(change.description),
      tags: change.tags === undefined ? (snippet.tags ?? []) : tagsOf(change.tags),
      categoryId: change.category_id ?? snippet.categoryId,
      ...(language ? { defaultLanguage: language } : {}),
      ...(snippet.defaultAudioLanguage ? { defaultAudioLanguage: snippet.defaultAudioLanguage } : {}),
    };
  }

  if (change.translations) {
    resource.localizations = translationsOf(change.translations, language, current.localizations);
    // Without this, YouTube refuses the first translation of a video that never named its language.
    if (!snippet.defaultLanguage && !resource.snippet) throw new Problem("no-language", "번역을 넣으려면 원래 제목의 언어(language)를 함께 알려 주세요. 예: ko");
  }

  if (["publish_at", "visibility", "made_for_kids", "ai_generated"].some((name) => name in change)) {
    const kept = { privacyStatus: status.privacyStatus, ...(status.publishAt ? { publishAt: status.publishAt } : {}) };
    let privacy = kept;
    if ("publish_at" in change || "visibility" in change) {
      const wanted = visibilityOf(change);
      at = wanted.at;
      if (at !== null) checkAhead(at, now);
      if (at !== null && status.privacyStatus !== "private") throw new Problem("already-out", "이미 공개된 영상은 예약할 수 없습니다.");
      privacy = { privacyStatus: wanted.privacyStatus, ...(wanted.publishAt ? { publishAt: wanted.publishAt } : {}) };
    }
    const declared = change.ai_generated ?? synthetic;
    const kids = change.made_for_kids ?? status.selfDeclaredMadeForKids;
    resource.status = {
      ...privacy,
      license: status.license ?? "youtube",
      embeddable: status.embeddable ?? true,
      publicStatsViewable: status.publicStatsViewable ?? true,
      ...(typeof kids === "boolean" ? { selfDeclaredMadeForKids: kids } : {}),
      ...(typeof declared === "boolean" ? { containsSyntheticMedia: declared } : {}),
    };
  }

  const part = Object.keys(resource).filter((name) => name !== "id").join(",");
  if (!part) throw new Problem("nothing-to-change", "바꿀 내용이 없습니다.");
  return { part, resource, at };
}
