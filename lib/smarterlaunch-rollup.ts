import "server-only";
import { prisma } from "@/lib/prisma";
import { listServiceAdvisors } from "@/lib/sales";
import { etMonthKey } from "@/lib/smarterlaunch";

// SmarterLaunch → monthly sales numbers (COO 2026-11-30: "the only thing manual …
// is the monthly targets … everything else should come directly from the real data
// in SmarterLaunch").
//
// For each month (Eastern time) that has SmarterLaunch activity:
//   • every service advisor gets a SalesPeriodStat row, source "smarterlaunch":
//       leadsCreated  = proposals CREATED that month
//       proposalsMade = proposals SENT that month (first_sent_at; created date if unsent-but-past-draft)
//       dealsClosed   = agreements SIGNED that month (counted in the month signed)
//       closedAmount  = first-year revenue of those agreements
//       annualAmount  = annual (recurring) revenue of those agreements
//     — replacing any manual numbers for that month (months with no SmarterLaunch
//     activity keep what was entered by hand);
//   • sales by everyone else (technicians, managers, leadership, unmatched sellers)
//     become SalesOtherEntry rows, source "smarterlaunch", per seller per branch —
//     shown only to managers, admins and the Sales Director, never to advisors.
// Pure DB work (no API calls); safe to run as often as the sync runs.
//
// WorkWave Sales Center deals hardcoded for the months before the switch (origin
// "salescenter", lib/sales-center-import) roll up the same way, as closed sales only
// (never leads or proposals), and their Other-sales rows are kept separate and
// labelled "WorkWave Sales Center".

type Lead = {
  id: string; origin: string; stage: string; sellerKind: string; advisorEmployeeId: string | null; sellerEmployeeId: string | null;
  sellerName: string | null; branch: string | null; createdAt: Date; sentAt: Date | null; wonAt: Date | null;
  sourceUpdatedAt: Date | null; value: number; firstYearValue: number | null; recurringAnnualValue: number | null;
};

/** The month an agreement counts in: signed date, else the last status change. */
export function wonMonth(l: Pick<Lead, "stage" | "wonAt" | "sourceUpdatedAt" | "createdAt">): string | null {
  if (l.stage !== "closed") return null;
  return etMonthKey(l.wonAt ?? l.sourceUpdatedAt ?? l.createdAt);
}
export function sentMonth(l: Pick<Lead, "stage" | "sentAt" | "createdAt">): string | null {
  if (l.sentAt) return etMonthKey(l.sentAt);
  return l.stage === "lead" ? null : etMonthKey(l.createdAt);
}
export const firstYear = (l: Pick<Lead, "firstYearValue" | "value">) => l.firstYearValue ?? l.value ?? 0;

function monthBounds(periodKey: string): { gte: Date; lt: Date } {
  const [y, m] = periodKey.split("-").map(Number);
  // A day of slack each side; exact ET month membership is checked with etMonthKey.
  return { gte: new Date(Date.UTC(y, m - 1, 1) - 864e5), lt: new Date(Date.UTC(y, m, 1) + 2 * 864e5) };
}

