// Annual technician review — scoring (pure, client-safe; shared by the form and
// the server so the grade a manager sees is exactly the grade that is saved).
//
// COO-approved rules (2026-12-01):
//   • Scored items and weights: production vs target 30 · growth 15 ·
//     cancellations a year 15 · idle 10 · the four manager ratings 30.
//   • Each scored item earns 3 (Exceeds), 2 (Meets) or 1 (Below).
//   • Tiers on the weighted average: Exceptional ≥ 2.6 (+1.0%), Strong ≥ 2.0
//     (+0.5%), Developing < 2.0 (no increase).
//   • Speeding is a GATE, not a weight: a confirmed Caution caps the tier at
//     Strong; a confirmed Fail means no increase. Caution/Fail must be confirmed
//     or overturned (with a reason) before the review can be approved.
//   • A manager may change any target (with a reason). At or above the manager's
//     target = Met. A manager may mark a number as a data problem (with a
//     reason): it drops out and the remaining weights scale up — it never turns
//     into an automatic "Meets".
//   • Callbacks never count against a technician (weight 0, discussion only).
//     Vehicle inspections are discussion only for 2026 (scored from 2027).
//
// COO changes (2026-12-07):
//   • Production targets depend on the kind of route: pest/GHP $17,500 (goal
//     $19,000), lawn $25,000 (goal $27,000). Service routes (Potter, Schultz)
//     rise and fall with the work that comes in, so their production is not
//     scored at all (no blocker) unless a manager chooses to set a target.
//   • Cancellations are scored on SERVICE-RELATED reasons only (unhappy, new vendor…):
//     moves, finances and unclear reasons are shown for discussion. Service-related
//     cancellations a year: 3% or under = Met, 1.5% or under = Exceeds.
//   • Speeding is about a PATTERN: severe events count toward Caution / Fail only
//     from SEVERE_PATTERN_MIN (4) events up. Two or three (e.g. 50 in a 35) are
//     shown for discussion but never lower the result. 80+ mph rules unchanged.

export type MetricKey = "production" | "growth" | "cancels" | "idle";
export type Band = 3 | 2 | 1;
export type Tier = "exceptional" | "strong" | "developing";
export type SpeedStatus = "pass" | "caution" | "fail" | "none";
export type RouteType = "pest" | "lawn" | "service";
/** Older data said "pest_lawn" for every non-service route. */
export const normRouteType = (t: string | null | undefined): RouteType => (t === "service" ? "service" : t === "lawn" ? "lawn" : "pest");
export const ROUTE_TYPE_LABEL: Record<RouteType, string> = { pest: "Pest control / GHP route", lawn: "Lawn route", service: "Service route" };

export type MetricDef = {
  key: MetricKey;
  label: string;
  weight: number; // percent
  better: "higher" | "lower";
  unit: "money" | "pct";
  /** Default thresholds; `null` meets = the manager must set one (service routes). */
  defaults: (routeType: RouteType) => { meets: number | null; exceeds: number | null };
  /** "under 20%" is strict; "8% or less" is not. */
  strict?: boolean;
  blurb: string;
};

export const METRICS: MetricDef[] = [
  {
    key: "production", label: "Monthly production", weight: 30, better: "higher", unit: "money",
    defaults: (t) => (t === "service" ? { meets: null, exceeds: null } : t === "lawn" ? { meets: 25000, exceeds: 27000 } : { meets: 17500, exceeds: 19000 }),
    blurb: "Average production per month worked, two-technician jobs split evenly.",
  },
  {
    key: "growth", label: "Route growth", weight: 15, better: "higher", unit: "pct",
    defaults: () => ({ meets: 0, exceeds: 7 }),
    blurb: "Average monthly production early in the year compared with Sep–Nov.",
  },
  {
    key: "cancels", label: "Service-related cancellations", weight: 15, better: "lower", unit: "pct",
    defaults: () => ({ meets: 3, exceeds: 1.5 }),
    blurb: "Cancellations for service reasons (unhappy, new vendor) as a share of the route's accounts, scaled to a year. Moves, finances and unclear reasons don't count.",
  },
  {
    key: "idle", label: "Idle time", weight: 10, better: "lower", unit: "pct", strict: true,
    defaults: () => ({ meets: 25, exceeds: 20 }),
    blurb: "Engine running while parked, as a share of engine time (GPS).",
  },
];
export const RATINGS_WEIGHT = 30;

