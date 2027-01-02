import { prisma } from "@/lib/prisma";
import { computeGoalSheet, EMPTY_RECAP, parseServiceRecap, cleanServiceRecap, hasServiceData, withServiceTotals, type RecapInputs, type GoalInputs, type GoalSheetInput, type ServiceRecap } from "@/lib/sales-goal";
import { buildServiceMix, type MixLead, type MixResult, type ServiceItem } from "@/lib/sales-service-mix";
import { latestSalesSnapshot } from "@/lib/sales-sync";
import { BRANCHES, branchLabel } from "@/lib/management";

export type { GoalSheetInput };

// Sales Team data helpers: service-advisor roster, per-advisor monthly goal
// sheets, and the computed rates/plan used by the advisor + director views.

/** Current month key, "YYYY-MM". */
/** The current sales month, "YYYY-MM", in Eastern time (the business's month —
 *  matches the SmarterLaunch rollup, so 8 PM on the 30th is still that month). */
export function currentPeriodKey(d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

/** Months a sales dashboard can look back at: the current month plus every earlier
 *  month with a goal sheet or results, newest first (COO 2026-11-30). */
export async function salesMonthOptions(limit = 24): Promise<string[]> {
  const cur = currentPeriodKey();
  const [sheets, stats] = await Promise.all([
    prisma.salesGoalSheet.findMany({ where: { periodKey: { lt: cur } }, select: { periodKey: true }, distinct: ["periodKey"] }),
    prisma.salesPeriodStat.findMany({ where: { periodKey: { lt: cur }, source: { not: "demo" } }, select: { periodKey: true }, distinct: ["periodKey"] }),
  ]);
  const keys = new Set<string>([cur, ...sheets.map((r) => r.periodKey), ...stats.map((r) => r.periodKey)]);
  return [...keys].filter((k) => /^\d{4}-\d{2}$/.test(k)).sort().reverse().slice(0, limit);
}

/** Human label for a period key, e.g. "August 2026". */
export function periodLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Prior month key, "YYYY-MM" (local copy to avoid a lib/sales-funnel import cycle). */
function priorPeriodKey(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export type Advisor = { id: string; name: string; branch: string | null; email: string | null };

/** Active service advisors — by Employee.role or a linked "sales" access level. */
export async function listServiceAdvisors(branch?: string | null): Promise<Advisor[]> {
  const rows = await prisma.employee.findMany({
    where: {
      status: "active",
      ...(branch ? { branch } : {}),
      OR: [{ role: { contains: "Advisor" } }, { user: { is: { accessLevel: "sales" } } }],
    },
    select: { id: true, name: true, branch: true, email: true },
    orderBy: [{ branch: "asc" }, { name: "asc" }],
  });
  return rows;
}

function recapFromSheet(s: { leads?: number; reis: number; appts: number; proposals: number; pcExposed: number; pcSold: number; tcSold: number; totalExposure: number; tcUnits: number; serviceRecap?: string | null } | null): RecapInputs {
  if (!s) return EMPTY_RECAP;
  return {
    leads: s.leads ?? 0, reis: s.reis, appts: s.appts, proposals: s.proposals, pcExposed: s.pcExposed,
    pcSold: s.pcSold, tcSold: s.tcSold, totalExposure: s.totalExposure, tcUnits: s.tcUnits,
    services: parseServiceRecap(s.serviceRecap),
  };
}

export async function getGoalSheet(advisorEmployeeId: string, periodKey: string) {
  return prisma.salesGoalSheet.findUnique({
    where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey } },
  });
}

const parseJsonArr = <T,>(raw: string | null): T[] | null => {
  if (!raw) return null;
  try { const v = JSON.parse(raw); return Array.isArray(v) ? (v as T[]) : null; } catch { return null; }
};

/**
 * One advisor's per-service recap for a month, from their SmarterLaunch proposals and
 * Sales Center deals (lib/sales-service-mix.ts). Sales by non-advisors never count.
 */
