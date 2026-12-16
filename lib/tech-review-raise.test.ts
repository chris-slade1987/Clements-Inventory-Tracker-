// Manager's recommended increase (COO 2026-12-07).
// Run: npx tsx --test lib/tech-review-raise.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { raiseEligibility, recommendationIssues, payTypeFromComp, ratePct, describeRecommendation, stepValue, recommendationCost, hasIncrease } from "./tech-review-raise";

test("eligibility follows the result; pending until scored", () => {
  assert.equal(raiseEligibility({ tier: null, ready: false, payType: "commission", currentRatePct: 24 }).state, "pending");
  assert.equal(raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 24 }).state, "not_eligible");
  const e = raiseEligibility({ tier: "exceptional", ready: true, payType: "commission", currentRatePct: 24 });
  assert.equal(e.state, "eligible"); assert.equal(e.guidelinePct, 1); assert.equal(e.allowCommission, true); assert.equal(e.allowDollars, false);
  assert.equal(raiseEligibility({ tier: "strong", ready: true, payType: "commission", currentRatePct: 24 }).guidelinePct, 0.5);
});

test("commission caps at 30%", () => {
  const at = raiseEligibility({ tier: "exceptional", ready: true, payType: "commission", currentRatePct: 30 });
  assert.equal(at.state, "not_eligible");
  const near = raiseEligibility({ tier: "exceptional", ready: true, payType: "commission", currentRatePct: 29.5 });
  assert.deepEqual(near.steps.map((s) => s.allowed), [true, false, false]);
  assert.deepEqual(recommendationIssues({ commissionPct: 1 }, near, "commission"), ["That would pass the 30% commission cap"]);
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5, reason: "Near the cap" }, near, "commission"), []);
});

test("a step different from the guideline needs a reason; none needs a reason", () => {
  const e = raiseEligibility({ tier: "strong", ready: true, payType: "commission", currentRatePct: 25 });
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5 }, e, "commission"), []);
  assert.equal(recommendationIssues({ commissionPct: 1 }, e, "commission").length, 1);
  assert.deepEqual(recommendationIssues({ commissionPct: 1, reason: "Took on route 14" }, e, "commission"), []);
  assert.equal(recommendationIssues({}, e, "commission").length, 1);
  assert.equal(recommendationIssues({ none: true }, e, "commission").length, 1);
  assert.deepEqual(recommendationIssues({ none: true, reason: "Raise given in July" }, e, "commission"), []);
});

test("salary takes a dollar amount; hybrid takes either", () => {
  const s = raiseEligibility({ tier: "strong", ready: true, payType: "salary", currentRatePct: null });
  assert.equal(s.allowDollars, true); assert.equal(s.allowCommission, false);
  assert.equal(recommendationIssues({}, s, "salary")[0], "Enter the recommended salary increase (or choose no increase)");
  assert.deepEqual(recommendationIssues({ dollars: 1500 }, s, "salary"), []);
  assert.equal(recommendationIssues({ dollars: 0 }, s, "salary").length > 0, true);
  const h = raiseEligibility({ tier: "strong", ready: true, payType: "hybrid", currentRatePct: 10 });
  assert.equal(h.allowDollars && h.allowCommission, true);
  assert.deepEqual(recommendationIssues({ dollars: 1000 }, h, "hybrid"), []);
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5 }, h, "hybrid"), []);
  assert.equal(recommendationIssues({}, raiseEligibility({ tier: "developing", ready: true, payType: "salary", currentRatePct: null }), "salary").length, 0);
});

test("what a step is worth a year", () => {
  assert.equal(stepValue(0.5, 84026, 24), 1751);
  assert.equal(stepValue(0.5, 84026, null), null);
  assert.deepEqual(recommendationCost({ commissionPct: 0.5, dollars: 1000 }, 84026, 24), { commission: 1751, salary: 1000, total: 2751, unknown: false });
  assert.deepEqual(recommendationCost({ none: true, reason: "x" }, 84026, 24), { commission: 0, salary: 0, total: 0, unknown: false });
});

test("pay type and rate parsing", () => {
  assert.equal(payTypeFromComp({ payType: "hybrid" }), "hybrid");
  assert.equal(payTypeFromComp({ base: 0, commissions: 9000 }), "commission");
  assert.equal(payTypeFromComp({ base: 40000, commissions: 9000 }), "hybrid");
  assert.equal(payTypeFromComp({ base: 40000, commissions: 0 }), "salary");
  assert.equal(ratePct("0.28999999999999998"), 29);
  assert.equal(ratePct("30"), 30);
  assert.equal(ratePct(""), null);
  assert.equal(describeRecommendation({ commissionPct: 0.5 }, 29), "+0.5% commission (to 29.5%)");
  assert.equal(describeRecommendation({ dollars: 1500 }, null), "+$1,500 a year salary");
});

// Drafting before the review is scored (COO 2026-12-15).
test("pending: options are open while drafting, nothing blocks yet", () => {
  const c = raiseEligibility({ tier: null, ready: false, payType: "commission", currentRatePct: 29.5 });
  assert.equal(c.state, "pending");
  assert.equal(c.guidelinePct, null);
  assert.equal(c.allowCommission, true);
  assert.deepEqual(c.steps.map((s) => s.allowed), [true, false, false]); // the 30% cap still applies
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5 }, c, "commission"), []);
  const s = raiseEligibility({ tier: null, ready: false, payType: "salary", currentRatePct: null });
  assert.equal(s.allowDollars, true); assert.equal(s.allowCommission, false);
  const h = raiseEligibility({ tier: null, ready: false, payType: "hybrid", currentRatePct: 10 });
  assert.equal(h.allowDollars && h.allowCommission, true);
});