// The four performance standards are MET or NOT MET (COO 2026-12-07: "how does someone
// exceed with uniform standards?"). Met is full credit (3): meeting the standard is the
// expectation and the KPIs decide who stands out. Not met scores 1 and needs a written
// corrective action. Older 3/2/1 ratings read as Met (3 or 2) or Not met (1).
// Definitions follow the Employee Handbook (dress code, PestPac mobile app, company
// vehicles, customer conduct).
export const RATING_ITEMS = [
  {
    key: "communication", label: "Communication with the operations team",
    standard: [
      "Answers or returns calls and texts from the office promptly during the workday",
      "Tells the office right away about running late, a stop that can't be done or needs rescheduling, a customer concern, or a request for added service",
      "Logs in and out of every appointment in the PestPac mobile app and leaves clear service notes",
      "No end-of-day surprises: the office hears about problems from the technician, not the customer",
    ],
  },
  {
    key: "uniform", label: "Uniform and dress code",
    standard: [
      "Company-issued shirt and pants every day, shirt tucked in (including gas and lunch stops), belt, black work boots or shoes",
      "Uniform clean and free of stains and chemical, tobacco or body odors",
      "No non-company hats or outer layers worn over the uniform",
      "Long hair secured at or above the collar; no jewelry other than a wedding band",
    ],
  },
  {
    key: "vehicle", label: "Vehicle cleaning and upkeep",
    standard: [
      "Truck clean inside and out and kept organized",
      "Chemicals and equipment secured and stored properly",
      "Maintenance needs and damage reported to the manager promptly",
      "No smoking or passengers in the company vehicle; monthly vehicle inspections are a good guide",
    ],
  },
  {
    key: "customer", label: "Customer interaction",
    standard: [
      "Courteous and professional with every customer",
      "Explains what was done and what to expect next",
      "Follows through on customer requests",
      "No substantiated complaints about conduct; professional written messages (no slang or all caps)",
    ],
  },
] as const;
/** Met / Not met from a stored rating (older 3-point ratings: 3 or 2 = Met). */
export const ratingMet = (s: number | null | undefined): boolean | null => (s == null ? null : s >= 2);
export type RatingKey = (typeof RATING_ITEMS)[number]["key"];

export const COMMENT_PROMPTS = [
  { key: "exemplifies", label: "How this technician exemplifies a model Clements technician", hint: "Punctuality, reliability, thoroughness, attitude" },
  { key: "success", label: "Qualities most instrumental in their success", hint: "Organization, customer service, adaptability, habits to keep" },
  { key: "improve", label: "Areas for improvement", hint: "Actions, skills or processes to adopt or prioritize" },
  { key: "discontinue", label: "Actions to discontinue", hint: "Behaviors, habits or practices to stop" },
  { key: "notes", label: "Manager notes", hint: "Other observations about overall performance" },
  { key: "focus", label: "Key things to focus on", hint: "The takeaways you agreed on together" },
  { key: "goals", label: "Next steps and goals for the coming year", hint: "Professional development, goals, next steps" },
] as const;

export const TIERS: Record<Tier, { label: string; increase: number; min: number }> = {
  exceptional: { label: "Exceptional", increase: 1.0, min: 2.6 },
  strong: { label: "Strong", increase: 0.5, min: 2.0 },
  developing: { label: "Developing", increase: 0, min: 0 },
};

export const BAND_LABEL: Record<Band, string> = { 3: "Exceeds", 2: "Met", 1: "Below" };

export const TARGET_REASONS = [
  { code: "service_route", label: "Service route" },
  { code: "small_route", label: "Small route" },
  { code: "new_hire", label: "New to Clements / partial year" },
  { code: "acquired_route", label: "Acquired or rebuilt route" },
  { code: "data_context", label: "Known data issue" },
  { code: "other", label: "Other" },
] as const;

