// Annual technician review — the manager's recommended increase (pure, client-safe;
// the form and the server use the same rules).
//
// COO 2026-12-07: "a section … on what the manager suggests for a commission increase
// if the technician is currently on commission, or a salary increase if they're
// currently on salary … a way that identifies if the person is even eligible for an
// increase, and if so, what the increase should be. If they're currently on
// commission, that caps out at 30%. The options should range from 0.5% to a full 1%
// … a field where the manager can input a dollar amount if the employee is salary
// based or has some other sort of hybrid structure."
//
//   • Eligible = the review result is Strong or Exceptional (a Developing result, which
//     includes a confirmed speeding Fail, is not). Decided once the review is scored.
//   • Commission: +0.5%, +0.75% or +1.0% on the rate, never past 30%. A technician
//     already at 30% can't get a commission increase.
//   • Salary: an annual dollar amount. Hybrid: a dollar amount and/or a commission step.
//   • The result's guideline (Exceptional +1.0%, Strong +0.5%) is the default; a
//     different step, or no increase for an eligible technician, needs a reason.
//   • Drafting (COO 2026-12-15 — managers couldn't enter it before the review was
//     scored): while eligibility is still PENDING the same options are open (steps
//     within the 30% cap, a dollar amount for salary/hybrid, or no increase) and save
//     with the draft. It's checked at approval: an eligible result needs a complete
//     recommendation; a NOT-eligible result (Developing, or at the cap) blocks approval
//     until a saved increase is removed — nothing is cleared silently.

import { TIERS, type Tier } from "@/lib/tech-review-score";

export type PayType = "commission" | "salary" | "hybrid";
export const PAY_TYPE_LABEL: Record<PayType, string> = { commission: "Commission", salary: "Salary", hybrid: "Salary + commission (hybrid)" };
export const COMMISSION_CAP_PCT = 30;
export const RAISE_STEPS = [0.5, 0.75, 1.0] as const;

export type Recommendation = {
  payType?: PayType | null; // set only when the manager corrects the pay type
  commissionPct?: number | null; // points added to the commission rate
  dollars?: number | null; // annual salary increase
  none?: boolean; // eligible, but no increase recommended
  reason?: string; // why it differs from the guideline / why none
  note?: string;
};

export type Eligibility = {
  state: "pending" | "eligible" | "not_eligible";
  reason: string;
  guidelinePct: number | null; // the result's guideline step
  steps: { pct: number; allowed: boolean; newRatePct: number | null }[];
  allowCommission: boolean;
  allowDollars: boolean;
  capChecked: boolean; // false when the current rate isn't on file
};

const EPS = 1e-9;

/** Pay type from the pay data: commission when nearly all pay is commission. */
export function payTypeFromComp(c: { payType?: string; commissionRate?: string; base?: number; commissions?: number } | null | undefined): PayType | null {
  if (!c) return null;
  if (c.payType === "commission" || c.payType === "salary" || c.payType === "hybrid") return c.payType;
  const base = c.base ?? 0, comm = c.commissions ?? 0;
  if (comm <= 0) return base > 0 ? "salary" : null;
  return comm / (base + comm) >= 0.8 ? "commission" : base > 0 ? "hybrid" : "commission";
}

/** "0.29" (Paychex) or "29" → 29. */
export function ratePct(rate: string | number | null | undefined): number | null {
  if (rate == null || rate === "") return null;
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round((n < 1 ? n * 100 : n) * 100) / 100;
}

/** The increase options for a pay type and current rate (the 30% cap applied). */
function raiseOptions(payTypeIn: PayType | null, currentRatePct: number | null) {
  const payType = payTypeIn ?? "commission";
  const steps = RAISE_STEPS.map((pct) => ({
    pct,
    newRatePct: currentRatePct != null ? Math.round((currentRatePct + pct) * 100) / 100 : null,
    allowed: currentRatePct == null || currentRatePct + pct <= COMMISSION_CAP_PCT + EPS,
  }));
  const anyStep = steps.some((s) => s.allowed);
  return {
    payType, steps, anyStep,
    allowCommission: payType !== "salary" && anyStep && (payType === "commission" || currentRatePct != null),
    allowDollars: payType !== "commission",
  };
}

