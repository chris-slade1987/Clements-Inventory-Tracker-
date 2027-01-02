// Run: npx tsx --test lib/sales-service-mix.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { goalService, dealServices, allocate, buildServiceMix, type MixLead } from "./sales-service-mix";
import { deriveRates, buildPlan, withServiceTotals, cleanServiceRecap, EMPTY_RECAP, type RecapInputs } from "./sales-goal";

test("goal-sheet services: termite, pest, lawn, rodent, wildlife, one-time (WorkWave codes + SmarterLaunch names)", () => {
  assert.equal(goalService("T-TREATMENT"), "termite");
  assert.equal(goalService("SEN-STANDARD"), "termite");
  assert.equal(goalService("Sentricon Renewal"), "termite");
  assert.equal(goalService("PC-EOM"), "pest");
  assert.equal(goalService("Quarterly Pest Control"), "pest");
  assert.equal(goalService("A-FIRE ANT"), "pest");
  assert.equal(goalService("L LAWN-SHRUB"), "lawn");
  assert.equal(goalService("GR TURF-SHRUB"), "lawn");
  assert.equal(goalService("R-BAIT STATIONS"), "rodent");
  assert.equal(goalService("RODENT TRAPS"), "rodent");
  assert.equal(goalService("Wildlife Trapping"), "wildlife");
  assert.equal(goalService("Raccoon Removal"), "wildlife");
  assert.equal(goalService("2-ONETIME"), "onetime");
  assert.equal(goalService("1-ROACHCO"), "onetime");
  assert.equal(goalService("One-Time Interior Service"), "onetime");
  assert.equal(goalService("Lawn Care", true), "onetime"); // plan flagged one-time by SmarterLaunch
  assert.equal(goalService("MM-MIST PROGRAM"), "mosquito");
  assert.equal(goalService("Gutter Guard"), "other");
  assert.deepEqual(dealServices(["1-ROACHCO", "PC-EOM"]), ["pest", "onetime"]);
  assert.deepEqual(dealServices(["Gutter Guard", "PC-EOM"]), ["pest"]);
  assert.deepEqual(dealServices(null), []);
});

test("allocation: one service takes it all; a priced bundle splits by price; an unpriced bundle stays unsplit", () => {
  assert.deepEqual(allocate(400, ["T-TREATMENT"], null).by, { termite: 400 });
  const priced = allocate(1000, null, [{ name: "Quarterly Pest Control", amount: 300 }, { name: "Lawn Care Program", amount: 700 }]);
  assert.deepEqual(priced.by, { pest: 300, lawn: 700 });
  const scaled = allocate(500, null, [{ name: "Pest", amount: 100 }, { name: "Termite Bait", amount: 400 }, { name: "Termite Bait renewal", amount: 100 }]);
  assert.deepEqual(scaled.by, { termite: 416.67, pest: 83.33 });
  const bundle = allocate(1386, ["PC-EOM", "L LAWN-SHRUB"], null);
  assert.deepEqual(bundle.by, {}); assert.equal(bundle.unsplit, 1386); assert.deepEqual(bundle.keys, ["pest", "lawn"]);
  const none = allocate(250, null, null);
  assert.equal(none.unknown, true); assert.equal(none.unsplit, 250);
});

// The real November 2026 WorkWave Sales Center deals (27 closed/won, checked into the repo).
type Deal = { id: string; seller: string; services: string; totalValue: number };
const NOV = (JSON.parse(readFileSync(new URL("../prisma/data/salescenter-2026-11.json", import.meta.url), "utf8")) as { deals: Deal[] }).deals;
const asLead = (d: Deal): MixLead => ({
  id: d.id, origin: "salescenter", stage: "closed", proposalStatus: "Closed/Won", customerKey: null,
  createdAt: new Date("2026-11-01T15:00:00Z"), sentAt: null, wonAt: new Date("2026-11-01T15:00:00Z"), sourceUpdatedAt: null,
  firstYear: d.totalValue, quoted: d.totalValue, services: d.services.split(",").map((s) => s.trim()), items: null,
});

test("real November Sales Center deals: units per service, one-service dollars placed, bundles kept whole", () => {
  const r = buildServiceMix(NOV.map(asLead), "2026-11");
  assert.equal(r.agreements, 27);
  const units = Object.fromEntries(Object.entries(r.recap.rows).map(([k, v]) => [k, v!.units]));
  // 27 deals; every service on a deal is a unit. Termite: T-TREATMENT + SEN-STANDARD.
  assert.deepEqual(units, { termite: 2, pest: 14, lawn: 5, rodent: 4, onetime: 3, mosquito: 1 });
  assert.equal(r.recap.rows.termite!.sold, 1050); // 400 + 650
  // Every first-year dollar is accounted for: per-service + unsplit = the export total.
  const sold = Object.values(r.recap.rows).reduce((s, v) => s + v!.sold, 0) + (r.recap.unsplit?.sold ?? 0);
  assert.equal(Math.round(sold), NOV.reduce((s, d) => s + d.totalValue, 0));
  // Bundles across two services (e.g. 1-ROACHCO + PC-EOM, PC-EOM + R-BAIT STATIONS) stay unsplit.
  assert.equal(r.unsplitDeals, 2);
  assert.equal(r.recap.unsplit!.sold, 690 + 976);
  // Sales Center deals were never SmarterLaunch proposals.
  assert.equal(r.proposals, 0);
});

