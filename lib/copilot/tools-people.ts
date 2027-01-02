import "server-only";
import { loadSalesScorecard } from "@/lib/sales-scorecard";
import { prisma } from "@/lib/prisma";
import { branchLocked, canManageSales, canViewSales, isServiceAdvisor, isSuperAdmin, scopedBranch } from "@/lib/auth";
import { hasAccess } from "@/lib/access-catalog";
import { BRANCHES, branchLabel } from "@/lib/management";
import { reviewAudience, canSeeReview } from "@/lib/review-access";
import { REVIEW_LABEL, STATUS_LABEL as NH_STATUS_LABEL } from "@/lib/review-forms";
import {
  canViewAllPto, ptoBalance, requestsForEmployee, pendingRequestsForBranch, approvedPtoInRange, pendingPtoInRange,
  overlapForRequests, balancesForAll, decisionLog, ptoTypeLabel,
} from "@/lib/pto";
import { absencesForBranch, absencePatterns, outstandingMedicalNoteCount, canResolveNotes, reasonLabel } from "@/lib/absence";
import { employeeAssignments } from "@/lib/training";
import { getEmployeeRecord, assignmentsInProgress, stalledAssignments, pendingSignoffs, awardsByMonth, STALLED_DAYS } from "@/lib/training-center";
import { canViewCertifications, programSummary, listCertifications } from "@/lib/certifications";
import { listEmployees, matchEmployeeByName } from "@/lib/people";
import { isHrDirector, getHrEmail } from "@/lib/personnel";
import { handbookAckRoster, getDocument, HANDBOOK_SLUG, latestAckForUser, latestAckForEmployee } from "@/lib/policy-docs";
import { unreadCount, listThreadsForUser } from "@/lib/threads";
import {
  scoreReview, TIERS, SPEED_LABEL, speedStatusFromData, daysUntilDue, normRouteType, ROUTE_TYPE_LABEL, type Tier,
} from "@/lib/tech-review-score";
import { estimateComp, type CompYtd } from "@/lib/tech-review-comp";
import {
  raiseEligibility, eligibilityContext, payTypeFromComp, ratePct, hasIncrease, recommendationCost, type Recommendation,
} from "@/lib/tech-review-raise";
import { currentPeriodKey, periodLabel, salesMonthOptions, advisorGoal } from "@/lib/sales";
import { SERVICE_KEYS, SERVICE_LABEL, serviceRow, hasServiceData } from "@/lib/sales-goal";
import { teamFunnel, salesPace, diagnoseFunnel, stageStatus, projectClose, advisorStanding, advisorPaceSignal } from "@/lib/sales-funnel";
import { agreementsSummary, unmatchedSellers, smarterLaunchFreshness } from "@/lib/sales-agreements";
import { getScorecardReview, matchBranchManagerEmployee, bonusEarned } from "@/lib/scorecard";
import { DIRECTOR_PROFILE } from "@/lib/sales-review";
import { quarterlyBonusBreakdown, MIN_BONUS_TIER } from "@/lib/sales-review-data";
import { BRANCH_PARAM, gate, round, str, type CopilotTool, type ToolContext } from "./tool-kit";

// ===========================================================================
// Canopy Copilot — PEOPLE, REVIEWS, TRAINING & SALES tools.
// ===========================================================================
//
// Follows the rules in ./tool-kit: read-only, every handler gates on the SAME
// Access Rights item(s) as the screen it reads AND re-applies that screen's own
// stricter guard (isSuperAdmin, canViewAllPto, canManageAts, review-access, …) and
// branch-lock (auth.scopedBranch — exactly what the screens call). Personnel
// privacy: roster-level only. These tools NEVER return an individual's pay,
// compensation, discipline, medical details, SSN, addresses, phone/email of
// candidates, or personnel-file contents. Reviews go only to their audience
// (lib/review-access: the reviewer, the person reviewed, their direct supervisor,
// super admins).

const DAY = 864e5;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const asOf = () => new Date().toISOString();
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
const bLabel = (b: string | null | undefined) => (b ? branchLabel(b) : null);
const validBranch = (v: unknown): string | null => {
  const s = str(v)?.toLowerCase();
  return s && BRANCHES.some((b) => b.key === s) ? s : null;
};
/** Branch exactly as the screens resolve it (auth.scopedBranch): branch-locked
 *  principals are pinned to their own branch; others get the requested one or all. */
const screenBranch = (ctx: ToolContext, requested: unknown) => scopedBranch(ctx.user, validBranch(requested));
const noProfile = { error: "Your login isn't linked to an employee profile yet, so there's nothing personal to show. Ask HR (April) to link your profile." };
const countBy = <T,>(rows: T[], key: (r: T) => string | null | undefined) => {
  const out: Record<string, number> = {};
  for (const r of rows) { const k = key(r) ?? "—"; out[k] = (out[k] ?? 0) + 1; }
  return out;
};
const parseJson = <T,>(s: string | null | undefined, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };

// ===========================================================================
// 1. get_tech_reviews — annual technician reviews (privacy-scoped)
// ===========================================================================

const TECH_STATUS: Record<string, string> = { not_started: "Not started", in_progress: "Draft", approved: "Approved", acknowledged: "Signed by both" };

const getTechReviews: CopilotTool = {
  schema: {
    name: "get_tech_reviews",
    description:
      "Annual TECHNICIAN reviews (Annual Technician Reviews, /reviews/technician): progress, status, score, result tier (Exceptional / Strong / Developing), the speeding safety check (and whether it still needs confirming), increase-eligibility state and cause, and whether an increase was recommended by OVERRIDE. Use for 'how are the tech reviews going?', 'which reviews haven't I started?', 'who failed the speeding check?', 'how many Exceptional results does Naples have?', 'what's left before the Dec 20 deadline?', or a technician asking about their own review. PRIVATE: returns only the reviews the caller conducts (their org-chart direct reports, or their branch when no supervisor is on file), the caller's OWN approved review, or every review for super admins (who also get linkedProfile / conductedBy / routingIssue per review — use these to explain why a review is missing from a supervisor's list: a review reaches the supervisor only through its linked profile's org-chart supervisor). NEVER returns anyone's pay or rate; super admins get only BRANCH-TOTAL cost of recommended increases.",
    input_schema: {
      type: "object",
      properties: {
        branch: { ...BRANCH_PARAM, description: "Filter to a branch (vero|stuart|orlando|naples). Only narrows what the caller may already see." },
        status: { type: "string", description: "Filter: not_started | in_progress | approved | acknowledged | open (not yet approved)." },
        technician: { type: "string", description: "Filter to one technician by name." },
      },
    },
  },
  handler: async (input, ctx) => {
    // The list is grant-gated (tech-reviews); a technician's own approved review is
    // self-guarded and reachable without the grant (/reviews/technician/[id]).
    const listDenied = gate(ctx, "tech-reviews");
    const tr = await import("@/lib/tech-review"); // dynamic: pulls the review data file + notify code
    let rows = listDenied ? [] : await tr.reviewsForUser(ctx.user);
    if (ctx.user.employeeId) {
      // canViewReview: the technician sees their own review once approved (a person can be
      // linked to more than one route's review, so read all of them).
      const seen = new Set(rows.map((r) => r.id));
      const own = await prisma.techReview.findMany({ where: { year: tr.REVIEW_YEAR, employeeId: ctx.user.employeeId, status: { in: ["approved", "acknowledged"] } } });
      rows = [...rows, ...own.filter((r) => !seen.has(r.id))];
    }
    if (!rows.length) {
      if (listDenied) return listDenied;
      return { total: 0, note: "No technician reviews are assigned to you. Reviews are private: only the reviewer, the technician, their direct supervisor and super admins can see one." };
    }
    const overseer = isSuperAdmin(ctx.user);
    const data = await tr.loadReviewData(tr.REVIEW_YEAR);
    const byName = new Map(data?.technicians.map((t) => [t.technician, t]) ?? []);
    const compRows = await prisma.techCompensation.findMany({ where: { year: tr.REVIEW_YEAR }, select: { technicianName: true, data: true } });
    const compBy = new Map(compRows.map((c) => [c.technicianName, parseJson<CompYtd | null>(c.data, null)]));

    // Who conducts each review (super admins only — names, never content): explains a
    // review missing from a supervisor's list (COO 2026-12-17).
    const conductors = overseer ? await tr.reviewConductors(rows) : null;
    const items = rows.map((r) => {
      const t = byName.get(r.technicianName);
      const inputs = t ? tr.inputsFor(t, r) : null;
      const res = inputs ? scoreReview(inputs) : null;
      const rec = parseJson<Recommendation>(r.recommendation, {});
      const c = compBy.get(r.technicianName) ?? null; // used internally only — never returned
      const payType = rec.payType ?? payTypeFromComp(c);
      const elig = res && t && inputs
        ? raiseEligibility({ tier: res.tier, ready: res.ratingsComplete, payType, currentRatePct: ratePct(c?.commissionRate), ctx: eligibilityContext(res, t.speeding, inputs.ratings, inputs.speedingDecision) })
        : null;
      const override = !!res && !!rec.override && hasIncrease(rec) &&
        raiseEligibility({ tier: res.tier, ready: res.ratingsComplete, payType, currentRatePct: ratePct(c?.commissionRate) }).state === "not_eligible";
      const tier = (r.tier as Tier | null) ?? (res?.ratingsComplete ? res.tier : null);
      const speed = t ? speedStatusFromData(t.speeding) : "none";
      return {
        r, c, rec,
        out: {
          technician: r.technicianName,
          route: r.route,
          routeType: t ? ROUTE_TYPE_LABEL[normRouteType(t.routeType)] : null,
          branch: bLabel(r.branch),
          status: TECH_STATUS[r.status] ?? r.status,
          score: r.score != null ? round(r.score, 2) : res?.ratingsComplete && res.score != null ? round(res.score, 2) : null,
          result: tier ? TIERS[tier].label + (r.tier ? "" : " (so far)") : null,
          speeding: SPEED_LABEL[speed],
          speedingToCheck: (speed === "fail" || speed === "caution") && !r.speedingDecision,
          speedingDecision: r.speedingDecision ?? null,
          eligibility: elig ? { state: elig.state, cause: elig.cause === "cap" ? "commission cap reached" : elig.causeShort ?? null } : null,
          increaseOverride: override,
          blockers: r.status === "approved" || r.status === "acknowledged" ? [] : (res?.blockers ?? []).slice(0, 4),
          profileLinked: !!r.employeeId,
          ...(conductors?.get(r.id) ? (() => { const c = conductors.get(r.id)!; return { linkedProfile: c.profile, conductedBy: c.conductor + (c.via === "branch_manager" ? " (branch manager stand-in)" : ""), routingIssue: c.warn }; })() : {}),
          isYou: !!ctx.user.employeeId && r.employeeId === ctx.user.employeeId,
        },
      };
    });

    // Filters (only narrow what the caller may already see).
    const fb = validBranch(input.branch);
    const fs = str(input.status)?.toLowerCase();
    const ft = str(input.technician)?.toLowerCase();
    let shown = items;
    if (fb) shown = shown.filter((i) => i.r.branch === fb);
    if (fs) shown = shown.filter((i) => (fs === "open" ? i.r.status === "not_started" || i.r.status === "in_progress" : i.r.status === fs));
    if (ft) shown = shown.filter((i) => i.r.technicianName.toLowerCase().includes(ft));

    const done = (s: string) => s === "approved" || s === "acknowledged";
    const branchKeys = [...new Set(items.map((i) => i.r.branch ?? "other"))];
    const progress = branchKeys.map((bk) => {
      const list = items.filter((i) => (i.r.branch ?? "other") === bk);
      const scores = list.map((i) => i.out.score).filter((s): s is number => s != null);
      return {
        branch: bLabel(bk) ?? bk,
        total: list.length,
        notStarted: list.filter((i) => i.r.status === "not_started").length,
        draft: list.filter((i) => i.r.status === "in_progress").length,
        approved: list.filter((i) => i.r.status === "approved").length,
        signedByBoth: list.filter((i) => i.r.status === "acknowledged").length,
        completePct: pct(list.filter((i) => done(i.r.status)).length, list.length),
        avgScore: scores.length ? round(scores.reduce((a, b) => a + b, 0) / scores.length, 2) : null,
        results: countBy(list.filter((i) => i.out.result), (i) => i.out.result!.replace(" (so far)", "")),
        speedingToCheck: list.filter((i) => i.out.speedingToCheck).length,
        overrides: list.filter((i) => i.out.increaseOverride).length,
      };
    });

    // Super admins only: cost of recommended increases as BRANCH TOTALS (never per person).
    let increaseCostByBranch: unknown = undefined;
    if (overseer) {
      const by: Record<string, { recommended: number; approved: number; annualCost: number; notValued: number }> = {};
      for (const i of items) {
        if (!i.rec.none && i.rec.commissionPct == null && !(i.rec.dollars && i.rec.dollars > 0)) continue;
        const commAnnual = i.c ? estimateComp(i.c).earnings.find((x) => x.key === "commissions")?.value ?? null : null;
        const v = recommendationCost(i.rec, commAnnual, ratePct(i.c?.commissionRate));
        const b = (by[bLabel(i.r.branch) ?? "Other"] ??= { recommended: 0, approved: 0, annualCost: 0, notValued: 0 });
        b.recommended++; if (done(i.r.status)) b.approved++;
        b.annualCost = Math.round(b.annualCost + v.commission + v.salary); if (v.unknown) b.notValued++;
      }
      increaseCostByBranch = { note: "Branch totals of the managers' recommended increases (drafts + approved), cost a year. Individual pay is never shown.", branches: by, payLoaded: `${compRows.length} of ${rows.length}` };
    }

    const daysLeft = daysUntilDue(data?.dueDate ?? "2026-12-20");
    return {
      asOf: asOf(),
      year: tr.REVIEW_YEAR,
      dueDate: data?.dueDate ?? "2026-12-20",
      daysLeft,
      scope: overseer ? "all branches (super admin)" : "reviews you conduct, plus your own approved review",
      total: items.length,
      approvedOrSigned: items.filter((i) => done(i.r.status)).length,
      completePct: pct(items.filter((i) => done(i.r.status)).length, items.length),
      progressByBranch: progress,
      increaseCostByBranch,
      returned: Math.min(shown.length, 60),
      matched: shown.length,
      reviews: shown.slice(0, 60).map((i) => i.out),
      note: "Score is weighted 1–3 (Strong ≥ 2.0, Exceptional ≥ 2.6); a speeding Fail blocks an increase unless overturned, a Caution caps the result at Strong. KPIs come from PestPac + Verizon and are never editable. Reviews are private to the reviewer, the technician, their direct supervisor and super admins. No pay or rate data is returned.",
    };
  },
};

