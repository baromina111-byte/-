/**
 * Reads and writes the record sheets that the scheduled tasks share with this page. Columns:
 * A number, B date, C topic, D facts, E title, F links, G post id, H status, I sources, J figures.
 */

/** @import { Video, VideoState } from "./types.js" */

export const STATUS = {
  working: "앱에서 예약 중",
  scheduled: "공개 예약",
  published: "공개 완료",
  held: "보류",
  waiting: "영상 완성(올려 대기)",
  draft: "초안(올려 대기)",
  note: "메모(영상 아님)",
};

/** @param {string} status @returns {VideoState} */
export function stateOf(status) {
  const text = status.trim();
  if (text === STATUS.waiting || text === STATUS.draft || text.includes("채널 미연결")) return "waiting";
  if (text.startsWith(STATUS.working)) return "working";
  if (text === STATUS.scheduled) return "scheduled";
  if (text === STATUS.published) return "published";
  if (text === STATUS.held) return "held";
  return "other";
}

/** @param {string | undefined} link @returns {string | null} */
export function fileIdOf(link) {
  const match = link?.match(/\/d\/([\w-]{10,})/) ?? link?.match(/[?&]id=([\w-]{10,})/);
  return match?.[1] ?? null;
}

/**
 * The links cell holds "영상 <link> / 썸네일 <link> / 제목·설명·태그 <link>", or a bare video link.
 * Links marked as an earlier version are skipped.
 * @param {string} cell
 */
export function readLinks(cell) {
  /** @type {{ fileId: string | null, thumbId: string | null, kitId: string | null }} */
  const links = { fileId: null, thumbId: null, kitId: null };
  for (const part of cell.split(/\s+\/\s+/)) {
    const url = part.match(/https?:\/\/\S+/)?.[0];
    if (!url) continue;
    const label = part.replace(url, "").trim();
    if (label.includes("이전본")) continue;
    if (label.includes("썸네일")) links.thumbId ??= fileIdOf(url);
    else if (label.includes("제목") || label.includes("태그")) links.kitId ??= fileIdOf(url);
    else links.fileId ??= fileIdOf(url);
  }
  return links;
}

/** @param {string} cell @returns {Video["posted"]} */
export function readPosted(cell) {
  const match = cell.trim().match(/^(buffer|youtube):(\S+)$/);
  if (!match) return null;
  return { kind: match[1] === "buffer" ? "buffer" : "youtube", id: match[2] ?? "" };
}

/**
 * @param {unknown} values The sheet's rows, header first.
 * @param {string} channelId
 * @returns {Video[]}
 */
export function readRows(values, channelId) {
  if (!Array.isArray(values)) return [];
  /** @type {Video[]} */
  const videos = [];
  values.forEach((cells, index) => {
    if (index === 0 || !Array.isArray(cells)) return;
    const cell = (/** @type {number} */ i) => String(cells[i] ?? "").trim();
    const number = cell(0);
    if (!/^\d+$/.test(number)) return;
    const status = cell(7);
    videos.push({
      key: `${channelId}:${number}`,
      channelId,
      row: index + 1,
      number,
      date: cell(1),
      topic: cell(2),
      facts: cell(3),
      title: cell(4),
      ...readLinks(cell(5)),
      posted: readPosted(cell(6)),
      status,
      state: stateOf(status),
      sources: cell(8),
    });
  });
  return videos;
}

const HEADING = /^\s*(?:[[【(]\s*(제목|설명|태그|설정)\s*[\]】)]|(제목|설명|태그|설정)\s*:)\s*(.*)$/;

/**
 * The text file that comes with a video: [제목], [설명], [태그], [설정].
 * @param {string} text
 */
export function readKit(text) {
  /** @type {Record<string, string[]>} */
  const parts = {};
  let current = "";
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = line.match(HEADING);
    if (heading) {
      current = heading[1] ?? heading[2] ?? "";
      parts[current] = heading[3] ? [heading[3]] : [];
    } else if (current) {
      parts[current]?.push(line.trimEnd());
    }
  }
  const part = (/** @type {string} */ name) => (parts[name] ?? []).join("\n").trim();
  return {
    title: part("제목").split("\n")[0]?.trim() ?? "",
    description: part("설명"),
    tags: part("태그").split(/[,\n]/).map((tag) => tag.trim()).filter(Boolean),
  };
}

/**
 * The video id in anything a person may paste: a watch, Shorts, short or Studio link, or the id.
 * @param {string} text @returns {string | null}
 */
export function readYoutubeId(text) {
  const clean = text.trim();
  if (/^[\w-]{11}$/.test(clean)) return clean;
  const match = clean.match(/(?:youtu\.be\/|\/shorts\/|\/video\/|\/live\/|\/embed\/|[?&]v=)([\w-]{11})(?![\w-])/);
  return match && /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//.test(clean) ? (match[1] ?? null) : null;
}

/** Drive hands text back as Markdown; this gives the plain words. @param {string} text */
export function plainFromMarkdown(text) {
  return text.replace(/ {2,}$/gm, "").replace(/\\([\\`*_{}[\]()#+\-.!<>~|])/g, "$1");
}

/**
 * A description made only from what the sheet says, for videos without a text file.
 * @param {Pick<Video, "topic" | "sources">} video
 */
export function plainDescription({ topic, sources }) {
  const list = sources.split(/\s*[;·]\s*|\s+\/\s+/).map((source) => source.trim()).filter(Boolean);
  return [topic, list.length ? `출처\n${list.join("\n")}` : ""].filter(Boolean).join("\n\n");
}
