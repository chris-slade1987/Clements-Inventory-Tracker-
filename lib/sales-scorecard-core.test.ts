import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScorecard, serviceLine, serviceLines, mtdWindow, type ScLead, type ScInput } from "./sales-scorecard-core";

const NOW = new Date("2026-12-26T17:00:00Z"); // Dec 26, midday ET
let n = 0;
const L = (o: Partial<ScLead>): ScLead => ({
  id: `l${++n}`, origin: "smarterlaunch", stage: "proposal", sellerKind: "advisor", sellerKey: "e1", sellerName: "Ann", branch: "vero",
  customerName: "Cust", createdAt: new Date("2026-12-05T15:00:00Z"), sentAt: new Date("2026-12-06T15:00:00Z"), wonAt: null, sourceUpdatedAt: null,
  firstYear: 0, referralSource: "Google", services: null, ...o,
});
const input = (leads: ScLead[], extra: Partial<ScInput> = {}): ScInput => ({
  periodKey: "2026-12", leads, goalsByBranch: { vero: 10000, stuart: 5000 }, budgetByBranch: { vero: 20000, stuart: null },
  lyCoverageFrom: "2026-11-01", branches: ["vero", "stuart"], now: NOW, ...extra,
});

test("service lines classify SmarterLaunch names and WorkWave codes", () => {
  assert.equal(serviceLine("PC-EOM"), "pest");
  assert.equal(serviceLine("1-ROACHCO"), "pest");
  assert.equal(serviceLine("L LAWN-SHRUB"), "lawn");
  assert.equal(serviceLine("GR TURF"), "lawn");
  assert.equal(serviceLine("T-TREATMENT"), "termite");
  assert.equal(serviceLine("SEN-STANDARD"), "termite");
  assert.equal(serviceLine("MM-MIST PROGRAM"), "mosquito");
  assert.equal(serviceLine("R-BAIT STATIONS"), "rodent");
  assert.equal(serviceLine("Quarterly Pest Control"), "pest");
  assert.equal(serviceLine("Lawn Care Program"), "lawn");
  assert.deepEqual(serviceLines(["L LAWN-SHRUB", "L-WEED SPOT"]), ["lawn"]);
  assert.deepEqual(serviceLines(["1-ROACHCO", "PC-EOM"]), ["pest"]);
  assert.deepEqual(serviceLines(null), []);
});

test("closing % = of proposals sent this month, the share signed; avg sale = first-year $ ÷ signed", () => {
  const r = buildScorecard(input([
    L({ stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 1200 }),
    L({ stage: "closed", wonAt: new Date("2026-12-12T15:00:00Z"), firstYear: 800 }),
    L({}), L({}),
    L({ sellerKey: "e2", sellerName: "Bob", branch: "stuart", stage: "closed", wonAt: new Date("2026-12-11T15:00:00Z"), firstYear: 500 }),
    // signed this month on a November proposal: counts as a sale, not in this month's closing %
    L({ sentAt: new Date("2026-11-20T15:00:00Z"), createdAt: new Date("2026-11-19T15:00:00Z"), stage: "closed", wonAt: new Date("2026-12-02T15:00:00Z"), firstYear: 300 }),
  ]));
  const ann = r.sellers.find((s) => s.key === "e1")!;
  assert.equal(ann.sent, 4); assert.equal(ann.sentSigned, 2); assert.equal(ann.closingPct, 50);
  assert.equal(ann.signed, 3); assert.equal(ann.firstYear, 2300); assert.equal(ann.avgSale, 766.67);
  const vero = r.branches.find((b) => b.key === "vero")!;
  assert.equal(vero.closingPct, 50);
  assert.equal(r.company.sent, 5); assert.equal(r.company.sentSigned, 3); assert.equal(r.company.closingPct, 60);
  assert.equal(r.company.signed, 4); assert.equal(r.company.avgSale, 700);
});

test("Sales Center deals count as sales but never as sent proposals or referral leads", () => {
  const r = buildScorecard(input([L({ origin: "salescenter", stage: "closed", sentAt: null, wonAt: new Date("2026-12-01T16:00:00Z"), firstYear: 900, referralSource: null, services: ["PC-EOM"] })]));
  assert.equal(r.company.signed, 1); assert.equal(r.company.sent, 0); assert.equal(r.company.closingPct, null);
  assert.equal(r.referralLeads, 0); assert.equal(r.referralMissingCount, 0);
});

test("bundling: a signed deal with two or more service lines is bundled; deals with no service data are counted apart", () => {
  const won = { stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 1000 } as const;
  const r = buildScorecard(input([
    L({ ...won, services: ["Quarterly Pest Control", "Lawn Care Program"] }),
    L({ ...won, services: ["L LAWN-SHRUB", "L-WEED SPOT"] }),
    L({ ...won, services: null }),
  ]));
  const ann = r.sellers[0];
  assert.equal(ann.withServices, 2); assert.equal(ann.bundled, 1); assert.equal(ann.bundlePct, 50);
  assert.equal(r.servicesCaptured, 2); assert.equal(r.servicesMissing, 1);
  assert.deepEqual(r.lines.map((l) => [l.line, l.deals]), [["lawn", 2], ["pest", 1]]);
  assert.equal(r.services.find((s) => s.name === "Lawn Care Program")?.deals, 1);
});