export type TargetOverride = { meets: number | null; exceeds: number | null; reasonCode?: string; reason?: string };
export type Inputs = {
  routeType: RouteType | "pest_lawn";
  values: Record<MetricKey, number | null>;
  targets?: Partial<Record<MetricKey, TargetOverride>>;
  exclusions?: Partial<Record<MetricKey, { reason: string }>>;
  ratings?: Partial<Record<RatingKey, { score?: number | null; note?: string; action?: string }>>;
  speedStatus: SpeedStatus;
  speedingDecision?: "confirmed" | "overturned" | null;
};

export type MetricResult = {
  key: MetricKey; label: string; weight: number; value: number | null;
  meets: number | null; exceeds: number | null; overridden: boolean;
  band: Band | null;
  state: "scored" | "excluded" | "no_data" | "needs_target" | "not_scored";
  note?: string;
  effectiveWeight: number; // after re-weighting
};

export type ScoreResult = {
  metrics: MetricResult[];
  ratingsAvg: number | null;
  ratingsComplete: boolean;
  ratingsEffectiveWeight: number;
  score: number | null; // 1-3
  rawTier: Tier | null; // before the speeding gate
  tier: Tier | null;
  increasePct: number | null;
  capped: null | "caution" | "fail";
  blockers: string[]; // why it can't be approved yet
};

export function bandFor(def: Pick<MetricDef, "better" | "strict">, value: number, meets: number, exceeds: number | null): Band {
  if (def.better === "higher") {
    if (exceeds != null && value >= exceeds) return 3;
    return value >= meets ? 2 : 1;
  }
  const under = (v: number, t: number) => (def.strict ? v < t : v <= t);
  if (exceeds != null && under(value, exceeds)) return 3;
  return value <= meets ? 2 : 1;
}

export function tierFor(score: number): Tier {
  return score >= TIERS.exceptional.min ? "exceptional" : score >= TIERS.strong.min ? "strong" : "developing";
}

/** Effective speeding outcome after the manager's check. */
export function speedOutcome(status: SpeedStatus, decision?: "confirmed" | "overturned" | null): { effective: SpeedStatus; pending: boolean } {
  if (status === "caution" || status === "fail") {
    if (decision === "overturned") return { effective: "pass", pending: false };
    if (decision === "confirmed") return { effective: status, pending: false };
    return { effective: status, pending: true };
  }
  return { effective: status, pending: false };
}

export function scoreReview(inp: Inputs): ScoreResult {
  const blockers: string[] = [];
  const routeType = normRouteType(inp.routeType);
  const metrics: MetricResult[] = METRICS.map((def) => {
    const d = def.defaults(routeType);
    const o = inp.targets?.[def.key];
    const meets = o && o.meets != null ? o.meets : d.meets;
    const exceeds = o ? (o.exceeds ?? null) : d.exceeds;
    const overridden = !!o && (o.meets !== d.meets || (o.exceeds ?? null) !== d.exceeds);
    const value = inp.values[def.key];
    const base = { key: def.key, label: def.label, weight: def.weight, value, meets, exceeds, overridden, effectiveWeight: 0 };
    if (inp.exclusions?.[def.key]) return { ...base, band: null, state: "excluded" as const, note: inp.exclusions[def.key]!.reason };
    if (value == null) return { ...base, band: null, state: "no_data" as const, note: "Not enough history to measure" };
    if (meets == null) {
      if (routeType === "service" && def.key === "production") {
        return { ...base, band: null, state: "not_scored" as const, note: "Service route: production rises and falls with the work that comes in, so it isn't scored" };
      }
      blockers.push(`Set a ${def.label.toLowerCase()} target`);
      return { ...base, band: null, state: "needs_target" as const };
    }
    return { ...base, band: bandFor(def, value, meets, exceeds), state: "scored" as const };
  });

  // Met = full credit (3), Not met = 1.
  const scores = RATING_ITEMS.map((r) => ratingMet(inp.ratings?.[r.key]?.score)).filter((m): m is boolean => m != null).map((m) => (m ? 3 : 1));
  const ratingsComplete = scores.length === RATING_ITEMS.length;
  if (!ratingsComplete) blockers.push("Mark all four performance standards Met or Not met");
  for (const r of RATING_ITEMS) {
    const v = inp.ratings?.[r.key];
    if (ratingMet(v?.score) === false && !(v?.action ?? "").trim()) blockers.push(`Write the corrective action for ${r.label.toLowerCase()}`);
  }
  const ratingsAvg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;

  // Re-weight across what actually counts.
  const scored = metrics.filter((m) => m.state === "scored");
  const totalW = scored.reduce((s, m) => s + m.weight, 0) + (ratingsAvg != null ? RATINGS_WEIGHT : 0);
  let sum = 0;
  for (const m of scored) { m.effectiveWeight = totalW ? (m.weight / totalW) * 100 : 0; sum += (m.band as number) * m.weight; }
  const ratingsEffectiveWeight = ratingsAvg != null && totalW ? (RATINGS_WEIGHT / totalW) * 100 : 0;
  if (ratingsAvg != null) sum += ratingsAvg * RATINGS_WEIGHT;
  const score = totalW ? Math.round((sum / totalW) * 100) / 100 : null;

  const sp = speedOutcome(inp.speedStatus, inp.speedingDecision);
  if (sp.pending) blockers.push("Confirm or overturn the speeding result");

  const rawTier = score != null ? tierFor(score) : null;
  let tier = rawTier;
  let capped: ScoreResult["capped"] = null;
  if (tier && sp.effective === "fail") { if (tier !== "developing") capped = "fail"; tier = "developing"; }
  else if (tier === "exceptional" && sp.effective === "caution") { capped = "caution"; tier = "strong"; }
  return {
    metrics, ratingsAvg, ratingsComplete, ratingsEffectiveWeight, score, rawTier, tier,
    increasePct: tier ? TIERS[tier].increase : null, capped, blockers,
  };
}

