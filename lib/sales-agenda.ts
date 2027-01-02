import "server-only";
import { prisma } from "@/lib/prisma";
import { listServiceAdvisors } from "@/lib/sales";
import { teamFunnel, stageGoals } from "@/lib/sales-funnel";
import { focusTypeLabel } from "@/lib/sales-focus";
import { smarterLaunchConfigured, SL_LAST_BACKFILL_KEY } from "@/lib/smarterlaunch";
import { postSystemThread, type SystemRecipient } from "@/lib/threads";
import { inboxNotified, type NotifiedPerson } from "@/lib/submit-receipt";
import { CHANNEL_LABEL } from "@/lib/sales-leads";
import { EMPTY_RECAP, parseServiceRecap } from "@/lib/sales-goal";
import {
  agendaWindows, currentWeekKey, dedupeDeals, repDealMetrics, teamRollup, reversedSince, goalLine, ok, untracked, noTarget,
  type DealIn, type RepDealMetrics, type MV, type AgendaWindows,
} from "@/lib/sales-agenda-calc";

// ---------------------------------------------------------------------------
// Weekly Sales Director agenda + scorecard (COO 2026-11-29). Generates ONE team
// agenda per Thursday (7:00 AM ET cutoff) from SmarterLaunch deals (SalesLead,
// origin ≠ demo, deduped by proposal uuid), the advisors' monthly goal sheets +
// Focus Plans, and the goal-sheet funnel (SalesPeriodStat). Metrics are frozen as
// JSON at generation; Howard's notes + commitments live in their own columns /
// table, so a retry or refresh never overwrites them. Sources: docs/SALES-AGENDA.md.
// ---------------------------------------------------------------------------

export const UNATTRIBUTED = "unattributed";
const STALE_SYNC_MS = 48 * 3600 * 1000; // the backfill runs daily; 2 days old = stale

/** Chris Slade + Julie Glanville (override: SALES_AGENDA_REVIEWER_EMAILS). */
export function agendaReviewerEmails(): string[] {
  const env = (process.env.SALES_AGENDA_REVIEWER_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : ["c.slade@clementspestcontrol.com", "jglanville@clementspestcontrol.com"];
}

// ---- Sync status --------------------------------------------------------------

export type SyncStatus = { configured: boolean; lastSyncAt: string | null; stale: boolean; label: string };

/** Latest SUCCESSFUL SmarterLaunch sync: newest parsed webhook or successful backfill. */
export async function smarterLaunchSyncStatus(asOf: Date): Promise<SyncStatus> {
  const configured = smarterLaunchConfigured();
  const [ev, bf] = await Promise.all([
    prisma.smarterLaunchEvent.findFirst({ where: { parsedOk: true }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: SL_LAST_BACKFILL_KEY } }).catch(() => null),
  ]);
  const times = [ev?.receivedAt?.getTime() ?? 0, bf?.value ? new Date(bf.value).getTime() || 0 : 0];
  const last = Math.max(...times);
  const lastSyncAt = last > 0 ? new Date(last).toISOString() : null;
  const stale = !configured || !lastSyncAt || asOf.getTime() - last > STALE_SYNC_MS;
  const label = !configured
    ? "SmarterLaunch is not connected — deal metrics come only from records already in Canopy."
    : !lastSyncAt
      ? "SmarterLaunch has never synced successfully."
      : stale
        ? "SmarterLaunch data is stale (no successful sync in the 48 hours before the cutoff)."
        : "SmarterLaunch data is current.";
  return { configured, lastSyncAt, stale, label };
}

// ---- The frozen rep scorecard (JSON) -----------------------------------------

