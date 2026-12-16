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

import { TIERS, RATING_ITEMS, ratingMet, speedOutcome, speedStatusFromData, type Tier, type ScoreResult, type SpeedStatus } from "@/lib/tech-review-score";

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
  // COO 2026-12-16: the reviewer may ALWAYS override a "not eligible" result and
  // recommend an increase anyway, with a reason. The override is shown on the review,
  // in the change log, to the approver and in the super-admin approval notice.
  override?: boolean;
  overrideReason?: string;
};

/** Why a result is (or may become) not eligible — built from the score so the
 *  reviewer is always told the cause and what they can do (COO 2026-12-16). */
export type EligibilityContext = {
  score: number | null;
  rawTier: Tier | null; // before the speeding gate
  speed: { status: SpeedStatus; effective: SpeedStatus; pending: boolean; severe: number | null; severePer1k: number | null; over80: number | null } | null;
  below: string[]; // scored items below target, e.g. "monthly production $15,200 (target $17,500)"
  standardsNotMet: string[];
};

const fmtMetric = (key: string, v: number | null) => v == null ? "—" : key === "production" ? `$${Math.round(v).toLocaleString("en-US")}` : `${Math.round(v * 10) / 10}%`;

export function eligibilityContext(
  res: Pick<ScoreResult, "score" | "rawTier" | "metrics">,
  speeding: { severePer1k: number | null; over80: number | null; miles: number | null; severe?: number | null } | null | undefined,
  ratings: Record<string, { score?: number | null } | undefined> | null | undefined,
  speedingDecision: "confirmed" | "overturned" | null | undefined,
): EligibilityContext {
  const status = speedStatusFromData(speeding ?? null);
  const out = speedOutcome(status, speedingDecision ?? null);
  return {
    score: res.score,
    rawTier: res.rawTier,
    speed: speeding ? { status, effective: out.effective, pending: out.pending, severe: speeding.severe ?? null, severePer1k: speeding.severePer1k, over80: speeding.over80 } : null,
    below: res.metrics.filter((m) => m.state === "scored" && m.band === 1).map((m) => `${m.label.toLowerCase()} ${fmtMetric(m.key, m.value)} (target ${fmtMetric(m.key, m.meets)})`),
    standardsNotMet: RATING_ITEMS.filter((r) => ratingMet(ratings?.[r.key]?.score) === false).map((r) => r.label.toLowerCase()),
  };
}

function speedingWhy(sp: NonNullable<EligibilityContext["speed"]>): string {
  const parts: string[] = [];
  if (sp.severe != null && sp.severePer1k != null) parts.push(`${sp.severe} severe speeding events (${sp.severePer1k.toFixed(1)} per 1,000 miles; a Fail is above 2.5)`);
  if (sp.over80) parts.push(`${sp.over80} at 80+ mph`);
  return parts.join(" and ") || "the GPS speeding data";
}

