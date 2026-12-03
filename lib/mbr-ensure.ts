import "server-only";
import { prisma } from "@/lib/prisma";
import mbr06 from "@/prisma/data/mbr-2026-06.json";
import mbr07 from "@/prisma/data/mbr-2026-07.json";
import mbr08 from "@/prisma/data/mbr-2026-08.json";
import mbr09 from "@/prisma/data/mbr-2026-09.json";
import mbr10 from "@/prisma/data/mbr-2026-10.json";

// Runtime Monthly Board Report (MBR) loader + REPAIR.
//
// Why this exists: the build-time deploy-db seed doesn't reliably land in the LIVE
// production database (the Vercel build DB is not the runtime DB — the same reason
// the org chart and catalog needed runtime heal). So a committed month's financials
// can be in the repo yet missing (or PARTIALLY present) in prod.
//
// This is called from the shared authenticated layout, so every data surface — the
// exec/board dashboards AND the Branch KPIs / scorecards, including for branch-locked
// managers who can't reach exec/board — gets the latest month loaded.
//
// It doesn't just create a missing period; it RECONCILES each committed month so a
// period that exists but is missing rows (e.g. the branch-scoped KpiValue rows the
// Branch KPIs read — the exact gap that showed September on the P&L but blank on the
// branch board) gets its missing rows backfilled. It only ADDS rows (createMany
// skipDuplicates on the unique keys), so a later manual correction is never clobbered.
// Idempotent + non-fatal, with a cheap fast-path once the newest month is complete.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ParsedMbr = any;
const MONTHS = [mbr06, mbr07, mbr08, mbr09, mbr10] as ParsedMbr[];
const BRANCH_SCOPES = ["vero", "stuart", "orlando", "naples"];

let _ran = false;
let _lastTry = 0;
export const MBR_ENSURE_ERROR_KEY = "mbr_ensure_error";

/** Newest committed month (what the exec dashboards should default to once loaded). */
export const NEWEST_MBR = { year: MONTHS[MONTHS.length - 1].year as number, month: MONTHS[MONTHS.length - 1].month as number, label: MONTHS[MONTHS.length - 1].label as string };

/** For super admins: is the newest committed month in the live DB, and the last load error. */
export async function mbrLoadStatus(): Promise<{ loaded: boolean; label: string; error: string | null }> {
  const p = await prisma.reportPeriod.findUnique({ where: { year_month: { year: NEWEST_MBR.year, month: NEWEST_MBR.month } }, select: { id: true } }).catch(() => null);
  const company = p ? await prisma.kpiValue.count({ where: { periodId: p.id, scope: "company", kpiKey: "production" } }).catch(() => 0) : 0;
  const err = await prisma.setting.findUnique({ where: { key: MBR_ENSURE_ERROR_KEY } }).catch(() => null);
  return { loaded: !!p && company > 0, label: NEWEST_MBR.label, error: err?.value || null };
}

export async function ensureMbrLoaded(): Promise<void> {
  if (_ran) return;
  // A failed pass retries on a later request, at most once a minute per instance.
  if (Date.now() - _lastTry < 60_000) return;
  _lastTry = Date.now();
  try {
    // Fast-path: newest committed month exists AND already carries its branch-scoped
    // month rows → the data surfaces are healthy, nothing to do.
    const newest = MONTHS[MONTHS.length - 1];
    const newestPeriod = await prisma.reportPeriod.findUnique({
      where: { year_month: { year: newest.year, month: newest.month } },
      select: { id: true },
    });
    if (newestPeriod) {
      // "Already loaded?" check that AUTO-ADJUSTS to the committed data. Compare the
      // DISTINCT branch-scoped kpi keys the newest month SHOULD have (straight from
      // the JSON) against what the DB actually holds. When a committed month gains
      // NEW branch keys in a later commit (e.g. first margin_pct/stops, then
      // tech_wages/net_revenue), the DB is short one or more and we reconcile instead
      // of fast-pathing past the gap. A single fixed sentinel key (the previous
      // approach) silently missed keys added after it — the exact bug this replaces.
      // Reconcile is add-only + idempotent, so at worst this runs one extra pass.
      const wantKeys = [
        ...new Set((newest.kpis as ParsedMbr[]).filter((k) => BRANCH_SCOPES.includes(k.scope)).map((k) => k.key)),
      ];
      const have = await prisma.kpiValue.findMany({
        where: { periodId: newestPeriod.id, scope: { in: BRANCH_SCOPES }, kpiKey: { in: wantKeys } },
        select: { kpiKey: true },
        distinct: ["kpiKey"],
      });
      // …and the company-level month rows the Executive Overview reads.
      const companyRows = await prisma.kpiValue.count({ where: { periodId: newestPeriod.id, scope: "company" } });
      const wantCompany = (newest.kpis as ParsedMbr[]).filter((k) => k.scope === "company").length;
      if (have.length >= wantKeys.length && companyRows > 0 && companyRows >= Math.min(wantCompany, 1)) {
        _ran = true;
        return;
      }
    }

    // Reconcile every committed month (repairs missing/partial periods).
    const kpiKeys = new Set(
      (await prisma.kpi.findMany({ select: { key: true } })).map((k) => k.key),
    );
    const failures: string[] = [];
    for (const p of MONTHS) {
      try {
        await reconcileMonth(p, kpiKeys);
      } catch (e) {
        console.error(`ensureMbrLoaded: failed to reconcile ${p?.label ?? "a month"}:`, e);
        failures.push(`${p?.label ?? "a month"}: ${String((e as Error)?.message ?? e).slice(0, 400)}`);
      }
    }
    // Only stop retrying once every month reconciled; record (or clear) the error so a
    // super admin sees it on the Executive dashboard instead of a silent stale month.
    await prisma.setting.upsert({
      where: { key: MBR_ENSURE_ERROR_KEY },
      update: { value: failures.join(" | ") },
      create: { key: MBR_ENSURE_ERROR_KEY, value: failures.join(" | ") },
    }).catch(() => {});
    if (failures.length === 0) _ran = true;
  } catch (e) {
    console.error("ensureMbrLoaded failed (non-fatal):", e);
    await prisma.setting.upsert({
      where: { key: MBR_ENSURE_ERROR_KEY },
      update: { value: String((e as Error)?.message ?? e).slice(0, 400) },
      create: { key: MBR_ENSURE_ERROR_KEY, value: String((e as Error)?.message ?? e).slice(0, 400) },
    }).catch(() => {});
  }
}