export type GoalRow = { key: string; label: string; unit: "$" | "#"; target: MV; actual: MV; gap: MV; pct: number | null; targetBasis: "set" | "plan-derived" | "none"; actualSource: string };
export type PlanItem = {
  id: string; type: string; typeLabel: string; title: string | null; plan: string | null; goalText: string | null; goalCount: number | null;
  followUpAt: string | null; status: string; outcome: string | null; outcomeLeads: number | null; outcomeClosed: number | null; overdue: boolean;
};
export type RepScorecard = {
  advisorEmployeeId: string; name: string; branch: string | null;
  hasPlan: boolean; goalStatus: string | null; notesForDirector: string | null;
  goals: GoalRow[];
  deals: RepDealMetrics;
  funnel: { leads: number; proposals: number; deals: number; closed: number; proposalCloseRate: number | null; source: string | null } | null;
  plan: PlanItem[];
  planSummary: { crosssell: number; networking: number; dropoffs: number; other: number; overdue: number; logged: number };
  reversed: { id: string; customer: string | null; value: number }[];
  attention: string[];
  links: { goalSheet: string | null };
};

export type AgendaData = {
  windows: { cutoffAt: string; monthStartAt: string; priorCutoffAt: string; weekCrossesMonth: boolean; periodKey: string; daysInMonth: number };
  sync: SyncStatus;
  team: ReturnType<typeof teamRollup> & { goal: number; goalReps: number; repsWithPlan: number; reps: number; recurringAnnual: MV; oneTime: MV };
  flags: { level: "warn" | "info"; text: string }[];
  definitions: Record<string, string>;
  proposalUrlTemplate: string | null;
};

const DEFINITIONS: Record<string, string> = {
  leadsRun: "Leads run = SmarterLaunch proposals created in the month window (proposal created date), attributed to the proposal's assigned user.",
  closeRate: "Close rate = won ÷ leads run — of this month's leads, how many are won (Canopy lead-source board definition). The goal-sheet funnel's proposal close rate (deals ÷ proposals) is shown alongside when entered.",
  booked: "Booked = SmarterLaunch proposals accepted in the window, dated by the signed date (fallback: last status change). Value = Canopy's proposal value (initial + recurring line prices, as the lead board counts it).",
  recurring: "Recurring = SmarterLaunch annual revenue (annualized recurring $) of booked deals.",
  oneTime: "One-time = SmarterLaunch initial billing amount of booked deals.",
  pipeline: "Open pipeline = proposals still in Draft/Sent status created on or before the cutoff (status as of generation). Age = days since created.",
  losses: "Losses = proposals declined/archived in the window, dated by their last status change.",
  week: "This week = activity after the prior Thursday cutoff, up to this cutoff.",
};

// ---- Generation (idempotent) --------------------------------------------------

function toDeal(r: {
  id: string; externalId: string | null; advisorEmployeeId: string | null; advisorName: string | null; stage: string; value: number;
  oneTimeValue: number | null; recurringAnnualValue: number | null; createdAt: Date; wonAt: Date | null; sourceUpdatedAt: Date | null;
  expiresAt: Date | null; channel: string; provided: boolean; neighborhood: string | null; address: string | null; city: string | null;
}): DealIn {
  return {
    id: r.id, externalId: r.externalId, advisorEmployeeId: r.advisorEmployeeId, advisorName: r.advisorName, stage: r.stage, value: r.value || 0,
    oneTimeValue: r.oneTimeValue, recurringAnnualValue: r.recurringAnnualValue, createdAt: r.createdAt, wonAt: r.wonAt,
    sourceUpdatedAt: r.sourceUpdatedAt, expiresAt: r.expiresAt, channel: r.channel, provided: r.provided,
    customer: [r.address, r.city].filter(Boolean).join(", ") || r.neighborhood || null,
  };
}

function sumMV(list: MV[]): MV {
  const okd = list.filter((m) => m.s === "ok" && m.v != null);
  if (list.length && okd.length === 0) return untracked();
  const v = Math.round(okd.reduce((s, m) => s + (m.v ?? 0), 0) * 100) / 100;
  return okd.length < list.length ? { ...ok(v), note: "Partial — not every rep's deals carry this amount" } : ok(v);
}

