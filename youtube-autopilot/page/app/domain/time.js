/** Wall-clock arithmetic for one named time zone. Days are "2026-12-27", instants are epoch ms. */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/** @param {string} zone */
function formatterFor(zone) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** @param {number} at @param {string} zone */
export function wallClock(at, zone) {
  /** @type {Record<string, number>} */
  const parts = {};
  for (const { type, value } of formatterFor(zone).formatToParts(at)) {
    if (type !== "literal") parts[type] = Number(value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

/** Minutes the zone is ahead of UTC at that instant. @param {number} at @param {string} zone */
export function offsetMinutes(at, zone) {
  const w = wallClock(at, zone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / MINUTE);
}

/** @param {number} n */
const two = (n) => String(n).padStart(2, "0");

/** @param {number} at @param {string} zone */
export function dayOf(at, zone) {
  const w = wallClock(at, zone);
  return `${w.year}-${two(w.month)}-${two(w.day)}`;
}

/** "19:00" @param {number} at @param {string} zone */
export function clockOf(at, zone) {
  const w = wallClock(at, zone);
  return `${two(w.hour)}:${two(w.minute)}`;
}

/** @param {string} day */
function dayNumber(day) {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}

/** @param {string} day @param {number} count */
export function addDays(day, count) {
  return new Date((dayNumber(day) + count) * DAY).toISOString().slice(0, 10);
}

/** Days from a to b. @param {string} a @param {string} b */
export function daysBetween(a, b) {
  return dayNumber(b) - dayNumber(a);
}

/** 0 = Sunday. @param {string} day */
export function weekdayOf(day) {
  return new Date(dayNumber(day) * DAY).getUTCDay();
}

/** @param {number} weekday */
export function weekdayName(weekday) {
  return WEEKDAYS[weekday] ?? "";
}

/**
 * The instant at which the zone's clocks show `clock` on `day`. A second pass settles days on
 * which the offset changes.
 * @param {string} day @param {string} clock @param {string} zone
 */
export function instantAt(day, clock, zone) {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  const asUtc = Date.UTC(y, m - 1, d, hour, minute);
  const first = asUtc - offsetMinutes(asUtc, zone) * MINUTE;
  return asUtc - offsetMinutes(first, zone) * MINUTE;
}

/** ISO 8601 with the zone's offset, the form Buffer asks for. @param {number} at @param {string} zone */
export function isoWithOffset(at, zone) {
  const offset = offsetMinutes(at, zone);
  const local = new Date(at + offset * MINUTE).toISOString().slice(0, 19);
  const size = Math.abs(offset);
  return `${local}${offset < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** "오후 7:00" @param {number} at @param {string} zone */
export function sayClock(at, zone) {
  const { hour, minute } = wallClock(at, zone);
  const half = hour < 12 ? "오전" : "오후";
  return `${half} ${hour % 12 === 0 ? 12 : hour % 12}:${two(minute)}`;
}

/** "오늘", "내일", "12월 29일(화)" @param {string} day @param {string} today */
export function sayDay(day, today) {
  const away = daysBetween(today, day);
  if (away === 0) return "오늘";
  if (away === 1) return "내일";
  if (away === -1) return "어제";
  const [, m = 1, d = 1] = day.split("-").map(Number);
  return `${m}월 ${d}일(${weekdayName(weekdayOf(day))})`;
}

/** "내일 오후 7:00" @param {number} at @param {string} zone @param {number} now */
export function sayMoment(at, zone, now) {
  return `${sayDay(dayOf(at, zone), dayOf(now, zone))} ${sayClock(at, zone)}`;
}

/** "17시간 55분", "3일 4시간" @param {number} span */
export function saySpan(span) {
  const minutes = Math.max(0, Math.round(span / MINUTE));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}일 ${hours % 24}시간` : `${days}일`;
}

/** "매일", "월·수·금" with Monday first. @param {number[]} days */
export function sayDays(days) {
  const set = new Set(days);
  if (set.size === 7) return "매일";
  if (set.size === 0) return "정하지 않음";
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => set.has(d)).map(weekdayName).join("·");
}