// ===========================================================================
// 2. get_new_hire_reviews — 30/60-day reviews (review-access audience only)
// ===========================================================================

const getNewHireReviews: CopilotTool = {
  schema: {
    name: "get_new_hire_reviews",
    description:
      "30- and 60-day NEW-HIRE reviews: what's due, overdue, awaiting a reviewer assignment, awaiting a signature (reviewer or employee), or pending final approval. Use for 'which new-hire reviews are overdue?', 'do I have any 30-day reviews to do?', 'is Maria's 60-day review signed?', 'how many reviews are waiting on HR approval?'. PRIVATE: super admins see every review (the New-hire Reviews screen); anyone else sees only reviews they are the assigned reviewer on, their own review, or their org-chart direct reports' reviews. Returns status/dates/signatures only — never the form answers or ratings.",
    input_schema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Narrow to a branch (vero|stuart|orlando|naples)." },
        includeCompleted: { type: "boolean", description: "Also list completed reviews (default: active only)." },
      },
    },
  },
  handler: async (input, ctx) => {
    // The company list is super-admin-only; single reviews are self-guarded by canSeeReview
    // (reachable from the profile, My Team and the Employee Hub).
    const denied = gate(ctx, "reviews", "people-profile", "team", "me");
    if (denied) return denied;
    const a = await reviewAudience(ctx.user);
    const all = await prisma.newHireReview.findMany({
      orderBy: [{ dueDate: "asc" }],
      select: {
        id: true, employeeId: true, branch: true, type: true, status: true, dueDate: true, reviewerUserId: true, reviewerName: true,
        reviewerSignedAt: true, employeeSignedAt: true, hrSignedAt: true, completedAt: true,
        employee: { select: { name: true } },
      },
    });
    const now = Date.now();
    const fb = validBranch(input.branch);
    const visible = all
      .filter((r) => a.superAdmin || canSeeReview(a, { employeeId: r.employeeId, reviewerUserId: r.reviewerUserId }))
      .filter((r) => !fb || r.branch === fb)
      .filter((r) => r.status !== "dismissed");
    const active = visible.filter((r) => r.status !== "completed");
    const overdue = active.filter((r) => r.dueDate.getTime() < now);
    const awaitingSig = active.filter((r) => r.status !== "due" && (!r.reviewerSignedAt || !r.employeeSignedAt));
    const rel = (r: (typeof all)[number]) =>
      a.employeeId && r.employeeId === a.employeeId ? "your review" : r.reviewerUserId === a.userId ? "you are the reviewer" : a.directReports.has(r.employeeId) ? "your direct report" : "company (super admin)";
    const list = (input.includeCompleted ? visible : active).slice(0, 50).map((r) => ({
      employee: r.employee.name,
      type: REVIEW_LABEL[r.type] ?? r.type,
      branch: bLabel(r.branch),
      status: NH_STATUS_LABEL[r.status] ?? r.status,
      dueDate: iso(r.dueDate),
      overdueDays: r.status !== "completed" && r.dueDate.getTime() < now ? Math.floor((now - r.dueDate.getTime()) / DAY) : 0,
      reviewer: r.reviewerName ?? null,
      reviewerSigned: !!r.reviewerSignedAt,
      employeeSigned: !!r.employeeSignedAt,
      finalApproved: !!r.hrSignedAt || r.status === "completed",
      completedAt: iso(r.completedAt),
      relationship: rel(r),
    }));
    return {
      asOf: asOf(),
      scope: a.superAdmin ? "every new-hire review (super admin)" : "reviews you conduct, your own, and your direct reports'",
      counts: {
        active: active.length,
        overdue: overdue.length,
        awaitingReviewerAssignment: active.filter((r) => r.status === "due").length,
        inProgress: active.filter((r) => r.status === "sent" || r.status === "in_progress").length,
        awaitingSignature: awaitingSig.length,
        pendingFinalApproval: active.filter((r) => r.status === "pending_approval").length,
        completed: visible.filter((r) => r.status === "completed").length,
      },
      overdueByBranch: countBy(overdue, (r) => bLabel(r.branch)),
      reviews: list,
      note: "Status, dates and signatures only — the review form's answers and ratings are not returned. Reviews are private to the reviewer, the new hire, their direct supervisor and super admins.",
    };
  },
};

// ===========================================================================
// 3. get_time_off — PTO (mine / branch team / company PTO Center) + call-outs
// ===========================================================================

const monthWindow = (m?: string) => {
  const now = new Date();
  let y = now.getUTCFullYear(), mo = now.getUTCMonth() + 1;
  if (m && /^\d{4}-\d{1,2}$/.test(m)) { const [a, b] = m.split("-").map(Number); if (b >= 1 && b <= 12) { y = a; mo = b; } }
  return { key: `${y}-${String(mo).padStart(2, "0")}`, from: new Date(Date.UTC(y, mo - 1, 1)), to: new Date(Date.UTC(y, mo, 0, 23, 59, 59)) };
};
type PtoRow = { employee: { name: string; branch: string | null }; type: string; startDate: Date; endDate: Date; days: number };
const ptoOut = (r: PtoRow) => ({ name: r.employee.name, branch: bLabel(r.employee.branch), type: ptoTypeLabel(r.type), start: iso(r.startDate), end: iso(r.endDate), days: r.days });

