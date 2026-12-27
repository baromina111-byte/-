/** Claude's scheduled tasks: the makers and the daily approval that run without this page. */
import { ConnectorError, pick } from "./call.js";

/** @import { Caller } from "./call.js" */

const SERVER = "Claude Code Remote";

/**
 * @typedef {object} Task
 * @property {string} id
 * @property {string} name
 * @property {boolean} on
 * @property {string} schedule   "월·수·금 07:23"
 * @property {number | null} next
 * @property {number | null} last
 * @property {"ok" | "failed" | "unknown"} result
 */

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];

/** Says a weekly or daily cron line in words. @param {string} cron */
export function sayCron(cron) {
  const fields = cron.replace(/^CRON_TZ=\S+\s+/, "").trim().split(/\s+/);
  const [minute = "", hour = "", dayOfMonth = "", month = "", weekday = ""] = fields;
  if (fields.length !== 5 || dayOfMonth !== "*" || month !== "*" || !/^\d+$/.test(minute) || !/^[\d,]+$/.test(hour)) return "";
  const times = hour.split(",").map((h) => `${h.padStart(2, "0")}:${minute.padStart(2, "0")}`).join(", ");
  if (weekday === "*") return `매일 ${times}`;
  if (!/^[\d,]+$/.test(weekday)) return "";
  return `${weekday.split(",").map((d) => DAY_NAMES[Number(d) % 7] ?? "").join("·")} ${times}`;
}

/** @param {any} entry @returns {Task} */
export function readTask(entry) {
  const status = String(entry.last_run?.status ?? "");
  return {
    id: String(entry.id),
    name: String(entry.name ?? ""),
    on: entry.enabled === true,
    schedule: sayCron(String(entry.cron_expression ?? "")),
    next: entry.enabled === true ? Date.parse(entry.next_run_at ?? "") || null : null,
    last: Date.parse(entry.last_fired_at ?? "") || null,
    result: status.endsWith("SUCCEEDED") ? "ok" : status.endsWith("FAILED") ? "failed" : "unknown",
  };
}

/** @typedef {ReturnType<typeof createTasks>} Tasks */

/** @param {Caller} call */
export function createTasks(call) {
  return {
    server: SERVER,

    /**
     * Looks up the given tasks. The list is long and comes in pages, so reading stops as soon as
     * all of them are found. Each task carries its whole text; when a page of them is too large to
     * be passed on, smaller pages are asked for.
     * @param {string[]} ids @param {{ refresh?: boolean }} [options]
     * @returns {Promise<Map<string, Task>>}
     */
    async find(ids, { refresh = false } = {}) {
      const wanted = new Set(ids);
      /** @type {Map<string, Task>} */
      const found = new Map();
      /** @type {string | undefined} */
      let cursor;
      let size = 10;
      for (let page = 0; page < 24 && found.size < wanted.size; page += 1) {
        const input = { limit: size, ...(cursor ? { cursor } : {}) };
        let result;
        try {
          result = await call.read(SERVER, "list_triggers", input, { fresh: 600_000, keep: 86_400_000, refresh });
        } catch (error) {
          if (!(error instanceof ConnectorError) || error.code !== "response_too_large" || size === 1) throw error;
          size = Math.max(1, Math.floor(size / 3));
          continue;
        }
        const answer = /** @type {any} */ (pick(result, (value) => Array.isArray(value.data), SERVER));
        for (const entry of answer.data) if (wanted.has(entry?.id)) found.set(entry.id, readTask(entry));
        if (!answer.has_more || !answer.next_cursor) break;
        cursor = String(answer.next_cursor);
      }
      return found;
    },

    /** @param {string} id @param {boolean} on */
    async turn(id, on) {
      await call.write(SERVER, "update_trigger", { trigger_id: id, enabled: on });
      await call.forget(SERVER, "list_triggers");
    },

    /** @param {string} id */
    async runNow(id) {
      await call.write(SERVER, "fire_trigger", { trigger_id: id });
    },
  };
}
