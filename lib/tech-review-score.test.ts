// Annual technician review scoring (COO-approved rules, 2026-12-01).
// Run: npx tsx --test lib/tech-review-score.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreReview, tierWithoutOverrides, speedStatusFromData, bandFor, serviceCancelPct, METRICS, type Inputs } from "./tech-review-score";
import { estimateComp, parseCompCsv } from "./tech-review-comp";

const allThree = { communication: { score: 3 }, uniform: { score: 3 }, vehicle: { score: 3 }, customer: { score: 3 } };
const base: Inputs = {
  routeType: "pest",
  values: { production: 20000, growth: 9, cancels: 1, idle: 18 },
  ratings: allThree, speedStatus: "pass",
};

test("all Exceeds → 3.0, Exceptional, +1.0%", () => {
  const r = scoreReview(base);
  assert.equal(r.score, 3);
  assert.equal(r.tier, "exceptional");
  assert.equal(r.increasePct, 1);
  assert.deepEqual(r.blockers, []);
});

test("production bands: $19K goal, $17.5K minimum", () => {
  const p = METRICS[0];
  assert.equal(bandFor(p, 19000, 17500, 19000), 3);
  assert.equal(bandFor(p, 17500, 17500, 19000), 2);
  assert.equal(bandFor(p, 17499, 17500, 19000), 1);
});

test("manager target: $13,500 target, $13,600 actual → Met", () => {
  const r = scoreReview({ ...base, values: { ...base.values, production: 13600 }, targets: { production: { meets: 13500, exceeds: 14650, reason: "Small route" } } });
  const m = r.metrics.find((x) => x.key === "production")!;
  assert.equal(m.band, 2);
  assert.equal(m.overridden, true);
});

test("lower-is-better: cancels 12% Met, 8% Exceeds; idle under 20% strict", () => {
  assert.equal(bandFor(METRICS[2], 12, 12, 8), 2);
  assert.equal(bandFor(METRICS[2], 8, 12, 8), 3);
  assert.equal(bandFor(METRICS[2], 12.1, 12, 8), 1);
  assert.equal(bandFor(METRICS[3], 20, 25, 20), 2);
  assert.equal(bandFor(METRICS[3], 19.9, 25, 20), 3);
  assert.equal(bandFor(METRICS[3], 25.1, 25, 20), 1);
});

test("a data-problem exclusion drops out and the rest re-weight (never an automatic Met)", () => {
  const r = scoreReview({ ...base, values: { ...base.values, cancels: 40 }, exclusions: { cancels: { reason: "Account transfer" } } });
  const c = r.metrics.find((x) => x.key === "cancels")!;
  assert.equal(c.state, "excluded");
  assert.equal(c.band, null);
  assert.equal(r.score, 3);
  const total = r.metrics.reduce((s, m) => s + m.effectiveWeight, 0) + r.ratingsEffectiveWeight;
  assert.ok(Math.abs(total - 100) < 1e-9);
});

test("cancellations score service-related reasons only: 3% Met, 1.5% Exceeds", () => {
  assert.equal(serviceCancelPct({ annualPct: 12.9, all: 61, service: 6 }), 1.27);
  assert.equal(serviceCancelPct({ annualPct: 10, all: 0, service: 0 }), 0);
  assert.equal(serviceCancelPct({ annualPct: null, all: 3, service: 1 }), null);
  const c = (v: number) => scoreReview({ ...base, values: { ...base.values, cancels: v } }).metrics.find((m) => m.key === "cancels")!.band;
  assert.equal(c(1.27), 3); assert.equal(c(1.5), 3); assert.equal(c(3), 2); assert.equal(c(3.1), 1);
});

test("no history (null) is left out, not scored", () => {
  const r = scoreReview({ ...base, values: { ...base.values, growth: null } });
  assert.equal(r.metrics.find((x) => x.key === "growth")!.state, "no_data");
});

test("service routes: production isn't scored (no blocker) unless a manager sets a target", () => {
  const r = scoreReview({ ...base, routeType: "service" });
  const p = r.metrics.find((x) => x.key === "production")!;
  assert.equal(p.state, "not_scored");
  assert.deepEqual(r.blockers, []);
  assert.equal(p.effectiveWeight, 0);
  const t = scoreReview({ ...base, routeType: "service", values: { ...base.values, production: 5000 }, targets: { production: { meets: 4000, exceeds: null, reason: "Service route" } } });
  assert.equal(t.metrics.find((x) => x.key === "production")!.band, 2);
});

test("lawn routes: $25K Met, $27K Exceeds; pest stays $17.5K / $19K", () => {
  const lawn = (v: number) => scoreReview({ ...base, routeType: "lawn", values: { ...base.values, production: v } }).metrics[0].band;
  assert.equal(lawn(24999), 1); assert.equal(lawn(25000), 2); assert.equal(lawn(27000), 3);
  assert.equal(scoreReview({ ...base, values: { ...base.values, production: 20000 } }).metrics[0].band, 3);
  assert.equal(scoreReview({ ...base, routeType: "pest_lawn", values: { ...base.values, production: 17500 } }).metrics[0].band, 2);
});