export async function serviceRecapFromLeads(advisorEmployeeId: string, periodKey: string): Promise<MixResult> {
  const [y, m] = periodKey.split("-").map(Number);
  const r = { gte: new Date(Date.UTC(y, m - 1, 1) - 864e5), lt: new Date(Date.UTC(y, m, 1) + 2 * 864e5) };
  const rows = await prisma.salesLead.findMany({
    where: {
      origin: { in: ["smarterlaunch", "salescenter"] }, advisorEmployeeId, sellerKind: "advisor",
      OR: [{ createdAt: r }, { sentAt: r }, { wonAt: r }, { stage: "closed", wonAt: null, sourceUpdatedAt: r }],
    },
    select: { id: true, origin: true, stage: true, proposalStatus: true, customerUuid: true, customerName: true, createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true, value: true, firstYearValue: true, quotedValue: true, services: true, serviceDetail: true },
  });
  const leads: MixLead[] = rows.map((l) => ({
    id: l.id, origin: l.origin, stage: l.stage, proposalStatus: l.proposalStatus,
    customerKey: l.customerUuid ?? l.customerName ?? null,
    createdAt: l.createdAt, sentAt: l.sentAt, wonAt: l.wonAt, sourceUpdatedAt: l.sourceUpdatedAt,
    firstYear: l.firstYearValue ?? l.value ?? 0,
    quoted: l.quotedValue ?? l.firstYearValue ?? l.value ?? 0,
    services: parseJsonArr<string>(l.services),
    items: parseJsonArr<ServiceItem>(l.serviceDetail),
  }));
  return buildServiceMix(leads, periodKey);
}

/** What the per-service prefill left out or couldn't place, for the sheet's note. */
export type PrefillNotes = { duplicates: number; deleted: number; unsplitDeals: number; noServiceData: number; agreements: number };

/**
 * Prior-month recap PREFILL from real data, so the advisor doesn't retype last month.
 *   • leads      ← SalesPeriodStat.leadsCreated (SmarterLaunch proposals created)
 *   • proposals  ← distinct leads proposed (re-quotes to the same customer count once)
 *   • services   ← per service: $ proposed, $ sold, units sold (serviceRecapFromLeads)
 * Units are never pre-filled from the all-deals count any more (Howard 2027-01-01: the
 * termite units box was "pre-populating with all units sold across all categories").
 * Returns null when there's no prior data (never fabricates). The caller only applies
 * this when the advisor hasn't entered a recap yet.
 */
export async function recapPrefillFromPriorActuals(
  advisorEmployeeId: string,
  periodKey: string,
): Promise<{ recap: Partial<RecapInputs>; source: "actuals"; priorKey: string; notes: PrefillNotes | null } | null> {
  const priorKey = priorPeriodKey(periodKey);
  const [stat, mix] = await Promise.all([
    prisma.salesPeriodStat.findUnique({
      where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey: priorKey } },
      select: { leadsCreated: true, proposalsMade: true, dealsClosed: true, closedAmount: true },
    }),
    serviceRecapFromLeads(advisorEmployeeId, priorKey).catch(() => null),
  ]);
  const recap: Partial<RecapInputs> = {};
  if (stat && stat.leadsCreated > 0) recap.leads = stat.leadsCreated;
  if (mix && hasServiceData(mix.recap)) {
    recap.services = mix.recap;
    if (mix.proposals > 0) recap.proposals = mix.proposals;
  } else if (stat && stat.proposalsMade > 0) {
    recap.proposals = stat.proposalsMade;
  }
  if (!Object.keys(recap).length) return null;
  const notes = mix && hasServiceData(mix.recap)
    ? { duplicates: mix.duplicates, deleted: mix.deleted, unsplitDeals: mix.unsplitDeals, noServiceData: mix.noServiceData, agreements: mix.agreements }
    : null;
  return { recap, source: "actuals", priorKey, notes };
}

