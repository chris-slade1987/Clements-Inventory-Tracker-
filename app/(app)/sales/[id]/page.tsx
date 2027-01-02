import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser, canManageSales, canViewSales, isServiceAdvisor } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import GoalPlanner from "@/components/GoalPlanner";
import SalesFunnelCard from "@/components/SalesFunnelCard";
import AdvisorScorecard from "@/components/AdvisorScorecard";
import { buildAdvisorScorecard } from "@/lib/scorecard-advisor";
import { advisorGoal, currentPeriodKey, periodLabel, parseInitiatives, recapPrefillFromPriorActuals } from "@/lib/sales";
import { advisorPaceSignal, priorPeriodKey } from "@/lib/sales-funnel";
import { listFocusItems } from "@/lib/sales-focus";
import { branchLabel } from "@/lib/management";

export const dynamic = "force-dynamic";

export default async function AdvisorGoalPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewSales(user)) redirect("/me");
  const { id } = await params;
  // Service advisors see the team hub, but never another advisor's goal sheet
  // (private notes to the director, focus plan). Their own sheet is /me/sales.
  if (isServiceAdvisor(user)) redirect(id === user.employeeId ? "/me/sales" : "/sales");

  const emp = await prisma.employee.findUnique({ where: { id }, select: { id: true, name: true, branch: true } });
  if (!emp) notFound();
  // Branch managers may open any branch's advisors, read-only (COO 2026-12-26: branch
  // managers see every branch in the sales module).
  const canManage = canManageSales(user);

  const periodKey = currentPeriodKey();
  const g = await advisorGoal(emp.id, periodKey);
  const initial = { ...g.recap, salesGoal: g.goal.salesGoal, workdays: g.goal.workdays };
  const paceSignal = await advisorPaceSignal(emp.id, periodKey);
  const proposedByName = g.sheet?.proposedByUserId
    ? (await prisma.user.findUnique({ where: { id: g.sheet.proposedByUserId }, select: { name: true } }))?.name ?? null
    : null;
  const proposal = { proposedGoal: g.sheet?.proposedGoal ?? null, goalStatus: g.sheet?.goalStatus ?? null, proposedByName };

  const recapEntered = (g.recap.leads + g.recap.reis + g.recap.appts + g.recap.proposals + g.recap.pcExposed + g.recap.pcSold + g.recap.tcSold + g.recap.totalExposure + g.recap.tcUnits + (g.recap.services ? 1 : 0)) > 0;
  const prefill = recapEntered ? null : await recapPrefillFromPriorActuals(emp.id, periodKey);
  const focusItems = await listFocusItems(emp.id, periodKey);
  const lastMonthFocus = await prisma.salesFocusItem.count({ where: { advisorEmployeeId: emp.id, periodKey: priorPeriodKey(periodKey), voided: false } });
  const scorecard = await buildAdvisorScorecard(emp.id, periodKey);

  return (
    <>
      <div className="mb-2"><Link href="/sales" className="text-xs font-medium text-brand-700 hover:underline">← Sales Team</Link></div>
      <PageHeader title={emp.name} subtitle={`${emp.branch ? branchLabel(emp.branch) + " · " : ""}Monthly goal sheet — ${periodLabel(periodKey)}`} />

      {/* Coaching parity with the advisor's own view (/me/sales): the visual,
          goal-aware funnel + pace diagnosis + on-demand AI coach, so the director
          sees exactly what the advisor sees before coaching on the sheet below. */}
      <SalesFunnelCard advisorEmployeeId={emp.id} periodKey={periodKey} />

      <AdvisorScorecard data={scorecard} heading={`${emp.name} — advisor scorecard`} />

      <GoalPlanner
        periodKey={periodKey}
        periodLabelText={periodLabel(periodKey)}
        advisorEmployeeId={emp.id}
        advisorName={emp.name}
        initial={initial}
        initialInitiatives={parseInitiatives(g.sheet?.initiatives)}
        initialNotes={g.sheet?.notesForDirector ?? ""}
        initialOverrides={{ leadsGoal: g.sheet?.leadsGoal ?? 0, proposalsGoal: g.sheet?.proposalsGoal ?? 0, dealsGoal: g.sheet?.dealsGoal ?? 0 }}
        canEdit={canManage}
        viewerRole="director"
        paceSignal={paceSignal}
        proposal={proposal}
        prefill={prefill ? { recap: prefill.recap, source: "actuals", notes: prefill.notes } : null}
        focusAdvisorId={emp.id}
        focusItems={focusItems}
        focusHasLastMonth={lastMonthFocus > 0}
        viewerName={user.name}
      />
    </>
  );
}