async function buildSnapshot(w: AgendaWindows, priorWonIds: Map<string, string[]>) {
  const advisors = await listServiceAdvisors();
  const ids = advisors.map((a) => a.id);
  const [funnel, sheets, focus, rows, sync] = await Promise.all([
    teamFunnel(w.periodKey),
    prisma.salesGoalSheet.findMany({ where: { advisorEmployeeId: { in: ids }, periodKey: w.periodKey } }),
    prisma.salesFocusItem.findMany({ where: { advisorEmployeeId: { in: ids }, periodKey: w.periodKey, voided: false }, orderBy: [{ type: "asc" }, { createdAt: "asc" }] }),
    prisma.salesLead.findMany({
      where: { origin: { not: "demo" }, createdAt: { lte: w.cutoffAt, gte: new Date(w.cutoffAt.getTime() - 400 * 864e5) } },
      select: { id: true, externalId: true, advisorEmployeeId: true, advisorName: true, stage: true, value: true, oneTimeValue: true, recurringAnnualValue: true, createdAt: true, wonAt: true, sourceUpdatedAt: true, expiresAt: true, channel: true, provided: true, neighborhood: true, address: true, city: true },
    }),
    smarterLaunchSyncStatus(w.cutoffAt),
  ]);
  const deals = dedupeDeals(rows.map(toDeal));
  const byRep = new Map<string, DealIn[]>();
  for (const d of deals) {
    const k = d.advisorEmployeeId && ids.includes(d.advisorEmployeeId) ? d.advisorEmployeeId : UNATTRIBUTED;
    if (!byRep.has(k)) byRep.set(k, []);
    byRep.get(k)!.push(d);
  }
  const funnelBy = new Map(funnel.rows.map((r) => [r.advisor.id, r]));
  const sheetBy = new Map(sheets.map((s) => [s.advisorEmployeeId, s]));
  const statSource = new Map((await prisma.salesPeriodStat.findMany({ where: { advisorEmployeeId: { in: ids }, periodKey: w.periodKey }, select: { advisorEmployeeId: true, source: true } })).map((s) => [s.advisorEmployeeId, s.source]));

  const cards: RepScorecard[] = advisors.map((a) => {
    const repDeals = byRep.get(a.id) ?? [];
    const m = repDealMetrics(repDeals, w);
    const sheet = sheetBy.get(a.id) ?? null;
    const f = funnelBy.get(a.id);
    const hasPlan = !!sheet && sheet.salesGoal > 0;
    const g = sheet ? stageGoals(
      { ...EMPTY_RECAP, leads: sheet.leads ?? 0, reis: sheet.reis, appts: sheet.appts, proposals: sheet.proposals, pcExposed: sheet.pcExposed, pcSold: sheet.pcSold, tcSold: sheet.tcSold, totalExposure: sheet.totalExposure, tcUnits: sheet.tcUnits, services: parseServiceRecap(sheet.serviceRecap) },
      sheet.salesGoal, sheet.workdays, { leadsGoal: sheet.leadsGoal ?? 0, proposalsGoal: sheet.proposalsGoal ?? 0, dealsGoal: sheet.dealsGoal ?? 0 },
    ) : null;
    const basis = (explicit: number | undefined, derived: number | undefined): "set" | "plan-derived" | "none" =>
      (explicit ?? 0) > 0 ? "set" : (derived ?? 0) > 0 ? "plan-derived" : "none";
    const goalRow = (key: string, label: string, unit: "$" | "#", target: number | null, actual: MV, b: GoalRow["targetBasis"], src: string): GoalRow => ({ key, label, unit, ...goalLine(b === "none" ? null : target, actual), targetBasis: b, actualSource: src });
    const goals: GoalRow[] = [
      goalRow("booked", "Booked sales", "$", sheet?.salesGoal ?? null, ok(m.booked.total), (sheet?.salesGoal ?? 0) > 0 ? "set" : "none", "SmarterLaunch won deals"),
      goalRow("wins", "Wins", "#", g?.dealGoal ?? null, ok(m.wins), basis(sheet?.dealsGoal, g?.dealGoal), "SmarterLaunch won deals"),
      goalRow("leads", "Leads run", "#", g?.leadsGoal ?? null, ok(m.leadsRun), basis(sheet?.leadsGoal, g?.leadsGoal), "SmarterLaunch proposals created"),
    ];

    const plan: PlanItem[] = focus.filter((x) => x.advisorEmployeeId === a.id).map((x) => {
      const done = x.status === "outcome_logged" || x.status === "closed";
      return {
        id: x.id, type: x.type, typeLabel: focusTypeLabel(x.type), title: x.title, plan: x.plan, goalText: x.goalText, goalCount: x.goalCount,
        followUpAt: x.followUpAt ? x.followUpAt.toISOString() : null, status: x.status, outcome: x.outcome,
        outcomeLeads: x.outcomeLeads, outcomeClosed: x.outcomeClosed,
        overdue: !done && !!x.followUpAt && x.followUpAt.getTime() < w.cutoffAt.getTime(),
      };
    });
    const planSummary = {
      crosssell: plan.filter((p) => p.type === "crosssell").length, networking: plan.filter((p) => p.type === "networking").length,
      dropoffs: plan.filter((p) => p.type === "dropoffs").length, other: plan.filter((p) => p.type === "other").length,
      overdue: plan.filter((p) => p.overdue).length, logged: plan.filter((p) => p.outcome).length,
    };

    const prior = priorWonIds.get(a.id) ?? [];
    const revIds = reversedSince(prior, repDeals);
    const reversed = revIds.map((id) => { const d = repDeals.find((x) => x.id === id); return { id, customer: d?.customer ?? null, value: d?.value ?? 0 }; });

    const attention: string[] = [];
    if (!hasPlan) attention.push("No monthly game plan (sales goal) set");
    if (planSummary.overdue) attention.push(`${planSummary.overdue} game-plan follow-up${planSummary.overdue === 1 ? "" : "s"} overdue`);
    if (reversed.length) attention.push(`${reversed.length} deal${reversed.length === 1 ? "" : "s"} won last week no longer won`);
    if (m.week.leads === 0 && m.week.wins === 0) attention.push("No new leads or wins since last Thursday");
    if (m.pipeline.expired) attention.push(`${m.pipeline.expired} open quote${m.pipeline.expired === 1 ? "" : "s"} past expiry`);

    return {
      advisorEmployeeId: a.id, name: a.name, branch: a.branch,
      hasPlan, goalStatus: sheet?.goalStatus ?? null, notesForDirector: sheet?.notesForDirector ?? null,
      goals, deals: m,
      funnel: f && f.hasData ? { leads: f.leads, proposals: f.proposals, deals: f.deals, closed: f.closed, proposalCloseRate: f.proposals > 0 ? f.deals / f.proposals : null, source: statSource.get(a.id) ?? null } : null,
      plan, planSummary, reversed, attention,
      links: { goalSheet: `/sales/${a.id}` },
    };
  });

  // Deals with no matching rep stay visible as their own section.
  const unDeals = byRep.get(UNATTRIBUTED) ?? [];
  if (unDeals.length) {
    const m = repDealMetrics(unDeals, w);
    if (m.leadsRun || m.wins || m.losses || m.pipeline.count) {
      cards.push({
        advisorEmployeeId: UNATTRIBUTED, name: "Unattributed deals", branch: null, hasPlan: false, goalStatus: null, notesForDirector: null,
        goals: [], deals: m, funnel: null, plan: [], planSummary: { crosssell: 0, networking: 0, dropoffs: 0, other: 0, overdue: 0, logged: 0 }, reversed: [],
        attention: ["SmarterLaunch deals not matched to a service advisor (check the assigned user's email/name)"],
        links: { goalSheet: null },
      });
    }
  }

  const team = teamRollup(cards.map((c) => c.deals));
  const goalReps = cards.filter((c) => c.hasPlan);
  const flags: AgendaData["flags"] = [];
  if (!sync.configured || sync.stale) flags.push({ level: "warn", text: sync.label });
  const noPlan = cards.filter((c) => c.advisorEmployeeId !== UNATTRIBUTED && !c.hasPlan).map((c) => c.name);
  if (noPlan.length) flags.push({ level: "warn", text: `No game plan this month: ${noPlan.join(", ")}` });
  const fallbacks = cards.reduce((s, c) => s + c.deals.wonDateFallbacks, 0);
  if (fallbacks) flags.push({ level: "info", text: `${fallbacks} won deal${fallbacks === 1 ? "" : "s"} had no signed date from SmarterLaunch — dated by the last status change instead.` });
  if (unDeals.length) flags.push({ level: "warn", text: `${unDeals.length} SmarterLaunch deal${unDeals.length === 1 ? "" : "s"} not attributed to a rep.` });

  const data: AgendaData = {
    windows: { cutoffAt: w.cutoffAt.toISOString(), monthStartAt: w.monthStartAt.toISOString(), priorCutoffAt: w.priorCutoffAt.toISOString(), weekCrossesMonth: w.weekCrossesMonth, periodKey: w.periodKey, daysInMonth: w.daysInMonth },
    sync,
    team: {
      ...team,
      goal: goalReps.reduce((s, c) => s + (c.goals.find((g) => g.key === "booked")?.target.v ?? 0), 0),
      goalReps: goalReps.length,
      repsWithPlan: goalReps.length,
      reps: cards.filter((c) => c.advisorEmployeeId !== UNATTRIBUTED).length,
      recurringAnnual: sumMV(cards.filter((c) => c.deals.wins > 0).map((c) => c.deals.recurringAnnual)),
      oneTime: sumMV(cards.filter((c) => c.deals.wins > 0).map((c) => c.deals.oneTime)),
    },
    flags,
    definitions: DEFINITIONS,
    proposalUrlTemplate: process.env.SMARTERLAUNCH_PROPOSAL_URL || null,
  };
  return { data, cards, lastSyncAt: sync.lastSyncAt };
}