/** Create or update an advisor's goal sheet for a month. */
export async function upsertGoalSheet(
  advisorEmployeeId: string,
  periodKey: string,
  input: GoalSheetInput,
  opts: {
    branch?: string | null; userId?: string | null; initiatives?: string[] | null; notesForDirector?: string | null;
    // Hard-coded per-stage targets the advisor set themselves (override the plan).
    leadsGoal?: number; proposalsGoal?: number; dealsGoal?: number;
    // When set, forces the goalStatus (e.g. "advisor_requested" when submitting
    // for Sales-Director approval) instead of the auto advisor_set/agreed logic.
    statusOverride?: string;
  } = {},
) {
  // Per-service boxes (when sent) drive the legacy pest/termite columns.
  const services: ServiceRecap | null | undefined = input.services === undefined ? undefined : cleanServiceRecap(input.services);
  const data = withServiceTotals({ ...input, services: services ?? null });
  const clean = {
    leads: Math.max(0, Math.round(data.leads || 0)),
    reis: Math.max(0, Math.round(data.reis || 0)),
    appts: Math.max(0, Math.round(data.appts || 0)),
    proposals: Math.max(0, Math.round(data.proposals || 0)),
    pcExposed: Math.max(0, data.pcExposed || 0),
    pcSold: Math.max(0, data.pcSold || 0),
    tcSold: Math.max(0, data.tcSold || 0),
    totalExposure: Math.max(0, data.totalExposure || 0),
    tcUnits: Math.max(0, Math.round(data.tcUnits || 0)),
    salesGoal: Math.max(0, data.salesGoal || 0),
    workdays: Math.max(0, Math.round(data.workdays || 0)),
    // undefined = caller didn't send per-service boxes → leave the column alone.
    ...(services !== undefined ? { serviceRecap: services ? JSON.stringify(services) : null } : {}),
  };
  // Attribute the committed goal: "agreed" when it matches a director's pending
  // proposal, otherwise "advisor_set". Leave status untouched when no goal is set.
  const existing = await getGoalSheet(advisorEmployeeId, periodKey);
  const goalStatus =
    opts.statusOverride !== undefined
      ? opts.statusOverride
      : clean.salesGoal > 0
        ? (existing?.proposedGoal != null && clean.salesGoal === existing.proposedGoal ? "agreed" : "advisor_set")
        : (existing?.goalStatus ?? null);
  // Hard-coded per-stage targets — only touch when supplied (0 clears the override).
  const stageGoals: { leadsGoal?: number; proposalsGoal?: number; dealsGoal?: number } = {};
  if (opts.leadsGoal !== undefined) stageGoals.leadsGoal = Math.max(0, Math.round(opts.leadsGoal || 0));
  if (opts.proposalsGoal !== undefined) stageGoals.proposalsGoal = Math.max(0, Math.round(opts.proposalsGoal || 0));
  if (opts.dealsGoal !== undefined) stageGoals.dealsGoal = Math.max(0, Math.round(opts.dealsGoal || 0));
  // This month's focus — only touch these columns when the caller supplied them.
  const extras: { initiatives?: string | null; notesForDirector?: string | null } = {};
  if (opts.initiatives !== undefined) {
    const list = (opts.initiatives ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 20);
    extras.initiatives = list.length ? JSON.stringify(list) : null;
  }
  if (opts.notesForDirector !== undefined) {
    const n = (opts.notesForDirector ?? "").trim().slice(0, 4000);
    extras.notesForDirector = n || null;
  }
  return prisma.salesGoalSheet.upsert({
    where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey } },
    create: { advisorEmployeeId, periodKey, branch: opts.branch ?? null, createdByUserId: opts.userId ?? null, goalStatus, ...clean, ...stageGoals, ...extras },
    update: { ...clean, ...stageGoals, goalStatus, ...extras, ...(opts.branch !== undefined ? { branch: opts.branch } : {}) },
  });
}

/** The advisor submits their goal (optionally with hard-coded stage targets) for
 *  the Sales Director to approve — goalStatus "advisor_requested". */
export async function requestGoalApproval(
  advisorEmployeeId: string,
  periodKey: string,
  data: GoalSheetInput,
  opts: { branch?: string | null; userId?: string | null; initiatives?: string[] | null; notesForDirector?: string | null; leadsGoal?: number; proposalsGoal?: number; dealsGoal?: number } = {},
) {
  return upsertGoalSheet(advisorEmployeeId, periodKey, data, { ...opts, statusOverride: "advisor_requested" });
}

/** The Sales Director approves the advisor's requested goal → "agreed". */
export async function approveGoal(advisorEmployeeId: string, periodKey: string) {
  const sheet = await getGoalSheet(advisorEmployeeId, periodKey);
  if (!sheet) return null;
  return prisma.salesGoalSheet.update({
    where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey } },
    data: { goalStatus: "agreed" },
  });
}

/** Parse the stored initiatives JSON array into a clean string[] (never throws). */
export function parseInitiatives(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map((s) => String(s)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * The Sales Director PROPOSES a goal alongside the advisor's — non-destructive:
 * it never overwrites the advisor's entered sheet (recap, their own salesGoal,
 * workdays). The advisor sees the proposal and accepts it with `acceptProposal`.
 */
export async function proposeGoal(
  advisorEmployeeId: string,
  periodKey: string,
  proposedGoal: number,
  opts: { branch?: string | null; userId?: string | null } = {},
) {
  const clean = Math.max(0, Math.round(proposedGoal || 0));
  return prisma.salesGoalSheet.upsert({
    where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey } },
    create: {
      advisorEmployeeId, periodKey, branch: opts.branch ?? null, createdByUserId: opts.userId ?? null,
      proposedGoal: clean, proposedByUserId: opts.userId ?? null, goalStatus: "director_proposed",
    },
    update: {
      proposedGoal: clean, proposedByUserId: opts.userId ?? null, goalStatus: "director_proposed",
      ...(opts.branch !== undefined ? { branch: opts.branch } : {}),
    },
  });
}