async function reconcileMonth(p: ParsedMbr, kpiKeys: Set<string>): Promise<void> {
  // Ensure the period exists.
  let period = await prisma.reportPeriod.findUnique({
    where: { year_month: { year: p.year, month: p.month } },
    select: { id: true },
  });
  if (!period) {
    // upsert, not create: two concurrent first requests must not collide.
    period = await prisma.reportPeriod.upsert({
      where: { year_month: { year: p.year, month: p.month } },
      update: {},
      create: { year: p.year, month: p.month, label: p.label },
      select: { id: true },
    });
  }
  const periodId = period.id;

  // Backfill any missing KpiValue rows — ADD-only (never touch an existing/manually
  // corrected row). We find what's already there and insert only the gaps, so this is
  // provider-agnostic (SQLite locally / Postgres in prod) and fully idempotent.
  // FK-filter to known Kpi keys so one stray key can't fail the batch.
  const existingKv = await prisma.kpiValue.findMany({
    where: { periodId },
    select: { kpiKey: true, scope: true, basis: true },
  });
  const haveKv = new Set(existingKv.map((r) => `${r.kpiKey}|${r.scope}|${r.basis}`));
  const kvData = (p.kpis as ParsedMbr[])
    .filter((k) => kpiKeys.has(k.key) && !haveKv.has(`${k.key}|${k.scope}|${k.basis}`))
    .map((k) => ({
      periodId,
      kpiKey: k.key,
      scope: k.scope,
      basis: k.basis,
      actual: k.actual ?? null,
      budget: k.budget ?? null,
    }));
  if (kvData.length) {
    await createManyTolerant(() => prisma.kpiValue.createMany({ data: kvData }), async () => { for (const r of kvData) await prisma.kpiValue.create({ data: r }).catch(() => {}); });
  }

  // Line-of-business revenue — ADD-only (unique [periodId,scope,lob]).
  const existingLob = await prisma.lobRevenue.findMany({
    where: { periodId },
    select: { scope: true, lob: true },
  });
  const haveLob = new Set(existingLob.map((r) => `${r.scope}|${r.lob}`));
  const lobData = (p.lob as ParsedMbr[])
    .filter((l) => !haveLob.has(`${l.scope}|${l.lob}`))
    .map((l) => ({ periodId, scope: l.scope, lob: l.lob, revenue: l.revenue }));
  if (lobData.length) {
    await createManyTolerant(() => prisma.lobRevenue.createMany({ data: lobData }), async () => { for (const r of lobData) await prisma.lobRevenue.create({ data: r }).catch(() => {}); });
  }

  // Technician production has no unique key, so only seed it when the period has none
  // (avoids duplicating rows on a re-run).
  const techCount = await prisma.techProduction.count({ where: { periodId } });
  if (techCount === 0 && (p.techProduction as ParsedMbr[]).length) {
    await prisma.techProduction.createMany({
      data: (p.techProduction as ParsedMbr[]).map((t) => ({
        periodId,
        scope: t.scope,
        techName: t.name,
        lob: t.lob ?? null,
        actual: t.actual,
        budget: t.budget,
      })),
    });
  }
}

/** A batch insert that, if it hits a duplicate-key race (another request inserted
 *  some rows first), falls back to row-by-row inserts that skip existing rows. */
async function createManyTolerant(batch: () => Promise<unknown>, rowByRow: () => Promise<void>): Promise<void> {
  try {
    await batch();
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") await rowByRow();
    else throw e;
  }
}
