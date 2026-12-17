import "server-only";
import { prisma } from "@/lib/prisma";
import { isSuperAdmin, type SessionUser } from "@/lib/auth";
import techPhoneList from "@/prisma/data/tech-numbers.json";
import { postSystemThread, employeeRecipient } from "@/lib/threads";
import { reviewAudience, canConductReview, superAdminRecipients } from "@/lib/review-access";
import { inboxNotified, type NotifiedPerson } from "@/lib/submit-receipt";
import {
  METRICS, RATING_ITEMS, COMMENT_PROMPTS, TIERS, scoreReview, speedStatusFromData, tierWithoutOverrides, normRouteType, serviceCancelPct,
  type Inputs, type MetricKey, type TargetOverride, techSignoffRequired } from "@/lib/tech-review-score";
import { estimateComp, type CompYtd } from "@/lib/tech-review-comp";
import { pickReviewEmployee, linkMatchesReview, type LinkEmployee, type PhoneRow } from "@/lib/tech-review-match";
import { raiseEligibility, eligibilityContext, recommendationIssues, payTypeFromComp, ratePct, describeRecommendation, hasIncrease, RAISE_STEPS, type Recommendation } from "@/lib/tech-review-raise";

// Annual technician review — server side (COO 2026-12-01). The KPI numbers come
// from the committed data file prisma/data/tech-reviews/<year>.json (built from
// the PestPac + Verizon Connect exports; technicians only; two-tech jobs split
// 50/50) and are never editable. Pay comes from TechCompensation (super-admin
// upload, never committed). Who may do what:
//   • edit + approve: super admins / admins, the branch manager of the tech's
//     branch, and the tech's supervisor on the org chart (e.g. a manager who
//     supervises a tech on another branch's route);
//   • view: the above, HR (April), and — once approved — the technician;
//   • pay is visible to exactly those viewers (it's their own review).

export const REVIEW_YEAR = 2026;
const BRANCH_SLUG: Record<string, string> = { "Vero Beach": "vero", Stuart: "stuart", Orlando: "orlando", Naples: "naples" };

export type TechData = {
  route: string; branch: string; technician: string; routeType: "pest" | "lawn" | "service" | "pest_lawn"; status: string; monthsWorked: number | null;
  production: { avgMonth: number | null; avgMonthFullCredit: number | null; months: number[]; growthPct: number | null; growthVsBranch: number | null; branchGrowthMedian: number | null };
  accounts: { gains: number | null; losses: number | null; net: number | null; netValue: number | null; activeEst: number | null; openOrders: number | null };
  cancels: { annualPct: number | null; all: number | null; service: number | null; life: number | null; unclear: number | null; servicePer100: number | null; reasons: { reason: string; group: string; count: number }[] };
  callbacks: { pctOfStops: number | null; count: number | null };
  gps: null | { days: number | null; start: string; end: string; spanHrs: number | null; driveHrs: number | null; idlePct: number | null; idleMin: number | null; milesPerDay: number | null; stopsPerDay: number | null; invoicesPerDay: number | null; prodPerDay: number | null; prodPerDriveHr: number | null; prodPerMile: number | null; daysNoGps: number | null; gpsNoProd: number | null; afterHoursTrips: number | null; weekendDays: number | null; earlyEndPct: number | null };
  speeding: { miles: number | null; events: number | null; severe: number | null; max: number | null; over80: number | null; per1k: number | null; severePer1k: number | null; severeEvents: { date: string; time: string; limit: number; speed: number; where: string }[] };
  flags: string[];
};
export type Benchmarks = {
  serviceCancelPct?: number | null;
  avgMonthPest?: number | null; avgMonthLawn?: number | null; monthlyPestMedian?: number[]; monthlyLawnMedian?: number[];
  avgMonthPestLawn: number | null; growthPct: number | null; annualCancelPct: number | null; callbacksPct: number | null; idlePct: number | null;
  prodPerDay: number | null; severePer1k: number | null; monthlyPestLawnMedian: number[]; cancelReasonMix: { reason: string; group: string; count: number }[];
};
export type ReviewDataFile = { rev: number; year: number; periodLabel: string; dueDate: string; sources: string; benchmarks: Benchmarks; technicians: TechData[] };

