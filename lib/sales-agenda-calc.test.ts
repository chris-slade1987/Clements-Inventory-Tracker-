// Weekly Sales Director agenda — calculation tests.
// Run: npx tsx --test lib/sales-agenda-calc.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agendaWindows, currentWeekKey, cutoffForWeek, dealStats, dedupeDeals, repDealMetrics, teamRollup, reversedSince, goalLine, ok, untracked, type DealIn,
} from "./sales-agenda-calc";

const deal = (p: Partial<DealIn> & { id: string }): DealIn => ({
  externalId: p.id, advisorEmployeeId: "a1", advisorName: "Rep", stage: "closed", value: 0, oneTimeValue: null, recurringAnnualValue: null,
  createdAt: new Date("2026-12-02T15:00:00Z"), wonAt: null, sourceUpdatedAt: null, expiresAt: null, channel: "referral", provided: false, customer: null, ...p,
});

test("outlier example: nine $1,000 + one $20,000", () => {
  const deals = [...Array.from({ length: 9 }, (_, i) => ({ id: `d${i}`, value: 1000 })), { id: "big", value: 20000 }];
  const s = dealStats(deals);
  assert.equal(s.n, 10);
  assert.equal(s.total, 29000);
  assert.equal(s.mean, 2900);
  assert.equal(s.median, 1000);
  assert.equal(s.largest?.value, 20000);
  assert.equal(Math.round((s.largestShare ?? 0) * 100), 69);
  assert.equal(s.meanExLargest, 1000);
});

test("mean excluding largest only with at least two deals", () => {
  assert.equal(dealStats([{ id: "x", value: 500 }]).meanExLargest, null);
  assert.equal(dealStats([]).mean, null);
});

test("Thursday 7:00 AM ET cutoff, DST-correct, and before-7 rolls back a week", () => {
  assert.equal(cutoffForWeek("2026-12-03").toISOString(), "2026-12-03T12:00:00.000Z"); // EST
  assert.equal(cutoffForWeek("2026-07-02").toISOString(), "2026-07-02T11:00:00.000Z"); // EDT
  assert.equal(currentWeekKey(new Date("2026-12-03T11:59:00Z")), "2026-11-26"); // 6:59 AM ET Thu
  assert.equal(currentWeekKey(new Date("2026-12-03T12:00:00Z")), "2026-12-03"); // 7:00 AM ET Thu
  assert.equal(currentWeekKey(new Date("2026-12-07T15:00:00Z")), "2026-12-03"); // Monday
});

test("month boundary: MTD starts at midnight ET on the 1st; week window flagged as crossing", () => {
  const w = agendaWindows("2026-12-03");
  assert.equal(w.periodKey, "2026-12");
  assert.equal(w.monthStartAt.toISOString(), "2026-12-01T05:00:00.000Z");
  assert.equal(w.priorCutoffAt.toISOString(), "2026-11-26T12:00:00.000Z");
  assert.equal(w.weekCrossesMonth, true);
  assert.equal(agendaWindows("2026-12-10").weekCrossesMonth, false);
  // A deal won at 11:30 PM ET on Nov 30 is November, not December.
  const m = repDealMetrics([deal({ id: "nov", value: 900, wonAt: new Date("2026-12-01T04:30:00Z") }), deal({ id: "dec", value: 400, wonAt: new Date("2026-12-01T05:00:00Z") })], w);
  assert.equal(m.wins, 1);
  assert.equal(m.booked.total, 400);
  assert.equal(m.week.wins, 2); // both are inside the since-last-Thursday window
});

test("a deal synced twice counts once", () => {
  const a = deal({ id: "r1", externalId: "SL-1", value: 1000, wonAt: new Date("2026-12-02T15:00:00Z"), sourceUpdatedAt: new Date("2026-12-02T15:00:00Z") });
  const b = deal({ id: "r2", externalId: "SL-1", value: 1000, wonAt: new Date("2026-12-02T15:00:00Z"), sourceUpdatedAt: new Date("2026-12-02T16:00:00Z") });
  assert.equal(dedupeDeals([a, b]).length, 1);
  assert.equal(repDealMetrics(dedupeDeals([a, b]), agendaWindows("2026-12-03")).booked.total, 1000);
});