const getTimeOff: CopilotTool = {
  schema: {
    name: "get_time_off",
    description:
      "PTO and CALL-OUTS. view='mine' → the caller's own PTO balance (allowance / used / remaining / pending) and their requests. view='team' (default) → PTO requests waiting for a decision, who is off this month (approved + pending) with coverage overlaps; branch managers are pinned to their own branch, HR/admins see the company PTO Center (plus balances and recent decision stats). view='balances' → low/negative PTO balances (HR/admins only). view='callouts' → unplanned absences: recent call-outs, partial-day counts (tardy / left early / half day, last 90 days), frequent call-out patterns (last 90 days), reason mix, outstanding medical-note COUNT (HR/admins + branch managers for their own branch). Use for 'who's off next week?', 'what PTO do I need to approve?', 'how much PTO do I have left?', 'who calls out the most?', 'any coverage conflicts in Stuart?'. No medical details are ever returned.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", description: "mine | team | balances | callouts (default team)." },
        branch: BRANCH_PARAM,
        month: { type: "string", description: "Month YYYY-MM for the calendar (default this month)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const view = (str(input.view) ?? "team").toLowerCase();
    const u = ctx.user;

    if (view === "mine") {
      const denied = gate(ctx, "me-pto");
      if (denied) return denied;
      if (!u.employeeId) return noProfile;
      const [bal, reqs] = await Promise.all([ptoBalance(u.employeeId), requestsForEmployee(u.employeeId)]);
      const today = Date.now() - DAY;
      return {
        asOf: asOf(),
        year: new Date().getUTCFullYear(),
        balance: bal,
        pending: reqs.filter((r) => r.status === "pending").map((r) => ({ type: ptoTypeLabel(r.type), start: iso(r.startDate), end: iso(r.endDate), days: r.days })),
        upcomingApproved: reqs.filter((r) => r.status === "approved" && r.endDate.getTime() >= today).map((r) => ({ type: ptoTypeLabel(r.type), start: iso(r.startDate), end: iso(r.endDate), days: r.days })),
        recentDecisions: reqs.filter((r) => r.status === "denied" || r.status === "approved").slice(0, 5).map((r) => ({ status: r.status, start: iso(r.startDate), days: r.days, decidedBy: r.reviewedByName ?? null, decidedAt: iso(r.decidedAt) })),
        note: "Days are business days. Request or cancel PTO on My PTO (/me/pto); manager-and-above requests route to the Director of HR.",
      };
    }

    if (view === "callouts") {
      const denied = gate(ctx, "callouts");
      if (denied) return denied;
      // Mirror /management/people/callouts: admin + HR (any branch) or a branch manager (own branch).
      const isAdminHr = u.role === "admin" || u.hrAccess || canResolveNotes(u);
      const isManager = u.role === "manager" && !!u.branch;
      if (!isAdminHr && !isManager) return { error: "The call-out overview is for HR, admins and branch managers." };
      const branch = screenBranch(ctx, input.branch);
      const since30 = new Date(Date.now() - 30 * DAY), since90 = new Date(Date.now() - 90 * DAY);
      const [recent, patterns, notes] = await Promise.all([absencesForBranch(branch, 200), absencePatterns(branch, 90), outstandingMedicalNoteCount(branch)]);
      const last90 = recent.filter((a) => a.startDate >= since90);
      const prior90 = await prisma.absence.count({ where: { kind: "absence", startDate: { gte: new Date(Date.now() - 180 * DAY), lt: since90 }, ...(branch ? { branch } : {}) } });
      // Partial days (tardy / left early / half day — COO 2026-12-17): branch-level counts only.
      const partial = await prisma.absence.groupBy({ by: ["kind"], where: { kind: { in: ["tardy", "left_early", "half_day"] }, startDate: { gte: since90 }, ...(branch ? { branch } : {}) }, _count: { _all: true } });
      const pc = (k: string) => partial.find((p) => p.kind === k)?._count._all ?? 0;
      return {
        asOf: asOf(),
        scope: branch ? branchLabel(branch) : "all branches",
        forcedToOwnBranch: branchLocked(u),
        callouts: { last30Days: recent.filter((a) => a.startDate >= since30).length, last90Days: last90.length, prior90Days: prior90, daysLostLast90: last90.reduce((s, a) => s + a.days, 0) },
        byBranchLast90: branch ? undefined : countBy(last90, (a) => bLabel(a.branch)),
        reasonMixLast90: countBy(last90, (a) => reasonLabel(a.reason)),
        frequentCallouts: patterns.filter((p) => p.count >= 2).slice(0, 12).map((p) => ({ name: p.name, branch: bLabel(p.branch), callouts90d: p.count, daysOut: p.totalDays, last: iso(p.lastDate) })),
        partialDaysLast90: { tardy: pc("tardy"), leftEarly: pc("left_early"), halfDay: pc("half_day") },
        outstandingMedicalNotes: notes,
        note: "Attendance only. Partial days (late, left early, half day) are separate from call-outs and aren't absent days. Reasons are shown only as a branch-level mix — never per person — and no medical detail is available. Medical notes are resolved by HR/admins.",
      };
    }

    // PTO views: the company PTO Center (canViewAllPto) or the branch team calendar.
    const company = canViewAllPto(u);
    const denied = company ? gate(ctx, "pto-calendar", "branch-pto", "hr-home") : gate(ctx, "branch-pto", "team");
    if (denied) return denied;

    if (view === "balances") {
      if (!company) return { error: "PTO balances are on the PTO Center, which is for HR and admins." };
      const branch = validBranch(input.branch);
      const bals = await balancesForAll(new Date().getUTCFullYear(), branch);
      return {
        asOf: asOf(),
        scope: branch ? branchLabel(branch) : "all branches",
        employees: bals.length,
        avgUsed: bals.length ? round(bals.reduce((s, b) => s + b.used, 0) / bals.length, 1) : null,
        overdrawn: bals.filter((b) => b.remaining < 0).map((b) => ({ name: b.name, branch: bLabel(b.branch), remaining: b.remaining, pending: b.pending })),
        lowRemaining: bals.filter((b) => b.remaining >= 0 && b.remaining <= 2).slice(0, 20).map((b) => ({ name: b.name, branch: bLabel(b.branch), remaining: b.remaining, pending: b.pending })),
        unusedMostDays: [...bals].sort((x, y) => y.remaining - x.remaining).slice(0, 8).map((b) => ({ name: b.name, branch: bLabel(b.branch), remaining: b.remaining })),
      };
    }

    const branch = company ? validBranch(input.branch) : screenBranch(ctx, input.branch);
    const w = monthWindow(str(input.month));
    const pending = await pendingRequestsForBranch(branch, company ? undefined : { excludeManagerPlus: true });
    const overlap = await overlapForRequests(pending);
    const [approved, pendingInMonth] = await Promise.all([approvedPtoInRange(w.from, w.to, branch), pendingPtoInRange(w.from, w.to, branch)]);
    const decisions = company ? await decisionLog(branch, 200) : [];
    const since30 = Date.now() - 30 * DAY;
    const recent = decisions.filter((d) => d.decidedAt && d.decidedAt.getTime() >= since30);
    return {
      asOf: asOf(),
      scope: branch ? branchLabel(branch) : "all branches",
      surface: company ? "PTO Center (company)" : "My Team / Team PTO calendar",
      forcedToOwnBranch: !company && branchLocked(u),
      pendingDecisions: pending.slice(0, 25).map((r) => {
        const o = overlap.get(r.id);
        return { ...ptoOut(r), requested: iso(r.createdAt), waitingDays: Math.floor((Date.now() - r.createdAt.getTime()) / DAY), alsoOff: o?.others.slice(0, 5).map((x) => `${x.name} (${x.status})`) ?? [], branchOffDuringRange: o ? `${o.offCount} of ${o.headcount}` : null };
      }),
      pendingTotal: pending.length,
      month: w.key,
      offThisMonth: approved.slice(0, 40).map(ptoOut),
      pendingThisMonth: pendingInMonth.slice(0, 20).map(ptoOut),
      approvedDaysThisMonth: approved.reduce((s, r) => s + r.days, 0),
      decisionsLast30Days: company ? { approved: recent.filter((d) => d.status === "approved").length, denied: recent.filter((d) => d.status === "denied").length } : undefined,
      note: company
        ? "Company PTO Center view. Requests from manager-and-above staff route to the Director of HR."
        : "Branch team view — requests from manager-and-above staff route to HR and are not shown here.",
    };
  },
};

// ===========================================================================
// 4. get_training — my training / branch CEUs / company reports / one record
// ===========================================================================