/** The tier the review would get with company targets and no exclusions — used
 *  to flag overrides that changed the outcome for the approver. */
export function tierWithoutOverrides(inp: Inputs): Tier | null {
  return scoreReview({ ...inp, targets: {}, exclusions: {} }).tier;
}

export function callbackBand(pct: number | null): { label: string; tone: "good" | "neutral" | "discuss" } | null {
  if (pct == null) return null;
  if (pct < 2) return { label: "Very good (under 2%)", tone: "good" };
  if (pct > 4) return { label: "Worth a conversation (over 4%)", tone: "discuss" };
  return { label: "Typical (2–4%)", tone: "neutral" };
}

/** Service-related cancellations a year, % of accounts (COO 2026-12-07): the route's
 *  annual cancellation rate × the service-related share of its cancelled services. */
export function serviceCancelPct(c: { annualPct: number | null; all: number | null; service: number | null } | null | undefined): number | null {
  if (!c || c.annualPct == null) return null;
  if (!c.all) return 0;
  return Math.round(((c.annualPct * (c.service ?? 0)) / c.all) * 100) / 100;
}

/** Severe events (20+ over or 80+) only count once they form a pattern (COO 2026-12-07). */
export const SEVERE_PATTERN_MIN = 4;

/** Speeding status from the data (before the manager's check). */
export function speedStatusFromData(sp: { severePer1k: number | null; over80: number | null; miles: number | null; severe?: number | null } | null): SpeedStatus {
  if (!sp || sp.severePer1k == null) return "none";
  const o80 = sp.over80 ?? 0;
  // A handful of severe events is a conversation, not a mark against the result.
  const pattern = sp.severe == null || sp.severe >= SEVERE_PATTERN_MIN;
  if ((pattern && sp.severePer1k > 2.5) || o80 >= 3) return "fail";
  if ((pattern && sp.severePer1k > 1.0) || o80 >= 1) return "caution";
  return "pass";
}

export const SPEED_LABEL: Record<SpeedStatus, string> = { pass: "Pass", caution: "Caution", fail: "Fail", none: "No GPS data" };

/** Whole days until the end of a due date (Eastern), for the "n days left" chips. */
export function daysUntilDue(dueDate: string, now: number = Date.now()): number {
  return Math.ceil((new Date(`${dueDate}T23:59:59-05:00`).getTime() - now) / 864e5);
}

// Technician sign-off (COO 2026-12-17): technicians aren't on Canopy yet, so the 2026
// round has NO technician signature: the manager's approval is final and the
// technician isn't sent a sign request. From the 2027 reviews on, every technician
// must sign (acknowledge) their approved review.
export const TECH_SIGNOFF_FROM_YEAR = 2027;
export const techSignoffRequired = (year: number) => year >= TECH_SIGNOFF_FROM_YEAR;