export async function rollupSmarterLaunch(months: string[]): Promise<string[]> {
  const done: string[] = [];
  const advisors = await listServiceAdvisors(null);
  for (const M of [...new Set(months)].filter((k) => /^\d{4}-\d{2}$/.test(k)).sort()) {
    const r = monthBounds(M);
    const leads = (await prisma.salesLead.findMany({
      where: { origin: { in: ["smarterlaunch", "salescenter"] }, OR: [{ createdAt: r }, { sentAt: r }, { wonAt: r }, { stage: "closed", wonAt: null, sourceUpdatedAt: r }] },
      select: { id: true, origin: true, stage: true, sellerKind: true, advisorEmployeeId: true, sellerEmployeeId: true, sellerName: true, branch: true, createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true, value: true, firstYearValue: true, recurringAnnualValue: true },
    })) as Lead[];
    const inMonth = leads.filter((l) => etMonthKey(l.createdAt) === M || sentMonth(l) === M || wonMonth(l) === M);
    if (!inMonth.length) continue; // no SmarterLaunch activity → keep manual numbers

    // ── Service advisors ──
    type Agg = { leads: number; proposals: number; deals: number; closed: number; annual: number };
    const by = new Map<string, Agg>();
    const get = (id: string) => { let a = by.get(id); if (!a) { a = { leads: 0, proposals: 0, deals: 0, closed: 0, annual: 0 }; by.set(id, a); } return a; };
    for (const l of inMonth) {
      if (l.sellerKind !== "advisor" || !l.advisorEmployeeId) continue;
      const a = get(l.advisorEmployeeId);
      const funnel = l.origin === "smarterlaunch"; // Sales Center deals: closed sales only
      if (funnel && etMonthKey(l.createdAt) === M) a.leads++;
      if (funnel && sentMonth(l) === M) a.proposals++;
      if (wonMonth(l) === M) { a.deals++; a.closed += firstYear(l); a.annual += l.recurringAnnualValue ?? 0; }
    }
    const branchOf = new Map(advisors.map((a) => [a.id, a.branch]));
    const ids = new Set([...advisors.map((a) => a.id), ...by.keys()]);
    for (const id of ids) {
      const a = by.get(id) ?? { leads: 0, proposals: 0, deals: 0, closed: 0, annual: 0 };
      const data = {
        leadsCreated: a.leads, proposalsMade: a.proposals, dealsClosed: a.deals,
        closedAmount: Math.round(a.closed * 100) / 100, annualAmount: Math.round(a.annual * 100) / 100,
        source: "smarterlaunch",
      };
      await prisma.salesPeriodStat.upsert({
        where: { advisorEmployeeId_periodKey: { advisorEmployeeId: id, periodKey: M } },
        create: { advisorEmployeeId: id, periodKey: M, branch: branchOf.get(id) ?? null, ...data },
        update: data,
      });
    }

    // ── Everyone else (restricted "Other sales") ──
    const other = new Map<string, { source: string; branch: string; sellerEmployeeId: string | null; sellerName: string | null; kind: string; closed: number; deals: number }>();
    for (const l of inMonth) {
      if (l.sellerKind === "advisor" || wonMonth(l) !== M || !l.branch) continue;
      const k = `${l.origin}|${l.branch}|${l.sellerEmployeeId ?? `name:${l.sellerName ?? "?"}`}`;
      const o = other.get(k) ?? { source: l.origin, branch: l.branch, sellerEmployeeId: l.sellerEmployeeId, sellerName: l.sellerName, kind: l.sellerKind, closed: 0, deals: 0 };
      o.closed += firstYear(l); o.deals++;
      other.set(k, o);
    }
    const roles = new Map((await prisma.employee.findMany({ where: { id: { in: [...other.values()].map((o) => o.sellerEmployeeId).filter(Boolean) as string[] } }, select: { id: true, name: true, role: true } })).map((e) => [e.id, e]));
    const existing = await prisma.salesOtherEntry.findMany({ where: { periodKey: M, source: { in: ["smarterlaunch", "salescenter"] } } });
    const keyOf = (e: { source: string; branch: string; sellerEmployeeId: string | null; sellerName: string | null }) => `${e.source}|${e.branch}|${e.sellerEmployeeId ?? `name:${e.sellerName ?? "?"}`}`;
    const seen = new Set<string>();
    for (const [k, o] of other) {
      const emp = o.sellerEmployeeId ? roles.get(o.sellerEmployeeId) : null;
      const data = {
        branch: o.branch, periodKey: M, sellerEmployeeId: o.sellerEmployeeId,
        sellerName: emp?.name ?? o.sellerName, sellerRole: o.kind === "unmatched" ? "Not matched to a profile" : emp?.role ?? null,
        closedAmount: Math.round(o.closed * 100) / 100, dealsClosed: o.deals, voided: false, source: o.source,
        note: o.source === "salescenter"
          ? "From WorkWave Sales Center (sold before the switch to SmarterLaunch; first-year revenue)"
          : "From SmarterLaunch (signed agreements, first-year revenue)",
      };
      const ex = existing.find((e) => keyOf(e) === k || (e.source === o.source && e.sellerEmployeeId == null && o.sellerEmployeeId == null && e.branch === o.branch && e.sellerName === data.sellerName));
      if (ex) { seen.add(ex.id); await prisma.salesOtherEntry.update({ where: { id: ex.id }, data }); }
      else await prisma.salesOtherEntry.create({ data });
    }
    const stale = existing.filter((e) => !seen.has(e.id) && !e.voided).map((e) => e.id);
    if (stale.length) await prisma.salesOtherEntry.updateMany({ where: { id: { in: stale } }, data: { voided: true } });
    done.push(M);
  }
  return done;
}