export async function loadReviewData(year = REVIEW_YEAR): Promise<ReviewDataFile | null> {
  if (year !== 2026) return null;
  return (await import("@/prisma/data/tech-reviews/2026.json")).default as unknown as ReviewDataFile;
}

export const parse = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };

// ── Healer: one review row per technician in the data file ────────────────────
let _inflight: Promise<void> | null = null;
export function ensureTechReviews(): Promise<void> {
  if (!_inflight) _inflight = run().catch((e) => { console.error("ensureTechReviews failed (non-fatal):", e); }).finally(() => { setTimeout(() => { _inflight = null; }, 60_000); });
  return _inflight;
}
// Link version: bump when the linking rules change so every row is re-checked once.
const LINK_VERSION = "link2";
async function run() {
  const data = await loadReviewData();
  if (!data) return;
  const key = `tech_reviews_rev:${data.year}`;
  const want = `${data.rev}:${LINK_VERSION}`;
  const marker = await prisma.setting.findUnique({ where: { key } });
  const unmatched = await prisma.techReview.count({ where: { year: data.year, employeeId: null } });
  if (marker?.value === want && unmatched === 0) return;
  const all = await prisma.employee.findMany({
    select: { id: true, name: true, nickname: true, branch: true, routeNumber: true, status: true, reportsToId: true },
  });
  const byId = new Map(all.map((e) => [e.id, e]));
  const emps: LinkEmployee[] = all.filter((e) => e.status === "active").map((e) => ({ id: e.id, name: e.name, nickname: e.nickname, branch: e.branch, routeNumber: e.routeNumber, hasSupervisor: !!e.reportsToId }));
  const phone = (techPhoneList as { people: PhoneRow[] }).people;
  for (const t of data.technicians) {
    const branch = BRANCH_SLUG[t.branch] ?? null;
    const best = pickReviewEmployee({ technician: t.technician, route: t.route, branch }, phone, emps);
    const existing = await prisma.techReview.findUnique({ where: { year_technicianName: { year: data.year, technicianName: t.technician } } });
    if (!existing) { await prisma.techReview.create({ data: { year: data.year, technicianName: t.technician, route: t.route, branch, employeeId: best } }); continue; }
    // Correct a link that is missing, names another person (privacy), points at an
    // inactive profile, or sits on a duplicate profile that's off the org chart —
    // the conducting supervisor is found through this link (COO 2026-12-17).
    const cur = existing.employeeId ? byId.get(existing.employeeId) ?? null : null;
    const curOk = !!cur && linkMatchesReview(t.technician, cur);
    const bestEmp = best ? byId.get(best) ?? null : null;
    let employeeId = existing.employeeId;
    if (!curOk) employeeId = best; // wrong person or none → best (or unlink)
    else if (best && best !== cur!.id && (cur!.status !== "active" || (!cur!.reportsToId && !!bestEmp?.reportsToId))) employeeId = best;
    if (employeeId !== existing.employeeId) {
      console.log(`[tech-reviews] relink ${t.technician}: ${cur?.name ?? "none"} → ${employeeId ? byId.get(employeeId)?.name : "none"}`);
    }
    const open = existing.status === "not_started" || existing.status === "in_progress";
    if (open || employeeId !== existing.employeeId) {
      await prisma.techReview.update({ where: { id: existing.id }, data: { ...(open ? { route: t.route, branch } : {}), employeeId } });
    }
  }
  await prisma.setting.upsert({ where: { key }, update: { value: want }, create: { key, value: want } });
}