test("referral source: leads created this month with none entered are listed", () => {
  const r = buildScorecard(input([
    L({ referralSource: "Google" }), L({ referralSource: "google" }), L({ referralSource: null, customerName: "Smith" }),
    L({ referralSource: "  " }), L({ referralSource: "None" }),
    L({ createdAt: new Date("2026-11-10T15:00:00Z"), referralSource: null }), // last month — not this month's list
  ]));
  assert.equal(r.referralLeads, 5);
  assert.equal(r.referralMissingCount, 3);
  assert.deepEqual(r.referral.map((x) => [x.source, x.leads]), [["Google", 2], ["Not entered", 3]]);
  assert.equal(r.sellers[0].referralMissing, 3); assert.equal(r.sellers[0].referralEntered, 2);
  assert.ok(r.referralMissing.some((m) => m.customer === "Smith"));
});

test("last year before Canopy's history reads as data unavailable for every branch and the company — never $0", () => {
  const r = buildScorecard(input([L({ stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 4000 })]));
  assert.equal(r.lyAvailable, false);
  for (const c of [...r.compare, r.compareTotal]) { assert.equal(c.lyMtd, null); assert.equal(c.pctOfLy, null); }
});

test("one branch with a last-year sale does not turn the other branches' last year into $0 when history is unavailable", () => {
  const r = buildScorecard(input([
    L({ stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 4000 }),
    L({ stage: "closed", wonAt: new Date("2025-12-09T15:00:00Z"), createdAt: new Date("2025-12-01T15:00:00Z"), sentAt: null, firstYear: 2000 }), // stray row before go-live
  ]));
  assert.equal(r.compare.find((c) => c.branch === "stuart")!.lyMtd, null);
  assert.equal(r.compare.find((c) => c.branch === "vero")!.lyMtd, null);
  assert.equal(r.compareTotal.lyMtd, null);
});

test("inside the history window: same days last year, same measure; a real zero is $0 and % is not invented", () => {
  const r = buildScorecard(input([
    L({ stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 4000 }),
    L({ stage: "closed", wonAt: new Date("2025-12-09T15:00:00Z"), createdAt: new Date("2025-12-01T15:00:00Z"), sentAt: null, firstYear: 2000 }),
    L({ stage: "closed", wonAt: new Date("2025-12-29T15:00:00Z"), createdAt: new Date("2025-12-01T15:00:00Z"), sentAt: null, firstYear: 9999 }), // after the 26th
  ], { lyCoverageFrom: "2025-01-01" }));
  const vero = r.compare.find((c) => c.branch === "vero")!, stuart = r.compare.find((c) => c.branch === "stuart")!;
  assert.equal(r.throughDay, 26);
  assert.equal(vero.allMtd, 4000); assert.equal(vero.lyMtd, 2000); assert.equal(vero.pctOfLy, 200);
  assert.equal(stuart.lyMtd, 0); assert.equal(stuart.pctOfLy, null);
  assert.equal(r.compareTotal.lyMtd, 2000); assert.equal(r.compareTotal.pctOfLy, 200);
});

test("% of goal is advisor sales against advisor goals; the color allows for the month elapsed", () => {
  const r = buildScorecard(input([
    L({ stage: "closed", wonAt: new Date("2026-12-10T15:00:00Z"), firstYear: 7000 }), // advisor
    L({ sellerKind: "other", sellerKey: "m1", sellerName: "Manager", stage: "closed", wonAt: new Date("2026-12-11T15:00:00Z"), firstYear: 50000 }),
  ]));
  const vero = r.compare.find((c) => c.branch === "vero")!;
  assert.equal(vero.teamMtd, 7000); assert.equal(vero.allMtd, 57000);
  assert.equal(vero.pctOfGoal, 70); // 7,000 of the 10,000 advisor goal — the manager's sale is not counted
  assert.ok(Math.abs(r.pace - 26 / 31) < 1e-9);
  assert.equal(vero.goalStatus, "watch"); // 70% vs 84% of the month gone → within 80% of pace
  const early = buildScorecard(input([L({ stage: "closed", wonAt: new Date("2026-12-02T15:00:00Z"), firstYear: 3300 })], { now: new Date("2026-12-10T17:00:00Z") }));
  assert.equal(early.compare.find((c) => c.branch === "vero")!.goalStatus, "on"); // 33% on the 10th is on pace
  assert.equal(early.compare.find((c) => c.branch === "stuart")!.goalStatus, "behind");
  assert.equal(r.compareTotal.pctOfGoal, Math.round((7000 / 15000) * 1000) / 10);
});

test("budgets: the company budget is not built from only some branches", () => {
  const r = buildScorecard(input([]));
  assert.equal(r.compare.find((c) => c.branch === "vero")!.budget, 20000);
  assert.equal(r.compareTotal.budget, null);
});

test("a past month uses the whole month", () => {
  const w = mtdWindow("2026-11", NOW);
  assert.equal(w.throughDay, 30); assert.equal(w.isCurrent, false); assert.equal(w.lyMonth, "2025-11");
});
