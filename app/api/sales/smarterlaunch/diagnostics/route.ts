import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  smarterLaunchConfigured,
  smarterLaunchStatus,
  getStoredQuota,
  hasBudget,
  fetchProposalsPage,
  normalizeProposal,
  SmarterLaunchError,
} from "@/lib/smarterlaunch";

export const runtime = "nodejs";
export const maxDuration = 20;

// Admin-only SmarterLaunch diagnostics (like the WorkWave diagnostics route).
// Shows the connector config (booleans + key prefix only — never the secrets),
// the last-seen quota/budget, the most recent RAW webhook payload + a parsed
// preview, a recent-events count, and a tiny guarded live pull. Safe/no-op when
// the connector isn't configured.
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function GET(req: Request) {
  const view = new URL(req.url).searchParams.get("view") ?? "summary";
  const user = await getSessionUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const out: Record<string, unknown> = { status: smarterLaunchStatus(), build: { tag: "smarterlaunch-3" } };

  // Quota / budget.
  out.quota = await getStoredQuota();
  out.budgetOk = await hasBudget().catch(() => null);

  // Webhook event store: recent count + the LAST raw payload with a parsed preview.
  const [eventCount, last] = await Promise.all([
    prisma.smarterLaunchEvent.count().catch(() => 0),
    prisma.smarterLaunchEvent.findFirst({ orderBy: { receivedAt: "desc" } }).catch(() => null),
  ]);
  out.events = {
    count: eventCount,
    last: last
      ? {
          receivedAt: last.receivedAt,
          type: last.type,
          parsedOk: last.parsedOk,
          error: last.error,
          leadId: last.leadId,
          raw: last.raw.slice(0, 4000),
          parsedPreview: safeParsePreview(last.raw),
        }
      : null,
  };

  // What we've stored, for checking against SmarterLaunch (COO 2026-11-30: "values
  // look really light"). DB only — no API calls.
  out.stored = await storedSummary(new URL(req.url).searchParams.get("month"));

  // Live check (1 call): proposals UPDATED since the 1st of the month — how many
  // SmarterLaunch says exist, their statuses, and one signed proposal's money fields.
  if (view === "summary" && smarterLaunchConfigured() && (await hasBudget())) {
    try {
      const now = new Date();
      const start = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
      const page = await fetchProposalsPage({ page: 1, pageSize: 100, dateRangeStart: start, dateRangeType: "updated_at" });
      const statuses: Record<string, number> = {};
      let signedSample: Record<string, unknown> | null = null;
      for (const p of page.items) {
        const st = (p.status && typeof p.status === "object" ? (p.status as Record<string, unknown>).status_code : p.status) as string | undefined;
        statuses[String(st ?? "?")] = (statuses[String(st ?? "?")] ?? 0) + 1;
        const n = normalizeProposal(p);
        if (!signedSample && n?.stage === "closed") {
          const lv = (p.latest_version && typeof p.latest_version === "object" ? p.latest_version : {}) as Record<string, unknown>;
          signedSample = {
            mapped: n,
            raw: {
              status: p.status, created_by: p.created_by, first_year_revenue: p.first_year_revenue, annual_revenue: p.annual_revenue,
              initial_billing_amount: p.initial_billing_amount, signed_at: p.signed_at, updated_at: p.updated_at,
              latest_version: { is_accepted_signed: lv.is_accepted_signed, signed_at: lv.signed_at, first_year_revenue: lv.first_year_revenue, annual_revenue: lv.annual_revenue, initial_billing_amount: lv.initial_billing_amount },
            },
          };
        }
      }
      out.live = { since: start, envelopeTotal: page.total || null, note: "envelopeTotal is the page's row count, not the overall total", returned: page.items.length, statuses, signedSample, topLevelKeys: page.items[0] ? Object.keys(page.items[0]) : [] };
    } catch (e) {
      const se = e instanceof SmarterLaunchError ? e : null;
      out.live = { ok: false, error: errMsg(e), rawStatus: se?.status ?? null, rawBody: se?.body?.slice(0, 1000) ?? null };
    }
  }

  // Raw sample (?view=sample): one tiny GET /proposals?page_size=1 — guarded + quota-aware.
  if (view === "sample" && smarterLaunchConfigured()) {
    if (!(await hasBudget())) {
      out.pull = { ok: false, skipped: "budget_floor" };
    } else {
      try {
        const page = await fetchProposalsPage({ page: 1, pageSize: 1 });
        const first = page.items[0] ?? null;
        out.pull = {
          ok: true,
          total: page.total,
          returned: page.items.length,
          sampleKeys: first ? Object.keys(first) : [],
          sampleRaw: first ?? null, // raw proposal shape, to wire the field mapping
          sampleMapped: first ? normalizeProposal(first) : null,
          quotaAfter: await getStoredQuota(),
        };
      } catch (e) {
        const se = e instanceof SmarterLaunchError ? e : null;
        out.pull = { ok: false, error: errMsg(e), rawStatus: se?.status ?? null, rawBody: se?.body ?? null };
      }
    }
  }

  return NextResponse.json(out);
}