// ── Access ─────────────────────────────────────────────────────────────────────
// COO 2026-12-08: a review is seen only by the supervisor providing it, the person
// reviewed and super admins — nobody else unless the technician is their direct
// report. So the technician's direct supervisor on the org chart conducts it; when
// no supervisor is on file, the technician's branch manager stands in (so no review
// is orphaned). HR flags, senior leadership and team-scoped admins get no access by
// role alone. The technician sees their own once it's approved.
type ReviewLite = { branch: string | null; employeeId: string | null; status: string; approvedByUserId?: string | null };
// A supervisor "on file" must be someone who can sign in to conduct it; a supervisor
// with no active login leaves the review to the branch manager (COO 2026-12-17).
const CONDUCTING_SUPERVISOR = { reportsToId: { not: null }, reportsTo: { user: { is: { active: true } } } } as const;
async function supervisorOf(employeeId: string | null): Promise<{ id: string; name: string } | null> {
  if (!employeeId) return null;
  const e = await prisma.employee.findFirst({ where: { id: employeeId, ...CONDUCTING_SUPERVISOR }, select: { reportsTo: { select: { id: true, name: true } } } });
  return e?.reportsTo ?? null;
}
function branchStandIn(user: SessionUser, r: ReviewLite, hasSupervisor: boolean): boolean {
  return !hasSupervisor && user.role === "manager" && !!user.branch && user.branch === r.branch;
}
export async function canEditReview(user: SessionUser, r: ReviewLite): Promise<boolean> {
  const a = await reviewAudience(user);
  if (canConductReview(a, { employeeId: r.employeeId, reviewerUserId: r.approvedByUserId ?? null })) return true;
  return branchStandIn(user, r, !!(await supervisorOf(r.employeeId)));
}
export async function canViewReview(user: SessionUser, r: ReviewLite): Promise<boolean> {
  if (await canEditReview(user, r)) return true;
  return !!user.employeeId && user.employeeId === r.employeeId && (r.status === "approved" || r.status === "acknowledged");
}

/** Reviews this user should complete (all of them for super admins). */
export async function reviewsForUser(user: SessionUser, year = REVIEW_YEAR) {
  await ensureTechReviews();
  const all = await prisma.techReview.findMany({ where: { year }, orderBy: [{ branch: "asc" }, { technicianName: "asc" }] });
  const a = await reviewAudience(user);
  if (a.superAdmin) return all;
  const ids = all.map((r) => r.employeeId).filter((x): x is string => !!x);
  const withSupervisor = new Set(
    (await prisma.employee.findMany({ where: { id: { in: ids }, ...CONDUCTING_SUPERVISOR }, select: { id: true } })).map((e) => e.id),
  );
  return all.filter((r) =>
    canConductReview(a, { employeeId: r.employeeId, reviewerUserId: r.approvedByUserId }) ||
    branchStandIn(user, r, !!r.employeeId && withSupervisor.has(r.employeeId)),
  );
}

/** Who conducts each review — for super admins to spot an orphaned or misrouted review
 *  (COO 2026-12-17). The linked profile's org-chart supervisor (with an active login),
 *  else the branch's manager login(s) stand in. Names only; never review content. */
export type ReviewConductor = { profile: string | null; conductor: string; via: "supervisor" | "branch_manager"; warn: string | null };
export async function reviewConductors(rows: { id: string; technicianName: string; branch: string | null; employeeId: string | null }[]): Promise<Map<string, ReviewConductor>> {
  const ids = rows.map((r) => r.employeeId).filter((x): x is string => !!x);
  const emps = await prisma.employee.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, reportsTo: { select: { name: true, user: { select: { active: true } } } } },
  });
  const empBy = new Map(emps.map((e) => [e.id, e]));
  const managers = await prisma.user.findMany({ where: { active: true, role: "manager", branch: { not: null } }, select: { name: true, branch: true }, orderBy: { name: "asc" } });
  const mgrBy = (b: string | null) => managers.filter((m) => m.branch === b).map((m) => m.name).join(", ") || "no branch manager login";
  const out = new Map<string, ReviewConductor>();
  for (const r of rows) {
    const e = r.employeeId ? empBy.get(r.employeeId) ?? null : null;
    const sup = e?.reportsTo ?? null;
    if (sup && sup.user?.active) out.set(r.id, { profile: e!.name, conductor: sup.name, via: "supervisor", warn: null });
    else out.set(r.id, {
      profile: e?.name ?? null,
      conductor: mgrBy(r.branch),
      via: "branch_manager",
      warn: !e ? "Not linked to a profile" : sup ? `Supervisor ${sup.name} has no active login` : "No supervisor on the org chart",
    });
  }
  return out;
}

export async function reviewForEmployee(employeeId: string, year = REVIEW_YEAR) {
  await ensureTechReviews();
  return prisma.techReview.findFirst({ where: { year, employeeId } });
}

