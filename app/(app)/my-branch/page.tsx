import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireUser, scopedBranch, branchLocked, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { BRANCHES, branchLabel } from "@/lib/management";
import { pendingRequestsForBranch, ptoTypeLabel } from "@/lib/pto";
import { collectAttention, type AttentionItem } from "@/lib/needs-attention";
import { buildBranchRhythm } from "@/lib/rhythm";
import RhythmRibbon from "@/components/RhythmRibbon";
import { INVENTORY_ALERT_TYPES } from "@/lib/anomaly";
import { reviewsForReviewer } from "@/lib/review";
import { reviewsForUser } from "@/lib/tech-review";
import { listEmployees } from "@/lib/people";
import { listVehicles } from "@/lib/fleet";
import { inspectionStatus } from "@/lib/inspection";
import { sweepMissedChecklists, openMisses, endOfMonthLabel, endOfMonth } from "@/lib/checklists";
// NOTE: `fridayLabel` and `fridayEndOf` were used only by the temporarily-removed
// Branch Command weekly to-do below — re-import them when restoring it next week.
// NOTE: getCurrentBranchWeekSummary import removed with the temporary pull of the
// Branch Command weekly to-do (COO, 2026-11-02) — restore it when re-adding, week of 11/9.
import { getRoutingSummary, sweepMissedRouting, routingDueDate, routingSignoffPeriod } from "@/lib/routing";
import { ensureNovemberRoutingCredits } from "@/lib/routing-credit-ensure";
import RemindersCard from "@/components/RemindersCard";
import BulletinBanner from "@/components/BulletinBanner";
import ComposeThread from "@/components/ComposeThread";
import ClearReminderButton from "@/components/ClearReminderButton";
import { openFollowUps } from "@/lib/audit";
import { warehouseStatus } from "@/lib/warehouse";
import { monthlyQcProgress, isQcWaivedMonth } from "@/lib/qc";
import { SCORECARD_METRICS, savedResults, weightedScore } from "@/lib/scorecard";
import FollowUps from "./FollowUps";
import MyBranchViewToggle from "./MyBranchViewToggle";
import { AchievementBar, ProgressRing, encouragement } from "@/components/motivation";
import AskCanopy from "@/components/AskCanopy";
import MyReviewsCard from "@/components/MyReviewsCard";
import WeatherTile from "@/components/WeatherTile";
import { listProductionPeriods, getBranchProductionMonth } from "@/lib/branch-production-ingest";
import { managerTodoPeriod, etPeriodKey } from "@/lib/date";
import { computeUrgency, attentionUrgency, compareUrgency, isPressing, startOfEtMonth, type Urgency, type UrgencyPriority } from "@/lib/urgency";
import { UrgencyLine, UrgencyIcon, urgencyRowClass, urgencyWellClass } from "@/components/UrgencyBadge";

export const dynamic = "force-dynamic";

const MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default async function MyBranchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const requested = BRANCHES.find((b) => b.key === sp.branch)?.key ?? null;
  const branch = scopedBranch(user, requested);
  const locked = branchLocked(user);

  // Route-completion glance → deep-links to Branch Command. Prefer the CURRENT month
  // (matching Branch Command's default) so the two surfaces never show different figures;
  // fall back to the most-recent loaded month.
  const prodPeriods = branch ? await listProductionPeriods(branch) : [];
  const glanceMonthKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const glancePeriod = prodPeriods.includes(glanceMonthKey) ? glanceMonthKey : prodPeriods[0];
  const prodGlance = branch && glancePeriod ? await getBranchProductionMonth(branch, glancePeriod) : null;

  const now = new Date();
  // Manager to-do period. During the COO's October-2026 grace window (through the
  // weekend of Fri 11/6) this stays pinned to October so managers' OUTSTANDING
  // October items (vehicle inspections, warehouse inspection, monthly duties) keep
  // showing instead of being hidden behind November; it flips to the live ET month
  // automatically on Mon 11/9. See `managerTodoPeriod` in lib/date.ts.
  const todo = managerTodoPeriod(now);
  const year = todo.year;
  const month = todo.month;
  const quarter = Math.floor((month - 1) / 3) + 1;

  const [reminders, insp, openAlerts, followUps, myReviews, ptoPending] = await Promise.all([
    collectAttention({ user, audience: "branch", branch: branch ?? undefined, now }),
    inspectionStatus(year, month, branch ?? undefined),
    // Company inventory-alert count — only needed for the non-locked (admin)
    // all-branch view; branch-locked managers don't show this tile.
    locked ? Promise.resolve(0) : prisma.alert.count({ where: { status: { in: ["open", "acknowledged"] }, type: { in: [...INVENTORY_ALERT_TYPES] } } }),
    openFollowUps(branch ?? undefined),
    reviewsForReviewer(user.id),
    // Pending PTO awaiting review — the same signal shown on the team page.
    // Branch-locked managers see their branch; admins see everyone. Manager-level
    // requests are hidden here because they're routed to HR for approval.
    pendingRequestsForBranch(branch, { excludeManagerPlus: true }),
  ]);
  const nowMs = now.getTime();

  // The recurring monthly duties (vehicle inspections, warehouse, QC, training)
  // live in the checklist below; audit items have their own resolvable card.
  // "Needs attention" is only the event-driven items that aren't shown elsewhere,
  // so nothing is listed three times.
  const attention = reminders.filter(
    (r) => r.kind !== "inspection_due" && r.kind !== "warehouse_due" && r.kind !== "audit_followup"
  );

  const followUpItems = followUps.map((f) => ({
    id: f.id,
    description: f.description,
    dueDate: f.dueDate ? f.dueDate.toISOString() : null,
    quarter: f.audit.quarter,
    year: f.audit.year,
    overdue: !!f.dueDate && f.dueDate.getTime() < nowMs,
    // Display-only deadline grade (lib/urgency.ts), computed here so the client list
    // renders the same label the server would (no clock skew at hydration).
    urgency: computeUrgency({ due: f.dueDate, now }),
  })).sort((a, b) => compareUrgency(a.urgency, b.urgency));

  // Scorecard snapshot — current quarter, for the selected branch (or the first
  // branch when viewing all, just to show progress).
  const scBranch = branch ?? BRANCHES[0].key;
  const warehouse = await warehouseStatus(year, month, scBranch);
  // Weekly oversight sign-off now lives in Branch Command (a signed BranchWeek).
  // Routing sign-off is pinned to the LIVE Eastern-Time month (not the grace month):
  // the "Complete {month} routing sign-off" to-do is a current-month item that shows
  // immediately even during the October grace window. Routing for month M is due by
  // its first Friday (routingDueDate) — for November 2026 that's Fri 11/6. When next month
  // falls due inside this one (January 2027 → Thu 12/31), next month is the live to-do.
  const routingPeriodKey = routingSignoffPeriod(etPeriodKey(now));
  const [ry, rm] = routingPeriodKey.split("-").map(Number);
  const routingMonthName = new Date(Date.UTC(ry, rm - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  // Apply leadership routing credits before reading the summary or sweeping for misses.
  await ensureNovemberRoutingCredits();
  const routingSummary = await getRoutingSummary(scBranch, routingPeriodKey);
  const routingDue = routingDueDate(routingPeriodKey);
  const routingOverdue = routingSummary.loaded && !routingSummary.signed && now.getTime() > routingDue.getTime();
  // Done = this manager has approved ALL of their branch's routes for the month
  // (the existing per-route RouteTechMonth.approved sign-off unit). A fully-signed
  // month implies every route approved; all-approved-but-not-yet-signed also counts.
  const routingSignoffDone =
    routingSummary.signed || (routingSummary.loaded && routingSummary.techs > 0 && routingSummary.approved >= routingSummary.techs);
  const routingSignoffStatus = routingSummary.credited
    ? `Credited as complete${routingSummary.creditedByName ? ` by ${routingSummary.creditedByName}` : ""}`
    : !routingSummary.loaded
    ? "Routing not loaded yet"
    : routingSummary.signed
      ? "Signed off for the month"
      : routingSignoffDone
        ? `All ${routingSummary.techs} routes approved`
        : `${routingSummary.approved}/${routingSummary.techs} routes approved`;
  // Missed-oversight penalty: detect lazily (no cron), then surface open misses
  // for this branch as a red banner. Managers can see them but never clear them.
  await sweepMissedChecklists();
  await sweepMissedRouting();
  const branchMisses = await openMisses(branch ?? undefined);
  // CEU/training: complete when the branch has assignments and none are open.
  const openTraining = await prisma.trainingAssignment.count({ where: { status: { not: "completed" }, ...(branch ? { branch } : {}) } });
  const totalTraining = await prisma.trainingAssignment.count({ where: branch ? { branch } : undefined });
  const trainingDone = totalTraining > 0 && openTraining === 0;
  // Field QC ride-behinds roll out November 2026. During the October grace window we
  // omit QC entirely (managers couldn't do October checks — it's also credited on the
  // scorecard; see QC_CREDITED_MONTHS in lib/qc.ts). From the Mon 11/9 flip onward it
  // appears automatically as a REAL tracked monthly to-do for the live month (and is
  // credited/waived for October). No manual step needed next week.
  // Nov + Dec 2026 are waived too — ride-behinds start in Q1 2027 (COO 2026-11-19);
  // a waived month hides the to-do and the rhythm item (lib/qc.ts QC_CREDITED_MONTHS).
  const qcKey = `${year}-${String(month).padStart(2, "0")}`;
  const qcProgress = todo.isOctoberGrace || isQcWaivedMonth(qcKey)
    ? null
    : await monthlyQcProgress(scBranch, qcKey);
  const saved = await savedResults(year, quarter, scBranch);
  const metState = Object.fromEntries(SCORECARD_METRICS.map((m) => [m.key, saved[m.key]?.met ?? null]));
  const scScore = weightedScore(metState);
  const scScored = SCORECARD_METRICS.filter((m) => metState[m.key] != null).length;

  // This period's recurring duties, for the momentum bar (only the ones with a
  // real signal — QC has no completion feed yet, so it's left out rather than
  // counted as always-incomplete).
  const duties: boolean[] = [
    // Branch Command weekly review temporarily pulled (COO, 2026-11-02) — re-add week of 11/9.
    ...(insp.total > 0 ? [insp.pending === 0] : []),
    warehouse.done,
    ...(totalTraining > 0 ? [trainingDone] : []),
  ];
  const dutiesDone = duties.filter(Boolean).length;

  const scopeLabel = branch ? branchLabel(branch) : "All branches";

  // Employee + vehicle pick lists for the "+ Reminder" pop-up.
  const [remEmployees, remVehicles] = await Promise.all([
    listEmployees(branch ?? undefined),
    listVehicles(branch ?? undefined, "active"),
  ]);
  const employeeOpts = remEmployees.map((e) => ({ id: e.id, label: `${e.name}${e.branch ? ` · ${branchLabel(e.branch)}` : ""}` }));
  const vehicleOpts = remVehicles.map((v) => ({ id: v.id, label: `${v.unitNumber ? `#${v.unitNumber} · ` : ""}${v.name}` }));

  // Operating-rhythm ribbon — this branch's cadence, from the duties already read above.
  const rhythm = buildBranchRhythm({
    now,
    quarter,
    weeklyChecklistDone: null, // Branch Command weekly review temporarily hidden — re-add week of 11/9.
    weeklyChecklistHref: `/branch-command?branch=${scBranch}`,
    routing: routingSummary.exists
      ? { loaded: routingSummary.loaded, signed: routingSignoffDone, overdue: routingOverdue, href: `/routing-approval?branch=${scBranch}&period=${routingPeriodKey}&signoff=1` }
      : null,
    inspections: insp.total > 0 ? { completed: insp.completed, total: insp.total } : null,
    warehouseDone: warehouse.done,
    qc: qcProgress ? { logged: qcProgress.complete } : null,
    training: totalTraining > 0 ? { done: totalTraining - openTraining, total: totalTraining } : null,
    scorecard: { scored: scScored, of: SCORECARD_METRICS.length, pct: scScore },
    openAttention: attention.length,
  });

  // ---- Unified "What needs you" worklist -------------------------------------
  // One SLA-sorted list that merges the recurring compliance cadence with the
  // event-driven attention items, so a manager reads one prioritized queue instead
  // of synthesizing across two cards. Overdue/urgent float to the top; done and
  // not-yet-tracked settle to the bottom. (PTO approvals, new-hire reviews and audit
  // follow-ups stay as their own queues below — they're distinct, not cadence/alerts.)
  type CadenceRow = {
    label: string; href: string; done: boolean; status: string;
    cadence: "Weekly" | "Monthly" | "Annual"; due: Date; dueLabel: string; tracked?: boolean;
    /** Window start for the time-elapsed bar (1st of the month for monthly duties). */
    start?: Date; priority?: UrgencyPriority;
    /** Replaces the "by {dueLabel}" note when the deadline is an event, not a date. */
    dueNote?: string;
  };
  // During the October grace window the outstanding October items are due by end of
  // Fri 11/6 (the COO's extended deadline), so surface that date instead of the live
  // month-end — otherwise the countdown would understate urgency. Outside grace, the
  // normal month-end applies.
  const monthlyDue = todo.isOctoberGrace ? new Date(Date.UTC(2026, 10, 6, 23, 59, 59)) : endOfMonth(now);
  const monthlyDueLabel = todo.isOctoberGrace ? "Fri, Nov 6" : endOfMonthLabel(now);
  // Window start for the urgency bar: the 1st of the live ET month (Oct 1 during the
  // October grace window, whose items run to Fri 11/6).
  const monthStart = todo.isOctoberGrace ? new Date(Date.UTC(2026, 9, 1)) : startOfEtMonth(now);
  const cadence: CadenceRow[] = [
    // TEMPORARILY REMOVED (COO, 2026-11-02) — re-add during the November to-do update
    // (week of 11/9). Restore this line and re-import `fridayEndOf`/`fridayLabel` above:
    // { label: "Branch Command (weekly review)", href: `/branch-command?branch=${scBranch}`, done: bwSummary.signed, status: bwSummary.signed ? `Signed by ${bwSummary.signedName ?? "manager"}` : "Not yet signed", cadence: "Weekly", due: fridayEndOf(now), dueLabel: fridayLabel(now) },
    { label: `Complete ${routingMonthName} routing sign-off`, href: `/routing-approval?branch=${scBranch}&period=${routingPeriodKey}&signoff=1`, done: routingSignoffDone, status: routingSignoffStatus, cadence: "Monthly", due: routingDue, dueLabel: routingDue.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }), start: monthStart, priority: "required" },
    { label: todo.isOctoberGrace ? "Vehicle Inspections (October)" : "Vehicle Inspections", href: "/my-branch/inspections", done: insp.pending === 0, status: insp.total > 0 ? `${insp.completed}/${insp.total} completed` : "No vehicles assigned", cadence: "Monthly", due: monthlyDue, dueLabel: monthlyDueLabel, start: monthStart },
    { label: todo.isOctoberGrace ? "Warehouse safety inspection (October)" : "Warehouse safety inspection", href: "/my-branch/warehouse", done: warehouse.done, status: warehouse.done ? "Logged this month" : "Not logged yet", cadence: "Monthly", due: monthlyDue, dueLabel: monthlyDueLabel, start: monthStart },
    // Quality control ride-behinds roll out November 2026: omitted during the October
    // grace window (qcProgress===null), then shown as a REAL tracked monthly to-do from
    // the 11/9 flip (goal 10 GHP + 10 L&O per month). October is credited on the
    // scorecard (see lib/qc.ts QC_CREDITED_MONTHS), so this doesn't penalize October.
    ...(qcProgress
      ? [{
          label: "Quality control ride-behinds",
          href: "/my-branch/qc",
          done: qcProgress.complete,
          tracked: true,
          status: qcProgress.complete
            ? `All ${qcProgress.goalTotal} complete`
            : `${qcProgress.total}/${qcProgress.goalTotal} done · ${qcProgress.ghp}/${qcProgress.goalPerType} GHP, ${qcProgress.lo}/${qcProgress.goalPerType} L&O`,
          cadence: "Monthly" as const,
          due: endOfMonth(now),
          dueLabel: endOfMonthLabel(now),
          start: monthStart,
        }]
      : []),
    { label: "Onboarding / CEU training", href: "/my-branch/training", done: totalTraining === 0 || trainingDone, status: totalTraining === 0 ? "None assigned" : trainingDone ? "All current" : `${openTraining} outstanding`, cadence: "Monthly", due: endOfMonth(now), dueLabel: endOfMonthLabel(now), start: monthStart },
  ];
  // Quarterly branch audit — surfaces only once the Director of Field Ops has
  // routed one to this branch for the current quarter. The manager signs via the
  // tokenized link; a signed one links to the filed form.
  const auditRow = scBranch
    ? await prisma.branchAudit.findFirst({
        where: { branch: scBranch, year, quarter, status: { in: ["pending_manager", "submitted", "signed"] } },
        select: { id: true, status: true, managerSignToken: true, managerSignedName: true },
      })
    : null;
  if (auditRow) {
    const signed = auditRow.status === "signed";
    cadence.push({
      label: "Quarterly branch audit (sign-off)",
      href: signed || !auditRow.managerSignToken ? `/management/audits/${auditRow.id}` : `/audit-sign/${auditRow.managerSignToken}`,
      done: signed,
      status: signed ? `Signed by ${auditRow.managerSignedName ?? "manager"}` : "Awaiting manager signature",
      cadence: "Monthly", due: endOfMonth(now), dueLabel: endOfMonthLabel(now), dueNote: "Director of Field Ops visit", start: monthStart,
    });
  }

  // Annual technician reviews (COO 2026-12-01): due Sun Dec 20. Shown while any of
  // this scope's reviews are still open, through the end of January.
  if (now < new Date(Date.UTC(2027, 1, 1))) {
    const tr = (await reviewsForUser(user).catch(() => [])).filter((r) => !branch || r.branch === branch);
    if (tr.length) {
      const approved = tr.filter((r) => r.status === "approved" || r.status === "acknowledged").length;
      cadence.push({
        label: "Annual technician reviews", href: "/reviews/technician", done: approved === tr.length,
        status: `${approved}/${tr.length} approved`, cadence: "Annual",
        due: new Date(Date.UTC(2026, 11, 21, 4, 59, 59)), dueLabel: "Sun, Dec 20",
      });
    }
  }

  // Deadline urgency (lib/urgency.ts, COO 2026-12-17): every open row is graded on
  // the same ET-day scale — overdue → due today → due soon → coming up → on track —
  // and the list is sorted by it, so the most pressing work rises to the top. An
  // untracked duty (no completion feed) has no deadline grade and stays neutral.
  const cadUrgency = (r: CadenceRow): Urgency =>
    computeUrgency({ due: r.tracked === false ? null : r.due, start: r.start, priority: r.priority, done: r.done, now });
  // "What needs you" lists only OPEN work — a completed duty no longer "needs you,"
  // so done cadence rows drop off the list entirely (their completion still shows in
  // the Momentum tile + rings). Attention items are open by nature.
  const worklist: ({ u: Urgency } & ({ k: "cadence"; row: CadenceRow } | { k: "attn"; a: AttentionItem }))[] = [
    ...cadence.filter((row) => !row.done).map((row) => ({ u: cadUrgency(row), k: "cadence" as const, row })),
    ...attention.map((a) => ({ u: attentionUrgency(a, now), k: "attn" as const, a })),
  ].sort((x, y) => compareUrgency(x.u, y.u));
  const openWork = worklist.filter((it) => (it.k === "cadence" ? it.row.tracked !== false : true)).length;
  const pressing = worklist.filter((it) => isPressing(it.u.level)).length;

  // Super admins (Chris, Julie, April) MONITOR branch compliance — these recurring
  // duties aren't assigned to them personally, so the dashboard is framed as a
  // monitoring view for them rather than "your checklist."
  const sa = isSuperAdmin(user);

  return (
    <>
      <PageHeader
        title={`Welcome, ${user.name?.split(" ")[0] ?? "Manager"}`}
        subtitle={`${scopeLabel} · ${MONTHS[month]} ${year} — ${sa ? "branch compliance status & what needs attention (monitoring view)" : "your monthly checklist & what needs attention"}`}
      />

      {/* Company Bulletin — pinned to the TOP, directly under the welcome note.
          Everything below it is unchanged. */}
      <BulletinBanner />

      {/* The October grace-period note is a MANAGER task reminder ("your
          outstanding October to-dos … due Fri Nov 6"). Super admins (Chris, Julie,
          April) MONITOR completion — they are never assigned these operational
          to-dos — so the deadline notice is hidden for them. They still see the
          completion data below (tiles, rhythm, and the branch worklist status). */}
      {todo.isOctoberGrace && !isSuperAdmin(user) ? (
        <div className="mb-5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
          <div className="text-sm font-medium text-brand-800">Finishing October — grace period through Friday, Nov 6</div>
          <div className="mt-0.5 text-xs text-brand-700">
            Your checklist is still showing your outstanding October to-dos (vehicle inspections, warehouse inspection, and monthly duties) so you can wrap them up. It switches to November automatically on Monday, Nov 9. Your {routingMonthName} routing sign-off is listed below and is due Friday, Nov 6.
          </div>
        </div>
      ) : null}

      <MyBranchViewToggle view="todos" branchQuery={branch ? `?branch=${branch}` : ""} />

      {/* Weather Ops — today's conditions + what it means for pest pressure, front and
          center. Branch-locked managers see their territory; admins see all four.
          Loads from the scoped /api/weather so it never blocks the dashboard render. */}
      <WeatherTile canSeeAll={!locked} />

      {prodGlance && prodGlance.routes.length > 0 ? (
        <Link href={branch ? `/branch-command?branch=${branch}` : "/branch-command"} className="mb-5 block rounded-xl border border-line bg-surface p-4 hover:shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] uppercase tracking-wide text-muted">Route completion · {prodGlance.periodKey}</div>
            <span className="text-xs text-brand-600">Review in Branch Command →</span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="text-2xl font-light tabular-nums text-ink">{prodGlance.totals.completionPct}%<span className="ml-1 text-xs text-muted">complete</span></span>
            <span className={`text-lg font-light tabular-nums ${prodGlance.totals.leftBehind > 0 ? "text-red-600" : "text-brand-600"}`}>{prodGlance.totals.leftBehind}<span className="ml-1 text-xs text-muted">jobs left behind (${Math.round(prodGlance.totals.leftBehindDollars).toLocaleString()})</span></span>
            <span className="text-lg font-light tabular-nums text-ink">{prodGlance.totals.remaining}<span className="ml-1 text-xs text-muted">remaining</span></span>
            {prodGlance.totals.callbacks > 0 && <span className="text-lg font-light tabular-nums text-amber-600">{prodGlance.totals.callbacks}<span className="ml-1 text-xs text-muted">callbacks</span></span>}
          </div>
        </Link>
      ) : null}

      <RhythmRibbon segments={rhythm} />

      {/* Momentum — this period's compliance at a glance, on the encouragement
          ramp (motivation kit). Built from data already on the page; nothing is
          invented where there's no feed (QC is omitted). */}
      <Card className="p-4 mb-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <AchievementBar
              label={sa ? `${branchLabel(scBranch)} — recurring duties complete` : "This period's duties complete"}
              value={dutiesDone}
              target={duties.length}
              caption={sa
                ? `Monitoring: ${dutiesDone} of ${duties.length} recurring duties complete at ${branchLabel(scBranch)} this period`
                : `${dutiesDone} of ${duties.length} recurring duties · ${encouragement(duties.length > 0 ? (dutiesDone / duties.length) * 100 : 0)}`}
              size="lg"
              milestones={duties.map((_, i) => ({ at: ((i + 1) / duties.length) * 100 }))}
            />
          </div>
          <div className="flex items-center justify-around gap-5 sm:justify-start">
            {insp.total > 0 ? (
              <RingStat label="Inspections" value={insp.completed} target={insp.total} />
            ) : null}
            <RingStat label={`Q${quarter} scorecard`} value={scScore} target={100} />
            {totalTraining > 0 ? (
              <RingStat label="Training" value={totalTraining - openTraining} target={totalTraining} />
            ) : null}
          </div>
        </div>
      </Card>

      {locked ? null : (
        <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-black/[0.06] p-1 w-fit">
          <BranchPill href="/my-branch" label="All branches" active={branch === null} />
          {BRANCHES.map((b) => (
            <BranchPill key={b.key} href={`/my-branch?branch=${b.key}`} label={b.label} active={branch === b.key} />
          ))}
        </div>
      )}

      {/* Missed-checklist penalty — a visible, non-clearable infraction banner.
          Only HR or the CEO can clear a miss (enforced server-side). */}
      {branchMisses.length > 0 ? (
        <div className="mb-5 rounded-xl border border-red-300 bg-red-50 px-4 py-3" data-testid="miss-banner">
          <div className="text-sm font-semibold text-red-700">
            {branchMisses.length} missed oversight item{branchMisses.length === 1 ? "" : "s"} on record (weekly Branch Command / monthly Routes sign-off).
          </div>
          <div className="text-xs text-red-600 mt-0.5">
            Only HR or the CEO can clear these. {branchMisses.slice(0, 3).map((m) => m.periodLabel).join(", ")}
            {branchMisses.length > 3 ? ", …" : ""}
          </div>
        </div>
      ) : null}

      {/* PTO requests awaiting review — also shown on the team page. Branch-locked
          managers see their branch; admins see everyone. Clears once decided. */}
      {ptoPending.length > 0 ? (
        <Card className="p-0 overflow-hidden mb-5 ring-1 ring-amber-200">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between">
            <div className="text-sm font-medium text-ink">PTO requests need review · {ptoPending.length}</div>
            <Link href="/my-branch/team" className="text-xs font-medium text-brand-700 hover:underline">Review →</Link>
          </div>
          <ul className="divide-y divide-line">
            {ptoPending.slice(0, 5).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <span className="flex-1 text-sm text-ink">
                  {r.employee.name}
                  {r.employee.branch ? <span className="ml-2 text-[11px] font-normal text-muted">{branchLabel(r.employee.branch)}</span> : null}
                </span>
                <span className="text-xs text-muted">{r.days} {ptoTypeLabel(r.type).toLowerCase()} day{r.days === 1 ? "" : "s"} · {r.startDate.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Tiles */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-5">
        <Tile
          label="Vehicle inspections"
          value={`${insp.completed}/${insp.total}`}
          tone={insp.pending > 0 ? "warn" : "good"}
          sub={insp.pending > 0 ? `${insp.pending} outstanding` : "All done"}
          href="/my-branch/inspections"
        />
        <Tile label="Needs attention" value={String(attention.length)} tone={attention.some((r) => r.severity === "critical") ? "bad" : attention.length ? "warn" : "good"} sub={attention.length ? "Fleet & reminders" : "All clear"} href="#needs-attention" />
        {/* The company inventory-alerts firehose is admin-only; a branch manager's
            branch items (incl. low-stock) are in "Needs attention" above. */}
        {!locked ? <Tile label="Open alerts" value={String(openAlerts)} tone={openAlerts ? "warn" : "good"} href="/alerts" /> : null}
        <Tile label={`Q${quarter} scorecard`} value={`${scScore}%`} sub={`${scScored}/${SCORECARD_METRICS.length} scored`} href={`/my-branch/scorecard?branch=${scBranch}&year=${year}&quarter=${quarter}`} />
      </div>

      {/* What needs you — the recurring compliance cadence AND the event-driven
          attention items, merged into ONE SLA-sorted queue (overdue/urgent first;
          done and not-yet-tracked settle to the bottom). Each attention item keeps
          its own Discuss/Clear actions. Replaces the former separate Manager
          Checklist + Needs-attention cards. */}
      <Card id="needs-attention" className="scroll-mt-20 p-0 overflow-hidden mb-5" data-testid="manager-checklist">
        <div className="px-4 py-3 border-b border-line flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-[12rem] flex-1">
            <div className="text-sm font-medium text-ink">What needs you</div>
            <p className="text-xs text-muted mt-0.5">
              {openWork > 0
                ? `${openWork} open · ${pressing > 0 ? `${pressing} due soon or overdue` : "nothing pressing yet"} — most urgent first.`
                : "You're all caught up — nothing outstanding."}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <RemindersCard mode="button" employees={employeeOpts} vehicles={vehicleOpts} />
            <AskCanopy
              task="Help me complete my Branch Command weekly review"
              label="Ask Canopy"
              context={`${scopeLabel} — ${MONTHS[month]} ${year} manager worklist`}
            />
          </div>
        </div>
        <ul className="divide-y divide-line">
          {worklist.map((it, i) =>
            it.k === "cadence" ? (
              <ManagerChecklistRow key={`c-${it.row.label}`} {...it.row} u={it.u} />
            ) : (
              <ReminderRow key={`a-${i}`} r={it.a} u={it.u} showBranch={branch === null} />
            ),
          )}
        </ul>
      </Card>

      {/* New-hire reviews this manager is conducting */}
      <MyReviewsCard userId={user.id} reviews={myReviews} />

      {/* Audit action items (resolvable) */}
      <FollowUps items={followUpItems} />
    </>
  );
}

function ReminderRow({ r, u, showBranch }: { r: AttentionItem; u: Urgency; showBranch: boolean }) {
  // Dated alerts carry the deadline treatment; undated ones keep their workflow
  // severity dot and a neutral row (never red just for being open).
  const dated = u.level !== "none";
  const dot = r.severity === "critical" ? "bg-red-500" : r.severity === "warning" ? "bg-amber-500" : "bg-brand-400";
  return (
    <li className={`flex items-start gap-2 pr-3 ${urgencyRowClass(u.level)}`}>
      <Link href={r.href} className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-[13px] pr-1">
        {dated ? (
          <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${urgencyWellClass(u.level)}`}>
            <UrgencyIcon level={u.level} />
          </span>
        ) : (
          <span className="grid h-7 w-7 shrink-0 place-items-center" aria-hidden="true">
            <span className={`h-2 w-2 rounded-full ${dot}`} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">
            {r.title}
            {showBranch && r.branch ? <span className="ml-2 text-[11px] font-normal text-muted">{branchLabel(r.branch)}</span> : null}
          </span>
          {r.detail ? <span className="block text-xs text-muted">{r.detail}</span> : null}
          {dated ? <UrgencyLine u={u} showBar={false} /> : null}
        </span>
      </Link>
      <div className="shrink-0 self-center flex items-center gap-3">
        <ComposeThread
          variant="link"
          label="Discuss"
          context={{ type: "reminder", label: r.title, href: r.href, subject: `Re: ${r.title}` }}
        />
        <ClearReminderButton reminderKey={r.key} branch={r.branch} />
      </div>
    </li>
  );
}

function ManagerChecklistRow({
  label, href, status, cadence, dueLabel, dueNote, tracked = true, u,
}: {
  label: string; href: string; done: boolean; status: string;
  cadence: "Weekly" | "Monthly" | "Annual"; due: Date; dueLabel: string; dueNote?: string; tracked?: boolean; u: Urgency;
}) {
  // The deadline (not mere openness) sets the tone: calm green while there's
  // plenty of runway, amber in the last few days, red only on the day or after.
  // An untracked item (no completion feed yet) is neutral — never red.
  return (
    <li>
      <Link href={href} className={`flex items-start gap-3 py-3.5 pl-[13px] pr-4 ${urgencyRowClass(u.level)}`}>
        <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${urgencyWellClass(u.level)}`}>
          <UrgencyIcon level={u.level} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{label}</span>
          <span className="block text-xs text-muted">{status}</span>
          {tracked ? (
            <UrgencyLine
              u={u}
              dueNote={dueNote ?? (u.level === "overdue" ? `was due ${dueLabel}` : u.level === "due_today" ? null : `by ${dueLabel}`)}
            />
          ) : (
            <span className="mt-1 block text-[11px] text-muted">Not yet tracked</span>
          )}
        </span>
        <span className="shrink-0 pt-0.5">
          <FreqBadge>{cadence}</FreqBadge>
        </span>
      </Link>
    </li>
  );
}

function FreqBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
      {children}
    </span>
  );
}

function BranchPill({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link href={href} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${active ? "bg-emerald-grad text-white shadow" : "text-ink/80 hover:text-ink hover:bg-black/[0.04]"}`}>
      {label}
    </Link>
  );
}

function RingStat({ label, value, target }: { label: string; value: number; target: number }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <ProgressRing value={value} target={target} size={58} stroke={7} ariaLabel={label} />
      <span className="text-[11px] text-muted">{label}</span>
    </div>
  );
}

function Tile({ label, value, sub, tone, href }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "bad"; href?: string }) {
  const color = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : tone === "good" ? "text-brand-600" : "";
  const inner = (
    <Card className="p-4 h-full">
      <div className="text-xs uppercase tracking-wider text-muted">{label}</div>
      <div className={`mt-1 text-2xl font-light tabular-nums ${color}`}>{value}</div>
      {sub ? <div className="text-xs text-muted mt-0.5">{sub}</div> : null}
    </Card>
  );
  return href ? <Link href={href} className="block hover:opacity-90">{inner}</Link> : inner;
}