/** The advisor ACCEPTS the director's proposal: it becomes the committed goal. */
export async function acceptProposal(
  advisorEmployeeId: string,
  periodKey: string,
) {
  const sheet = await getGoalSheet(advisorEmployeeId, periodKey);
  if (!sheet || sheet.proposedGoal == null) return null;
  return prisma.salesGoalSheet.update({
    where: { advisorEmployeeId_periodKey: { advisorEmployeeId, periodKey } },
    data: { salesGoal: sheet.proposedGoal, goalStatus: "agreed" },
  });
}

/** An advisor's sheet + computed rates/plan for a month (sheet may be absent). */
export async function advisorGoal(advisorEmployeeId: string, periodKey: string) {
  const sheet = await getGoalSheet(advisorEmployeeId, periodKey);
  const recap = recapFromSheet(sheet);
  const goal: GoalInputs = { salesGoal: sheet?.salesGoal ?? 0, workdays: sheet?.workdays ?? 0 };
  const { rates, plan } = computeGoalSheet(recap, goal);
  return { sheet, recap, goal, rates, plan, hasGoal: !!sheet && sheet.salesGoal > 0 };
}

/**
 * Actual sales results (closed & pipeline) from the connected sales feed
 * (WorkWave API or the shared Google Sheet, via SalesSnapshot). Until a feed is
 * connected this returns `connected: false` and the dashboard shows targets
 * only. Closed is YTD won $ (per branch & per rep); pipeline is the company
 * open-opportunity total (per-branch/advisor pipeline arrives with the fuller
 * API). Rep→advisor is matched by name.
 */
export type SalesActuals = {
  connected: boolean;
  syncedAt: string | null;
  company: { closedYtd: number | null; pipeline: number | null };
  branchClosed: Record<string, number>;  // branch key -> YTD won $
  advisorClosed: Record<string, number>; // lowercased advisor name -> YTD won $
};

export async function getSalesActuals(): Promise<SalesActuals> {
  const snap = await latestSalesSnapshot().catch(() => null);
  const m = snap?.metrics ?? null;
  if (!m) return { connected: false, syncedAt: null, company: { closedYtd: null, pipeline: null }, branchClosed: {}, advisorClosed: {} };
  const branchClosed: Record<string, number> = {};
  for (const b of m.byBranch) branchClosed[b.branch] = b.soldAnnual;
  const advisorClosed: Record<string, number> = {};
  for (const r of m.byRep) advisorClosed[r.owner.trim().toLowerCase()] = r.soldAnnual;
  return {
    connected: true,
    syncedAt: snap?.syncedAt ? snap.syncedAt.toISOString() : null,
    company: { closedYtd: m.ytd.soldAnnual, pipeline: m.openPipeline },
    branchClosed,
    advisorClosed,
  };
}

// ───────────────────────────── "Other" branch sales ─────────────────────────
// Service Advisors are the Sales Director's tracked team (goal sheets + pacing +
// leaderboard). But technicians, branch managers and leadership also sell, and
// that revenue belongs to the BRANCH. We capture it in SalesOtherEntry — kept
// separate from the advisor funnel so advisor views stay advisor-only, while the
// branch & company TOTALS can show Sales Team + Other together.

/** The seller categories a non-advisor "other" sale can be tagged with. */
export const OTHER_SELLER_ROLES = ["Technician", "Branch Manager", "Leadership", "Other"] as const;
export type OtherSellerRole = (typeof OTHER_SELLER_ROLES)[number];

export type NonAdvisorSeller = { id: string; name: string; branch: string | null; email: string | null; role: string | null };

/** Active employees who are NOT service advisors — the pool of "other" sellers
 *  (techs, branch managers, leadership) a branch sale can be attributed to. */
export async function listNonAdvisorEmployees(branch?: string | null): Promise<NonAdvisorSeller[]> {
  const advisors = await listServiceAdvisors(null);
  const advisorIds = new Set(advisors.map((a) => a.id));
  const rows = await prisma.employee.findMany({
    where: { status: "active", ...(branch ? { branch } : {}) },
    select: { id: true, name: true, branch: true, email: true, role: true },
    orderBy: [{ branch: "asc" }, { name: "asc" }],
  });
  return rows.filter((r) => !advisorIds.has(r.id));
}

export type OtherSaleEntry = {
  id: string; branch: string; periodKey: string;
  sellerEmployeeId: string | null; sellerName: string | null; sellerRole: string | null;
  closedAmount: number; dealsClosed: number; note: string | null; source?: string;
};