test("the old sheet's 'avg job value' and 'termite close' vs the per-service sheet, on the November deals", () => {
  const r = buildServiceMix(NOV.map(asLead), "2026-11");
  const total = NOV.reduce((s, d) => s + d.totalValue, 0); // $24,455
  // The bug: units pre-filled with EVERY deal (27) while the $ box is termite only.
  const old = deriveRates({ ...EMPTY_RECAP, tcSold: 1050, tcUnits: 27, totalExposure: total, pcExposed: 0, pcSold: 0 });
  assert.equal(Math.round(old.avgTcJobPrice), 39); // $1,050 / 27 — meaningless
  // Per-service: termite average = termite $ / termite units; average job across services.
  const fixed = deriveRates({ ...EMPTY_RECAP, services: r.recap });
  assert.equal(fixed.avgTcJobPrice, 525);
  assert.equal(fixed.unitsSold, 29 + 0); // 29 service units (27 deals; two bundles add a unit each)
  assert.equal(Math.round(fixed.avgJobValue), Math.round(total / 29));
});

// Synthetic SmarterLaunch proposals (shape of the live payload, no real customers).
let n = 0;
const P = (o: Partial<MixLead>): MixLead => ({
  id: `p${++n}`, origin: "smarterlaunch", stage: "proposal", proposalStatus: "Sent", customerKey: `cust${n}`,
  createdAt: new Date("2026-12-03T15:00:00Z"), sentAt: new Date("2026-12-03T16:00:00Z"), wonAt: null, sourceUpdatedAt: null,
  firstYear: 0, quoted: 0, services: ["Quarterly Pest Control"], items: null, ...o,
});

test("proposed: deleted proposals are left out; a re-quote to the same customer counts once at its largest offer", () => {
  const leads = [
    P({ services: ["Termite Bait System"], quoted: 1200, customerKey: "smith" }),
    P({ services: ["Termite Bait System"], quoted: 1500, customerKey: "smith" }), // re-quote
    P({ services: ["Termite Bait System"], quoted: 900, proposalStatus: "Deleted", stage: "lost" }),
    P({ services: ["Lawn Care Program"], quoted: 600 }),
    P({ services: ["Termite Bait System"], quoted: 2000, stage: "closed", proposalStatus: "Accepted", wonAt: new Date("2026-12-09T15:00:00Z"), firstYear: 2000 }),
    P({ services: ["Wildlife Exclusion"], quoted: 800, sentAt: new Date("2026-11-20T15:00:00Z") }), // November
    P({ services: ["Quarterly Pest Control"], quoted: 300, stage: "lead", sentAt: null, proposalStatus: "Draft" }), // never sent
  ];
  const r = buildServiceMix(leads, "2026-12");
  assert.equal(r.deleted, 1);
  assert.equal(r.proposalRows, 4);
  assert.equal(r.duplicates, 1);
  assert.equal(r.proposals, 3);
  assert.deepEqual(r.recap.rows.termite, { proposed: 3500, sold: 2000, units: 1 }); // 1500 (largest smith offer) + 2000
  assert.deepEqual(r.recap.rows.lawn, { proposed: 600, sold: 0, units: 0 });
  assert.equal(r.recap.rows.wildlife, undefined);
  const rates = deriveRates({ ...EMPTY_RECAP, proposals: r.proposals, services: r.recap });
  assert.equal(Math.round(rates.tcClosingPct * 100), 57); // 2000 / 3500 — termite only, not "total minus pest"
});

test("a sheet with per-service boxes derives the legacy fields; a legacy sheet keeps the workbook math", () => {
  const services = cleanServiceRecap({ rows: { pest: { proposed: 4000, sold: 1500, units: 6 }, termite: { proposed: 6000, sold: 3000, units: 2 }, lawn: { proposed: 2000, sold: 500, units: 1 } } })!;
  const r = withServiceTotals({ ...EMPTY_RECAP, services });
  assert.equal(r.pcExposed, 4000); assert.equal(r.pcSold, 1500); assert.equal(r.tcSold, 3000); assert.equal(r.tcUnits, 2); assert.equal(r.totalExposure, 12000);
  const rates = deriveRates({ ...EMPTY_RECAP, proposals: 20, reis: 10, appts: 10, services });
  assert.equal(rates.totalClosingPct, 5000 / 12000);
  assert.equal(rates.tcClosingPct, 0.5);
  assert.equal(rates.avgJobValue, 5000 / 9);
  assert.equal(rates.avgTcJobPrice, 1500);
  assert.equal(rates.exposurePerProposal, 600);
  const plan = buildPlan(rates, { salesGoal: 30000, workdays: 20 });
  assert.equal(Math.round(plan.exposureDollarsNeeded), 72000); // 30000 / (5000/12000)
  assert.equal(Math.round(plan.totalProposals), 120);          // 72000 / 600
  // Legacy (no per-service boxes): unchanged formulas.
  const legacy: RecapInputs = { ...EMPTY_RECAP, proposals: 10, pcExposed: 4000, pcSold: 1000, tcSold: 3000, totalExposure: 10000, tcUnits: 3 };
  const lr = deriveRates(legacy);
  assert.equal(lr.tcClosingPct, 0.5); assert.equal(lr.avgTcJobPrice, 1000); assert.equal(lr.planClosingPct, 0.5); assert.equal(lr.exposurePerProposal, 600);
  assert.equal(cleanServiceRecap({ rows: { pest: { proposed: -5, sold: "x", units: 0 } } }), null);
});