function safeParsePreview(raw: string): unknown {
  try {
    const j = JSON.parse(raw);
    // Keep the preview small.
    return JSON.parse(JSON.stringify(j).slice(0, 2000));
  } catch {
    return null;
  }
}

/** Stored SmarterLaunch rows for a month (default: current, ET): by status, by seller. */
async function storedSummary(monthParam: string | null) {
  const { etMonthKey } = await import("@/lib/smarterlaunch");
  const { wonMonth, sentMonth, firstYear } = await import("@/lib/smarterlaunch-rollup");
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : etMonthKey(new Date());
  const [rows, history, last] = await Promise.all([
    prisma.salesLead.findMany({
      where: { origin: "smarterlaunch" },
      select: { stage: true, proposalStatus: true, sellerKind: true, sellerName: true, advisorName: true, createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true, value: true, firstYearValue: true, recurringAnnualValue: true },
    }),
    prisma.setting.findMany({ where: { key: { startsWith: "smarterlaunch:history_pull" } } }),
    prisma.setting.findUnique({ where: { key: "smarterlaunch:last_backfill_ok" } }),
  ]);
  const byStatus: Record<string, number> = {};
  const sellers: Record<string, { kind: string; created: number; sent: number; signed: number; firstYear: number; annual: number }> = {};
  let closedNoSignedDate = 0, closedZeroValue = 0;
  for (const r of rows) {
    byStatus[`${r.stage} · ${r.proposalStatus ?? "?"}`] = (byStatus[`${r.stage} · ${r.proposalStatus ?? "?"}`] ?? 0) + 1;
    if (r.stage === "closed" && !r.wonAt) closedNoSignedDate++;
    if (r.stage === "closed" && !firstYear(r)) closedZeroValue++;
    const k = r.sellerName ?? r.advisorName ?? "?";
    const s = (sellers[k] ??= { kind: r.sellerKind, created: 0, sent: 0, signed: 0, firstYear: 0, annual: 0 });
    if (etMonthKey(r.createdAt) === month) s.created++;
    if (sentMonth(r) === month) s.sent++;
    if (wonMonth(r) === month) { s.signed++; s.firstYear = Math.round((s.firstYear + firstYear(r)) * 100) / 100; s.annual = Math.round((s.annual + (r.recurringAnnualValue ?? 0)) * 100) / 100; }
  }
  return {
    month,
    totalStored: rows.length,
    lastSync: last?.value ?? null,
    historyCursor: Object.fromEntries(history.map((h) => [h.key, h.value])),
    byStageAndStatus: byStatus,
    closedWithoutSignedDate: closedNoSignedDate,
    closedWithZeroFirstYear: closedZeroValue,
    bySeller: Object.fromEntries(Object.entries(sellers).sort((a, b) => b[1].firstYear - a[1].firstYear || b[1].created - a[1].created)),
  };
}