// ── The bundle a review page renders ─────────────────────────────────────────
export function inputsFor(t: TechData, r: { targets: string; exclusions: string; ratings: string; speedingDecision: string | null }): Inputs {
  return {
    routeType: normRouteType(t.routeType),
    values: { production: t.production.avgMonth, growth: t.production.growthPct, cancels: serviceCancelPct(t.cancels), idle: t.gps?.idlePct ?? null },
    targets: parse(r.targets, {}),
    exclusions: parse(r.exclusions, {}),
    ratings: parse(r.ratings, {}),
    speedStatus: speedStatusFromData(t.speeding),
    speedingDecision: (r.speedingDecision as "confirmed" | "overturned" | null) ?? null,
  };
}

export async function compFor(year: number, technicianName: string) {
  const row = await prisma.techCompensation.findUnique({ where: { year_technicianName: { year, technicianName } } });
  if (!row) return null;
  const ytd = parse<CompYtd | null>(row.data, null);
  return ytd ? { ytd, estimate: estimateComp(ytd), uploadedAt: row.uploadedAt.toISOString() } : null;
}

/** Sales the technician brought in this year (SmarterLaunch since Nov 1, plus the
 *  November WorkWave Sales Center deals) — a strength to recognize, never scored. */
export async function techSalesFor(employeeId: string | null, technicianName: string, year: number) {
  const range = { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
  const who = [...(employeeId ? [{ sellerEmployeeId: employeeId }] : []), { sellerName: technicianName }];
  const rows = await prisma.salesLead.findMany({
    where: { origin: { in: ["smarterlaunch", "salescenter"] }, OR: who, AND: [{ OR: [{ stage: "closed", wonAt: range }, { stage: "proposal", sentAt: range }] }] },
    select: { stage: true, firstYearValue: true, value: true, recurringAnnualValue: true, wonAt: true, origin: true },
  }).catch(() => []);
  const won = rows.filter((r) => r.stage === "closed");
  return {
    signed: won.length,
    firstYear: Math.round(won.reduce((s, r) => s + (r.firstYearValue ?? r.value ?? 0), 0)),
    annual: Math.round(won.reduce((s, r) => s + (r.recurringAnnualValue ?? 0), 0)),
    open: rows.filter((r) => r.stage === "proposal").length,
  };
}

export async function inspectionsFor(employeeId: string | null, technicianName: string, year: number) {
  const where = employeeId ? { year, OR: [{ employeeId }, { technicianName }] } : { year, technicianName };
  const rows = await prisma.vehicleInspection.findMany({
    where, orderBy: [{ year: "asc" }, { month: "asc" }],
    select: { id: true, month: true, date: true, grade: true, score: true, maxScore: true, scorePct: true, ratings: true, ratingIssues: true, checks: true, notes: true, inspectorName: true,
      vehicle: { select: { name: true } }, photos: { select: { id: true, kind: true, photoUrl: true } } },
  });
  return rows.map((r) => ({ ...r, date: r.date.toISOString(), ratings: parse<Record<string, number>>(r.ratings, {}), ratingIssues: parse<Record<string, string>>(r.ratingIssues, {}), checks: parse<Record<string, boolean>>(r.checks, {}) }));
}

// ── Saving (every change is logged; numbers are never editable) ────────────────
export type SavePatch = {
  targets?: Partial<Record<MetricKey, TargetOverride | null>>;
  nextYear?: Record<string, { target?: number | null; by?: string; note?: string }>;
  exclusions?: Partial<Record<MetricKey, { reason: string } | null>>;
  speedingDecision?: "confirmed" | "overturned" | null;
  speedingNote?: string;
  ratings?: Record<string, { score?: number | null; note?: string; action?: string }>;
  comments?: Record<string, string>;
  recommendation?: Recommendation;
};
type LogEntry = { at: string; by: string; field: string; before: unknown; after: unknown; reason?: string };

export async function saveReview(id: string, user: SessionUser, patch: SavePatch): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await prisma.techReview.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Review not found" };
  if (!(await canEditReview(user, r))) return { ok: false, error: "You can't edit this review" };
  if (r.status === "approved" || r.status === "acknowledged") return { ok: false, error: "This review is approved and locked. A super admin can reopen it." };
  const log = parse<LogEntry[]>(r.overrideLog, []);
  const at = new Date().toISOString(); const by = user.name;
  const data: Record<string, unknown> = {};

  if (patch.targets) {
    const cur = parse<Record<string, TargetOverride>>(r.targets, {});
    for (const [k, v] of Object.entries(patch.targets)) {
      if (!METRICS.some((m) => m.key === k)) continue;
      if (v && (v.meets == null || !Number.isFinite(v.meets))) return { ok: false, error: "A target needs a number" };
      if (v && !(v.reason ?? "").trim()) return { ok: false, error: "Give a reason for the target change" };
      const before = cur[k] ?? null;
      if (v) cur[k] = { meets: v.meets, exceeds: v.exceeds ?? null, reasonCode: v.reasonCode, reason: v.reason!.trim() }; else delete cur[k];
      log.push({ at, by, field: `target.${k}`, before: before ? { meets: before.meets, exceeds: before.exceeds } : "company target", after: v ? { meets: v.meets, exceeds: v.exceeds ?? null } : "company target", reason: v?.reason ?? "Reset to the company target" });
    }
    data.targets = JSON.stringify(cur);
  }
  if (patch.exclusions) {
    const cur = parse<Record<string, { reason: string }>>(r.exclusions, {});
    for (const [k, v] of Object.entries(patch.exclusions)) {
      if (!METRICS.some((m) => m.key === k)) continue;
      if (v && !(v.reason ?? "").trim()) return { ok: false, error: "Say what the data problem is" };
      const before = cur[k] ? "excluded" : "scored";
      if (v) cur[k] = { reason: v.reason.trim() }; else delete cur[k];
      log.push({ at, by, field: `exclude.${k}`, before, after: v ? "excluded (data problem)" : "scored", reason: v?.reason ?? "Put back into the score" });
    }
    data.exclusions = JSON.stringify(cur);
  }
  if (patch.speedingDecision !== undefined) {
    if (patch.speedingDecision && !(patch.speedingNote ?? "").trim()) return { ok: false, error: "Add a note on what you checked" };
    log.push({ at, by, field: "speeding", before: r.speedingDecision ?? "pending", after: patch.speedingDecision ?? "pending", reason: patch.speedingNote });
    data.speedingDecision = patch.speedingDecision; data.speedingNote = patch.speedingNote?.trim() || null;
  }
  if (patch.nextYear) {
    const cur = parse<Record<string, unknown>>(r.nextYear, {});
    for (const [k, v] of Object.entries(patch.nextYear)) cur[k] = { target: v.target ?? null, by: (v.by ?? "").slice(0, 40), note: (v.note ?? "").slice(0, 1000) };
    data.nextYear = JSON.stringify(cur);
  }
  if (patch.ratings) {
    const cur = parse<Record<string, { score?: number | null; note?: string; action?: string }>>(r.ratings, {});
    for (const [k, v] of Object.entries(patch.ratings)) {
      if (!RATING_ITEMS.some((x) => x.key === k)) continue;
      const s = v.score == null ? null : Number(v.score);
      if (s != null && ![1, 2, 3].includes(s)) return { ok: false, error: "Mark the standard Met or Not met" };
      cur[k] = { score: s, note: (v.note ?? "").slice(0, 1000), action: (v.action ?? "").slice(0, 2000) };
    }
    data.ratings = JSON.stringify(cur);
  }
  if (patch.recommendation) {
    const before = parse<Recommendation>(r.recommendation, {});
    const v = patch.recommendation;
    const clean: Recommendation = {};
    if (v.payType === "commission" || v.payType === "salary" || v.payType === "hybrid") clean.payType = v.payType;
    if (v.none) clean.none = true;
    if (v.commissionPct != null) {
      const p = Number(v.commissionPct);
      if (!RAISE_STEPS.some((s) => Math.abs(s - p) < 1e-9)) return { ok: false, error: "Commission increases are 0.5%, 0.75% or 1.0%" };
      clean.commissionPct = p;
    }
    if (v.dollars != null && String(v.dollars) !== "") {
      const d = Number(v.dollars);
      if (!Number.isFinite(d) || d < 0 || d > 100000) return { ok: false, error: "Enter the salary increase as a dollar amount" };
      clean.dollars = Math.round(d * 100) / 100;
    }
    if (v.reason) clean.reason = String(v.reason).trim().slice(0, 1000);
    if (v.note) clean.note = String(v.note).trim().slice(0, 2000);
    // Override of a not-eligible result (COO 2026-12-16) — kept with its reason and logged.
    if (v.override) clean.override = true;
    if (v.overrideReason) clean.overrideReason = String(v.overrideReason).trim().slice(0, 1000);
    data.recommendation = JSON.stringify(clean);
    const sig = (x: Recommendation) => JSON.stringify([x.payType ?? null, x.none ?? false, x.commissionPct ?? null, x.dollars ?? null, !!x.override]);
    if (sig(before) !== sig(clean)) log.push({ at, by, field: clean.override && !before.override ? "recommendation (override)" : "recommendation", before: describeRecommendation(before, null), after: describeRecommendation(clean, null), reason: clean.override ? clean.overrideReason ?? clean.reason : clean.reason });
  }
  if (patch.comments) {
    const cur = parse<Record<string, string>>(r.comments, {});
    for (const [k, v] of Object.entries(patch.comments)) if (COMMENT_PROMPTS.some((p) => p.key === k)) cur[k] = String(v ?? "").slice(0, 4000);
    data.comments = JSON.stringify(cur);
  }
  data.overrideLog = JSON.stringify(log.slice(-300));
  if (r.status === "not_started") { data.status = "in_progress"; data.startedAt = new Date(); }
  await prisma.techReview.update({ where: { id }, data });
  return { ok: true };
}