test("missing amounts are 'not tracked', not zero; no deals is a real zero", () => {
  const w = agendaWindows("2026-12-10");
  const none = repDealMetrics([], w);
  assert.deepEqual(none.recurringAnnual, ok(0));
  const m = repDealMetrics([deal({ id: "x", value: 1200, wonAt: new Date("2026-12-04T15:00:00Z") })], w);
  assert.equal(m.recurringAnnual.s, "untracked");
  assert.equal(m.recurringAnnual.v, null);
  const part = repDealMetrics([
    deal({ id: "x", value: 1200, wonAt: new Date("2026-12-04T15:00:00Z"), recurringAnnualValue: 960 }),
    deal({ id: "y", value: 800, wonAt: new Date("2026-12-04T15:00:00Z") }),
  ], w);
  assert.equal(part.recurringAnnual.v, 960);
  assert.match(part.recurringAnnual.note ?? "", /1 of 2/);
});

test("close rate = won ÷ leads run, with the counts behind it", () => {
  const w = agendaWindows("2026-12-10");
  const m = repDealMetrics([
    deal({ id: "1", stage: "closed", createdAt: new Date("2026-12-02T15:00:00Z"), wonAt: new Date("2026-12-05T15:00:00Z"), value: 100 }),
    deal({ id: "2", stage: "lost", createdAt: new Date("2026-12-02T15:00:00Z"), sourceUpdatedAt: new Date("2026-12-06T15:00:00Z") }),
    deal({ id: "3", stage: "proposal", createdAt: new Date("2026-12-03T15:00:00Z") }),
    deal({ id: "4", stage: "lead", createdAt: new Date("2026-12-04T15:00:00Z") }),
  ], w);
  assert.equal(m.leadsRun, 4);
  assert.equal(m.cohortWins, 1);
  assert.equal(m.closeRate, 0.25);
  assert.equal(m.losses, 1);
  assert.equal(m.pipeline.count, 2);
});

test("won deal without a signed date falls back and is counted as a fallback", () => {
  const m = repDealMetrics([deal({ id: "f", value: 300, sourceUpdatedAt: new Date("2026-12-05T15:00:00Z") })], agendaWindows("2026-12-10"));
  assert.equal(m.wins, 1);
  assert.equal(m.wonDateFallbacks, 1);
});

test("team rollup recomputes rates and averages from pooled deals", () => {
  const w = agendaWindows("2026-12-10");
  const a = repDealMetrics([deal({ id: "a1", value: 1000, wonAt: new Date("2026-12-04T15:00:00Z") })], w);
  const b = repDealMetrics([
    deal({ id: "b1", value: 3000, wonAt: new Date("2026-12-04T15:00:00Z") }),
    deal({ id: "b2", value: 5000, wonAt: new Date("2026-12-04T15:00:00Z") }),
  ], w);
  const t = teamRollup([a, b]);
  assert.equal(t.booked.total, 9000);
  assert.equal(t.booked.n, 3);
  assert.equal(t.booked.mean, 3000); // pooled, not the average of rep means (2000)
  assert.equal(t.booked.median, 3000);
});

test("reversals: won last snapshot, no longer won now", () => {
  assert.deepEqual(reversedSince(["a", "b"], [deal({ id: "a" }), deal({ id: "b", stage: "lost" })]), ["b"]);
});

test("goal line distinguishes no target, not tracked and a real zero", () => {
  assert.equal(goalLine(null, ok(0)).target.s, "notarget");
  assert.equal(goalLine(5000, untracked()).gap.s, "untracked");
  const g = goalLine(5000, ok(0));
  assert.equal(g.gap.v, 5000);
  assert.equal(g.pct, 0);
});
