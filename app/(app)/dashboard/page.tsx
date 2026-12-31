import Link from "next/link";
import { ensureCatalogCleanup } from "@/lib/catalog-cleanup";
import { Card, PageHeader } from "@/components/ui";
import { requireUser, branchLocked, isSuperAdmin } from "@/lib/auth";
import { ensureReceiptsLoaded } from "@/lib/receipts-ensure";
import { prisma } from "@/lib/prisma";
import { pendingProductRequestCount } from "@/lib/product-requests";
import { INVENTORY_ALERT_TYPES } from "@/lib/anomaly";
import {
  allTechniciansByUsage,
  onHandValueByCategory,
  productCostMap,
  purchasedDollarsByWarehouse,
  spendByCategory,
  topProductsBySpend,
  type Ranked,
} from "@/lib/reporting";
import { computeReorderFindings, readReorderFeedback, FEEDBACK_DAYS, type ReorderFinding } from "@/lib/reorder";
import ReorderFeedbackButton from "./ReorderFeedbackButton";
import { currentPeriods, monthlyBudgetFor } from "@/lib/budgets";
import { money, qty } from "@/lib/format";
import MyReviewsCard from "@/components/MyReviewsCard";
import StartReorder from "./StartReorder";
import RangePicker from "./RangePicker";

export const dynamic = "force-dynamic";

