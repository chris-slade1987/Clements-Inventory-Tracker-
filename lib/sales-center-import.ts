import "server-only";
import { prisma } from "@/lib/prisma";
import { loadAdvisorMaps, matchAdvisor, mapBranch, etMonthKey, type AdvisorMaps } from "@/lib/smarterlaunch";
import nov2026 from "@/prisma/data/salescenter-2026-11.json";

// WorkWave Sales Center sales, hardcoded (COO 2026-12-04). November 2026 sales closed
// in Sales Center before the switch to SmarterLaunch never reached SmarterLaunch, so
// Canopy's November showed only part of the month. Each closed/won opportunity from
// the Sales Center export is stored as a SalesLead with origin "salescenter" and is
// rolled up exactly like a signed SmarterLaunch agreement (lib/smarterlaunch-rollup):
// advisors' deals and first-year $ on the funnel/leaderboards, everyone else's as
// restricted "Other sales" — always labelled "WorkWave Sales Center".
//
// Value mapping: Sales Center "Total Value" = first-year revenue (SmarterLaunch
// first_year_revenue), "Annual Value" = recurring annual, "Initial Value" = one-time.
// They count as closed sales only — not as leads or proposals in the funnel.
// The export carries no close dates, so every deal is dated by the file's `closedAt`.
//
// Production DB writes happen at runtime: ensureSalesCenterImports() runs once per
// server (a Setting pins the loaded revision) from the sales readers.

export const SALES_CENTER_ORIGIN = "salescenter";
/** Origins whose closed deals count as real sales. */
export const SALE_ORIGINS = ["smarterlaunch", SALES_CENTER_ORIGIN];

type Deal = {
  id: string; customer: string; services: string; seller: string; branch: string; branchRaw: string;
  totalValue: number; annualValue: number; initialValue: number; billTo: number; status: string; stage: string; ageDays: number;
};
type ImportFile = { period: string; source: string; note: string; closedAt: string; sellerAliases: Record<string, string[]>; deals: Deal[] };

const FILES: ImportFile[] = [nov2026 as ImportFile];
const REV_KEY = "salescenter_import_rev";
const REV = "2026-11:v2"; // v2: services captured on their own field (Howard 2026-12-26)

function matchSeller(maps: AdvisorMaps, f: ImportFile, name: string) {
  for (const n of [name, ...(f.sellerAliases[name] ?? [])]) {
    const m = matchAdvisor(maps, undefined, n);
    if (m) return m;
  }
  return null;
}

export async function loadSalesCenterImports(): Promise<{ deals: number; months: string[] }> {
  const maps = await loadAdvisorMaps();
  const keep = new Set<string>();
  const months = new Set<string>();
  let n = 0;
  for (const f of FILES) {
    const closedAt = new Date(f.closedAt);
    months.add(etMonthKey(closedAt));
    for (const d of f.deals) {
      keep.add(d.id);
      const seller = matchSeller(maps, f, d.seller);
      const data = {
        advisorEmployeeId: seller?.isAdvisor ? seller.id : null,
        advisorName: seller?.name ?? d.seller,
        sellerKind: seller ? (seller.isAdvisor ? "advisor" : "other") : "unmatched",
        sellerEmployeeId: seller?.id ?? null,
        sellerName: d.seller,
        customerName: d.services ? `${d.customer} — ${d.services}` : d.customer,
        services: JSON.stringify(d.services ? d.services.split(",").map((x) => x.trim()).filter(Boolean) : []),
        branch: mapBranch(undefined, d.branchRaw) ?? d.branch,
        stage: "closed",
        channel: "other",
        provided: false,
        value: d.totalValue,
        firstYearValue: d.totalValue,
        recurringAnnualValue: d.annualValue,
        oneTimeValue: d.initialValue,
        proposalStatus: `Sales Center: ${d.stage} (${d.status})`,
        referralSource: `${f.source} · bill-to ${d.billTo}`,
        wonAt: closedAt,
        sourceUpdatedAt: closedAt,
        origin: SALES_CENTER_ORIGIN,
      };
      await prisma.salesLead.upsert({ where: { externalId: d.id }, create: { externalId: d.id, createdAt: closedAt, ...data }, update: data });
      n++;
    }
  }
  // A deal taken out of a file is retired, never deleted (no view reads this origin).
  const gone = await prisma.salesLead.findMany({ where: { origin: SALES_CENTER_ORIGIN }, select: { id: true, externalId: true } });
  const retire = gone.filter((g) => !g.externalId || !keep.has(g.externalId)).map((g) => g.id);
  if (retire.length) await prisma.salesLead.updateMany({ where: { id: { in: retire } }, data: { origin: "salescenter_removed" } });

  const { rollupSmarterLaunch } = await import("@/lib/smarterlaunch-rollup");
  await rollupSmarterLaunch([...months]);
  return { deals: n, months: [...months] };
}

let _p: Promise<void> | null = null;
/** Load the hardcoded Sales Center sales once per server; safe to call from any reader. */
export function ensureSalesCenterImports(): Promise<void> {
  if (!_p) {
    _p = (async () => {
      const s = await prisma.setting.findUnique({ where: { key: REV_KEY } }).catch(() => null);
      if (s?.value === REV) return;
      await loadSalesCenterImports();
      await prisma.setting.upsert({ where: { key: REV_KEY }, update: { value: REV }, create: { key: REV_KEY, value: REV } });
    })().catch((e) => {
      console.error("[salescenter-import] failed", e);
      _p = null; // try again on the next request
    });
  }
  return _p;
}
