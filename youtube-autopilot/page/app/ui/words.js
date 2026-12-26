/** What the page says in its headings, worked out from what it knows. No markup here. */
import { clockOf, DAY, dayOf, daysBetween, sayDay, sayMoment, saySpan, weekdayName, weekdayOf } from "../domain/time.js";
import { sayCount, sayTimes, shownTitle } from "../domain/text.js";

/** @import { Todo } from "../domain/todo.js" */
/** @import { Post, Video } from "../domain/types.js" */
/** @import { Task } from "../connectors/tasks.js" */

/** @param {Todo[]} todos @param {Todo["kind"]} kind */
const count = (todos, kind) => todos.filter((todo) => todo.kind === kind).length;

/**
 * The finding at the top of the first view.
 * @param {{ todos: Todo[], upcoming: Post[], now: number }} state
 * @returns {{ title: string, text: string }}
 */
export function todayHeadline({ todos, upcoming, now }) {
  const alarms = todos.filter((todo) => todo.tone === "alarm");
  const [first] = alarms;
  if (first) {
    const more = alarms.length > 1 ? ` 급한 일이 ${alarms.length - 1}가지 더 있습니다.` : "";
    const failed = count(todos, "failed");
    if (first.kind === "failed") return { title: `영상 ${failed}편이 올라가지 못했습니다`, text: "시각을 다시 정하면 그대로 다시 예약됩니다." };
    if (first.kind === "job") return { title: "예약이 중간에 멈췄습니다", text: `${first.detail}${more}` };
    if (first.kind === "lost") return { title: first.title, text: `${first.detail}${more}` };
    return { title: "자동 작업이 실패했습니다", text: `아래에서 확인해 주세요.${more}` };
  }
  const approve = count(todos, "approve");
  if (approve) return { title: `승인할 영상이 ${approve}편 있습니다`, text: "누르면 제목과 설명을 검사하고 비어 있는 시각에 넣어 드립니다." };
  const asks = todos.filter((todo) => todo.tone === "ask").length;
  if (asks) return { title: `확인할 일이 ${asks}가지 있습니다`, text: "예약은 그대로 진행됩니다." };
  const week = upcoming.filter((post) => post.at - now < 7 * DAY).length;
  return week
    ? { title: todos.length ? "급한 일은 없습니다" : "지금은 할 일이 없습니다", text: `앞으로 7일 동안 영상 ${week}편이 저절로 올라갑니다.` }
    : { title: "예약된 영상이 없습니다", text: "새 영상을 예약하면 정한 시각에 저절로 올라갑니다." };
}

/** "17시간 뒤", or nothing once it is more than a day away. @param {number} at @param {number} now */
export function sayAhead(at, now) {
  const left = at - now;
  if (left < 60_000) return "곧 올라감";
  if (left >= DAY) return "";
  return `${left < 3_600_000 ? saySpan(left) : `${Math.round(left / 3_600_000)}시간`} 뒤`;
}

/** "오늘", "내일", "화요일", "1월 5일" @param {number} at @param {string} zone @param {number} now */
export function sayNearDay(at, zone, now) {
  const [day, today] = [dayOf(at, zone), dayOf(now, zone)];
  const away = daysBetween(today, day);
  if (away > 1 && away < 7) return `${weekdayName(weekdayOf(day))}요일`;
  return sayDay(day, today).replace(/\(.\)$/, "");
}

/**
 * @param {{ videos: number, views: number, before: number, change: number | null }} week
 * @returns {{ title: string, text: string }}
 */
export function weekHeadline({ videos, views, before, change }) {
  if (!videos) return { title: "최근 7일에 올라간 영상이 없습니다", text: "영상이 올라가면 다음 날부터 숫자가 모입니다." };
  const title = `최근 7일 영상 ${videos}편이 ${sayCount(views)}번 재생됐습니다`;
  if (change === null) return { title, text: "그 전 7일은 비교할 영상이 없습니다." };
  if (change > 1.5) return { title, text: `그 전 7일 ${sayCount(before)}번의 ${sayTimes(change + 1)}입니다.` };
  const percent = Math.round(Math.abs(change) * 100);
  if (percent < 3) return { title, text: `그 전 7일의 ${sayCount(before)}번과 비슷합니다.` };
  return { title, text: `그 전 7일의 ${sayCount(before)}번보다 ${percent}% ${change > 0 ? "늘었습니다" : "줄었습니다"}.` };
}

/** @param {Task[]} tasks @param {string} zone @param {number} now */
export function tasksHeadline(tasks, zone, now) {
  if (!tasks.length) return { title: "연결된 자동 작업이 없습니다", text: "" };
  const on = tasks.filter((task) => task.on);
  const failed = on.filter((task) => task.result === "failed").length;
  const next = on.filter((task) => task.next !== null && task.next > now).sort((a, b) => (a.next ?? 0) - (b.next ?? 0))[0];
  const title = failed ? `자동 작업 ${failed}개가 실패했습니다` : on.length === tasks.length ? `자동 작업 ${on.length}개가 돌고 있습니다` : `자동 작업 ${tasks.length}개 중 ${on.length}개가 켜져 있습니다`;
  return { title, text: next?.next ? `다음은 ${sayMoment(next.next, zone, now)}, ${next.name}입니다.` : "" };
}

/** @param {number} at @param {string} zone @param {number} now */
export const sayAge = (at, zone, now) => {
  const age = now - at;
  if (age < 90_000) return "방금 확인";
  if (age < DAY / 2) return `${saySpan(Math.round(age / (age < 3_600_000 ? 60_000 : 3_600_000)) * (age < 3_600_000 ? 60_000 : 3_600_000))} 전 확인`;
  return `${dayOf(at, zone).slice(5).replace("-", "/")} ${clockOf(at, zone)} 확인`;
};

/** How often the page looks by itself, for the end of a sentence: "약 1시간마다". @param {number} pace */
export function sayPace(pace) {
  const step = pace < 50 * 60_000 ? 5 * 60_000 : 3_600_000;
  return `약 ${saySpan(Math.max(1, Math.round(pace / step)) * step)}마다`;
}

/** A letter or two for the channel's round mark. @param {{ short: string, name: string }} channel */
export function markOf({ short, name }) {
  const word = (short || name).trim();
  return /^[A-Za-z]{2}/.test(word) ? word.slice(0, 2).toUpperCase() : (([...word][0] ?? "?").toUpperCase());
}

/** @param {Post | Video} item */
export const titleOf = (item) => shownTitle(item.title, "text" in item ? item.text : item.topic);