export async function approveReview(id: string, user: SessionUser, signedName: string): Promise<{ ok: true; notified: NotifiedPerson[] } | { ok: false; error: string }> {
  const r = await prisma.techReview.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Review not found" };
  if (!(await canEditReview(user, r))) return { ok: false, error: "You can't approve this review" };
  if (r.status === "approved" || r.status === "acknowledged") return { ok: false, error: "Already approved" };
  if (!signedName.trim()) return { ok: false, error: "Type your name to sign" };
  const data = await loadReviewData(r.year);
  const t = data?.technicians.find((x) => x.technician === r.technicianName);
  if (!t) return { ok: false, error: "No data for this technician" };
  const inputs = inputsFor(t, r);
  const res = scoreReview(inputs);
  const comp = await compFor(r.year, r.technicianName);
  const rec = parse<Recommendation>(r.recommendation, {});
  const payType = rec.payType ?? payTypeFromComp(comp?.ytd);
  const currentRate = ratePct(comp?.ytd.commissionRate);
  const elig = raiseEligibility({ tier: res.tier, ready: res.ratingsComplete, payType, currentRatePct: currentRate, ctx: eligibilityContext(res, t.speeding, inputs.ratings, inputs.speedingDecision) });
  const blockers = [...res.blockers, ...recommendationIssues(rec, elig, payType)];
  if (blockers.length) return { ok: false, error: `Before approving: ${blockers.join("; ")}` };
  const overridden = elig.state === "not_eligible" && !!rec.override && hasIncrease(rec);
  const recLine = elig.state === "eligible" || overridden ? describeRecommendation(rec, currentRate) : elig.reason;
  const snapshot = { approvedAt: new Date().toISOString(), data: t, benchmarks: data!.benchmarks, periodLabel: data!.periodLabel, score: res, tierWithoutOverrides: tierWithoutOverrides(inputs), comp, recommendation: { ...rec, payType, eligibility: elig, summary: recLine, overridden } };
  await prisma.techReview.update({
    where: { id },
    data: { status: "approved", score: res.score, tier: res.tier, increasePct: res.increasePct, snapshot: JSON.stringify(snapshot),
      approvedAt: new Date(), approvedByUserId: user.id, approvedByName: signedName.trim() },
  });
  // Notify the super admins (Chris, Julie, April) and the technician — best-effort.
  const notified: NotifiedPerson[] = []; // returned for the submit confirmation
  try {
    const href = `/reviews/technician/${id}`;
    const tierLabel = res.tier ? TIERS[res.tier].label : "";
    const hr = await superAdminRecipients(user.id); // reviews: super admins only (COO 2026-12-08)
    if (hr.length) await postSystemThread({
      subject: `Annual review approved${overridden ? " (increase override)" : ""}: ${r.technicianName}`,
      body: `${signedName.trim()} approved ${r.technicianName}'s ${r.year} annual review (route ${r.route}). Result: ${tierLabel}. Recommended increase: ${recLine}${rec.reason ? ` (${rec.reason})` : ""}.` +
        (overridden ? ` OVERRIDE: the result was not eligible for an increase (${elig.causeShort ?? "see the review"}); ${signedName.trim()} recommended one anyway. Reason: ${rec.overrideReason ?? "—"}.` : ""),
      recipients: hr, contextType: "employee", contextLabel: `${r.year} annual review — ${r.technicianName}`, contextHref: href, branch: r.branch,
    });
    notified.push(...inboxNotified(hr, { role: "Super admin" }));
    if (r.employeeId && techSignoffRequired(r.year)) { // no technician sign request for 2026 (COO 2026-12-17)
      const tech = await employeeRecipient(r.employeeId);
      if (tech) await postSystemThread({
        subject: `Your ${r.year} annual review is ready`,
        body: `Your manager has completed your ${r.year} annual review. Open it to see your route results, your compensation estimate and next year's goals, then sign to acknowledge it.`,
        recipients: [tech], contextType: "employee", contextLabel: `${r.year} annual review`, contextHref: href, branch: r.branch,
      });
      if (tech) notified.push(...inboxNotified([tech], { role: "Technician" }));
    }
  } catch (e) { console.error("tech review notify failed:", e); }
  return { ok: true, notified };
}