/** This month's "other" (non-advisor) sales for the scope, with per-branch rollups. */
export async function otherSalesSummary(periodKey: string, branch?: string | null) {
  await (await import("@/lib/sales-center-import")).ensureSalesCenterImports();
  const rows = await prisma.salesOtherEntry.findMany({
    where: { periodKey, voided: false, ...(branch ? { branch } : {}) },
    orderBy: [{ branch: "asc" }, { closedAmount: "desc" }],
    select: { id: true, branch: true, periodKey: true, sellerEmployeeId: true, sellerName: true, sellerRole: true, closedAmount: true, dealsClosed: true, note: true, source: true },
  });
  const byBranch: Record<string, { closed: number; deals: number; count: number }> = {};
  let totalClosed = 0, totalDeals = 0;
  for (const r of rows) {
    totalClosed += r.closedAmount; totalDeals += r.dealsClosed;
    const b = (byBranch[r.branch] ??= { closed: 0, deals: 0, count: 0 });
    b.closed += r.closedAmount; b.deals += r.dealsClosed; b.count += 1;
  }
  return { entries: rows as OtherSaleEntry[], byBranch, totalClosed, totalDeals };
}

/** Create or update one "other" sale entry. Attribution to a specific employee is
 *  optional; a branch is always required. Never hard-deletes — see `voidOtherSale`. */
export async function upsertOtherSale(
  data: { id?: string | null; branch: string; periodKey: string; sellerEmployeeId?: string | null; sellerName?: string | null; sellerRole?: string | null; closedAmount: number; dealsClosed?: number; note?: string | null },
  opts: { userId?: string | null; source?: string } = {},
) {
  const clean = {
    branch: data.branch,
    periodKey: data.periodKey,
    sellerEmployeeId: data.sellerEmployeeId || null,
    sellerName: (data.sellerName ?? "").trim().slice(0, 200) || null,
    sellerRole: data.sellerRole || null,
    closedAmount: Math.max(0, data.closedAmount || 0),
    dealsClosed: Math.max(0, Math.round(data.dealsClosed || 0)),
    note: (data.note ?? "").trim().slice(0, 2000) || null,
  };
  if (data.id) {
    return prisma.salesOtherEntry.update({
      where: { id: data.id },
      data: { ...clean, voided: false, ...(opts.source ? { source: opts.source } : {}) },
    });
  }
  return prisma.salesOtherEntry.create({
    data: { ...clean, source: opts.source ?? "manual", createdByUserId: opts.userId ?? null },
  });
}

/** Reversibly remove an "other" sale (soft-delete) so totals drop it but the audit
 *  trail stays intact. Pass voided=false to restore. */
export async function voidOtherSale(id: string, voided = true) {
  return prisma.salesOtherEntry.update({ where: { id }, data: { voided } });
}

/**
 * The Sales Director dashboard: this month's targets by branch and by advisor,
 * plus closed/pipeline from the sales feed (when connected).
 */
export async function salesDirectorDashboard(periodKey: string, branch?: string | null) {
  const [advisors, actuals] = await Promise.all([listServiceAdvisors(branch), getSalesActuals()]);
  const advisorRows = await Promise.all(
    advisors.map(async (a) => {
      const g = await advisorGoal(a.id, periodKey);
      return {
        advisor: a,
        target: g.goal.salesGoal,
        workdays: g.goal.workdays,
        salesPerDay: g.plan.salesPerDay,
        prospectsPerDay: g.plan.prospectsPerDay,
        hasGoal: g.hasGoal,
        goalStatus: g.sheet?.goalStatus ?? null,
        pendingApproval: g.sheet?.goalStatus === "advisor_requested",
        closed: actuals.advisorClosed[a.name.trim().toLowerCase()] ?? null,
      };
    }),
  );

  const branchKeys = branch ? [branch] : BRANCHES.map((b) => b.key);
  const byBranch = branchKeys
    .map((bk) => {
      const rows = advisorRows.filter((r) => r.advisor.branch === bk);
      return {
        branch: bk,
        label: branchLabel(bk),
        advisors: rows.length,
        withGoal: rows.filter((r) => r.hasGoal).length,
        target: rows.reduce((s, r) => s + r.target, 0),
        closed: actuals.branchClosed[bk] ?? null,
      };
    })
    .filter((b) => b.advisors > 0);

  const totals = {
    advisors: advisorRows.length,
    withGoal: advisorRows.filter((r) => r.hasGoal).length,
    target: advisorRows.reduce((s, r) => s + r.target, 0),
    closed: actuals.company.closedYtd,
    pipeline: actuals.company.pipeline,
  };

  return { advisorRows, byBranch, totals, actuals };
}