const getTraining: CopilotTool = {
  schema: {
    name: "get_training",
    description:
      "TRAINING and CERTIFICATIONS. scope='me' → the caller's own certifications earned, certification modules in progress (courses done / total) and open CEU courses (overdue flagged). scope='branch' (default for managers) → Team Training: every employee's CEU assignments (completed / in progress / not started / overdue), completion % by person, who is furthest behind; branch managers are pinned to their branch. scope='company' (HR / admins / senior leadership) → Training Reports: module assignments in progress by branch, stalled assignments (> 30 days, courses outstanding), field sign-offs awaiting a supervisor, certifications awarded by month (trend), CEU course completion, and the certification catalog status. scope='person' + person → one employee's training record (HR / admins / senior leadership). Use for 'who's behind on training?', 'how many certifications did we award this quarter?', 'what training do I still owe?', 'is Josh's PC certification close?'.",
    input_schema: {
      type: "object",
      properties: {
        scope: { type: "string", description: "me | branch | company | person." },
        branch: BRANCH_PARAM,
        person: { type: "string", description: "Employee name for scope='person'." },
      },
    },
  },
  handler: async (input, ctx) => {
    const u = ctx.user;
    const certViewer = canViewCertifications(u);
    const scope = (str(input.scope) ?? (u.role === "employee" ? "me" : "branch")).toLowerCase();
    const now = Date.now();

    if (scope === "me") {
      const denied = gate(ctx, "me-training");
      if (denied) return denied;
      if (!u.employeeId) return noProfile;
      const [rec, ceu] = await Promise.all([getEmployeeRecord(u.employeeId), employeeAssignments(u.employeeId)]);
      const open = ceu.filter((a) => a.status !== "completed");
      return {
        asOf: asOf(),
        certificationsEarned: rec?.awards.map((a) => ({ code: a.code, name: a.name, awardedAt: a.awardedAt })) ?? [],
        modulesInProgress: rec?.activeAssignments.map((m) => ({
          module: m.moduleName ?? m.standaloneCourseCode, code: m.moduleCode, done: m.completeCount, total: m.totalCount,
          nextCourses: m.courses.filter((c) => c.status !== "complete" && c.status !== "credited").slice(0, 3).map((c) => `${c.code} ${c.name}`),
        })) ?? [],
        pendingFieldSignoffs: rec?.signoffs.filter((s) => !s.approved).length ?? 0,
        ceuOpen: open.map((a) => ({ course: a.course.title, status: a.status, dueDate: iso(a.dueDate), overdue: !!a.dueDate && a.dueDate.getTime() < now })),
        ceuCompleted: ceu.length - open.length,
        note: "Open My Training (/me/training) to continue a course.",
      };
    }

    if (scope === "person") {
      const denied = gate(ctx, "training-record");
      if (denied) return denied;
      if (!certViewer) return { error: "Employee training records are for HR, admins and senior leadership. Branch managers can use scope='branch' for their team." };
      const q = str(input.person);
      if (!q) return { error: "Tell me whose training record you want." };
      const roster = await listEmployees();
      const id = matchEmployeeByName(q, roster) ?? (roster.filter((e) => e.name.toLowerCase().includes(q.toLowerCase())).length === 1 ? roster.find((e) => e.name.toLowerCase().includes(q.toLowerCase()))!.id : null);
      if (!id) return { found: false, candidates: roster.filter((e) => e.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map((e) => e.name) };
      const rec = await getEmployeeRecord(id);
      if (!rec) return { found: false };
      return {
        asOf: asOf(), found: true,
        employee: { name: rec.employee.name, role: rec.employee.role, branch: bLabel(rec.employee.branch) },
        certificationsEarned: rec.awards.map((a) => ({ code: a.code, name: a.name, awardedAt: a.awardedAt })),
        activeModules: rec.activeAssignments.map((m) => ({ module: m.moduleName ?? m.standaloneCourseCode, code: m.moduleCode, assignedAt: m.assignedAt, done: m.completeCount, total: m.totalCount, outstanding: m.courses.filter((c) => c.status !== "complete" && c.status !== "credited").map((c) => c.code) })),
        completedModules: rec.completedAssignments.map((m) => m.moduleCode ?? m.standaloneCourseCode),
        signoffsAwaitingApproval: rec.signoffs.filter((s) => !s.approved).length,
      };
    }

    if (scope === "company") {
      const denied = gate(ctx, "training-reports", "training-assign", "certifications", "training-courses");
      if (denied) return denied;
      if (!certViewer) return { error: "Training Reports are for HR, admins and senior leadership. Use scope='branch' for your team." };
      const fb = validBranch(input.branch);
      const [inProg, stalled, signoffs, awards, summary, certs, ceuCourses] = await Promise.all([
        assignmentsInProgress(), stalledAssignments(), pendingSignoffs(), awardsByMonth(), programSummary(), listCertifications(),
        prisma.course.findMany({ where: { active: true }, select: { title: true, assignments: { select: { status: true, dueDate: true } } } }),
      ]);
      const inB = <T extends { branch: string | null }>(rows: T[]) => (fb ? rows.filter((r) => r.branch === fb) : rows);
      return {
        asOf: asOf(),
        scope: fb ? branchLabel(fb) : "all branches",
        modulesInProgressByBranch: (fb ? inProg.filter((r) => r.branch === fb) : inProg).map((r) => ({ branch: bLabel(r.branch) ?? r.branch, module: `${r.moduleCode} ${r.moduleName}`, inProgress: r.count })),
        stalled: { thresholdDays: STALLED_DAYS, count: inB(stalled).length, byBranch: countBy(inB(stalled), (r) => bLabel(r.branch)), oldest: inB(stalled).slice(0, 12).map((r) => ({ name: r.employeeName, branch: bLabel(r.branch), module: r.moduleCode ?? "single course", daysOld: r.daysOld, outstanding: r.outstanding.map((o) => o.code) })) },
        fieldSignoffsAwaitingSupervisor: { count: inB(signoffs).length, items: inB(signoffs).slice(0, 12).map((s) => ({ name: s.employeeName, branch: bLabel(s.branch), course: s.courseCode ?? s.certCode, date: s.date, trainer: s.trainerName })) },
        certificationsAwardedByMonth: awards.slice(0, 12).map((m) => ({ month: m.month, count: m.count, certs: countBy(m.certs, (c) => c.certCode) })),
        ceuCourses: ceuCourses.map((c) => {
          const n = c.assignments.length, done = c.assignments.filter((a) => a.status === "completed").length;
          return { course: c.title, assigned: n, completed: done, completionPct: pct(done, n), overdue: c.assignments.filter((a) => a.status !== "completed" && a.dueDate && a.dueDate.getTime() < now).length };
        }).filter((c) => c.assigned > 0).sort((a, b) => b.assigned - a.assigned).slice(0, 15),
        certificationCatalog: { ...summary, certifications: certs.map((c) => ({ code: c.code, name: c.name })) },
        note: "Stalled = active module assignment started more than 30 days ago with courses still incomplete. Course content status counts are how many catalog courses have built content (exists / partial / none).",
      };
    }

    // scope === "branch" — Team Training (/my-branch/training): branch-locked like the screen.
    const denied = gate(ctx, "branch-training", "training-reports");
    if (denied) return denied;
    const branch = screenBranch(ctx, input.branch);
    const employees = await listEmployees(branch ?? undefined);
    const ids = employees.map((e) => e.id);
    const [assignments, modules] = await Promise.all([
      prisma.trainingAssignment.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, status: true, dueDate: true, completedAt: true, course: { select: { title: true } } } }),
      prisma.moduleAssignment.findMany({ where: { employeeId: { in: ids }, status: "active" }, select: { employeeId: true, assignedAt: true, module: { select: { code: true } } } }),
    ]);
    const isOverdue = (a: { status: string; dueDate: Date | null }) => a.status !== "completed" && !!a.dueDate && a.dueDate.getTime() < now;
    const people = employees.map((e) => {
      const list = assignments.filter((a) => a.employeeId === e.id);
      const done = list.filter((a) => a.status === "completed").length;
      return {
        name: e.name, branch: bLabel(e.branch), assigned: list.length, completed: done,
        notStarted: list.filter((a) => a.status === "not_started").length, overdue: list.filter(isOverdue).length,
        completionPct: pct(done, list.length),
        activeModules: modules.filter((m) => m.employeeId === e.id).map((m) => m.module?.code ?? "course"),
      };
    });
    const done90 = assignments.filter((a) => a.completedAt && a.completedAt.getTime() >= now - 90 * DAY).length;
    return {
      asOf: asOf(),
      scope: branch ? branchLabel(branch) : "all branches",
      forcedToOwnBranch: branchLocked(u),
      totals: {
        employees: employees.length, assignments: assignments.length,
        completed: assignments.filter((a) => a.status === "completed").length,
        inProgress: assignments.filter((a) => a.status === "in_progress").length,
        notStarted: assignments.filter((a) => a.status === "not_started").length,
        overdue: assignments.filter(isOverdue).length,
        completionPct: pct(assignments.filter((a) => a.status === "completed").length, assignments.length),
        completedLast90Days: done90,
        activeCertModules: modules.length,
      },
      furthestBehind: people.filter((p) => p.overdue > 0 || p.notStarted > 0).sort((a, b) => b.overdue - a.overdue || b.notStarted - a.notStarted).slice(0, 12),
      byBranch: branch ? undefined : BRANCHES.map((b) => {
        const emp = new Set(employees.filter((e) => e.branch === b.key).map((e) => e.id));
        const l = assignments.filter((a) => emp.has(a.employeeId));
        return { branch: b.label, assignments: l.length, completionPct: pct(l.filter((a) => a.status === "completed").length, l.length), overdue: l.filter(isOverdue).length };
      }),
      noTrainingAssigned: people.filter((p) => p.assigned === 0 && p.activeModules.length === 0).length,
    };
  },
};

// ===========================================================================
// 5. get_hiring — ATS pipeline, pre-hires, former employees / my interviews
// ===========================================================================

const ACTIVE_JOB = ["open", "on_hold"];