export async function acknowledgeReview(id: string, user: SessionUser, signedName: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await prisma.techReview.findUnique({ where: { id } });
  if (!r || !user.employeeId || r.employeeId !== user.employeeId) return { ok: false, error: "Only the technician can acknowledge their review" };
  if (!techSignoffRequired(r.year)) return { ok: false, error: `Technicians don't sign the ${r.year} reviews: the manager's approval is final` };
  if (r.status !== "approved") return { ok: false, error: r.status === "acknowledged" ? "Already acknowledged" : "Not approved yet" };
  if (!signedName.trim()) return { ok: false, error: "Type your name to sign" };
  await prisma.techReview.update({ where: { id }, data: { status: "acknowledged", acknowledgedAt: new Date(), acknowledgedName: signedName.trim() } });
  return { ok: true };
}

export async function reopenReview(id: string, user: SessionUser, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSuperAdmin(user)) return { ok: false, error: "Only a super admin can reopen an approved review" };
  if (!reason.trim()) return { ok: false, error: "Give a reason" };
  const r = await prisma.techReview.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Review not found" };
  const log = parse<LogEntry[]>(r.overrideLog, []);
  log.push({ at: new Date().toISOString(), by: user.name, field: "reopen", before: r.status, after: "in_progress", reason: reason.trim() });
  await prisma.techReview.update({ where: { id }, data: { status: "in_progress", approvedAt: null, approvedByName: null, approvedByUserId: null, acknowledgedAt: null, acknowledgedName: null, overrideLog: JSON.stringify(log) } });
  return { ok: true };
}

export async function uploadCompensation(user: SessionUser, rows: { technician: string; data: CompYtd }[], year = REVIEW_YEAR) {
  if (!isSuperAdmin(user)) throw new Error("Super admins only");
  const data = await loadReviewData(year);
  const known = new Set(data?.technicians.map((t) => t.technician) ?? []);
  const saved: string[] = []; const unknown: string[] = [];
  for (const row of rows) {
    if (!known.has(row.technician)) { unknown.push(row.technician); continue; }
    const payload = JSON.stringify(row.data);
    await prisma.techCompensation.upsert({
      where: { year_technicianName: { year, technicianName: row.technician } },
      create: { year, technicianName: row.technician, data: payload, uploadedByName: user.name },
      update: { data: payload, uploadedByName: user.name, uploadedAt: new Date() },
    });
    saved.push(row.technician);
  }
  return { saved: saved.length, unknown };
}
