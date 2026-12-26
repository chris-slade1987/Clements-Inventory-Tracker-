import "server-only";
import { prisma } from "@/lib/prisma";
import { teamFunnel } from "@/lib/sales-funnel";
import { branchKpiMonthly } from "@/lib/branch-kpis";
import { BRANCHES } from "@/lib/management";
import { SALE_ORIGINS, ensureSalesCenterImports } from "@/lib/sales-center-import";
import { buildScorecard, type ScLead, type ScReport } from "@/lib/sales-scorecard-core";

export type { ScReport } from "@/lib/sales-scorecard-core";
export type ScSellerKind = "advisor" | "other" | "unmatched";

const DAY = 864e5;
/** First day Canopy holds sales history: SmarterLaunch went live (and Sales Center's November load). */
export const SALES_HISTORY_FROM = (process.env.SMARTERLAUNCH_HISTORY_START || "2026-11-01").slice(0, 10);
function monthRange(key: string) {
  const [y, m] = key.split("-").map(Number);
  return { gte: new Date(Date.UTC(y, m - 1, 1) - DAY), lt: new Date(Date.UTC(y, m, 1) + 2 * DAY) };
}
function parseServices(raw: string | null): string[] | null {
  if (raw == null) return null;
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null; } catch { return null; }
}

/**
 * Sales scorecard for one month (Howard's requests, COO 2026-12-26). `kinds` decides
 * whose sales are loaded at all: a service advisor's view passes ["advisor"] so
 * technicians', managers' and leadership's sales never reach it (same rule as the
 * Agreements panel). `branch` pins a branch-locked manager to their branch.
 */
export async function loadSalesScorecard(opts: { periodKey: string; branch?: string | null; kinds: ScSellerKind[]; advisorView?: boolean; now?: Date }): Promise<ScReport> {
  await ensureSalesCenterImports();
  const [y, m] = opts.periodKey.split("-").map(Number);
  const lyKey = `${y - 1}-${String(m).padStart(2, "0")}`;
  const cur = monthRange(opts.periodKey), ly = monthRange(lyKey);
  const inAny = (f: "createdAt" | "sentAt" | "wonAt" | "sourceUpdatedAt") => [{ [f]: cur }, { [f]: ly }];
  const rows = await prisma.salesLead.findMany({
    where: {
      origin: { in: SALE_ORIGINS },
      sellerKind: { in: opts.kinds },
      ...(opts.branch ? { branch: opts.branch } : {}),
      OR: [...inAny("createdAt"), ...inAny("sentAt"), ...inAny("wonAt"), ...inAny("sourceUpdatedAt")],
    },
    select: {
      id: true, origin: true, stage: true, sellerKind: true, advisorEmployeeId: true, sellerEmployeeId: true, advisorName: true, sellerName: true,
      branch: true, customerName: true, createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true, value: true, firstYearValue: true,
      referralSource: true, services: true,
    },
  });
  const leads: ScLead[] = rows.map((r) => {
    const empId = r.advisorEmployeeId ?? r.sellerEmployeeId;
    return {
      id: r.id, origin: r.origin, stage: r.stage, sellerKind: r.sellerKind,
      sellerKey: empId ?? `name:${r.sellerName ?? "Unknown"}`, sellerName: r.advisorName ?? r.sellerName ?? "Unknown",
      branch: r.branch, customerName: r.customerName, createdAt: r.createdAt, sentAt: r.sentAt, wonAt: r.wonAt, sourceUpdatedAt: r.sourceUpdatedAt,
      firstYear: r.firstYearValue ?? r.value ?? 0,
      referralSource: r.origin === "smarterlaunch" ? r.referralSource : null,
      services: parseServices(r.services),
    };
  });

  const branches = opts.branch ? [opts.branch] : BRANCHES.map((b) => b.key);
  // Branch goal = the sum of its advisors' goal sheets for the month (the same goals as
  // Goal vs. actual); the MBR new-sales budget is shown beside it for reference.
  const { rows: funnel } = await teamFunnel(opts.periodKey, opts.branch ?? null);
  const goalsByBranch: Record<string, number> = {};
  for (const r of funnel) if (r.advisor.branch && r.goal > 0) goalsByBranch[r.advisor.branch] = (goalsByBranch[r.advisor.branch] ?? 0) + r.goal;
  // MBR budgets are branch figures: never loaded for a service advisor (COO 2026-12-26).
  const budgetByBranch: Record<string, number | null> = {};
  if (!opts.advisorView) {
    await Promise.all(branches.map(async (b) => {
      const thisYear = await branchKpiMonthly(b, y, "new_sales").catch(() => []);
      budgetByBranch[b] = thisYear[m - 1]?.target ?? null;
    }));
  }

  return buildScorecard({ periodKey: opts.periodKey, leads, goalsByBranch, budgetByBranch, lyCoverageFrom: SALES_HISTORY_FROM, branches, now: opts.now });
}