test("speeding gate: pending blocks; confirmed Caution caps at Strong; confirmed Fail = no increase; overturned = pass", () => {
  assert.ok(scoreReview({ ...base, speedStatus: "fail" }).blockers.some((b) => /speeding/.test(b)));
  const caution = scoreReview({ ...base, speedStatus: "caution", speedingDecision: "confirmed" });
  assert.equal(caution.tier, "strong"); assert.equal(caution.capped, "caution"); assert.equal(caution.increasePct, 0.5);
  const fail = scoreReview({ ...base, speedStatus: "fail", speedingDecision: "confirmed" });
  assert.equal(fail.tier, "developing"); assert.equal(fail.increasePct, 0);
  assert.equal(scoreReview({ ...base, speedStatus: "fail", speedingDecision: "overturned" }).tier, "exceptional");
});

test("ratings must all be filled in", () => {
  const r = scoreReview({ ...base, ratings: { communication: { score: 2 } } });
  assert.ok(r.blockers.some((b) => /Mark all four/.test(b)));
});

test("standards are Met (full credit) or Not met (1, needs a corrective action)", () => {
  const notMet = { ...allThree, uniform: { score: 1 } };
  const r = scoreReview({ ...base, ratings: notMet });
  assert.equal(r.ratingsAvg, 2.5);
  assert.ok(r.blockers.some((b) => /corrective action for uniform/.test(b)));
  const fixed = scoreReview({ ...base, ratings: { ...notMet, uniform: { score: 1, action: "Full uniform daily; check-in every Monday for 30 days" } } });
  assert.deepEqual(fixed.blockers, []);
  // An older "2 · Met" counts as Met (full credit).
  assert.equal(scoreReview({ ...base, ratings: { ...allThree, vehicle: { score: 2 } } }).ratingsAvg, 3);
});

test("tiers: 2.6 Exceptional, 2.0 Strong, below 2.0 Developing", () => {
  // production Below (1), everything else Exceeds (3): (1*30 + 3*70)/100 = 2.4 → Strong
  const r = scoreReview({ ...base, values: { ...base.values, production: 15000 } });
  assert.equal(r.score, 2.4); assert.equal(r.tier, "strong");
  // the same review with a $14K manager target → Met → 2.7 → Exceptional, and the override is detectable
  const o = { ...base, values: { ...base.values, production: 15000 }, targets: { production: { meets: 14000, exceeds: 16000, reason: "Small route" } } };
  assert.equal(scoreReview(o).tier, "exceptional");
  assert.equal(tierWithoutOverrides(o), "strong");
});

test("speed status from data", () => {
  assert.equal(speedStatusFromData({ severePer1k: 0.5, over80: 0, miles: 3000 }), "pass");
  assert.equal(speedStatusFromData({ severePer1k: 1.2, over80: 0, miles: 3000 }), "caution");
  assert.equal(speedStatusFromData({ severePer1k: 0.2, over80: 1, miles: 3000 }), "caution");
  assert.equal(speedStatusFromData({ severePer1k: 0.2, over80: 3, miles: 3000 }), "fail");
  assert.equal(speedStatusFromData({ severePer1k: 2.6, over80: 0, miles: 3000 }), "fail");
  assert.equal(speedStatusFromData({ severePer1k: null, over80: 0, miles: 100 }), "none");
});

test("speeding is a pattern: 2-3 severe events never lower the result; 4+ do; 80+ unchanged", () => {
  assert.equal(speedStatusFromData({ severePer1k: 1.4, over80: 0, miles: 1400, severe: 2 }), "pass");
  assert.equal(speedStatusFromData({ severePer1k: 3.0, over80: 0, miles: 1000, severe: 3 }), "pass");
  assert.equal(speedStatusFromData({ severePer1k: 1.4, over80: 0, miles: 2800, severe: 4 }), "caution");
  assert.equal(speedStatusFromData({ severePer1k: 3.0, over80: 0, miles: 2000, severe: 6 }), "fail");
  assert.equal(speedStatusFromData({ severePer1k: 0.5, over80: 1, miles: 2000, severe: 1 }), "caution");
});

test("compensation: annualized to 26 paydays; take-home = gross less withholdings", () => {
  const e = estimateComp({
    paydaysYtd: 13, paydaysFullYear: 26, gross: 30000, base: 10000, commissions: 20000, bonus: 0, vacation: 0,
    taxesWithheld: 3000, employeeBenefits: 1000, employee401k: 500, otherDeductions: 0, takeHome: 25600, // net includes a $100 reimbursement
    company401k: 300, companyBenefitsMonthly: 250, employeeBenefitsMonthly: 80, benefitPlans: [],
  });
  assert.equal(e.factor, 2);
  assert.equal(e.gross, 60000);
  assert.equal(e.takeHome, 51000);
  assert.equal(e.employeeSide.reduce((s, x) => s + x.value, 0), 60000);
  assert.equal(e.companyPaid.find((x) => x.key === "benefits")!.value, 3000);
  assert.equal(e.companyPaid.find((x) => x.key === "taxes")!.value, 4590);
  assert.equal(e.totalComp, 60000 + 3000 + 600 + 4590);
});

test("compensation CSV parses quoted fields", () => {
  const rows = parseCompCsv('technician,route,paydays_ytd,paydays_full_year,ytd_gross,ytd_take_home,benefit_plans\n"Pat Tech",01,24,26,"52,000.00",40000,"Medical; Dental"\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.gross, 52000);
  assert.deepEqual(rows[0].data.benefitPlans, ["Medical", "Dental"]);
});