export type Eligibility = {
  state: "pending" | "eligible" | "not_eligible";
  reason: string;
  /** What made it not eligible (or will, once scored): drives the explanation. */
  cause?: "speeding" | "score" | "cap" | null;
  /** Short form for blockers, notices and the list ("speeding Fail", …). */
  causeShort?: string | null;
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

export function raiseEligibility(o: { tier: Tier | null; ready: boolean; payType: PayType | null; currentRatePct: number | null; ctx?: EligibilityContext | null }): Eligibility {
  const base = { guidelinePct: null, steps: [], allowCommission: false, allowDollars: false, capChecked: o.currentRatePct != null, cause: null, causeShort: null };
  const sp = o.ctx?.speed ?? null;
  const speedFail = !!sp && sp.effective === "fail";
  const overrideHint = " If you still want to recommend an increase, you can override this with a reason; the override is shown on the review.";
  if (!o.ready || !o.tier) {
    // Drafting: the options are open now; eligibility + the guideline are decided once scored.
    const opt = raiseOptions(o.payType, o.currentRatePct);
    const heads = speedFail
      ? ` Heads-up: the speeding check is a Fail (${speedingWhy(sp!)}), so unless it's overturned there will be no increase.`
      : sp?.effective === "caution" ? " Heads-up: the speeding check is a Caution, which caps the result at Strong (+0.5%)." : "";
    return {
      ...base, state: "pending", steps: opt.steps, allowCommission: opt.allowCommission, allowDollars: opt.allowDollars,
      cause: speedFail ? "speeding" : null, causeShort: speedFail ? "speeding Fail" : null,
      reason: "Eligibility and the guideline (Exceptional +1.0%, Strong +0.5%) are decided once the review is scored. You can enter your recommendation now; it's checked when you approve." + heads,
    };
  }
  if (o.tier === "developing") {
    // Explain the cause: the speeding gate, the score, or both.
    const opt = raiseOptions(o.payType, o.currentRatePct);
    const ctx = o.ctx;
    const scoreLow = !ctx?.rawTier || ctx.rawTier === "developing";
    const scoreWhy = ctx && ctx.score != null
      ? `The score is ${ctx.score.toFixed(2)}; Strong needs 2.0.${ctx.below.length ? ` Below target: ${ctx.below.join("; ")}.` : ""}${ctx.standardsNotMet.length ? ` Performance standards not met: ${ctx.standardsNotMet.join(", ")}.` : ""}`
      : "The score is below the 2.0 needed for Strong.";
    let reason: string; let cause: Eligibility["cause"]; let causeShort: string;
    if (speedFail && !scoreLow) {
      reason = `The speeding check is a Fail: ${speedingWhy(sp!)}. Without it the result would be ${TIERS[ctx!.rawTier!].label} (${ctx!.score?.toFixed(2)}). ${sp!.pending ? "Confirm the speeding result, or overturn it with a reason if the GPS data is wrong (another driver, a misread speed limit)." : "If the GPS data is wrong (another driver, a misread speed limit), overturn the speeding result with a reason."}`;
      cause = "speeding"; causeShort = "speeding Fail";
    } else if (speedFail) {
      reason = `The score is below Strong, and the speeding check is also a Fail (${speedingWhy(sp!)}). ${scoreWhy}`;
      cause = "score"; causeShort = "Developing score and speeding Fail";
    } else {
      reason = `The result is Developing. ${scoreWhy}`;
      cause = "score"; causeShort = "Developing score";
    }
    return { ...base, state: "not_eligible", steps: opt.steps, allowCommission: opt.allowCommission, allowDollars: opt.allowDollars, cause, causeShort, reason: reason + overrideHint };
  }
  const guidelinePct = TIERS[o.tier].increase;
  const { payType, steps, anyStep, allowCommission, allowDollars } = raiseOptions(o.payType, o.currentRatePct);
  if (payType === "commission" && !anyStep) {
    return {
      ...base, state: "not_eligible", guidelinePct, steps, allowDollars: true, cause: "cap", causeShort: `at the ${COMMISSION_CAP_PCT}% cap`,
      reason: `No commission increase is possible: the rate is already ${o.currentRatePct}%, at the ${COMMISSION_CAP_PCT}% cap (the result is ${TIERS[o.tier].label}). If the pay type is wrong, change it above. To recognize the result another way, override with a dollar amount and a reason; the override is shown on the review.`,
    };
  }
  return {
    state: "eligible", guidelinePct, steps,
    allowCommission,
    allowDollars,
    capChecked: o.currentRatePct != null,
    reason: `${TIERS[o.tier].label} result: eligible. The guideline is +${guidelinePct.toFixed(1)}%${payType === "salary" ? " (as a salary amount)" : ""}.${o.tier === "strong" && sp?.effective === "caution" && o.ctx?.rawTier === "exceptional" ? " The speeding Caution capped it at Strong; without it the result would be Exceptional." : ""}`,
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
  if (e.state === "not_eligible") {
    if (!hasIncrease(rec)) return [];
    if (!rec.override) return [`Not eligible (${e.causeShort ?? "see the reason above"}): remove the recommended increase, or mark it as an override with a reason`];
    // Override (COO 2026-12-16): allowed, but it needs a reason and must stay within the cap.
    const out: string[] = [];
    if (!(rec.overrideReason ?? "").trim()) out.push("Give the reason for overriding the eligibility result");
    if (rec.commissionPct != null) {
      const step = e.steps.find((s) => Math.abs(s.pct - rec.commissionPct!) < EPS);
      if (!step || !e.allowCommission) out.push("Pick a commission increase from the options");
      else if (!step.allowed) out.push(`That would pass the ${COMMISSION_CAP_PCT}% commission cap`);
    }
    if (rec.dollars != null && (!Number.isFinite(rec.dollars) || rec.dollars <= 0)) out.push("Enter the increase as a dollar amount");
    if (rec.dollars != null && rec.dollars > 0 && !e.allowDollars) out.push("A dollar amount is for salary or hybrid pay");
    return out;
  }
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
  const ov = rec.override && hasIncrease(rec) ? " (override: not eligible)" : "";
  if (rec.commissionPct != null) parts.push(`+${rec.commissionPct.toFixed(2).replace(/0$/, "")}% commission${currentRatePct != null ? ` (to ${(currentRatePct + rec.commissionPct).toFixed(2).replace(/\.?0+$/, "")}%)` : ""}`);
  if (rec.dollars != null && rec.dollars > 0) parts.push(`+$${Math.round(rec.dollars).toLocaleString("en-US")} a year salary`);
  return (parts.join(" · ") || "Not set") + ov;
}