const getHiring: CopilotTool = {
  schema: {
    name: "get_hiring",
    description:
      "HIRING. For HR / admins (Hiring / ATS): open jobs with candidates by stage, days open and interview/selection deadlines; overdue interviews; candidates awaiting a hiring decision; jobs awaiting close-out; pre-hires by status (submitted = awaiting HR approval / onboarding); hiring templates; and turnover from Former Employees (HR director: separations by month/type/branch, exit interviews pending). For anyone else: their OWN interview assignments and the jobs they're interviewing on (My Hiring). Use for 'how many open positions do we have?', 'where are we on the Naples tech opening?', 'which interviews are overdue?', 'who's waiting on onboarding approval?', 'what's our turnover this year?', 'do I have interviews to do?'. Never returns candidate contact details, addresses, résumés, scorecard notes, or separation reasons.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", description: "pipeline (default for HR) | prehires | former | mine." },
        branch: { type: "string", description: "Narrow jobs / pre-hires / separations to a branch." },
      },
    },
  },
  handler: async (input, ctx) => {
    const u = ctx.user;
    const ats = u.role === "admin" || u.hrAccess; // canManageAts / canManagePreHire
    const view = (str(input.view) ?? (ats ? "pipeline" : "mine")).toLowerCase();
    const fb = validBranch(input.branch);
    const now = Date.now();

    if (view === "mine" || !ats) {
      const denied = gate(ctx, "me-hiring", "me");
      if (denied) return denied;
      const ivs = await prisma.interview.findMany({
        where: { interviewerId: u.id, status: { not: "cancelled" } },
        orderBy: [{ scheduledAt: "asc" }],
        select: { status: true, scheduledAt: true, type: true, completedAt: true, candidate: { select: { name: true, stage: true, job: { select: { title: true, branch: true, status: true } } } } },
      });
      const open = ivs.filter((i) => i.status === "scheduled");
      return {
        asOf: asOf(),
        scope: ats ? "your own interviews" : "your own interviews (My Hiring)",
        upcoming: open.filter((i) => !i.scheduledAt || i.scheduledAt.getTime() >= now).map((i) => ({ candidate: i.candidate.name, job: i.candidate.job?.title ?? null, branch: bLabel(i.candidate.job?.branch), when: i.scheduledAt?.toISOString() ?? "not scheduled yet", type: i.type })),
        overdueScorecards: open.filter((i) => i.scheduledAt && i.scheduledAt.getTime() < now).map((i) => ({ candidate: i.candidate.name, job: i.candidate.job?.title ?? null, interviewedOn: iso(i.scheduledAt) })),
        completed: ivs.filter((i) => i.status === "completed").length,
        note: ats
          ? "You also manage the ATS — ask for view='pipeline' for the company hiring picture."
          : `${view !== "mine" ? "The hiring pipeline, pre-hires and former employees are for HR and admins only. " : ""}You see only the interviews assigned to you.`,
      };
    }

    if (view === "former") {
      const denied = gate(ctx, "former");
      if (denied) return denied;
      if (!isHrDirector(u)) return { error: "Former Employees is for the Director of HR and admins." };
      const since = new Date(now - 365 * DAY);
      const seps = await prisma.employee.findMany({
        where: { status: "inactive", ...(fb ? { branch: fb } : {}), OR: [{ terminatedAt: { gte: since } }, { separation: { lastDay: { gte: since } } }] },
        select: { name: true, branch: true, role: true, terminatedAt: true, separation: { select: { separationType: true, lastDay: true, exitStatus: true } } },
        orderBy: { terminatedAt: "desc" },
      });
      const day = (e: (typeof seps)[number]) => e.separation?.lastDay ?? e.terminatedAt;
      const active = await prisma.employee.count({ where: { status: "active", ...(fb ? { branch: fb } : {}) } });
      return {
        asOf: asOf(),
        scope: fb ? branchLabel(fb) : "all branches",
        separationsLast12Months: seps.length,
        activeHeadcount: active,
        approxTurnoverPct: pct(seps.length, active),
        byMonth: countBy(seps, (e) => day(e)?.toISOString().slice(0, 7)),
        byType: countBy(seps, (e) => e.separation?.separationType ?? "not recorded"),
        byBranch: fb ? undefined : countBy(seps, (e) => bLabel(e.branch)),
        byRole: countBy(seps, (e) => e.role),
        exitInterviewsPending: seps.filter((e) => e.separation?.exitStatus === "pending").length,
        recent: seps.slice(0, 10).map((e) => ({ name: e.name, branch: bLabel(e.branch), role: e.role, lastDay: iso(day(e)) })),
        note: "Turnover is approximate (separations ÷ current active headcount). Separation reasons, notes and exit-interview answers are not returned.",
      };
    }

    if (view === "prehires") {
      const denied = gate(ctx, "prehires");
      if (denied) return denied;
      const ph = await prisma.preHire.findMany({ where: fb ? { branch: fb } : undefined, select: { name: true, position: true, branch: true, status: true, invitedAt: true, submittedAt: true, targetStart: true }, orderBy: { createdAt: "desc" } });
      const open = ph.filter((p) => !["hired", "approved", "rejected"].includes(p.status));
      return {
        asOf: asOf(),
        byStatus: countBy(ph, (p) => p.status),
        awaitingApproval: ph.filter((p) => p.status === "submitted").map((p) => ({ name: p.name, position: p.position, branch: bLabel(p.branch), submitted: iso(p.submittedAt), targetStart: iso(p.targetStart) })),
        stillFillingPacket: open.filter((p) => p.status !== "submitted").map((p) => ({ name: p.name, position: p.position, branch: bLabel(p.branch), status: p.status, invitedDaysAgo: Math.floor((now - p.invitedAt.getTime()) / DAY), targetStart: iso(p.targetStart) })),
      };
    }

    // pipeline
    const denied = gate(ctx, "hiring", "candidates", "hr-home");
    if (denied) return denied;
    const [jobs, overdueIv, awaitingDecision, closeout, preHires, templates] = await Promise.all([
      prisma.job.findMany({ where: fb ? { branch: fb } : undefined, orderBy: { createdAt: "desc" }, select: { id: true, title: true, branch: true, status: true, openings: true, createdAt: true, interviewDeadline: true, selectionDeadline: true, interviewSupervisorName: true, hiringManagerName: true, filledAt: true, candidates: { select: { stage: true, source: true, interviews: { select: { status: true } } } } } }),
      prisma.interview.findMany({ where: { status: "scheduled", scheduledAt: { lt: new Date() } }, select: { scheduledAt: true, interviewerName: true, candidate: { select: { name: true, job: { select: { title: true, branch: true } } } } }, orderBy: { scheduledAt: "asc" } }),
      prisma.candidate.findMany({ where: { stage: "interviewing" }, select: { name: true, job: { select: { title: true, branch: true } }, interviews: { select: { status: true } } } }),
      prisma.job.findMany({ where: { status: { in: ACTIVE_JOB }, candidates: { some: { stage: { in: ["hired", "onboarding"] } } } }, select: { title: true, branch: true } }),
      prisma.preHire.count({ where: { status: "submitted" } }),
      prisma.hiringTemplate.findMany({ select: { name: true, kind: true, isDefault: true } }).catch(() => []),
    ]);
    const activeJobs = jobs.filter((j) => ACTIVE_JOB.includes(j.status));
    const filled12 = jobs.filter((j) => j.filledAt && j.filledAt.getTime() >= now - 365 * DAY);
    const allCands = jobs.flatMap((j) => j.candidates);
    return {
      asOf: asOf(),
      scope: fb ? branchLabel(fb) : "all branches",
      openPositions: activeJobs.filter((j) => j.status === "open").length,
      onHold: activeJobs.filter((j) => j.status === "on_hold").length,
      jobs: activeJobs.slice(0, 20).map((j) => ({
        title: j.title, branch: bLabel(j.branch), status: j.status, openings: j.openings, daysOpen: Math.floor((now - j.createdAt.getTime()) / DAY),
        candidatesByStage: countBy(j.candidates, (c) => c.stage), interviewSupervisor: j.interviewSupervisorName ?? j.hiringManagerName ?? null,
        interviewDeadline: iso(j.interviewDeadline), interviewDeadlinePassed: !!j.interviewDeadline && j.interviewDeadline.getTime() < now,
        selectionDeadline: iso(j.selectionDeadline),
      })),
      overdueInterviews: { count: overdueIv.length, items: overdueIv.slice(0, 12).map((i) => ({ candidate: i.candidate.name, job: i.candidate.job?.title ?? null, branch: bLabel(i.candidate.job?.branch), scheduled: iso(i.scheduledAt), interviewer: i.interviewerName })) },
      candidatesAwaitingDecision: awaitingDecision.filter((c) => c.interviews.length > 0 && c.interviews.every((i) => i.status === "completed")).map((c) => ({ candidate: c.name, job: c.job?.title ?? null, branch: bLabel(c.job?.branch) })),
      jobsAwaitingCloseout: closeout.map((j) => ({ title: j.title, branch: bLabel(j.branch) })),
      preHiresAwaitingApproval: preHires,
      applicantSources: countBy(allCands, (c) => c.source ?? "unknown"),
      filledLast12Months: { count: filled12.length, avgDaysToFill: filled12.length ? Math.round(filled12.reduce((s, j) => s + (j.filledAt!.getTime() - j.createdAt.getTime()) / DAY, 0) / filled12.length) : null },
      hiringTemplates: templates.length ? countBy(templates, (t) => t.kind) : undefined,
      note: "Candidate contact details, résumés and interview scorecard notes are not returned. Ask view='prehires' or view='former' for onboarding and turnover.",
    };
  },
};

// ===========================================================================
// 6. get_handbook_acks — who hasn't signed the current handbook
// ===========================================================================

const getHandbookAcks: CopilotTool = {
  schema: {
    name: "get_handbook_acks",
    description:
      "Employee Handbook ACKNOWLEDGMENTS for the CURRENT handbook version. HR / admins (Handbook Acknowledgments screen) get signed % overall and by branch, plus who is still outstanding. Anyone else gets whether THEY have signed the current version. Use for 'who hasn't signed the handbook?', 'what % of Orlando has acknowledged?', 'have I signed the handbook?'.",
    input_schema: { type: "object", properties: { branch: { type: "string", description: "Narrow the outstanding list to a branch." } } },
  },
  handler: async (input, ctx) => {
    const u = ctx.user;
    const hrView = (canViewAllPto(u) || isHrDirector(u)) && !gate(ctx, "handbook-acks", "hr-home");
    if (!hrView) {
      const denied = gate(ctx, "me-profile", "me");
      if (denied) return denied;
      const doc = await getDocument(HANDBOOK_SLUG);
      if (!doc) return { error: "No handbook is published yet." };
      const ack = (await latestAckForUser(doc.id, u.id)) ?? (u.employeeId ? await latestAckForEmployee(doc.id, u.employeeId) : null);
      const cur = !!ack && ack.version === doc.version;
      return { asOf: asOf(), currentVersion: doc.version, youSignedCurrentVersion: cur, yourLastSignedVersion: ack?.version ?? null, signedAt: iso(ack?.acknowledgedAt), note: cur ? "You're up to date." : "Open My Profile (/me/profile) to read and acknowledge the current handbook." };
    }
    const { version, rows } = await handbookAckRoster();
    const fb = validBranch(input.branch);
    const out = rows.filter((r) => !r.acknowledged);
    return {
      asOf: asOf(),
      currentVersion: version,
      activeEmployees: rows.length,
      signed: rows.length - out.length,
      signedPct: pct(rows.length - out.length, rows.length),
      byBranch: BRANCHES.map((b) => { const l = rows.filter((r) => r.branch === b.key); return { branch: b.label, employees: l.length, outstanding: l.filter((r) => !r.acknowledged).length, signedPct: pct(l.filter((r) => r.acknowledged).length, l.length) }; }),
      outstanding: (fb ? out.filter((r) => r.branch === fb) : out).slice(0, 60).map((r) => ({ name: r.name, branch: bLabel(r.branch) })),
      outstandingTotal: (fb ? out.filter((r) => r.branch === fb) : out).length,
      note: "Counts active employees only. An acknowledgment counts if it's for the current version and tied to the employee profile or their linked login.",
    };
  },
};

// ===========================================================================
// 7. get_sales — Sales Team hub (funnel, goal vs actual, agreements) / My Sales
// ===========================================================================

