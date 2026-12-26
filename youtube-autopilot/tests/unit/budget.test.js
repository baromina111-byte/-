import assert from "node:assert/strict";
import test from "node:test";
import { paceOf, readBudget, restOf, shortageOf } from "../../page/app/domain/budget.js";
import { DAY, HOUR, MINUTE } from "../../page/app/domain/time.js";
import { sayPace } from "../../page/app/ui/words.js";

const NOW = Date.parse("2026-12-27T02:00:00+09:00");
/** @param {number} quarter @param {number} day @param {number} month @param {number} [days] */
const budget = (quarter, day, month, days = 26) => ({ at: NOW, windows: [{ left: quarter, until: NOW + 15 * MINUTE }, { left: day, until: NOW + 15 * HOUR }, { left: month, until: NOW + days * DAY }] });

test("the count is read from whichever answer carries it", () => {
  const found = readBudget([{ edges: [] }, { rateLimit: [{ remaining: 149, resetSeconds: 900 }, { remaining: -2, resetSeconds: 60 }, { remaining: "many" }] }], NOW);
  assert.deepEqual(found, { at: NOW, windows: [{ left: 149, until: NOW + 15 * MINUTE }, { left: 0, until: NOW + MINUTE }] });
  assert.equal(readBudget([null, [], "words", { rateLimit: [] }, { rateLimit: "none" }], NOW), null);
});

test("the page looks less often the less is left", () => {
  assert.equal(paceOf(null, NOW), 10 * MINUTE);
  assert.equal(paceOf(budget(149, 599, 30_000), NOW), 10 * MINUTE);
  const usual = paceOf(budget(149, 557, 2856), NOW) ?? 0;
  assert.ok(usual > 50 * MINUTE && usual < 55 * MINUTE);
  assert.equal(sayPace(usual), "약 1시간마다");
  assert.equal(sayPace(11 * MINUTE), "약 10분마다");
  assert.ok((paceOf(budget(149, 557, 1000), NOW) ?? 0) > 2 * HOUR);
  assert.equal(paceOf(budget(149, 557, 100), NOW), null);
  assert.equal(paceOf(budget(149, 0, 2856), NOW), null);
  assert.equal(paceOf(budget(0, 557, 30_000), NOW + 16 * MINUTE), 10 * MINUTE, "a window that has ended counts no more");
});

test("a page that never closes leaves enough for everyone else", () => {
  const [until, tasksADay] = [NOW + 30 * DAY, 60];
  let [at, left, looks] = [NOW, 3000, 0];
  while (at < until) {
    const pace = paceOf({ at, windows: [{ left, until }] }, at) ?? HOUR;
    if (paceOf({ at, windows: [{ left, until }] }, at) !== null) {
      looks += 1;
      left -= 1;
    }
    left -= (tasksADay * pace) / DAY;
    at += pace;
  }
  assert.ok(left > 0, `${Math.round(left)} left`);
  assert.ok(looks > 300, `${looks} looks`);
});

test("only a lasting shortage is worth a word", () => {
  assert.equal(shortageOf(null, NOW), null);
  assert.equal(shortageOf(budget(0, 557, 2856), NOW), null, "a quarter of an hour passes by itself");
  assert.deepEqual(shortageOf(budget(9, 0, 2856), NOW), { left: 0, until: NOW + 15 * HOUR });
  assert.deepEqual(shortageOf(budget(9, 90, 240), NOW), { left: 240, until: NOW + 26 * DAY });
  assert.equal(shortageOf(budget(9, 90, 240, 1), NOW), null, "it is refilled tomorrow");
  assert.equal(restOf(budget(9, 90, 240), NOW + 27 * DAY), null);
});
