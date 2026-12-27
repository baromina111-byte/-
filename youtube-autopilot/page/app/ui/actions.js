/** The one thing that helps with each entry of the to-do list, used by the list and the top band. */
import { STUDIO_PAGE } from "../connectors/youtube.js";
import { plainDescription } from "../domain/record.js";
import { emptyDraft } from "./kit.js";

/** @import { Todo } from "../domain/todo.js" */
/** @import { Video } from "../domain/types.js" */
/** @import { Tools } from "./kit.js" */

export const BUFFER_PAGE = "https://publish.buffer.com";

/** @param {Tools} tools @param {Partial<import("./kit.js").Draft>} [start] */
export function startDraft({ ui }, start = {}) {
  ui.draft.value = { ...emptyDraft(), ...start };
  ui.close();
  ui.go("new");
}

/**
 * @param {Todo} todo @param {Tools} tools
 * @returns {{ label: string, run?: () => unknown, href?: string }}
 */
export function helpFor(todo, tools) {
  const { store, service, ui } = tools;
  const isDirect = store.channelById.value.get(todo.channelId)?.route === "youtube";
  const video = todo.videoKey ? store.videos.value.find((item) => item.key === todo.videoKey) : undefined;
  switch (todo.kind) {
    case "failed": {
      // YouTube has refused the film itself, so another time would not help.
      const post = store.posts.value.find((item) => item.id === todo.postId);
      if (post?.via === "youtube" && post.link) return { label: "스튜디오에서 보기", href: post.link };
      return { label: "다시 예약하기", run: () => ui.open({ kind: "post", id: todo.postId ?? "", part: "time" }) };
    }
    case "job":
      return { label: "이어서 하기", run: () => ui.open({ kind: "job", id: todo.jobId ?? "" }) };
    case "lost":
      return isDirect ? { label: "설정 페이지 열기", href: STUDIO_PAGE } : { label: "Buffer 열기", href: BUFFER_PAGE };
    case "paused":
      return { label: "설정 페이지 열기", href: STUDIO_PAGE };
    case "gone":
      return {
        label: "앱에서 빼기",
        run: async () => {
          await service.automation.hide(todo.channelId, true);
          ui.tell("앱에서 뺐습니다. 기록 시트와 유튜브 채널은 그대로입니다.", { label: "되돌리기", run: () => service.automation.hide(todo.channelId, false) });
        },
      };
    case "left":
      return {
        label: "대기로 되돌리기",
        run: async () => {
          if (video) await service.records.release(video);
          ui.tell("승인 기다림으로 되돌렸습니다.");
        },
      };
    case "approve":
      return { label: store.channelById.value.get(todo.channelId)?.route === "studio" ? "올리기" : "예약하기", run: () => startDraft(tools, { videoKey: todo.videoKey ?? null, channelId: todo.channelId }) };
    case "clash":
      return { label: "시각 바꾸기", run: () => ui.open({ kind: "post", id: todo.postId ?? "", part: "time" }) };
    case "fix":
      return { label: "고치기", run: () => ui.open({ kind: "post", id: todo.postId ?? "", part: "words" }) };
    case "draft":
      return { label: "시각 정하기", run: () => ui.open({ kind: "post", id: todo.postId ?? "", part: "time" }) };
    case "thin":
      return { label: "영상 예약", run: () => startDraft(tools, { channelId: todo.channelId }) };
    case "task":
    case "requests":
      return { label: "자동 화면 보기", run: () => ui.go("auto") };
  }
}

/** Title and description for a waiting video: its text file, or else what the sheet says. @param {Tools} tools @param {Video} video */
export async function wordsFor({ service }, video) {
  let kit = { title: "", description: "" };
  let found = false;
  if (video.kitId) {
    try {
      kit = await service.drive.kit(video.kitId);
      found = Boolean(kit.description);
    } catch {
      // The sheet's own words stand in.
    }
  }
  return { title: video.title || kit.title || video.topic, text: kit.description || plainDescription(video), found };
}
