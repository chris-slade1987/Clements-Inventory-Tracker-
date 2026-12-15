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

test("approval: a saved increase on a not-eligible result must be removed", () => {
  const dev = raiseEligibility({ tier: "developing", ready: true, payType: "commission", currentRatePct: 24 });
  assert.deepEqual(recommendationIssues({ commissionPct: 0.5 }, dev, "commission"), ["Not eligible for an increase, so remove the recommended increase"]);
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