/** The goal sheet's last-month recap by service + the rates it derives (Howard 2027-01-01). */
function goalSheetRecap(g: Awaited<ReturnType<typeof advisorGoal>>) {
  const svc = g.recap.services;
  const r = g.rates;
  const rp = (x: number) => (x > 0 ? round(x * 100) : null);
  return {
    split: hasServiceData(svc) ? "by service" : "saved before the per-service boxes (pest / termite only)",
    byService: hasServiceData(svc)
      ? SERVICE_KEYS.map((k) => ({ k, row: serviceRow(svc, k) })).filter(({ row }) => row.proposed + row.sold + row.units > 0).map(({ k, row }) => ({
          service: SERVICE_LABEL[k], proposed: Math.round(row.proposed), sold: Math.round(row.sold), unitsSold: row.units,
          closePct: rp(row.proposed > 0 ? row.sold / row.proposed : 0), avgJob: row.units > 0 ? Math.round(row.sold / row.units) : null,
        }))
      : undefined,
    notSplitByService: svc?.unsplit ? { proposed: Math.round(svc.unsplit.proposed), sold: Math.round(svc.unsplit.sold) } : undefined,
    totals: { proposed: Math.round(r.totalProposed), sold: Math.round(r.totalSold), unitsSold: r.unitsSold, proposals: g.recap.proposals },
    closeRatePct: rp(r.totalClosingPct), termiteClosePct: rp(r.tcClosingPct),
    avgJobValue: r.avgJobValue > 0 ? Math.round(r.avgJobValue) : null, avgTermiteJob: r.avgTcJobPrice > 0 ? Math.round(r.avgTcJobPrice) : null,
    plan: g.hasGoal ? { proposalsNeeded: Math.round(g.plan.totalProposals), dollarsToPropose: Math.round(g.plan.exposureDollarsNeeded), leadsNeeded: Math.round(g.plan.prospectsNeeded), workdays: g.goal.workdays } : null,
    definitions: "Last month's results on this month's goal sheet. Per service: $ proposed, $ sold, units sold (a sale with two services counts one unit on each). Close rate = $ sold ÷ $ proposed. Average job value = all $ sold ÷ all units sold; average termite job = termite $ ÷ termite units. 'Not split by service' = dollars of bundled sales SmarterLaunch didn't price per service (or sales with no service data).",
  };
}

const getSales: CopilotTool = {
  schema: {
    name: "get_sales",
    description:
      "SALES TEAM performance from SmarterLaunch (hourly) + the advisors' monthly goals. view='team' (default) → per service advisor: leads → proposals → deals → closed $ vs their $ goal, pace (on / watch / behind) and projected month-end close, close rates (lead→proposal, proposal→close), the funnel's weak link, change vs last month; totals by branch; signed agreements (count, first-year $, annual recurring $, Sales Center November history) and outstanding proposals (count, value, expiring soon); plus OTHER sales by technicians / managers / leadership where the caller may see them; plus the SALES SCORECARD: this year vs last year month-to-date by branch with % of goal and % of last year, closing % and average sale by salesperson / branch / company, services sold and who is bundling, and referral sources incl. how many leads have none entered. view='me' → a service advisor's own month: goal, closed so far, pace and projection, company/branch rank, own agreements, and their goal sheet (last month by service — termite, pest control, lawn, rodent, wildlife, one-time, mosquito — $ proposed, $ sold, units sold, close rates, average job value, average termite job, the plan). advisor='<name>' (view=team) adds that advisor's goal sheet. month='YYYY-MM' looks back at an earlier month. Use for 'how's the sales team doing this month?', 'who's behind pace?', 'compare Maria and Josh', 'what did Stuart close in October vs goal?', 'what's our close rate?', 'am I on track?'. Branch managers see every branch (read-only); service advisors see the advisor team only — advisors' own goals and actuals, never branch/company totals, budgets or other sellers' sales.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", description: "team | me (default team; service advisors may use me)." },
        branch: BRANCH_PARAM,
        month: { type: "string", description: "Month YYYY-MM (default the current month)." },
        advisor: { type: "string", description: "view=team: an advisor's name to include their goal sheet (last month by service, close rates, average job, plan)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const u = ctx.user;
    const advisorView = isServiceAdvisor(u);
    const view = (str(input.view) ?? "team").toLowerCase();
    const cur = currentPeriodKey();
    const months = await salesMonthOptions();
    const m = str(input.month);
    const periodKey = m && (months.includes(m) || m === cur) ? m : cur;
    const pace = salesPace(periodKey);

    if (view === "me") {
      const denied = gate(ctx, "me-sales");
      if (denied) return denied;
      if (!u.employeeId) return noProfile;
      const [g, signal, standing, agr] = await Promise.all([
        advisorGoal(u.employeeId, periodKey), advisorPaceSignal(u.employeeId, periodKey), advisorStanding(u.employeeId, periodKey),
        agreementsSummary({ periodKey, kinds: ["advisor", "other", "unmatched"], advisorId: u.employeeId, detailLimit: 10 }),
      ]);
      const me = standing.me;
      const mine = [...agr.team, ...agr.other];
      return {
        asOf: asOf(), period: periodLabel(periodKey), monthElapsedPct: Math.round(pace * 100),
        goal: g.hasGoal ? g.goal.salesGoal : null, goalStatus: g.sheet?.goalStatus ?? null,
        closedSoFar: signal.closedSoFar, lastMonthClosed: signal.priorClose,
        projectedMonthEnd: me ? Math.round(projectClose(me, pace)) : null,
        status: me ? stageStatus(me.closed, me.goal, pace) : null,
        funnel: me ? { leads: me.leads, leadsGoal: me.leadsGoal, proposals: me.proposals, proposalsGoal: me.propGoal, deals: me.deals, closed: me.closed, leadToProposalPct: round(me.lpRate * 100), proposalCloseRatePct: round(me.pcRate * 100) } : null,
        diagnosis: me ? diagnoseFunnel(me, pace).msg : null,
        rank: standing.ranks,
        goalSheet: goalSheetRecap(g),
        agreements: { signed: mine.reduce((s, r) => s + r.signed, 0), firstYear: mine.reduce((s, r) => s + r.firstYear, 0), annual: mine.reduce((s, r) => s + r.annual, 0), open: mine.reduce((s, r) => s + r.open, 0), openValue: mine.reduce((s, r) => s + r.openValue, 0), expiringSoon: agr.detail.filter((d) => d.expiringSoon).map((d) => ({ customer: d.customer, value: d.value, expires: d.expiresAt?.slice(0, 10) ?? null })) },
      };
    }

    const denied = gate(ctx, "sales-team", "me-sales");
    if (denied) return denied;
    if (!canViewSales(u)) return { error: "The Sales Team hub is for the Sales Director, admins, branch managers and service advisors." };
    const locked = false; // COO 2026-12-26: branch managers see every branch in the sales module
    const branch = locked ? u.branch : validBranch(input.branch);
    // Other (non-advisor) sales: never for service advisors (the page doesn't load those rows).
    const showOther = !advisorView && (ctx.superadmin || hasAccess(ctx.grants, "sales-other"));
    const [{ rows, totals }, agr, sc] = await Promise.all([
      teamFunnel(periodKey, branch),
      agreementsSummary({ periodKey, branch, kinds: showOther ? ["advisor", "other", "unmatched"] : ["advisor"], detailLimit: 0 }),
      loadSalesScorecard({ periodKey, branch, kinds: showOther ? ["advisor", "other", "unmatched"] : ["advisor"], advisorView }),
    ]);
    const fresh = await smarterLaunchFreshness().catch(() => null);
    const prevTotal = rows.reduce((s, r) => s + r.prevClosed, 0);
    const advisors = rows.map((r) => {
      const d = diagnoseFunnel(r, pace);
      return {
        name: r.advisor.name, branch: bLabel(r.advisor.branch), isYou: r.advisor.id === u.employeeId,
        leads: r.leads, proposals: r.proposals, deals: r.deals, closed: Math.round(r.closed), annualRecurring: Math.round(r.annual),
        goal: r.hasGoal ? r.goal : null, goalPct: r.hasGoal ? round(r.goalPct * 100) : null,
        projectedMonthEnd: Math.round(projectClose(r, pace)), status: r.hasGoal ? stageStatus(r.closed, r.goal, pace) : "nogoal",
        leadToProposalPct: r.leads ? round(r.lpRate * 100) : null, proposalCloseRatePct: r.proposals ? round(r.pcRate * 100) : null,
        dollarsPerProposal: r.proposals ? Math.round(r.dollarsPerProposal) : null,
        lastMonthClosed: Math.round(r.prevClosed), changeVsLastMonth: Math.round(r.closed - r.prevClosed),
        weakLink: d.label,
      };
    }).sort((a, b) => b.closed - a.closed);
    const branchKeys = branch ? [branch] : BRANCHES.map((b) => b.key);
    const byBranch = branchKeys.map((bk) => {
      const l = rows.filter((r) => r.advisor.branch === bk);
      const closed = l.reduce((s, r) => s + r.closed, 0), goal = l.reduce((s, r) => s + r.goal, 0);
      return { branch: branchLabel(bk), advisors: l.length, closed: Math.round(closed), goal, goalPct: pct(closed, goal), proposals: l.reduce((s, r) => s + r.proposals, 0), deals: l.reduce((s, r) => s + r.deals, 0) };
    }).filter((b) => b.advisors > 0);
    const unmatched = isSuperAdmin(u) ? await unmatchedSellers() : [];
    const wanted = str(input.advisor)?.toLowerCase();
    const pick = wanted ? rows.find((r) => r.advisor.name.toLowerCase().includes(wanted)) : undefined;
    const advisorGoalSheet = pick ? { name: pick.advisor.name, ...goalSheetRecap(await advisorGoal(pick.advisor.id, periodKey)) } : undefined;
    return {
      advisorGoalSheet,
      asOf: asOf(), smarterLaunchUpdated: fresh,
      period: periodLabel(periodKey), isPastMonth: periodKey < cur, monthElapsedPct: Math.round(pace * 100),
      scope: branch ? branchLabel(branch) : "all branches", forcedToOwnBranch: locked,
      team: {
        advisors: totals.advisors, withGoal: totals.withGoal, leads: totals.leads, proposals: totals.proposals, deals: totals.deals,
        closed: Math.round(totals.closed), goal: totals.goal, goalPct: pct(totals.closed, totals.goal),
        projectedMonthEnd: pace > 0 ? Math.round(totals.closed / pace) : null,
        leadToProposalPct: pct(totals.proposals, totals.leads), proposalCloseRatePct: pct(totals.deals, totals.proposals),
        lastMonthClosed: Math.round(prevTotal), changeVsLastMonthPct: pct(totals.closed - prevTotal, prevTotal),
        behindPace: advisors.filter((a) => a.status === "behind").map((a) => a.name),
        noGoalSet: advisors.filter((a) => a.goal == null).map((a) => a.name),
      },
      advisors,
      // Branch rollups are branch actuals: not for service advisors (COO 2026-12-26) —
      // they see advisors' goals and actuals person by person, and the team total.
      byBranch: advisorView ? undefined : byBranch,
      agreements: {
        team: { ...agr.teamTotals, bySeller: agr.team.slice(0, 15).map((r) => ({ name: r.name, branch: bLabel(r.branch), signed: r.signed, firstYear: r.firstYear, annual: r.annual, open: r.open, openValue: r.openValue, oldestOpenDays: r.oldestOpenDays, expiringSoon: r.expiringSoon, salesCenterDeals: r.salesCenter })) },
        other: showOther ? { ...agr.otherTotals, bySeller: agr.other.slice(0, 15).map((r) => ({ name: r.name, kind: r.kind, branch: bLabel(r.branch), signed: r.signed, firstYear: r.firstYear, open: r.open, openValue: r.openValue })) } : undefined,
        otherSalesClosed: showOther ? Math.round(totals.otherClosed) : undefined,
        grandClosed: showOther ? Math.round(totals.grandClosed) : undefined,
      },
      unmatchedSmarterLaunchSellers: unmatched.length ? unmatched.slice(0, 10) : undefined,
      // Sales scorecard (Howard 2026-12-26) — the same numbers as the page's scorecard.
      scorecard: {
        thisYearVsLastYear: advisorView ? undefined : {
          window: sc.isCurrent ? `${sc.month} days 1-${sc.throughDay}` : `${sc.month} full month`, lastYearMonth: sc.lyMonth,
          monthElapsedPct: Math.round(sc.pace * 100),
          lastYearAvailable: sc.lyAvailable,
          lastYearNote: sc.lyAvailable ? "Same people, same days last year, same SmarterLaunch/Sales Center records." : `DATA UNAVAILABLE — Canopy holds sales history from ${sc.lyCoverageFrom}. Say "data unavailable"; never call it $0 or 0%.`,
          byBranch: [...sc.compare, ...(sc.compare.length > 1 ? [sc.compareTotal] : [])].map((c) => ({
            branch: c.branch === "company" ? "Company" : branchLabel(c.branch),
            salesTeamSigned: Math.round(c.teamMtd), salesTeamDeals: c.teamSigned, salesTeamGoal: c.goal || null, pctOfGoal: c.pctOfGoal, paceStatus: c.goalStatus,
            allSalesSigned: Math.round(c.allMtd), allSalesDeals: c.allSigned,
            lastYear: c.lyMtd == null ? "data unavailable" : Math.round(c.lyMtd), pctOfLastYear: c.lyMtd == null ? "data unavailable" : c.pctOfLy,
            mbrBudgetReference: c.budget,
          })),
        },
        closingAndAverage: {
          company: advisorView ? undefined : { proposalsSent: sc.company.sent, signedOfSent: sc.company.sentSigned, closingPct: sc.company.closingPct, signed: sc.company.signed, firstYear: Math.round(sc.company.firstYear), avgSale: sc.company.avgSale },
          byBranch: advisorView ? undefined : sc.branches.map((b) => ({ branch: branchLabel(b.key), proposalsSent: b.sent, closingPct: b.closingPct, signed: b.signed, firstYear: Math.round(b.firstYear), avgSale: b.avgSale, bundledPct: b.bundlePct, referralMissing: b.referralMissing })),
          bySalesperson: sc.sellers.slice(0, 25).map((r) => ({ name: r.name, kind: r.kind, proposalsSent: r.sent, closingPct: r.closingPct, signed: r.signed, firstYear: Math.round(r.firstYear), avgSale: r.avgSale, bundled: r.bundled, withServices: r.withServices, bundledPct: r.bundlePct, referralMissing: r.referralMissing })),
        },
        servicesSold: { lines: sc.lines, topServices: sc.services.slice(0, 12).map((x) => ({ name: x.name, deals: x.deals })), signedWithServiceDetail: sc.servicesCaptured, signedWithoutServiceDetail: sc.servicesMissing },
        referralSources: { leadsThisMonth: sc.referralLeads, notEntered: sc.referralMissingCount, bySource: sc.referral },
        definitions: "Closing % = of proposals sent this month, the share signed so far. Average sale = first-year $ ÷ agreements signed. Bundled = signed agreements with 2+ service lines (pest, lawn, termite, mosquito, rodent) of those with service detail. % of goal = service advisors' signed sales ÷ advisors' goal sheets (like with like); paceStatus allows for how far into the month it is. % of last year = all sales vs the same people's sales over the same days a year earlier." + (advisorView ? " This viewer is a service advisor: advisors' own numbers only — no branch or company totals, budgets, or other sellers' sales." : ""),
      },
      note: "Pace: on = at/above the month-elapsed share of goal, watch = within 80%, behind = below. Closed $ is first-year value of signed agreements; Sales Center deals are the November WorkWave history. Proposal close rate = deals ÷ proposals this month, so it can exceed 100% when deals close on earlier months' proposals. " + (showOther ? "Other sales = technicians, branch managers, leadership and unmatched SmarterLaunch sellers." : "Other (non-advisor) sales are not part of your view."),
    };
  },
};

