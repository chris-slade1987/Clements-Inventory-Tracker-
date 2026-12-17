// Deadline urgency grading (COO 2026-12-17).
// Run: npx tsx --test lib/urgency.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { attentionUrgency, computeUrgency, compareUrgency, dueDayOf, isPressing, startOfEtMonth } from "./urgency";

// Noon ET on a given December 2026 day (EST = UTC-5).
const etNoon = (m: number, d: number, y = 2026) => new Date(Date.UTC(y, m - 1, d, 17, 0, 0));
const dateOnly = (m: number, d: number, y = 2026) => new Date(Date.UTC(y, m - 1, d));

test("COO example: 2nd of the month, due the 30th → on track, calm label", () => {
  const u = computeUrgency({ due: dateOnly(12, 30), start: dateOnly(12, 1), now: etNoon(12, 2) });
  assert.equal(u.level, "on_track");
  assert.equal(u.daysLeft, 28);
  assert.equal(u.label, "Due in 28 days · Dec 30");
  assert.equal(u.shortLabel, "28 days left");
  assert.ok(u.elapsed! > 0 && u.elapsed! < 0.1, `elapsed ${u.elapsed}`);
  assert.equal(u.windowInferred, false);
});

test("same duty late in the month escalates: upcoming → due soon → today → overdue", () => {
  const due = dateOnly(12, 30), start = dateOnly(12, 1);
  assert.equal(computeUrgency({ due, start, now: etNoon(12, 17) }).level, "upcoming"); // past half the window
  assert.equal(computeUrgency({ due, start, now: etNoon(12, 25) }).level, "due_soon"); // last 20% of the window
  assert.equal(computeUrgency({ due, start, now: etNoon(12, 28) }).level, "due_soon"); // ≤3 days
  const today = computeUrgency({ due, start, now: etNoon(12, 30) });
  assert.equal(today.level, "due_today");
  assert.equal(today.label, "Due today · Wed, Dec 30");
  const late = computeUrgency({ due, start, now: etNoon(1, 1, 2027) });
  assert.equal(late.level, "overdue");
  assert.equal(late.daysLeft, -2);
  assert.equal(late.label, "2 days overdue · Dec 30");
  assert.equal(late.elapsed, 1);
});

test("tomorrow and singular wording", () => {
  const u = computeUrgency({ due: dateOnly(12, 18), now: etNoon(12, 17) });
  assert.equal(u.level, "due_soon");
  assert.equal(u.label, "Due tomorrow · Fri, Dec 18");
  const o = computeUrgency({ due: dateOnly(12, 16), now: etNoon(12, 17) });
  assert.equal(o.label, "1 day overdue · Dec 16");
});

test("no start: days-based thresholds only, elapsed over a 30-day default horizon", () => {
  const far = computeUrgency({ due: dateOnly(1, 30, 2027), now: etNoon(12, 17) });
  assert.equal(far.level, "on_track");
  assert.equal(far.windowInferred, true);
  const wk = computeUrgency({ due: dateOnly(12, 23), now: etNoon(12, 17) });
  assert.equal(wk.level, "upcoming");
  assert.ok(Math.abs(wk.elapsed! - 0.8) < 1e-9);
});

test("no due date → neutral 'none', never overdue; done wins over any date", () => {
  const n = computeUrgency({ due: null, now: etNoon(12, 17) });
  assert.equal(n.level, "none");
  assert.equal(n.label, "No due date");
  assert.equal(n.elapsed, null);
  const d = computeUrgency({ due: dateOnly(12, 1), done: true, now: etNoon(12, 17) });
  assert.equal(d.level, "done");
  assert.equal(isPressing(d.level), false);
});

test("priority widens the due-soon window and is reported", () => {
  const due = dateOnly(12, 22), now = etNoon(12, 17); // 5 days out
  assert.equal(computeUrgency({ due, now }).level, "upcoming");
  const hi = computeUrgency({ due, now, priority: "high" });
  assert.equal(hi.level, "due_soon");
  assert.equal(hi.priority, "high");
});

