import assert from "node:assert/strict";
import test from "node:test";
import { addDays, dayOf, daysBetween, HOUR, instantAt, isoWithOffset, MINUTE, offsetMinutes, sayClock, sayDay, sayDays, sayMoment, saySpan, weekdayOf } from "../../page/app/domain/time.js";

const SEOUL = "Asia/Seoul";
const NEW_YORK = "America/New_York";

test("a Seoul evening is ten in the morning in UTC", () => {
  const at = instantAt("2026-12-27", "19:00", SEOUL);
  assert.equal(new Date(at).toISOString(), "2026-12-27T10:00:00.000Z");
  assert.equal(isoWithOffset(at, SEOUL), "2026-12-27T19:00:00+09:00");
});

test("the day changes at local midnight, not at UTC midnight", () => {
  const late = Date.parse("2026-12-26T15:30:00Z");
  assert.equal(dayOf(late, SEOUL), "2026-12-27");
  assert.equal(dayOf(late, "UTC"), "2026-12-26");
});

test("wall clock times survive a change of offset", () => {
  // Clocks in New York go forward on 14 March 2027 and back on 7 November 2027.
  for (const day of ["2027-03-13", "2027-03-14", "2027-03-15", "2027-11-06", "2027-11-07", "2027-11-08"]) {
    const at = instantAt(day, "19:00", NEW_YORK);
    assert.equal(dayOf(at, NEW_YORK), day);
    assert.match(isoWithOffset(at, NEW_YORK), /T19:00:00-0[45]:00$/);
  }
  assert.equal(offsetMinutes(Date.parse("2027-01-10T12:00:00Z"), NEW_YORK), -300);
  assert.equal(offsetMinutes(Date.parse("2027-07-10T12:00:00Z"), NEW_YORK), -240);
});

test("zones with half hours keep their sign", () => {
  assert.equal(isoWithOffset(Date.parse("2026-12-27T00:00:00Z"), "Asia/Kolkata"), "2026-12-27T05:30:00+05:30");
  assert.equal(isoWithOffset(Date.parse("2026-12-27T00:00:00Z"), "America/St_Johns"), "2026-12-26T20:30:00-03:30");
});

test("day arithmetic crosses months, years and leap days", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(daysBetween("2026-12-27", "2027-01-03"), 7);
  assert.equal(weekdayOf("2026-12-27"), 0);
});

test("moments are said the way people say them", () => {
  const now = Date.parse("2026-12-27T01:05:00+09:00");
  assert.equal(sayMoment(instantAt("2026-12-27", "19:00", SEOUL), SEOUL, now), "오늘 오후 7:00");
  assert.equal(sayMoment(instantAt("2026-12-28", "00:30", SEOUL), SEOUL, now), "내일 오전 12:30");
  assert.equal(sayDay("2026-12-29", "2026-12-27"), "12월 29일(화)");
  assert.equal(sayClock(instantAt("2026-12-27", "12:05", SEOUL), SEOUL), "오후 12:05");
  assert.equal(saySpan(17 * HOUR + 55 * MINUTE), "17시간 55분");
  assert.equal(saySpan(76 * HOUR), "3일 4시간");
  assert.equal(saySpan(-5), "0분");
  assert.equal(sayDays([5, 1, 3]), "월·수·금");
  assert.equal(sayDays([0, 1, 2, 3, 4, 5, 6]), "매일");
});