/**
 * Create the agenda for a week if it doesn't exist (safe to retry: a second call
 * is a no-op). `refresh` re-computes the numbers of a DRAFT agenda at the same
 * cutoff (late-arriving syncs) — notes and commitments are never touched.
 */
export async function generateAgenda(weekKey: string, opts: { refresh?: boolean; notify?: boolean } = {}): Promise<{ id: string; created: boolean; refreshed: boolean; skipped?: string }> {
  const existing = await prisma.salesAgenda.findUnique({ where: { weekKey } });
  if (existing && !opts.refresh) return { id: existing.id, created: false, refreshed: false };
  if (existing && existing.status !== "draft") return { id: existing.id, created: false, refreshed: false, skipped: "Submitted agendas are frozen." };

  const prior = await prisma.salesAgenda.findFirst({ where: { weekKey: { lt: weekKey } }, orderBy: { weekKey: "desc" }, include: { reps: { select: { advisorEmployeeId: true, metrics: true } } } });
  const w = agendaWindows(weekKey, prior ? prior.cutoffAt : null);
  if (w.cutoffAt.getTime() > Date.now()) return { id: existing?.id ?? "", created: false, refreshed: false, skipped: "The cutoff hasn't passed yet." };

  const priorWon = new Map<string, string[]>();
  for (const r of prior?.reps ?? []) {
    try { const m = JSON.parse(r.metrics) as RepScorecard; if (m?.deals?.wonDeals && prior?.periodKey === w.periodKey) priorWon.set(r.advisorEmployeeId, m.deals.wonDeals.map((d) => d.id)); } catch { /* ignore */ }
  }
  const snap = await buildSnapshot(w, priorWon);

  const agenda = await prisma.salesAgenda.upsert({
    where: { weekKey },
    create: {
      weekKey, cutoffAt: w.cutoffAt, monthStartAt: w.monthStartAt, priorCutoffAt: w.priorCutoffAt, periodKey: w.periodKey,
      lastSyncAt: snap.lastSyncAt ? new Date(snap.lastSyncAt) : null, data: JSON.stringify(snap.data),
    },
    update: { lastSyncAt: snap.lastSyncAt ? new Date(snap.lastSyncAt) : null, data: JSON.stringify(snap.data), refreshedAt: new Date() },
  });
  for (const [i, c] of snap.cards.entries()) {
    await prisma.salesAgendaRep.upsert({
      where: { agendaId_advisorEmployeeId: { agendaId: agenda.id, advisorEmployeeId: c.advisorEmployeeId } },
      create: { agendaId: agenda.id, advisorEmployeeId: c.advisorEmployeeId, advisorName: c.name, branch: c.branch, sortOrder: i, metrics: JSON.stringify(c), attention: c.attention.length > 0 },
      update: { advisorName: c.name, branch: c.branch, sortOrder: i, metrics: JSON.stringify(c), attention: c.attention.length > 0 },
    });
  }

  const created = !existing;
  if (created && opts.notify !== false) {
    const directors = await salesDirectorRecipients();
    if (directors.length) {
      await postSystemThread({
        subject: `Weekly sales agenda ready — ${weekLabel(weekKey)}`,
        body: `This week's sales agenda is ready with month-to-date numbers through ${weekLabel(weekKey)} 7:00 AM. Add your notes and coaching actions, then submit it for Chris and Julie.`,
        recipients: directors, contextType: "general", contextLabel: "Weekly sales agenda", contextHref: `/sales/agenda/${weekKey}`,
      }).catch(() => null);
    }
  }
  return { id: agenda.id, created, refreshed: !created };
}