test("Eastern-Time day boundaries", () => {
  // 11:30 PM ET on Dec 17 is already Dec 18 in UTC — still 'today' is the 17th.
  const lateEvening = new Date(Date.UTC(2026, 11, 18, 4, 30));
  assert.equal(computeUrgency({ due: dateOnly(12, 17), now: lateEvening }).level, "due_today");
  // A real end-of-day instant (Sun Dec 20 11:59:59 PM ET = 04:59:59Z on the 21st) is the 20th.
  assert.equal(dueDayOf(new Date(Date.UTC(2026, 11, 21, 4, 59, 59))), Date.UTC(2026, 11, 20));
  // routingDueDate-style 23:59:59Z is still that ET day.
  assert.equal(dueDayOf(new Date(Date.UTC(2026, 11, 4, 23, 59, 59))), Date.UTC(2026, 11, 4));
  // Date-only values keep their calendar date (endOfMonth() is UTC midnight).
  assert.equal(dueDayOf(dateOnly(12, 31)), Date.UTC(2026, 11, 31));
  assert.equal(dueDayOf("2026-12-31"), Date.UTC(2026, 11, 31));
  assert.equal(dueDayOf("2026-12-31T00:00:00.000Z"), Date.UTC(2026, 11, 31));
  assert.equal(dueDayOf("not a date"), null);
  assert.equal(startOfEtMonth(lateEvening).toISOString(), "2026-12-01T00:00:00.000Z");
});

test("sorting: overdue first (most overdue on top), then today, soon, upcoming, on track, none, done", () => {
  const now = etNoon(12, 17);
  const items = [
    { k: "done", u: computeUrgency({ due: dateOnly(12, 1), done: true, now }) },
    { k: "none", u: computeUrgency({ due: null, now }) },
    { k: "track", u: computeUrgency({ due: dateOnly(1, 30, 2027), now }) },
    { k: "soon", u: computeUrgency({ due: dateOnly(12, 19), now }) },
    { k: "over1", u: computeUrgency({ due: dateOnly(12, 16), now }) },
    { k: "today", u: computeUrgency({ due: dateOnly(12, 17), now }) },
    { k: "over5", u: computeUrgency({ due: dateOnly(12, 12), now }) },
    { k: "upcoming", u: computeUrgency({ due: dateOnly(12, 23), now }) },
  ];
  const order = items.sort((a, b) => compareUrgency(a.u, b.u)).map((i) => i.k);
  assert.deepEqual(order, ["over5", "over1", "today", "soon", "upcoming", "track", "none", "done"]);
  // Same day: higher priority first.
  const a = computeUrgency({ due: dateOnly(12, 19), now, priority: "required" });
  const b = computeUrgency({ due: dateOnly(12, 19), now });
  assert.ok(compareUrgency(a, b) < 0);
});

test("far-off dates in another year show the year", () => {
  const u = computeUrgency({ due: dateOnly(6, 30, 2027), now: etNoon(12, 17) });
  assert.equal(u.dueText, "Jun 30, 2027");
});

test("attention items: date drives the label, severity can only raise the level", () => {
  const now = etNoon(12, 17);
  // A license renewal 25 days out that its workflow flags as a warning → at least "coming up".
  const lic = attentionUrgency({ dueDate: dateOnly(1, 11, 2027).toISOString(), severity: "warning" }, now);
  assert.equal(lic.level, "upcoming");
  assert.equal(lic.label, "Due in 25 days · Jan 11");
  // Info with a far date stays calm.
  assert.equal(attentionUrgency({ dueDate: dateOnly(1, 11, 2027), severity: "info" }, now).level, "on_track");
  // Critical and overdue stays overdue (never lowered).
  assert.equal(attentionUrgency({ dueDate: dateOnly(12, 10), severity: "critical" }, now).level, "overdue");
  // Undated: neutral level, but ordered by severity around the dated items.
  const crit = attentionUrgency({ severity: "critical" }, now);
  const warn = attentionUrgency({ severity: "warning" }, now);
  const info = attentionUrgency({ severity: "info" }, now);
  assert.equal(crit.level, "none");
  const today = computeUrgency({ due: dateOnly(12, 17), now });
  const soon = computeUrgency({ due: dateOnly(12, 19), now });
  const track = computeUrgency({ due: dateOnly(1, 30, 2027), now });
  const order = [info, track, warn, soon, crit, today].sort(compareUrgency);
  assert.deepEqual(order, [today, crit, soon, warn, track, info]);
});