// Date-range toggle for the time-bounded analytics (spend / purchasing volume /
// purchasing pattern). Current on-hand is a point-in-time snapshot and is NEVER
// scoped by this range.
// Julie 2026-12-09: past periods too — "Last month", "Last year" and a custom
// From–To range (`range=custom&from=yyyy-mm-dd&to=yyyy-mm-dd`).
const RANGES = [
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "quarter", label: "This quarter" },
  { key: "ytd", label: "YTD" },
  { key: "lastYear", label: "Last year" },
] as const;
type RangeKey = (typeof RANGES)[number]["key"] | "custom";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (v: string | undefined, endOfDay: boolean): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  if (!m) return null;
  const d = endOfDay ? new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999) : new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
};
const shortDate = (d: Date) => `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;

/** The window [start, end] for a range; presets run through now. */
function rangeFor(key: RangeKey, now: Date, sp: Record<string, string | undefined>): { start: Date; end: Date } | null {
  if (key === "30d") return { start: new Date(now.getTime() - 30 * 864e5), end: now };
  if (key === "quarter") return { start: new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1), end: now };
  if (key === "ytd") return { start: new Date(now.getFullYear(), 0, 1), end: now };
  if (key === "lastMonth") return { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999) };
  if (key === "lastYear") return { start: new Date(now.getFullYear() - 1, 0, 1), end: new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999) };
  if (key === "custom") {
    const start = parseYmd(sp.from, false), end = parseYmd(sp.to, true);
    return start && end && start <= end ? { start, end } : null;
  }
  return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now }; // "month"
}

/** How many months of budget a window covers: each calendar month counts by the
 *  share of its days inside the window (a full month = 1). */
function monthsCovered(start: Date, end: Date): number {
  let n = 0;
  for (let y = start.getFullYear(), m = start.getMonth(); new Date(y, m, 1) <= end; m === 11 ? (y++, m = 0) : m++) {
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0, 23, 59, 59, 999);
    const a = start > first ? start : first, b = end < last ? end : last;
    const days = new Date(y, m + 1, 0).getDate();
    n += Math.max(0, Math.round((b.getTime() - a.getTime()) / 864e5)) / days;
  }
  return Math.max(n, 0);
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  // Independent reads — the session user and the (promised) search params.
  const [user, sp] = await Promise.all([requireUser(), searchParams]);
  await ensureReceiptsLoaded(); // receipts from PestPac transfer exports land before we read
  await ensureCatalogCleanup(); // catalog cleanup lands before we read products
  const now = new Date();
  const p = currentPeriods(now);

  // Selected time range for the date-bounded analytics (default "month").
  const requestedRange: RangeKey = sp.range === "custom" ? "custom" : ((RANGES.find((r) => r.key === sp.range)?.key ?? "month") as RangeKey);
  const win = rangeFor(requestedRange, now, sp);
  const range: RangeKey = win ? requestedRange : "month"; // a bad custom range falls back to this month
  const { start: rangeStart, end: rangeEnd } = win ?? rangeFor("month", now, sp)!;
  const rangeLabel =
    range === "custom" ? `${shortDate(rangeStart)} – ${shortDate(rangeEnd)}`
    : range === "lastMonth" ? `${MON[rangeStart.getMonth()]} ${rangeStart.getFullYear()}`
    : range === "lastYear" ? String(rangeStart.getFullYear())
    : RANGES.find((r) => r.key === range)!.label;

  // Branch-locked managers are pinned to their own warehouse — they never see
  // other branches' inventory/spend. Admins/exec see all and can pick.
  const locked = branchLocked(user);
  // Both reads are independent — fetch the warehouse list and the product cost
  // map in parallel (cost isn't used until the analytics batch below).
  const [allWarehouses, cost] = await Promise.all([
    prisma.warehouse.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
    }),
    productCostMap(),
  ]);
  const warehouses = locked && user.warehouseId ? allWarehouses.filter((w) => w.id === user.warehouseId) : allWarehouses;
  const selected = locked ? warehouses[0] ?? null : warehouses.find((w) => w.id === sp.branch) ?? null;
  const scopeId = selected?.id; // undefined = all branches (admins only)

  // Confirm-queue nudge (admins + HR only — they can act on it).
  const canConfirm = user.role === "admin" || user.hrAccess;
  const toConfirm = canConfirm
    ? await prisma.product.count({ where: { confirmed: false, active: true } })
    : 0;

  // New-product approval requests awaiting a super admin's decision (Chris, Julie,
  // April). Surfaced here on the Inventory dashboard too — not just the Company
  // dashboard — so the approver sees pending requests wherever they land.
  const pendingRequests = isSuperAdmin(user) ? await pendingProductRequestCount() : 0;

  const [rangeSpend, ytd, catSpend, topProducts, allTechs, ohByCat, openAlerts, allLowStock] =
    await Promise.all([
      // Branch tiles' PRIMARY spend figure follows the selected spend range.
      purchasedDollarsByWarehouse(rangeStart, rangeEnd),
      // YTD spend per branch — the bottom "YTD / budget" line is ALWAYS year-to-date.
      purchasedDollarsByWarehouse(p.yearStart),
      // Date-bounded analytics — scoped to the selected range window.
      spendByCategory(rangeStart, rangeEnd, scopeId),
      topProductsBySpend(rangeStart, rangeEnd, 8, scopeId),
      // Every technician with usage in scope (no top-N cap).
      allTechniciansByUsage(rangeStart, rangeEnd, cost, scopeId),
      onHandValueByCategory(cost, scopeId),
      // Open alerts — INVENTORY module only (price/duplicate/negative-stock/
      // over-dispense/quantity-spike/low-stock/savings). Personnel, fleet, and
      // generic alerts live in their own sections, not on the Inventory dashboard.
      prisma.alert.findMany({
        where: { status: "open", type: { in: [...INVENTORY_ALERT_TYPES] } },
        orderBy: { createdAt: "desc" },
        include: { product: { select: { name: true } } },
        take: 6,
      }),
      // Low-stock / reorder-due, computed from movement history (run-rate + cadence).
      computeReorderFindings(),
    ]);
  // Items managers marked "Not needed here" (last 90 days), for the Undo list.
  const feedback = await readReorderFeedback();
  const fbCut = now.getTime() - FEEDBACK_DAYS * 864e5;
  const hiddenKeys = Object.entries(feedback).filter(([k, v]) => new Date(v.at).getTime() >= fbCut && (!scopeId || k.endsWith(`:${scopeId}`)));
  const hiddenProducts = hiddenKeys.length
    ? await prisma.product.findMany({ where: { id: { in: hiddenKeys.map(([k]) => k.split(":")[0]) } }, select: { id: true, name: true } })
    : [];
  const hidden = hiddenKeys.map(([k, v]) => ({ productId: k.split(":")[0], warehouseId: k.split(":")[1], name: hiddenProducts.find((p) => p.id === k.split(":")[0])?.name ?? "Product", by: v.by, note: v.note }));
  const canFeedback = user.role === "admin" || user.role === "manager";

  // Scope the low-stock list to the selected branch's warehouse (if any).
  const lowStock = scopeId ? allLowStock.filter((f) => f.warehouseId === scopeId) : allLowStock;

  // The tile budget scales with the range so "spent vs budget" stays apples-to-
  // apples: 1 month for month/30d, months-elapsed-in-quarter for quarter, and
  // months-elapsed-this-year for YTD (the last matches the always-on YTD line).
  // Past / custom windows prorate the monthly budget by the months they cover.
  const monthsInRange =
    range === "quarter" ? (now.getMonth() % 3) + 1
    : range === "ytd" ? p.monthIndex
    : range === "lastMonth" ? 1
    : range === "lastYear" ? 12
    : range === "custom" ? monthsCovered(rangeStart, rangeEnd)
    : 1;
  const rangePhrase =
    range === "quarter" ? "this quarter"
    : range === "ytd" ? "year to date"
    : range === "30d" ? "last 30 days"
    : range === "lastMonth" || range === "lastYear" || range === "custom" ? `in ${rangeLabel}`
    : "this month";
  const rangeBudgetLabel =
    range === "quarter" ? "Quarter-to-date budget"
    : range === "ytd" ? "YTD budget"
    : range === "30d" ? "30-day budget"
    : range === "lastMonth" || range === "lastYear" || range === "custom" ? `Budget · ${rangeLabel}`
    : "Monthly budget";

  const companyRangeSpend = warehouses.reduce((s, w) => s + (rangeSpend.get(w.id) ?? 0), 0);
  const companyMonthlyBudget = warehouses.reduce((s, w) => s + monthlyBudgetFor(w.name), 0);
  const companyRangeBudget = companyMonthlyBudget * monthsInRange;
  const scopeOnHandValue = ohByCat.reduce((s, r) => s + r.value, 0);
  const scopeSpend = scopeId ? rangeSpend.get(scopeId) ?? 0 : companyRangeSpend;
  const scopeName = selected ? selected.name.replace(" (HQ)", "") : "All branches";

  // Build a /dashboard href preserving branch + range unless overridden. `branch`
  // null clears the branch scope; range "month" is the default so it's omitted.
  const hrefWith = (opts: { branch?: string | null; range?: RangeKey }) => {
    const branch = opts.branch === undefined ? scopeId ?? null : opts.branch;
    const r = opts.range ?? range;
    const params = new URLSearchParams();
    if (branch) params.set("branch", branch);
    if (r && r !== "month") params.set("range", r);
    if (r === "custom") { params.set("from", ymd(rangeStart)); params.set("to", ymd(rangeEnd)); }
    const s = params.toString();
    return s ? `/dashboard?${s}` : "/dashboard";
  };

  return (
    <>
      <PageHeader title="Dashboard" subtitle={range === "month" ? `This month at a glance · ${p.monthLabel}` : `Spend for ${rangeLabel} · on hand is today's`} />

      <MyReviewsCard userId={user.id} />

      {pendingRequests > 0 ? (
        <Link href="/manage/product-requests" className="block mb-4">
          <Card className="p-3 flex items-center gap-3 hover:ring-1 hover:ring-amber-300">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">{pendingRequests}</span>
            <span className="text-sm text-ink">
              new-product request{pendingRequests === 1 ? "" : "s"} awaiting your approval — create, merge, or reject
            </span>
            <span className="ml-auto text-xs font-medium text-brand-700">Review →</span>
          </Card>
        </Link>
      ) : null}

      {toConfirm > 0 ? (
        <Link href="/manage/confirm" className="block mb-4">
          <Card className="p-3 flex items-center gap-3 hover:ring-1 hover:ring-amber-300">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">{toConfirm}</span>
            <span className="text-sm text-ink">Products to Confirm</span>
            <span className="ml-auto text-xs font-medium text-brand-700">Review →</span>
          </Card>
        </Link>
      ) : null}

      {/* Open alerts — INVENTORY module only, surfaced at the TOP so the most
          actionable inventory signals lead the page. */}
      <Card className="p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <PanelTitle>Open alerts</PanelTitle>
          <Link href="/alerts" className="text-xs font-medium text-brand-700 hover:underline">View all</Link>
        </div>
        {openAlerts.length === 0 ? (
          <Empty>No open inventory alerts.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {openAlerts.map((a) => (
              <li key={a.id} className="px-4 py-3 flex items-start gap-3">
                <SeverityDot severity={a.severity} />
                <div className="min-w-0">
                  <div className="text-sm">{a.message}</div>
                  <div className="text-xs text-muted">{a.type.replace(/_/g, " ")}{a.product ? ` · ${a.product.name}` : ""}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Selector: company banner + branch cards. Click to scope the detail below.
          Hidden for branch-locked managers (single branch, no cross-branch view). */}
      {!locked && (
      <Link href={hrefWith({ branch: null })} className="block mb-4">
        <Card className={`p-4 transition ${!selected ? "ring-2 ring-brand-500" : "hover:ring-1 hover:ring-brand-300"}`}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-wider text-muted">
                All branches · spent {rangePhrase}
              </div>
              <div className="mt-1 text-3xl font-light tabular-nums">{money(companyRangeSpend)}</div>
            </div>
            <div className="text-right">
              <div className="text-xs uppercase tracking-wider text-muted">
                {rangeBudgetLabel}{" "}
                <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">placeholder</span>
              </div>
              <div className="mt-1 text-xl font-light tabular-nums text-muted">{money(companyRangeBudget)}</div>
            </div>
          </div>
          <BudgetBar spent={companyRangeSpend} budget={companyRangeBudget} />
        </Card>
      </Link>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-5">
        {warehouses.map((w) => {
          const budget = monthlyBudgetFor(w.name);
          const spent = rangeSpend.get(w.id) ?? 0;
          const rangeBudget = budget * monthsInRange;
          const isSel = selected?.id === w.id;
          return (
            <Link key={w.id} href={isSel ? hrefWith({ branch: null }) : hrefWith({ branch: w.id })} className="block">
              <Card className={`p-4 overflow-hidden transition ${isSel ? "ring-2 ring-brand-500" : "hover:ring-1 hover:ring-brand-300"}`}>
                <div className="h-1 -mx-4 -mt-4 mb-3 bg-emerald-grad" />
                <div className="text-xs font-medium uppercase tracking-wider text-muted">{w.name}</div>
                <div className="mt-2 text-2xl font-light tabular-nums">{money(spent)}</div>
                <BudgetBar spent={spent} budget={rangeBudget} />
                <div className="mt-3 flex justify-between text-xs">
                  <span className="text-muted">YTD</span>
                  <span className="tabular-nums">
                    {money(ytd.get(w.id) ?? 0)} <span className="text-muted">/ {money(budget * p.monthIndex)}</span>
                  </span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Scope indicator */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
          <span className="inline-block h-4 w-1 rounded bg-emerald-grad" />
          {scopeName}
          <span className="text-muted font-light">· {money(scopeSpend)} spent ({rangePhrase}) · {money(scopeOnHandValue)} on hand</span>
        </h2>
        {selected ? (
          <Link href={hrefWith({ branch: null })} className="text-xs font-medium text-brand-700 hover:underline">
            ← Show all branches
          </Link>
        ) : null}
      </div>

      {/* Time-range toggle — scopes the spend / purchasing panels below. On-hand
          panels stay "Current" regardless. */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-[11px] uppercase tracking-wider text-muted">Spend range</span>
        <div className="flex flex-wrap gap-1 rounded-xl bg-black/20 p-1">
          {RANGES.map((r) => {
            const active = r.key === range;
            return (
              <Link
                key={r.key}
                href={hrefWith({ range: r.key })}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  active ? "bg-emerald-grad text-white shadow-sm" : "text-muted hover:bg-black/[0.04] hover:text-ink"
                }`}
              >
                {r.label}
              </Link>
            );
          })}
        </div>
        <RangePicker key={`${ymd(rangeStart)}-${ymd(rangeEnd)}`} branch={scopeId ?? null} from={ymd(rangeStart)} to={ymd(rangeEnd)} active={range === "custom"} />
      </div>

      {/* Reorder / low stock — driven by run-rate + purchasing cadence learned
          from the movement ledger. Scoped to the selected branch. */}
      <Card className="p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <PanelTitle>Reorder / low stock</PanelTitle>
          <div className="flex items-center gap-3">
            {lowStock.length > 0 ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                {lowStock.length} to reorder
              </span>
            ) : null}
            <StartReorder
              items={lowStock.map((f) => ({
                productName: f.productName,
                warehouseName: f.warehouseName,
                onHand: f.onHand,
                unit: f.unit,
                reorderQty: f.reorderQty,
              }))}
            />
            <Link href="/alerts" className="text-xs font-medium text-brand-700 hover:underline">View alerts</Link>
          </div>
        </div>
        {lowStock.length === 0 ? (
          <Empty>Nothing running low for this scope. Only chemicals, fertilizers and baits your technicians use steadily are tracked, and they&rsquo;re flagged when out of stock or under two weeks of supply.</Empty>
        ) : (
          <ul className="divide-y divide-line max-h-96 overflow-y-auto">
            {lowStock.slice(0, 12).map((f) => (
              <LowStockRow key={`${f.productId}:${f.warehouseId}`} f={f} showBranch={!selected} canFeedback={canFeedback} />
            ))}
          </ul>
        )}
        {hidden.length > 0 ? (
          <details className="border-t border-line px-4 py-2 text-xs text-muted">
            <summary className="cursor-pointer min-h-[36px] flex items-center">{hidden.length} marked not needed here</summary>
            <ul className="mt-1 space-y-1">
              {hidden.map((h) => (
                <li key={`${h.productId}:${h.warehouseId}`} className="flex items-center justify-between gap-2">
                  <span>{h.name} <span className="text-muted">· {h.by}{h.note ? ` — ${h.note}` : ""}</span></span>
                  {canFeedback ? <ReorderFeedbackButton productId={h.productId} warehouseId={h.warehouseId} undo /> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Card>

      {/* One detail section, scoped to the selection. On-hand by line of service
          lives in Reports (and Technician spend below), so it's not duplicated here. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <PanelTitle>Top spend by category · {rangeLabel}</PanelTitle>
          <RankBars rows={catSpend} empty={`No purchases recorded for ${rangeLabel.toLowerCase()} yet.`} />
        </Card>
        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line"><PanelTitle>Top products by spend · {rangeLabel}</PanelTitle></div>
          {topProducts.length === 0 ? <Empty>No purchases recorded for {rangeLabel.toLowerCase()} yet.</Empty> : <RankTable rows={topProducts} col="Cost" />}
        </Card>

        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2 flex-wrap">
            <PanelTitle>Technician spend · {scopeName} · {rangeLabel}</PanelTitle>
            {allTechs.length === 0 ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">no check-outs yet</span>
            ) : (
              <span className="text-[11px] text-muted">{allTechs.length} tech{allTechs.length === 1 ? "" : "s"}</span>
            )}
          </div>
          {allTechs.length === 0 ? (
            <Empty>Dispersal populates as check-outs are recorded.</Empty>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="text-left text-xs text-muted border-b border-line">
                    <th className="px-4 py-2 font-medium">Technician</th>
                    <th className="px-3 py-2 font-medium">Branch</th>
                    <th className="px-3 py-2 font-medium text-right">Items</th>
                    <th className="px-4 py-2 font-medium text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {allTechs.map((t) => (
                    <tr key={t.name + t.branch} className="border-b border-line last:border-0">
                      <td className="px-4 py-2">{t.name}</td>
                      <td className="px-3 py-2 text-muted">{t.branch.replace(" (HQ)", "")}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{qty(t.units)}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-medium">{money(t.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function PanelTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-sm font-medium text-ink">{children}</h3>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-muted">{children}</p>;
}

function BudgetBar({ spent, budget }: { spent: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
  const over = spent > budget && budget > 0;
  const remaining = budget - spent;
  return (
    <div className="mt-2">
      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
        <div className={`h-full rounded-full ${over ? "bg-amber-500" : "bg-emerald-grad"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted tabular-nums">
        <span>{Math.round(pct)}% of budget</span>
        <span className={over ? "text-amber-600 font-medium" : "text-emerald-700"}>
          {over ? `${money(-remaining)} over` : `${money(remaining)} left`}
        </span>
      </div>
    </div>
  );
}

function RankBars({ rows, empty }: { rows: Ranked[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="mt-3 space-y-2.5">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-3">
          <div className="w-28 shrink-0 text-sm truncate">{r.label}</div>
          <div className="flex-1 h-4 rounded bg-slate-100 overflow-hidden">
            <div className="h-full rounded bg-emerald-grad" style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} />
          </div>
          <div className="w-20 shrink-0 text-right text-sm font-medium tabular-nums">{money(r.value)}</div>
        </div>
      ))}
    </div>
  );
}

function RankTable({ rows, col }: { rows: Ranked[]; col: string }) {
  return (
    <div className="overflow-x-auto max-h-80 overflow-y-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted border-b border-line">
            <th className="px-4 py-2 font-medium">Product</th>
            <th className="px-3 py-2 font-medium text-right">Qty</th>
            <th className="px-4 py-2 font-medium text-right">{col}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line last:border-0">
              <td className="px-4 py-2">{r.label}</td>
              <td className="px-3 py-2 text-right tabular-nums">{qty(r.qty)}</td>
              <td className="px-4 py-2 text-right tabular-nums font-medium">{money(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// One low-stock / reorder row: product, current cover, and the learned cadence.
function LowStockRow({ f, showBranch, canFeedback }: { f: ReorderFinding; showBranch: boolean; canFeedback: boolean }) {
  const wh = f.warehouseName.replace(" (HQ)", "");
  const stockLabel = f.outOfStock
    ? "Out of stock"
    : `${qty(f.onHand)} ${f.unit} on hand · ~${Math.max(0, Math.round(f.coverDays))}d cover`;
  return (
    <li className="px-4 py-3 flex items-start gap-3">
      <SeverityDot severity={f.severity} />
      <div className="min-w-0 flex-1">
        <div className="text-sm text-ink">
          {f.productName}
          {showBranch ? <span className="ml-2 text-[11px] font-normal text-muted">{wh}</span> : null}
        </div>
        <div className="text-xs text-muted">
          {stockLabel}
          {` · technicians use ~${qty(Math.round(f.runRate30))}/30d`}
          {f.regular ? ` · reordered ~every ${Math.round(f.cadenceDays)}d` : ""}
          {" · reorder "}~{qty(Math.round(f.reorderQty))} {f.unit}
        </div>
        {f.aiNote ? <div className="mt-0.5 text-xs text-brand-700">{f.aiNote}</div> : null}
      </div>
      {canFeedback ? <ReorderFeedbackButton productId={f.productId} warehouseId={f.warehouseId} /> : null}
    </li>
  );
}

function SeverityDot({ severity }: { severity: string }) {
  const color = severity === "critical" ? "bg-red-500" : severity === "warning" ? "bg-amber-500" : "bg-blue-500";
  return <span className={`mt-1 h-2.5 w-2.5 rounded-full shrink-0 ${color}`} />;
}