/** Generate this week's agenda if its cutoff has passed and it doesn't exist yet. */
export async function ensureCurrentAgenda(now: Date = new Date()): Promise<string> {
  const weekKey = currentWeekKey(now);
  await generateAgenda(weekKey).catch((e) => console.error("ensureCurrentAgenda:", e));
  return weekKey;
}

export function weekLabel(weekKey: string): string {
  const [y, m, d] = weekKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// ---- Reads --------------------------------------------------------------------

export type CommitmentDTO = { id: string; agendaId: string; fromWeekKey: string | null; advisorEmployeeId: string | null; advisorName: string | null; action: string; owner: string | null; dueDate: string | null; status: string; closedAt: string | null; closeNote: string | null; carried: boolean; overdue: boolean };

export async function loadAgenda(weekKey: string) {
  const agenda = await prisma.salesAgenda.findUnique({ where: { weekKey }, include: { reps: { orderBy: { sortOrder: "asc" } } } });
  if (!agenda) return null;
  const weekByAgenda = new Map((await prisma.salesAgenda.findMany({ select: { id: true, weekKey: true } })).map((a) => [a.id, a.weekKey]));
  // This agenda's commitments + every commitment still open from an earlier week +
  // the ones closed during this week's meeting.
  const commits = await prisma.salesAgendaCommitment.findMany({
    where: { OR: [{ agendaId: agenda.id }, { closedInAgendaId: agenda.id }, { status: "open" }] },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
  const relevant = commits.filter((c) => {
    const wk = weekByAgenda.get(c.agendaId) ?? "";
    return c.agendaId === agenda.id || c.closedInAgendaId === agenda.id || (c.status === "open" && wk < weekKey);
  });
  const toDTO = (c: (typeof commits)[number]): CommitmentDTO => ({
    id: c.id, agendaId: c.agendaId, fromWeekKey: weekByAgenda.get(c.agendaId) ?? null, advisorEmployeeId: c.advisorEmployeeId, advisorName: c.advisorName,
    action: c.action, owner: c.owner, dueDate: c.dueDate ? c.dueDate.toISOString() : null, status: c.status,
    closedAt: c.closedAt ? c.closedAt.toISOString() : null, closeNote: c.closeNote,
    carried: c.agendaId !== agenda.id,
    overdue: c.status === "open" && !!c.dueDate && c.dueDate.getTime() < agenda.cutoffAt.getTime(),
  });
  return {
    agenda: {
      id: agenda.id, weekKey: agenda.weekKey, status: agenda.status, teamNote: agenda.teamNote,
      generatedAt: agenda.generatedAt.toISOString(), refreshedAt: agenda.refreshedAt?.toISOString() ?? null,
      submittedAt: agenda.submittedAt?.toISOString() ?? null, submittedByName: agenda.submittedByName,
      reviewedAt: agenda.reviewedAt?.toISOString() ?? null, reviewedByName: agenda.reviewedByName, reviewNote: agenda.reviewNote,
    },
    data: JSON.parse(agenda.data) as AgendaData,
    reps: agenda.reps.map((r) => ({ id: r.id, advisorEmployeeId: r.advisorEmployeeId, attention: r.attention, explanation: r.explanation, decisionNeeded: r.decisionNeeded, card: JSON.parse(r.metrics) as RepScorecard })),
    commitments: relevant.map(toDTO),
  };
}
export type LoadedAgenda = NonNullable<Awaited<ReturnType<typeof loadAgenda>>>;

export async function listAgendas(limit = 26) {
  return prisma.salesAgenda.findMany({ orderBy: { weekKey: "desc" }, take: limit, select: { weekKey: true, status: true, submittedAt: true, reviewedAt: true, periodKey: true } });
}

// ---- Writes (permission checks live in the API route) --------------------------

const clip = (v: unknown, n = 2000) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const dateOrNull = (v: unknown) => { if (typeof v !== "string" || !v) return null; const d = new Date(v.length === 10 ? `${v}T12:00:00Z` : v); return Number.isNaN(d.getTime()) ? null : d; };

async function draftAgenda(weekKey: string) {
  const a = await prisma.salesAgenda.findUnique({ where: { weekKey } });
  if (!a) throw new AgendaError("Agenda not found.", 404);
  if (a.status !== "draft") throw new AgendaError("This agenda has been submitted. Reopen it to make changes.", 409);
  return a;
}
export class AgendaError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export async function saveTeamNote(weekKey: string, note: unknown) {
  const a = await draftAgenda(weekKey);
  await prisma.salesAgenda.update({ where: { id: a.id }, data: { teamNote: clip(note, 4000) || null } });
}

export async function saveRepNotes(weekKey: string, repId: string, input: { explanation?: unknown; decisionNeeded?: unknown }) {
  const a = await draftAgenda(weekKey);
  const rep = await prisma.salesAgendaRep.findUnique({ where: { id: repId } });
  if (!rep || rep.agendaId !== a.id) throw new AgendaError("Rep section not found.", 404);
  await prisma.salesAgendaRep.update({
    where: { id: repId },
    data: {
      ...(input.explanation !== undefined ? { explanation: clip(input.explanation) || null } : {}),
      ...(input.decisionNeeded !== undefined ? { decisionNeeded: clip(input.decisionNeeded) || null } : {}),
    },
  });
}

export async function addCommitment(weekKey: string, input: { advisorEmployeeId?: unknown; action?: unknown; owner?: unknown; dueDate?: unknown }, byName: string) {
  const a = await draftAgenda(weekKey);
  const action = clip(input.action, 500);
  if (!action) throw new AgendaError("Describe the coaching action.");
  const advisorEmployeeId = typeof input.advisorEmployeeId === "string" && input.advisorEmployeeId ? input.advisorEmployeeId : null;
  const rep = advisorEmployeeId ? await prisma.salesAgendaRep.findFirst({ where: { agendaId: a.id, advisorEmployeeId } }) : null;
  return prisma.salesAgendaCommitment.create({
    data: { agendaId: a.id, advisorEmployeeId, advisorName: rep?.advisorName ?? null, action, owner: clip(input.owner, 120) || null, dueDate: dateOrNull(input.dueDate), createdByName: byName },
  });
}

export async function updateCommitment(weekKey: string, id: string, input: { status?: unknown; closeNote?: unknown; action?: unknown; owner?: unknown; dueDate?: unknown }) {
  const a = await draftAgenda(weekKey);
  const c = await prisma.salesAgendaCommitment.findUnique({ where: { id } });
  if (!c) throw new AgendaError("Commitment not found.", 404);
  const status = input.status === "done" || input.status === "dropped" || input.status === "open" ? input.status : undefined;
  await prisma.salesAgendaCommitment.update({
    where: { id },
    data: {
      ...(input.action !== undefined ? { action: clip(input.action, 500) || c.action } : {}),
      ...(input.owner !== undefined ? { owner: clip(input.owner, 120) || null } : {}),
      ...(input.dueDate !== undefined ? { dueDate: dateOrNull(input.dueDate) } : {}),
      ...(status ? (status === "open"
        ? { status, closedAt: null, closedInAgendaId: null, closeNote: null }
        : { status, closedAt: new Date(), closedInAgendaId: a.id, closeNote: clip(input.closeNote, 500) || null }) : {}),
    },
  });
}

async function salesDirectorRecipients(): Promise<SystemRecipient[]> {
  const users = await prisma.user.findMany({ where: { active: true, OR: [{ accessLevel: "sales_director" }, { email: process.env.SALES_DIRECTOR_EMAIL || "hcohn@clementspestcontrol.com" }] }, select: { id: true, name: true, email: true } });
  return users.map((u) => ({ userId: u.id, name: u.name ?? "Sales Director", email: u.email }));
}
async function reviewerRecipients(): Promise<SystemRecipient[]> {
  const users = await prisma.user.findMany({ where: { active: true, email: { in: agendaReviewerEmails() } }, select: { id: true, name: true, email: true } });
  return users.map((u) => ({ userId: u.id, name: u.name ?? "Reviewer", email: u.email }));
}

/** Submits the agenda; returns who the review notice reached (submit confirmation). */
export async function submitAgenda(weekKey: string, by: { id: string; name: string }): Promise<NotifiedPerson[]> {
  const a = await draftAgenda(weekKey);
  await prisma.salesAgenda.update({ where: { id: a.id }, data: { status: "submitted", submittedAt: new Date(), submittedById: by.id, submittedByName: by.name, reviewedAt: null, reviewedByName: null } });
  const rec = await reviewerRecipients();
  if (rec.length) {
    const id = await postSystemThread({
      subject: `Weekly sales agenda submitted — ${weekLabel(weekKey)}`,
      body: `${by.name} submitted the weekly sales agenda for ${weekLabel(weekKey)}. Review the scorecards, coaching actions and any decisions needed before the meeting.`,
      recipients: rec, contextType: "general", contextLabel: "Weekly sales agenda", contextHref: `/sales/agenda/${weekKey}`,
    }).catch(() => null);
    if (id) return inboxNotified(rec, { role: "Reviewer" });
  }
  return [];
}

export async function reopenAgenda(weekKey: string) {
  const a = await prisma.salesAgenda.findUnique({ where: { weekKey } });
  if (!a) throw new AgendaError("Agenda not found.", 404);
  await prisma.salesAgenda.update({ where: { id: a.id }, data: { status: "draft", reviewedAt: null, reviewedByName: null } });
}

export async function markReviewed(weekKey: string, by: { name: string }, note: unknown): Promise<NotifiedPerson[]> {
  const a = await prisma.salesAgenda.findUnique({ where: { weekKey } });
  if (!a) throw new AgendaError("Agenda not found.", 404);
  if (a.status === "draft") throw new AgendaError("This agenda hasn't been submitted yet.", 409);
  await prisma.salesAgenda.update({ where: { id: a.id }, data: { status: "reviewed", reviewedAt: new Date(), reviewedByName: by.name, reviewNote: clip(note, 2000) || null } });
  const rec = await salesDirectorRecipients();
  if (rec.length) {
    const id = await postSystemThread({
      subject: `Weekly sales agenda reviewed — ${weekLabel(weekKey)}`,
      body: `${by.name} reviewed the weekly sales agenda for ${weekLabel(weekKey)}.${clip(note, 500) ? ` Note: ${clip(note, 500)}` : ""}`,
      recipients: rec, contextType: "general", contextLabel: "Weekly sales agenda", contextHref: `/sales/agenda/${weekKey}`,
    }).catch(() => null);
    if (id) return inboxNotified(rec, { role: "Sales director" });
  }
  return [];
}

export { CHANNEL_LABEL, noTarget };