test("approval: a saved increase on a not-eligible result must be removed or marked as an override", () => {
  const dev = raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 24 });
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5 }, dev, "commission"), ["Not eligible (Developing score): remove the recommended increase, or mark it as an override with a reason"]);
  assert.deepEqual(recommendationIssues({ dollars: 1000 }, dev, "salary").length, 1);
  assert.deepEqual(recommendationIssues({}, dev, "commission"), []);
  assert.deepEqual(recommendationIssues({ none: true }, dev, "commission"), []);
  const cap = raiseEligibility({ tier: "exceptional", ready: true, payType: "commission", currentRatePct: 30 });
  assert.equal(recommendationIssues({ commissionPct: 0.5 }, cap, "commission").length, 1);
  // A drafted step carries into the eligible check once scored.
  const strong = raiseEligibility({ tier: "strong", ready: true, payType: "commission", currentRatePct: 24 });
  assert.equal(recommendationIssues({ commissionPct: 1 }, strong, "commission").length, 1); // differs from +0.5% guideline, no reason
  assert.deepEqual(recommendationIssues({ commissionPct: 1, reason: "Took on route 14" }, strong, "commission"), []);
  assert.equal(hasIncrease({ none: true, commissionPct: 1 }), false);
  assert.equal(hasIncrease({ dollars: 0 }), false);
});

// COO 2026-12-16: always say WHY a result isn't eligible; the reviewer may override.
import { eligibilityContext } from "./tech-review-raise";
const ctxBase = { score: 2.85, rawTier: "exceptional" as const, below: [] as string[], standardsNotMet: [] as string[] };
const failSpeed = { status: "fail" as const, effective: "fail" as const, pending: false, severe: 39, severePer1k: 11.01, over80: 0 };

test("a speeding Fail explains itself and what the result would have been", () => {
  const e = raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 29, ctx: { ...ctxBase, speed: failSpeed } });
  assert.equal(e.state, "not_eligible"); assert.equal(e.cause, "speeding");
  assert.match(e.reason, /39 severe speeding events \(11\.0 per 1,000 miles/);
  assert.match(e.reason, /would be Exceptional \(2\.85\)/);
  assert.match(e.reason, /overturn/); assert.match(e.reason, /override/);
});

test("a low score lists what was below target and the standards not met", () => {
  const e = raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 24,
    ctx: { score: 1.8, rawTier: "developing", speed: null, below: ["monthly production $15,200 (target $17,500)"], standardsNotMet: ["uniform standards"] } });
  assert.equal(e.cause, "score"); assert.match(e.reason, /score is 1\.80; Strong needs 2\.0/);
  assert.match(e.reason, /monthly production \$15,200 \(target \$17,500\)/); assert.match(e.reason, /uniform standards/);
});

test("at the cap says the current rate; pending warns about a speeding Fail", () => {
  const cap = raiseEligibility({ tier: "strong", ready: true, payType: "commission", currentRatePct: 30 });
  assert.equal(cap.cause, "cap"); assert.match(cap.reason, /already 30%/); assert.equal(cap.allowDollars, true);
  const p = raiseEligibility({ tier: null, ready: false, payType: "commission", currentRatePct: 29, ctx: { ...ctxBase, speed: { ...failSpeed, pending: true } } });
  assert.equal(p.state, "pending"); assert.match(p.reason, /Heads-up: the speeding check is a Fail/);
});

test("override: always allowed, needs a reason, stays within the cap, and is labelled", () => {
  const e = raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 29, ctx: { ...ctxBase, speed: failSpeed } });
  assert.match(recommendationIssues({ commissionPct: 1 }, e, "commission")[0], /mark it as an override/);
  assert.deepEqual(recommendationIssues({ commissionPct: 1, override: true }, e, "commission"), ["Give the reason for overriding the eligibility result"]);
  assert.deepEqual(recommendationIssues({ commissionPct: 1, override: true, overrideReason: "GPS shared with a trainee" }, e, "commission"), []);
  assert.deepEqual(recommendationIssues({ override: true }, e, "commission"), []); // override toggled, nothing recommended yet = no increase
  assert.equal(describeRecommendation({ commissionPct: 1, override: true }, 29), "+1.0% commission (to 30%) (override: not eligible)");
  const cap = raiseEligibility({ tier: "exceptional", ready: true, payType: "commission", currentRatePct: 30 });
  assert.deepEqual(recommendationIssues({ dollars: 1000, override: true, overrideReason: "Top performer" }, cap, "commission"), []);
  assert.equal(recommendationIssues({ commissionPct: 0.5, override: true, overrideReason: "x" }, cap, "commission")[0], "Pick a commission increase from the options");
});

test("eligibilityContext reads the score, speeding and standards", () => {
  const c = eligibilityContext(
    { score: 2.85, rawTier: "exceptional", metrics: [{ key: "production", label: "Monthly production", weight: 30, value: 15200, meets: 17500, exceeds: 19000, overridden: false, band: 1, state: "scored", effectiveWeight: 30 } as never] },
    { severePer1k: 11.01, over80: 0, miles: 3542, severe: 39 }, { uniform: { score: 1 } }, null);
  assert.equal(c.speed?.status, "fail"); assert.equal(c.speed?.pending, true);
  assert.deepEqual(c.below, ["monthly production $15,200 (target $17,500)"]);
});