export function raiseEligibility(o: { tier: Tier | null; ready: boolean; payType: PayType | null; currentRatePct: number | null }): Eligibility {
  const base = { guidelinePct: null, steps: [], allowCommission: false, allowDollars: false, capChecked: o.currentRatePct != null };
  if (!o.ready || !o.tier) {
    // Drafting: the options are open now; eligibility + the guideline are decided once scored.
    const opt = raiseOptions(o.payType, o.currentRatePct);
    return {
      ...base, state: "pending", steps: opt.steps, allowCommission: opt.allowCommission, allowDollars: opt.allowDollars,
      reason: "Eligibility and the guideline (Exceptional +1.0%, Strong +0.5%) are decided once the review is scored. You can enter your recommendation now; it's checked when you approve.",
    };
  }
  if (o.tier === "developing") return { ...base, state: "not_eligible", reason: "A Developing result isn't eligible for an increase this year." };
  const guidelinePct = TIERS[o.tier].increase;
  const { payType, steps, anyStep, allowCommission, allowDollars } = raiseOptions(o.payType, o.currentRatePct);
  if (payType === "commission" && !anyStep) {
    return { ...base, state: "not_eligible", guidelinePct, steps, reason: `Already at the ${COMMISSION_CAP_PCT}% commission cap, so a commission increase isn't possible.` };
  }
  return {
    state: "eligible", guidelinePct, steps,
    allowCommission,
    allowDollars,
    capChecked: o.currentRatePct != null,
    reason: `${TIERS[o.tier].label} result: eligible. The guideline is +${guidelinePct.toFixed(1)}%${payType === "salary" ? " (as a salary amount)" : ""}.`,
  };
}

/** A commission step or salary dollars is saved (not "no increase"). */
export function hasIncrease(rec: Recommendation): boolean {
  return !rec.none && (rec.commissionPct != null || (rec.dollars != null && rec.dollars > 0));
}

/** What still needs doing before approval (empty when complete). Pending → nothing yet
 *  (approval is blocked until the review is scored anyway). Not eligible → only a saved
 *  increase blocks, so the manager removes it on purpose rather than it vanishing. */
export function recommendationIssues(rec: Recommendation, e: Eligibility, payType: PayType | null): string[] {
  if (e.state === "not_eligible") return hasIncrease(rec) ? ["Not eligible for an increase, so remove the recommended increase"] : [];
  if (e.state !== "eligible") return [];
  const out: string[] = [];
  const reason = (rec.reason ?? "").trim();
  if (rec.none) {
    if (!reason) out.push("Say why no increase is recommended");
    return out;
  }
  const pct = rec.commissionPct ?? null;
  const dollars = rec.dollars ?? null;
  if (pct != null) {
    const step = e.steps.find((s) => Math.abs(s.pct - pct) < EPS);
    if (!step || !e.allowCommission) out.push("Pick a commission increase from the options");
    else if (!step.allowed) out.push(`That would pass the ${COMMISSION_CAP_PCT}% commission cap`);
    else if (e.guidelinePct != null && Math.abs(pct - e.guidelinePct) > EPS && !reason) out.push("Give a reason for an increase different from the guideline");
  }
  if (dollars != null && (!Number.isFinite(dollars) || dollars <= 0)) out.push("Enter the salary increase as a dollar amount");
  if (dollars != null && !e.allowDollars) out.push("A dollar amount is for salary or hybrid pay");
  if (pct == null && (dollars == null || dollars <= 0)) {
    out.push(payType === "salary" ? "Enter the recommended salary increase (or choose no increase)" : "Recommend an increase (or choose no increase)");
  }
  return out;
}

/** What a commission step is worth a year: annualized commissions ÷ current rate × step
 *  (the production the commission is paid on, times the extra points). */
export function stepValue(stepPct: number, commissionsAnnual: number | null | undefined, currentRatePct: number | null): number | null {
  if (!commissionsAnnual || !currentRatePct) return null;
  return Math.round((commissionsAnnual / currentRatePct) * stepPct);
}

/** Annual cost of a recommendation (commission step value + salary dollars). */
export function recommendationCost(rec: Recommendation, commissionsAnnual: number | null | undefined, currentRatePct: number | null): { commission: number; salary: number; total: number; unknown: boolean } {
  if (rec.none) return { commission: 0, salary: 0, total: 0, unknown: false };
  const c = rec.commissionPct != null ? stepValue(rec.commissionPct, commissionsAnnual, currentRatePct) : 0;
  const s = rec.dollars != null && rec.dollars > 0 ? rec.dollars : 0;
  return { commission: c ?? 0, salary: s, total: (c ?? 0) + s, unknown: rec.commissionPct != null && c == null };
}

/** One line for notices and the approver ("+0.5% commission (to 29.5%) · +$1,500 a year"). */
export function describeRecommendation(rec: Recommendation, currentRatePct: number | null): string {
  if (rec.none) return "No increase recommended";
  const parts: string[] = [];
  if (rec.commissionPct != null) parts.push(`+${rec.commissionPct.toFixed(2).replace(/0$/, "")}% commission${currentRatePct != null ? ` (to ${(currentRatePct + rec.commissionPct).toFixed(2).replace(/\.?0+$/, "")}%)` : ""}`);
  if (rec.dollars != null && rec.dollars > 0) parts.push(`+$${Math.round(rec.dollars).toLocaleString("en-US")} a year salary`);
  return parts.join(" · ") || "Not set";
}