// ===========================================================================
// get_sales_my_team — the Sales Director's My Team page (/sales/team), read-only
// ===========================================================================

const getSalesMyTeam: CopilotTool = {
  schema: {
    name: "get_sales_my_team",
    description:
      "The Sales Director's MY TEAM page (/sales/team): every service advisor (any branch) with a 90-day snapshot of what's been documented on their profile — write-ups, coaching notes, recognition, accidents, call-outs (and days missed), late / left-early / half days, open reminders — plus the latest entry, with team averages to compare against. Use for 'how is my team doing?', 'who has the most call-outs?', 'when did I last coach Josh?'. Sales Director and admins only. Read-only; reviews are not included.",
    input_schema: { type: "object", properties: {} },
  },
  handler: async (_input, ctx) => {
    const denied = gate(ctx, "sales-my-team");
    if (denied) return denied;
    if (!canManageSales(ctx.user)) return { error: "My Team (service advisors) is for the Sales Director and admins." };
    const { salesMyTeam } = await import("@/lib/sales-my-team");
    const team = await salesMyTeam();
    const avg = (f: (a: (typeof team)[number]) => number) => (team.length ? round(team.reduce((s, a) => s + f(a), 0) / team.length) : 0);
    return {
      advisors: team.map((a) => ({
        name: a.name, title: a.title, branch: a.branch ? branchLabel(a.branch) : null, profile: `/management/people/${a.id}`,
        last90Days: a.last90, openReminders: a.openReminders,
        lastEntry: a.lastEntry ? { type: a.lastEntry.type, title: a.lastEntry.title, date: a.lastEntry.at.toISOString().slice(0, 10), by: a.lastEntry.by } : null,
      })),
      teamAverage90Days: { writeups: avg((a) => a.last90.writeups), coaching: avg((a) => a.last90.coaching), callOuts: avg((a) => a.last90.callOuts), callOutDays: avg((a) => a.last90.callOutDays), partialDays: avg((a) => a.last90.partialDays) },
      notes: ["Advisors = active profiles with an advisor title or a Sales-level sign-in. Log coaching / write-ups / call-outs on the advisor's profile (the director, the advisor's branch manager, HR and admins can)."],
    };
  },
};

// 8. get_sales_agenda — Howard's weekly Thursday agenda (read-only)
// ===========================================================================

const getSalesAgenda: CopilotTool = {
  schema: {
    name: "get_sales_agenda",
    description:
      "The WEEKLY SALES AGENDA (Howard's Thursday team meeting, /sales/agenda): this week's frozen team numbers (leads run, close rate, wins/losses, booked $, recurring $, open pipeline), flags, each rep's attention items / goal progress / overdue game-plan items, and open or overdue coaching commitments. Use for 'what's on this week's sales agenda?', 'which reps need attention?', 'what commitments are overdue?', 'has the agenda been submitted / reviewed?'. Sales Director and admins only. Read-only: it never generates or edits an agenda.",
    input_schema: { type: "object", properties: { week: { type: "string", description: "Week key YYYY-MM-DD (the Thursday). Defaults to the latest agenda." } } },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "sales-agenda");
    if (denied) return denied;
    if (!canManageSales(ctx.user)) return { error: "The weekly sales agenda is for the Sales Director and admins." };
    const { listAgendas, loadAgenda, weekLabel } = await import("@/lib/sales-agenda");
    const wk = str(input.week) ?? (await listAgendas(1))[0]?.weekKey;
    if (!wk) return { error: "No weekly sales agenda has been generated yet (it's built Thursdays at 7:00 AM ET)." };
    const a = await loadAgenda(wk);
    if (!a) return { error: `No agenda for the week of ${wk}.` };
    const t = a.data.team;
    return {
      asOf: asOf(),
      week: weekLabel(a.agenda.weekKey), weekKey: a.agenda.weekKey, status: a.agenda.status,
      submitted: a.agenda.submittedAt ? { at: a.agenda.submittedAt.slice(0, 10), by: a.agenda.submittedByName } : null,
      reviewed: a.agenda.reviewedAt ? { at: a.agenda.reviewedAt.slice(0, 10), by: a.agenda.reviewedByName } : null,
      dataSync: a.data.sync.label,
      team: {
        leadsRun: t.leadsRun, closeRatePct: t.closeRate != null ? round(t.closeRate * 100) : null, wins: t.wins, losses: t.losses,
        booked: { deals: t.booked.n, total: Math.round(t.booked.total) }, recurringAnnual: t.recurringAnnual?.v ?? null, oneTime: t.oneTime?.v ?? null,
        thisWeek: t.week, openPipeline: t.pipeline, goal: t.goal, repsWithPlan: `${t.repsWithPlan} of ${t.reps}`,
      },
      flags: a.data.flags.map((f) => f.text),
      reps: a.reps.map((r) => ({
        name: r.card.name, branch: bLabel(r.card.branch), attention: r.card.attention.slice(0, 4),
        goals: r.card.goals.map((g) => ({ goal: g.label, target: g.target.v, actual: g.actual.v, pct: g.pct != null ? round(g.pct * 100) : null })),
        closeRatePct: r.card.deals.closeRate != null ? round(r.card.deals.closeRate * 100) : null,
        booked: Math.round(r.card.deals.booked.total), openPipeline: r.card.deals.pipeline.count,
        planOverdue: r.card.planSummary.overdue, decisionNeeded: r.decisionNeeded ?? null,
      })),
      commitments: {
        open: a.commitments.filter((c) => c.status === "open").length,
        overdue: a.commitments.filter((c) => c.overdue).map((c) => ({ rep: c.advisorName, action: c.action, owner: c.owner, due: c.dueDate?.slice(0, 10) ?? null })),
      },
    };
  },
};

// ===========================================================================
// 9. get_quarterly_reviews — Scorecards overview + Sales Director review (super admins)
// ===========================================================================

type QStatus = "not_started" | "in_progress" | "awaiting signature" | "signed";

const getQuarterlyReviews: CopilotTool = {
  schema: {
    name: "get_quarterly_reviews",
    description:
      "SUPER ADMINS ONLY (Chris, Julie, April). The Scorecards Overview of every QUARTERLY review — the four branch-manager scorecards and the Sales Director review — with status (not started / in progress / awaiting signature / signed), score and bonus, plus the Sales Director review's objective basis: each participating branch's monthly sales vs the $50k minimum bonus tier, months hit, and the closest near-miss. Use for 'where are the Q4 manager reviews?', 'what bonus does Howard earn for Q3?', 'which reviews are still unsigned?'. For ONE branch manager's scorecard detail use get_scorecard.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "number", description: "Year (default: the most recently completed quarter's year)." },
        quarter: { type: "number", description: "Quarter 1–4 (default: the most recently completed quarter)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "scorecards-overview", "sales-director-review");
    if (denied) return denied;
    if (!isSuperAdmin(ctx.user)) return { error: "The quarterly reviews overview is for super admins only. Branch managers can ask for their own scorecard." };
    const now = new Date();
    const curQ = Math.floor(now.getMonth() / 3) + 1;
    const year = Number(input.year) || (curQ === 1 ? now.getFullYear() - 1 : now.getFullYear());
    const quarter = [1, 2, 3, 4].includes(Number(input.quarter)) ? Number(input.quarter) : curQ === 1 ? 4 : curQ - 1;

    const branchRows = await Promise.all(BRANCHES.map(async (b) => {
      const [review, mgr] = await Promise.all([getScorecardReview(year, quarter, b.key), matchBranchManagerEmployee(b.key)]);
      const status: QStatus = !review ? "not_started" : review.status === "archived" ? "signed" : review.status === "final" ? "awaiting signature" : "in_progress";
      const score = review?.score ?? null;
      return { review: `Branch Manager · ${b.label}`, person: mgr?.name ?? review?.managerName ?? null, status, scorePct: score, bonus: status === "signed" && score != null ? bonusEarned(score) : null };
    }));
    const { getSalesReview, parseDraft } = await import("@/lib/sales-review-store");
    const sr = await getSalesReview(year, quarter);
    const srStatus: QStatus = !sr ? "not_started" : sr.status === "signed" ? "signed" : sr.status === "released" ? "awaiting signature" : parseDraft(sr.draft) ? "in_progress" : "not_started";
    const bd = quarterlyBonusBreakdown(year, quarter);
    const rows = [...branchRows, { review: DIRECTOR_PROFILE.title, person: sr?.directorName ?? DIRECTOR_PROFILE.name, status: srStatus, scorePct: null, bonus: sr && (srStatus === "awaiting signature" || srStatus === "signed") ? sr.bonus : null }];
    return {
      asOf: asOf(),
      period: `Q${quarter} ${year}`,
      counts: countBy(rows, (r) => r.status),
      bonusOwedOnSigned: rows.filter((r) => r.status === "signed").reduce((s, r) => s + (r.bonus ?? 0), 0),
      reviews: rows,
      salesDirectorBasis: bd.hasData ? {
        minimumTier: MIN_BONUS_TIER,
        branches: bd.branches.map((b) => ({ branch: b.label, totalSales: b.totalSales, months: b.months.map((c) => ({ month: c.label, sales: c.sales, hitMinimum: c.hit, pctOfMinimum: c.pctOfMin, tierPct: c.pct })) })),
        monthsHit: `${bd.hitCount} of ${bd.branchMonths}`, computedBonus: bd.grandBonus, closestNearMiss: bd.closest,
      } : { note: "No verified branch sales export for this quarter yet." },
      note: "Reviews are private: these quarterly reviews are visible only to the person reviewed, their direct supervisor and super admins.",
    };
  },
};

// ===========================================================================
// 10. get_my_portal — the caller's own hub (profile, HR items, inbox, account)
// ===========================================================================

const getMyPortal: CopilotTool = {
  schema: {
    name: "get_my_portal",
    description:
      "The CALLER'S OWN self-service picture (Employee Hub, My Profile, HR & Support, Inbox, Account): their profile basics (title, branch, division, route, hire date, who they report to, certifications), open personal items (PTO balance and pending requests, open training, reviews to sign or to conduct, interviews assigned, handbook acknowledgment), unread Inbox threads with subjects, the HR contact, and their login/access level. Use for 'what do I need to do?', 'do I have unread messages?', 'who's my supervisor?', 'what's my access level?', 'who do I contact in HR?'. Only ever the caller's own data.",
    input_schema: { type: "object", properties: {} },
  },
  handler: async (_input, ctx) => {
    const denied = gate(ctx, "me", "me-profile", "me-hr", "inbox", "account");
    if (denied) return denied;
    const u = ctx.user;
    const can = (id: string) => ctx.superadmin || hasAccess(ctx.grants, id);
    const eid = u.employeeId;
    const [emp, pto, ceuOpen, ownReviews, toConduct, interviews, threads, unread, hrEmail, handbook] = await Promise.all([
      eid && can("me-profile") ? prisma.employee.findUnique({ where: { id: eid }, select: { name: true, title: true, role: true, branch: true, division: true, routeNumber: true, hireDate: true, reportsTo: { select: { name: true } }, certAwards: { select: { certification: { select: { code: true } } } } } }) : null,
      eid && can("me-pto") ? ptoBalance(eid) : null,
      eid && can("me-training") ? prisma.trainingAssignment.count({ where: { employeeId: eid, status: { not: "completed" } } }) : 0,
      eid ? prisma.newHireReview.findMany({ where: { employeeId: eid, status: { in: ["sent", "in_progress", "pending_approval"] } }, select: { type: true, status: true, dueDate: true, employeeSignedAt: true } }) : [],
      prisma.newHireReview.findMany({ where: { reviewerUserId: u.id, status: { in: ["due", "sent", "in_progress", "pending_approval"] } }, select: { type: true, dueDate: true, employee: { select: { name: true } } } }),
      prisma.interview.count({ where: { interviewerId: u.id, status: "scheduled" } }),
      can("inbox") ? listThreadsForUser(u.id) : [],
      can("inbox") ? unreadCount(u.id) : 0,
      can("me-hr") ? getHrEmail().catch(() => null) : null,
      (async () => {
        const doc = await getDocument(HANDBOOK_SLUG);
        if (!doc) return null;
        const ack = (await latestAckForUser(doc.id, u.id)) ?? (eid ? await latestAckForEmployee(doc.id, eid) : null);
        return { currentVersion: doc.version, signedCurrent: !!ack && ack.version === doc.version };
      })().catch(() => null),
    ]);
    const now = Date.now();
    return {
      asOf: asOf(),
      profile: emp ? { name: emp.name, title: emp.title ?? emp.role, branch: bLabel(emp.branch), division: emp.division, route: emp.routeNumber, hireDate: iso(emp.hireDate), reportsTo: emp.reportsTo?.name ?? null, certifications: emp.certAwards.map((c) => c.certification.code) } : eid ? null : { note: "Your login isn't linked to an employee profile yet — ask HR to link it." },
      account: can("account") ? { name: u.name, email: u.email, loginRole: u.role, accessLevel: u.accessLevel ?? null, homeBranch: bLabel(u.branch), mustChangePassword: u.mustChangePassword } : undefined,
      openItems: {
        ptoBalance: pto,
        openCeuCourses: ceuOpen,
        yourReviewsToSign: ownReviews.filter((r) => !r.employeeSignedAt).map((r) => ({ review: REVIEW_LABEL[r.type] ?? r.type, due: iso(r.dueDate) })),
        reviewsYouConduct: toConduct.map((r) => ({ employee: r.employee.name, review: REVIEW_LABEL[r.type] ?? r.type, due: iso(r.dueDate), overdue: r.dueDate.getTime() < now })),
        interviewsAssigned: interviews,
        handbook,
      },
      inbox: can("inbox") ? { unread, cleared: threads.filter((t) => t.archived).length, unreadThreads: threads.filter((t) => t.unread && !t.archived).slice(0, 8).map((t) => ({ subject: t.subject, from: t.lastAuthor, updated: iso(t.updatedAt), context: t.contextLabel })) } : undefined,
      hrContact: hrEmail ? { email: hrEmail, note: "HR & Support (/me/hr) for questions, requests and reporting concerns." } : undefined,
      note: "Your own data only. Pay, personnel-file and HR-record contents are not available through Canopy.",
    };
  },
};

export const PEOPLE_TOOLS: CopilotTool[] = [
  getTechReviews,
  getNewHireReviews,
  getTimeOff,
  getTraining,
  getHiring,
  getHandbookAcks,
  getSales,
  getSalesAgenda,
  getSalesMyTeam,
  getQuarterlyReviews,
  getMyPortal,
];
