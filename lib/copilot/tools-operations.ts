import "server-only";
import { prisma } from "@/lib/prisma";
import { isSuperAdmin, isServiceAdvisor, canManageSales, branchLocked } from "@/lib/auth";
import { hasAccess } from "@/lib/access-catalog";
import {
  BRANCHES,
  branchLabel,
  cell,
  kpiCatalog,
  listPeriods,
  periodValues,
  priorPeriod,
  resolvePeriod,
  trend,
  type Cell,
} from "@/lib/management";
import { listExpensePeriods, buildExpenseView, type ExpenseView } from "@/lib/expenses/store";
import { CATEGORIES as EXP_CATEGORIES } from "@/lib/expenses/model";
import { getBranchProductionMonth, listProductionPeriods, getLeftBehindJobs } from "@/lib/branch-production-ingest";
import { currentPeriodKey as weekKey } from "@/lib/branch-command";
import {
  listCancellationMonths,
  loadCancellations,
  setupsLoadedFor,
  mbrAttritionFor,
  cancellationBudgetByBranch,
  cancellationBudgetYear,
} from "@/lib/cancellations";
import { DIVISION_LABELS, type Division } from "@/lib/constants";
import {
  productCostMap,
  purchasedDollarsByWarehouse,
  spendByCategory,
  topProductsBySpend,
  onHandValueByCategory,
  onHandSnapshot,
  purchasesReport,
  dispersalsDetail,
  type ReportFilters,
} from "@/lib/reporting";
import { computeReorderFindings, computeReorderDetail } from "@/lib/reorder";
import { INVENTORY_ALERT_TYPES } from "@/lib/anomaly";
import { countedProductIdsByWarehouse, isCountReason, BASELINE_REASON_PREFIX } from "@/lib/stock-count";
import { uomLabel } from "@/lib/uom";
import { listProductRequests } from "@/lib/product-requests";
import { loadInventoryDataReview } from "@/lib/inventory-data-review";
import { loadCountPreview1223 } from "@/lib/count-sheet-preview";
import { readResetState } from "@/lib/inventory-reset";
import { getScanIntel } from "@/lib/scan-intel";
import { catalogReview } from "@/lib/catalog-review";
import { pendingPhotoCount } from "@/lib/product-photos";
import { buildBranchPnlPayload } from "@/lib/branch-pnl";
import { branchForecasts, companyBookOutlook } from "@/lib/forecasting";
import { mbrLoadStatus } from "@/lib/mbr-ensure";
import { gate, scopeBranch, str, round, BRANCH_KEYS, BRANCH_PARAM, type ToolContext, type CopilotTool } from "./tool-kit";

// ===========================================================================
// Canopy Copilot — OPERATIONS & FINANCE tools.
// ===========================================================================
//
// Command Center → Expenses, Branch Command (route completion), the Cancellation
// Center, every Inventory screen (dashboard, check-in/out, stock, counts, history,
// reconcile, reports, alerts, product profile, catalog admin) and the Executive
// financial tabs (Branch P&L, Financials, forecasts, MBR status). Read-only; every
// handler re-checks access with gate() on the SAME Access Rights item(s) as the
// screen, plus the screen's own stricter guard (isSuperAdmin, canViewExec …), and
// branch-locks exactly as that screen does. Each tool reuses the screen's lib
// functions so Canopy's numbers match the page, and returns comparisons (budget,
// prior period, peers) + data-freshness notes so Canopy can spot patterns.
// Privacy: payroll only as branch totals (never per person), no payroll-line
// detail, product unit cost only for super admins (as on the Product Profile).

// ---- small shared helpers ----------------------------------------------------

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (pk: string) => { const [y, m] = pk.split("-").map(Number); return `${MONTH_LONG[m - 1]} ${y}`; };
const prevPk = (pk: string) => { const [y, m] = pk.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
const isPk = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}$/.test(v);
const r0 = (n: number | null | undefined) => round(n, 0);
const r1 = (n: number | null | undefined) => round(n, 1);
const pctOf = (num: number | null | undefined, den: number | null | undefined, d = 1) => (num == null || !den ? null : round((100 * num) / den, d));
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mdy = (iso: string | null | undefined) => { if (!iso) return null; const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return `${m}/${d}/${y}`; };
const etDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York" }) : null);
/** Current calendar month (Eastern) as YYYY-MM — the screens default here. */
const currentMonthKeyET = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const h = Math.floor(s.length / 2); return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const clip = (s: string | null | undefined, n = 70) => (s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null);
const branchKeyOf = (raw: string | null | undefined): string | null => {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return null;
  return BRANCHES.find((b) => v === b.key || v.includes(b.key) || v.includes(b.label.toLowerCase()))?.key ?? null;
};
const parseDay = (v: unknown, endOfDay: boolean): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v) ?? "");
  if (!m) return null;
  const d = endOfDay ? new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999) : new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
};

// ===========================================================================
// 1. get_expenses — Command Center → Expenses (super admins only)
// ===========================================================================

const KEY_CATS = ["tech_labor", "chemical", "fuel", "vehicle"]; // the lines with an MBR budget ratio
const PAYROLL_CATS = new Set(["tech_labor", "office_payroll", "officers", "payroll_tax_benefits"]);
const EXP_BRANCHES = ["vero", "stuart", "orlando", "naples"];

function expenseTotals(view: ExpenseView) {
  const amt = (b: string, c: string) => view.grid[b]?.[c]?.amount ?? 0;
  const total = (b: string, opOnly = false) => view.categories.filter((c) => !opOnly || c.operating).reduce((s, c) => s + amt(b, c.key), 0);
  const catAll = (c: string) => view.branches.reduce((s, b) => s + amt(b.key, c), 0);
  const prod = (b: string) => view.production[b]?.dollars ?? 0;
  const prodAll = EXP_BRANCHES.reduce((s, b) => s + prod(b), 0);
  const targetAll = EXP_BRANCHES.reduce((s, b) => s + (view.prodTarget[b] ?? 0), 0);
  return { amt, total, catAll, prod, prodAll, targetAll };
}

/** One category line vs production and the MBR budget ratio (budget % = MBR budget ÷ budgeted production). */
function catLine(label: string | undefined, key: string, amount: number, production: number, prodTarget: number | null, budgetRatio: number | null | undefined) {
  const actualPct = production > 0 ? (100 * amount) / production : null;
  const budgetPct = budgetRatio != null ? 100 * budgetRatio : null;
  const budgetAtProduction = budgetRatio != null && production > 0 ? budgetRatio * production : null;
  return {
    ...(label ? { label } : { key }),
    amount: r0(amount),
    pctOfProduction: r1(actualPct),
    budgetPctOfProduction: r1(budgetPct),
    budgetDollarsAtThisProduction: r0(budgetAtProduction),
    overUnderBudget: budgetAtProduction != null ? r0(amount - budgetAtProduction) : null,
    // The page flags a ratio more than 5% above its budget ratio.
    flag: actualPct != null && budgetPct != null ? (actualPct > budgetPct * 1.05 ? "over budget ratio" : actualPct < budgetPct * 0.95 ? "under budget ratio" : "near budget") : null,
    fullMonthBudgetAtTarget: budgetRatio != null && prodTarget ? r0(budgetRatio * prodTarget) : null,
  };
}

const getExpenses: CopilotTool = {
  schema: {
    name: "get_expenses",
    description:
      "Command Center → Expenses (SUPER ADMINS ONLY): month-to-date company expenses from QuickBooks by branch and category (technician labor, chemical & materials, fuel, vehicle, rent, marketing …), each benchmarked against Command Center production (category % of production) and the MBR budget ratio, with payroll as BRANCH TOTALS only and fuel from Coast fuel cards (QuickBooks fuel excluded). Includes the prior month (full month AND the same days) for comparison, the largest lines behind a category, the portal's own Check-In purchases for the month as a cross-check, and as-of dates (QuickBooks run, paydays loaded, production through). Use for questions like 'how are chemical expenses looking for December?', 'are we over on tech labor?', 'what's Stuart's operating ratio this month?', 'why is fuel high?'. Pass `category` (e.g. chemical, tech_labor, fuel, vehicle) when the question is about one expense line, `branch` to focus a branch.",
    input_schema: {
      type: "object",
      properties: {
        period: { type: "string", description: "Month YYYY-MM; defaults to the latest month loaded (normally the current month to date)." },
        category: { type: "string", description: `Optional focus category key: ${EXP_CATEGORIES.map((c) => c.key).join(" | ")}.` },
        branch: { type: "string", description: "Optional focus branch: vero | stuart | orlando | naples | corporate | unassigned." },
      },
    },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "expenses");
    if (denied) return denied;
    // The page self-guards on isSuperAdmin (Chris, Julie, April) — mirror it exactly.
    if (!isSuperAdmin(ctx.user)) return { error: "Command Center → Expenses is for super admins only." };

    const periods = await listExpensePeriods();
    if (!periods.length) return { error: "No expenses are loaded yet — upload the QuickBooks exports and Paychex payroll on Command Center → Expenses." };
    const reqP = str(input.period);
    const period = isPk(reqP) && periods.includes(reqP) ? reqP : periods[0];
    const view = await buildExpenseView(period);
    if (!view) return { error: `No QuickBooks data is loaded for ${monthLabel(period)}.` };

    const catReq = str(input.category)?.toLowerCase();
    const focusCat = catReq ? EXP_CATEGORIES.find((c) => c.key === catReq || c.label.toLowerCase().includes(catReq)) ?? null : null;
    const brReq = str(input.branch)?.toLowerCase();
    const focusBranch = brReq ? (["corporate", "unassigned"].includes(brReq) ? brReq : branchKeyOf(brReq)) : null;

    const t = expenseTotals(view);
    const ratios = view.ratios;
    const catLabel = (k: string) => EXP_CATEGORIES.find((c) => c.key === k)?.label ?? k;
    const qboThrough = view.asOf.qboRunDate; // YYYY-MM-DD (QuickBooks month-to-date run)
    const day = qboThrough ? Number(qboThrough.slice(8, 10)) : null;
    const [py, pm] = period.split("-").map(Number);
    const daysInMonth = new Date(py, pm, 0).getDate();
    const monthComplete = day != null && day >= daysInMonth;

    // Company: every category with money in it.
    const companyCats = view.categories
      .filter((c) => t.catAll(c.key) !== 0 && (!focusCat || c.key === focusCat.key || KEY_CATS.includes(c.key)))
      .map((c) => catLine(c.label, c.key, t.catAll(c.key), t.prodAll, t.targetAll || null, c.mbrKey ? ratios.company?.[c.key] : null));
    const opAll = view.branches.reduce((s, b) => s + t.total(b.key, true), 0);
    const grand = view.branches.reduce((s, b) => s + t.total(b.key), 0);

    const branchOut = view.branches.map((b) => {
      const prod = t.prod(b.key);
      const target = view.prodTarget[b.key] ?? null;
      const isField = EXP_BRANCHES.includes(b.key);
      const full = focusBranch === b.key;
      const cats = view.categories
        .filter((c) => (full || (focusCat ? c.key === focusCat.key : KEY_CATS.includes(c.key))) && t.amt(b.key, c.key) !== 0)
        .map((c) => (isField ? catLine(undefined, c.key, t.amt(b.key, c.key), prod, target, c.mbrKey ? ratios[b.key]?.[c.key] : null) : { key: c.key, amount: r0(t.amt(b.key, c.key)) }));
      return {
        key: b.key,
        name: b.name,
        totalExpenses: r0(t.total(b.key)),
        operatingExpenses: r0(t.total(b.key, true)),
        ...(isField
          ? {
              productionMTD: r0(prod),
              productionMonthTarget: r0(target),
              productionPctOfMonthTarget: pctOf(prod, target),
              operatingRatioPct: pctOf(t.total(b.key, true), prod),
              operatingCostPerStop: view.production[b.key]?.stops ? r0(t.total(b.key, true) / view.production[b.key].stops) : null,
            }
          : { note: b.key === "corporate" ? "Shared overhead (QuickBooks Location = Corporate)." : "Lines with no QuickBooks Location (not tagged to a branch)." }),
        payroll: view.payrollByBranch[b.key] ? { technicians: r0(view.payrollByBranch[b.key].technicians), sales: r0(view.payrollByBranch[b.key].sales), corporateAndOperations: r0(view.payrollByBranch[b.key].corporate), total: r0(view.payrollByBranch[b.key].total) } : null,
        categories: cats,
      };
    });

    // Prior month — full month, plus the SAME days (1 → QuickBooks run day) from the
    // transaction dates so a partial month compares like-for-like. Fuel is Coast
    // (monthly only), so its same-days comparison isn't available.
    const priorKey = periods.find((p) => p < period) ?? null;
    let priorMonth: Record<string, unknown> | null = null;
    if (priorKey) {
      const pv = await buildExpenseView(priorKey);
      if (pv) {
        const pt = expenseTotals(pv);
        const cutoff = day != null ? `${priorKey}-${String(Math.min(day, 31)).padStart(2, "0")}` : null;
        const sameDays = (cat: string, branch?: string) =>
          cutoff ? pv.txns.filter((x) => x.category === cat && x.date <= cutoff && (!branch || x.branch === branch)).reduce((s, x) => s + x.amount, 0) : null;
        const cats = (focusCat ? [focusCat.key] : KEY_CATS.concat(["rent", "marketing", "general"]))
          .filter((k) => pt.catAll(k) !== 0 || t.catAll(k) !== 0)
          .map((k) => ({
            key: k,
            label: catLabel(k),
            fullMonth: r0(pt.catAll(k)),
            fullMonthPctOfProduction: pctOf(pt.catAll(k), pt.prodAll),
            sameDays: k === "fuel" ? null : r0(sameDays(k)),
            thisMonthToDate: r0(t.catAll(k)),
            ...(focusCat?.key === k
              ? { byBranch: EXP_BRANCHES.concat(["corporate", "unassigned"]).map((b) => ({ branch: b, fullMonth: r0(pt.amt(b, k)), sameDays: k === "fuel" ? null : r0(sameDays(k, b)), thisMonthToDate: r0(t.amt(b, k)) })).filter((x) => x.fullMonth || x.thisMonthToDate) }
              : {}),
          }));
        priorMonth = {
          period: priorKey,
          label: monthLabel(priorKey),
          quickbooksThrough: mdy(pv.asOf.qboRunDate),
          sameDaysWindow: cutoff ? `${mdy(`${priorKey}-01`)}–${mdy(cutoff)}` : null,
          productionFullMonth: r0(pt.prodAll),
          operatingExpensesFullMonth: r0(pv.branches.reduce((s, b) => s + pt.total(b.key, true), 0)),
          operatingRatioPct: pctOf(pv.branches.reduce((s, b) => s + pt.total(b.key, true), 0), pt.prodAll),
          categories: cats,
        };
      }
    }

    // Focus category: the largest lines behind it (never payroll lines — pay is only
    // ever shown as branch totals), and for chemical the portal's own Check-In
    // purchases for the month as a cross-check on purchase timing.
    let focus: Record<string, unknown> | null = null;
    if (focusCat) {
      const lines = PAYROLL_CATS.has(focusCat.key) || focusCat.key === "fuel"
        ? []
        : view.txns
            .filter((x) => x.category === focusCat.key && (!focusBranch || x.branch === focusBranch))
            .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
            .slice(0, 10)
            .map((x) => ({ date: x.date, vendor: x.name ?? clip(x.description, 50), branch: x.branch, amount: r0(x.amount), account: x.account, ...(x.name ? { description: clip(x.description, 60) } : {}) }));
      const byDate = new Map<string, number>();
      for (const x of view.txns) if (x.category === focusCat.key && (!focusBranch || x.branch === focusBranch)) byDate.set(x.date, (byDate.get(x.date) ?? 0) + x.amount);
      focus = {
        category: focusCat.key,
        label: focusCat.label,
        mbrBudgetLine: focusCat.mbrKey,
        largestLines: PAYROLL_CATS.has(focusCat.key) ? "Payroll is shown only as branch totals — no line detail." : focusCat.key === "fuel" ? "Fuel is Coast fuel-card spend by branch; QuickBooks fuel lines are excluded." : lines,
        spendByDate: PAYROLL_CATS.has(focusCat.key) ? undefined : [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => ({ date: d, amount: r0(v) })).filter((x) => x.amount),
      };
      if (focusCat.key === "chemical") {
        const from = new Date(py, pm - 1, 1);
        const to = new Date(py, pm, 0, 23, 59, 59, 999);
        const rep = await purchasesReport({ from, to }, false);
        focus.portalCheckInPurchases = {
          note: "Distributor invoices received through Check-In this month (products only, before tax & freight) — a cross-check on purchase timing; QuickBooks books on its own dates and can include non-stock materials.",
          total: r0(rep.productTotal),
          invoices: rep.invoices.length,
          byBranch: rep.branchTotals.map((b) => ({ warehouse: b.warehouseName, products: r0(b.products) })),
          byDistributor: rep.byDistributor.slice(0, 5).map((d) => ({ distributor: d.label, invoices: d.invoices, products: r0(d.products) })),
        };
      }
    }

    const untagged = view.grid.unassigned ?? {};
    const notTagged = Object.entries(untagged).filter(([, v]) => v.amount).map(([k, v]) => ({ category: catLabel(k), amount: r0(v.amount) })).sort((a, b) => Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0)).slice(0, 5);

    const notes: string[] = [
      `${monthComplete ? "Full month" : "Month to date"}: QuickBooks through ${mdy(qboThrough) ?? "?"} (${view.asOf.basis ?? "?"} basis${view.asOf.reconciled ? ", reconciled to the P&L by Location" : ", NOT reconciled to the P&L"}); payroll paydays loaded: ${view.paydays.map((p) => mdy(p.checkDate)).join(", ") || "none"}${view.paydays.length ? ` (through pay period ending ${mdy(view.paydays[view.paydays.length - 1].periodEnd)})` : ""}; production through ${etDate(view.asOf.productionAsOf) ?? "?"}.`,
      "Budget % = the MBR budget for that line ÷ budgeted production" + (view.asOf.mbrBudgetPeriod ? ` (from the ${view.asOf.mbrBudgetPeriod} MBR)` : " (no MBR budget loaded)") + "; budgetDollarsAtThisProduction applies that ratio to production month to date. Only technician labor, chemical, fuel and vehicle repair have MBR budget ratios.",
      `Fuel always comes from Coast fuel cards ($${(r0(view.fuel.coastTotal) ?? 0).toLocaleString()} this month); QuickBooks fuel lines ($${(r0(view.fuel.qboExcluded) ?? 0).toLocaleString()}) are excluded so fuel is never double-counted.`,
      "Payroll lands on paydays (biweekly), so labor % moves in steps; chemical purchases are lumpy (bulk orders, rebates, month-end accruals), so a partial month's chemical % can swing — compare the same days of last month and the purchase dates before calling a trend.",
      "Pay is shown only as branch totals (technicians / sales / corporate & operations); never per person.",
    ];
    if (!monthComplete) notes.push("Revenue isn't booked in QuickBooks until month end; production here is Command Center route completion (PestPac).");
    const warnings: string[] = [];
    if (view.missingPaydays.length) warnings.push(`Payroll for ${view.missingPaydays.map(mdy).join(", ")} is in QuickBooks but its Paychex journal isn't uploaded — those wages can't be split by branch yet.`);
    if (view.unmatched.length) warnings.push(`${view.unmatched.length} payroll name(s) aren't matched to a branch yet; their share shows as Not tagged.`);

    return {
      period,
      periodLabel: monthLabel(period),
      monthToDate: !monthComplete,
      asOf: {
        quickbooksThrough: mdy(qboThrough),
        basis: view.asOf.basis,
        reconciledToPnl: view.asOf.reconciled,
        paydaysLoaded: view.paydays.map((p) => mdy(p.checkDate)),
        productionThrough: etDate(view.asOf.productionAsOf),
        mbrBudgetFrom: view.asOf.mbrBudgetPeriod,
      },
      warnings,
      company: {
        totalExpenses: r0(grand),
        operatingExpenses: r0(opAll),
        productionMTD: r0(t.prodAll),
        productionMonthTarget: t.targetAll ? r0(t.targetAll) : null,
        operatingRatioPct: pctOf(opAll, t.prodAll),
        categories: companyCats,
      },
      branches: branchOut,
      fuel: { source: "Coast fuel cards", coastTotal: r0(view.fuel.coastTotal), quickbooksFuelExcluded: r0(view.fuel.qboExcluded) },
      notTagged,
      focus,
      priorMonth,
      availablePeriods: periods,
      notes,
    };
  },
};

// ===========================================================================
// 2. get_route_completion — Branch Command production & completion
// ===========================================================================

async function weeklySignoff(branch: string) {
  const bw = await prisma.branchWeek.findUnique({ where: { branch_periodKey: { branch, periodKey: weekKey(new Date()) } }, select: { id: true, status: true, signedName: true, signedAt: true } }).catch(() => null);
  if (!bw) return { status: "not opened yet this week", openFindings: 0, unreviewedTechs: null, findings: [] };
  const [findings, unreviewed] = await Promise.all([
    prisma.commandFinding.findMany({ where: { branchWeekId: bw.id, requiresResponse: true, status: "open" }, orderBy: { createdAt: "asc" }, select: { severity: true, title: true, techName: true } }).catch(() => []),
    prisma.techWeek.count({ where: { branchWeekId: bw.id, reviewed: false } }).catch(() => 0),
  ]);
  return {
    status: bw.status,
    signedBy: bw.signedName ?? null,
    signedAt: bw.signedAt ? etDate(bw.signedAt) : null,
    openFindings: findings.length,
    unreviewedTechs: unreviewed,
    findings: findings.slice(0, 6).map((f) => ({ severity: f.severity, title: f.title, tech: f.techName })),
  };
}

type RouteRow = Awaited<ReturnType<typeof getBranchProductionMonth>>["routes"][number];
function routeTotals(routes: RouteRow[]) {
  const sum = (f: (r: RouteRow) => number) => routes.reduce((s, r) => s + f(r), 0);
  const scheduled = sum((r) => r.scheduledCount);
  const w = (f: (r: RouteRow) => number) => (scheduled ? sum((r) => f(r) * r.scheduledCount) / scheduled : null);
  const completionPct = scheduled ? (100 * sum((r) => r.completedCount)) / scheduled : null;
  const expectedPct = w((r) => r.expectedPct);
  return {
    scheduled,
    completed: sum((r) => r.completedCount),
    completionPct: r1(completionPct),
    expectedPctByToday: r1(expectedPct),
    paceDeltaPts: completionPct != null && expectedPct != null ? r1(completionPct - expectedPct) : null,
    projectedMonthEndPct: r1(w((r) => r.projectedPct)),
    scheduledDollars: r0(sum((r) => r.scheduledDollars)),
    completedDollars: r0(sum((r) => r.completedDollars)),
    remaining: sum((r) => r.remainingCount),
    leftBehind: sum((r) => r.leftBehindCount),
    leftBehindDollars: r0(sum((r) => r.leftBehindDollars)),
    callbacks: sum((r) => r.callbacks),
    cancellations: sum((r) => r.cancellations),
    newStarts: sum((r) => r.newStarts),
    netRouteChange: sum((r) => r.netRouteChange),
    netRouteChangeDollars: r0(sum((r) => r.netRouteChangeDollars)),
  };
}
const routeOut = (r: RouteRow) => ({
  route: r.route,
  tech: r.techName,
  completionPct: r1(r.completionPct),
  expectedPct: r1(r.expectedPct),
  paceDeltaPts: r1(r.paceDeltaPct),
  status: r.status,
  projectedPct: r1(r.projectedPct),
  scheduled: r.scheduledCount,
  remaining: r.remainingCount,
  leftBehind: r.leftBehindCount,
  leftBehindDollars: r0(r.leftBehindDollars),
  callbacks: r.callbacks,
  netRouteChangeDollars: r0(r.netRouteChangeDollars),
  ...(r.techMatched ? {} : { coverageOnly: true }),
});

async function resolveProdPeriod(branch: string, req: string | undefined) {
  const periods = await listProductionPeriods(branch);
  const cur = currentMonthKeyET();
  const pk = isPk(req) && periods.includes(req) ? req : periods.includes(cur) ? cur : periods[0] ?? null;
  return { pk, periods };
}

const getRouteCompletion: CopilotTool = {
  schema: {
    name: "get_route_completion",
    description:
      "Branch Command → Production & Completion: route completion for the month from the PestPac reports — per branch and per route: completion % vs the expected pace by today, projected month-end %, jobs left behind (count and $), remaining stops, callbacks, cancellations/new starts (net route change $), the worst routes, the top left-behind jobs, this week's Branch Command sign-off status/open findings, the prior month for comparison and (for leadership) every branch side by side. Use for 'how is completion looking?', 'which routes are behind?', 'how much is left behind at Stuart?', 'is route 12 going to finish?', 'callbacks this month'. Branch managers always get their own branch; leadership may pass a branch or 'company'. Pass `route` to drill into one route's left-behind jobs.",
    input_schema: {
      type: "object",
      properties: {
        branch: BRANCH_PARAM,
        period: { type: "string", description: "Month YYYY-MM; defaults to the current month (or the latest loaded)." },
        route: { type: "string", description: "Optional route number (or technician name) to drill into." },
      },
    },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "branch-command", "branch-command-oversight");
    if (denied) return denied;
    const { branch, forced } = scopeBranch(ctx, str(input.branch), { companyOk: ctx.allBranches });

    // Company rollup (leadership): every branch side by side + the worst routes.
    if (!branch) {
      const rows = [];
      const worst: (ReturnType<typeof routeOut> & { branch: string })[] = [];
      for (const b of BRANCHES) {
        const { pk } = await resolveProdPeriod(b.key, str(input.period));
        if (!pk) { rows.push({ branch: b.label, period: null }); continue; }
        const m = await getBranchProductionMonth(b.key, pk);
        const prior = await getBranchProductionMonth(b.key, prevPk(pk));
        rows.push({ branch: b.label, period: pk, ...routeTotals(m.routes), priorMonthFinal: prior.routes.length ? { completionPct: routeTotals(prior.routes).completionPct, leftBehind: routeTotals(prior.routes).leftBehind, callbacks: routeTotals(prior.routes).callbacks } : null, weekly: await weeklySignoff(b.key).then((w) => ({ status: w.status, openFindings: w.openFindings })) });
        for (const r of m.routes.filter((x) => x.techMatched && x.scheduledCount >= 20)) worst.push({ branch: b.label, ...routeOut(r) });
      }
      const anyPk = (rows.find((r) => r.period) as { period?: string } | undefined)?.period ?? null;
      const ups = anyPk ? (await getBranchProductionMonth(BRANCHES[0].key, anyPk)).uploads : [];
      return {
        scope: "company",
        period: anyPk,
        asOf: { productionReport: etDate(ups.find((u) => u.type === "production")?.uploadedAt), reports: ups.map((u) => ({ type: u.type, loaded: etDate(u.uploadedAt) })) },
        branches: rows,
        worstRoutesByPace: worst.sort((a, b) => (a.paceDeltaPts ?? 0) - (b.paceDeltaPts ?? 0)).slice(0, 8),
        mostLeftBehindDollars: [...worst].sort((a, b) => (b.leftBehindDollars ?? 0) - (a.leftBehindDollars ?? 0)).slice(0, 5).map((r) => ({ branch: r.branch, route: r.route, tech: r.tech, leftBehind: r.leftBehind, leftBehindDollars: r.leftBehindDollars })),
        notes: [
          "Stops = the month's service-order lines for the route, the way PestPac's dashboard counts them (completed lines from Technician Production + still-open orders from Uncommitted Orders run with Include Unposted; recurring, one-time and estimates alike; callbacks are counted separately and never against the tech). Completion = completed ÷ stops; left behind = open orders dated before the report date (with their $); remaining = open orders dated today or later. Expected % = the share of stops dated on/before the report date; pace = completion − expected (status: ahead ≥ +3, on pace ≥ −5, behind ≥ −12, else critical). Months loaded before 12/28/2026 used the Technician Schedule as the stop list.",
          "Figures are as fresh as the latest Technician Production report; a later callback/schedule report doesn't move completion forward.",
        ],
      };
    }

    const { pk, periods } = await resolveProdPeriod(branch, str(input.period));
    if (!pk) return { error: `No route-completion reports are loaded for ${branchLabel(branch)} yet.` };
    const [m, prior, weekly] = await Promise.all([getBranchProductionMonth(branch, pk), getBranchProductionMonth(branch, prevPk(pk)), weeklySignoff(branch)]);
    const prodUpload = m.uploads.find((u) => u.type === "production") ?? m.uploads[0] ?? null;

    const routeQ = str(input.route)?.replace(/^#/, "").toLowerCase();
    const routeHit = routeQ ? m.routes.find((r) => r.route.replace(/^0+(?=\d)/, "") === routeQ.replace(/^0+(?=\d)/, "") || (r.techName ?? "").toLowerCase().includes(routeQ)) : null;
    if (routeQ && !routeHit) return { error: `No route matches "${str(input.route)}" at ${branchLabel(branch)} for ${monthLabel(pk)}. Routes: ${m.routes.map((r) => `${r.route}${r.techName ? ` ${r.techName}` : ""}`).join(", ")}` };

    const jobs = await getLeftBehindJobs(branch, pk, routeHit?.route);
    const sorted = [...m.routes].sort((a, b) => a.paceDeltaPct - b.paceDeltaPct);
    const peers = ctx.allBranches
      ? await Promise.all(BRANCHES.filter((b) => b.key !== branch).map(async (b) => {
          const p = (await resolveProdPeriod(b.key, pk)).pk;
          if (p !== pk) return { branch: b.label, period: p };
          const t = routeTotals((await getBranchProductionMonth(b.key, pk)).routes);
          return { branch: b.label, completionPct: t.completionPct, paceDeltaPts: t.paceDeltaPts, leftBehindDollars: t.leftBehindDollars, callbacks: t.callbacks };
        }))
      : null;
    const priorRoute = routeHit ? prior.routes.find((r) => r.route === routeHit.route) : null;

    return {
      branch: branchLabel(branch),
      forcedToOwnBranch: forced,
      period: pk,
      periodLabel: monthLabel(pk),
      isCurrentMonth: pk === currentMonthKeyET(),
      asOf: {
        productionReport: etDate(prodUpload?.uploadedAt),
        reports: m.uploads.map((u) => ({ type: u.type, loaded: etDate(u.uploadedAt) })),
      },
      totals: routeTotals(m.routes),
      ...(routeHit
        ? { route: { ...routeOut(routeHit), scheduledDollars: r0(routeHit.scheduledDollars), completedDollars: r0(routeHit.completedDollars), cancellations: routeHit.cancellations, newStarts: routeHit.newStarts, priorMonthFinal: priorRoute ? { completionPct: r1(priorRoute.completionPct), leftBehind: priorRoute.leftBehindCount, callbacks: priorRoute.callbacks } : null } }
        : { routes: sorted.slice(0, 25).map(routeOut) }),
      leftBehindJobs: {
        open: jobs.filter((j) => j.status === "open").length,
        addressed: jobs.filter((j) => j.status !== "open").length,
        top: jobs.slice(0, routeHit ? 20 : 10).map((j) => ({ route: j.route, customer: j.customer, service: j.service, scheduled: j.scheduledDate, dollars: r0(j.dollars), status: j.status, note: clip(j.managerNote, 60) })),
      },
      priorMonth: prior.routes.length ? { period: prevPk(pk), ...routeTotals(prior.routes) } : null,
      weeklySignoff: weekly,
      peerBranches: peers,
      availablePeriods: periods.slice(0, 4),
      notes: [
        "Stops = service-order lines (completed + still open, as PestPac counts them; callbacks separate); completion = completed ÷ stops; expected % = the share of stops dated on/before the report date; paceDeltaPts = completion − expected (status: ahead ≥ +3, on pace ≥ −5, behind ≥ −12, else critical). Projected % extends current throughput to month end.",
        "Left behind = scheduled before the report date, not completed and not rescheduled; each one must be addressed (rescheduled or a plan noted) before the weekly Branch Command sign-off.",
        "Figures are as fresh as the Technician Production report date above; routes flagged coverageOnly are run by another tech's number.",
      ],
    };
  },
};

// ===========================================================================
// 3. get_cancellations — Cancellation Center + Executive · Sales & Attrition
// ===========================================================================

// Heuristic reason grouping (PestPac cancel-reason codes) so Canopy can separate
// what the branch can influence from life events. Labelled as a heuristic.
function reasonGroup(reason: string | null): "life event" | "service / price / competition" | "unspecified / other" {
  const r = (reason ?? "").toUpperCase();
  if (!r || /NO REASON|OTHER/.test(r)) return "unspecified / other";
  if (/MOV|PASSED|SOLD|REMODEL|DECEASED/.test(r)) return "life event";
  if (/UNHAPPY|VENDOR|FINANCIAL|PRICE|SERVICE|AS-NEEDED|NON RENEW|DIY|COMPET/.test(r)) return "service / price / competition";
  return "unspecified / other";
}

type CxRow = Awaited<ReturnType<typeof loadCancellations>>[number];
function agg<K extends string>(rows: CxRow[], key: (r: CxRow) => K) {
  const m = new Map<K, { value: number; services: number; accounts: Set<string> }>();
  for (const r of rows) {
    const k = key(r);
    const g = m.get(k) ?? { value: 0, services: 0, accounts: new Set<string>() };
    g.value += r.lossValue; g.services += r.lossCount; g.accounts.add(r.account);
    m.set(k, g);
  }
  return [...m.entries()].sort((a, b) => b[1].value - a[1].value);
}

async function salesAttritionMbr(branchReq: string | undefined) {
  const period = await resolvePeriod();
  if (!period) return { error: "No Monthly Board Report is loaded yet." };
  const values = await periodValues(period.id);
  const scope = branchReq && BRANCH_KEYS.has(branchReq) ? branchReq : "company";
  const line = (k: string, s: string) => { const mo = cell(values, k, s as never, "month"), y = cell(values, k, s as never, "ytd"); return { month: { actual: r0(mo.actual), budget: r0(mo.budget) }, ytd: { actual: r0(y.actual), budget: r0(y.budget) } }; };
  const scopes = ["company", ...BRANCHES.map((b) => b.key)];
  const ns = await trend("new_sales", scope as never, "month");
  const at = await trend("attrition", scope as never, "month");
  return {
    source: "Monthly Board Report (MBR)",
    period: period.label,
    byScope: scopes.map((s) => {
      const n = line("new_sales", s), a = line("attrition", s);
      return { scope: s === "company" ? "Company" : branchLabel(s), newSales: n, cancellations: a, netBookGrowthMonth: n.month.actual != null && a.month.actual != null ? r0(n.month.actual - a.month.actual) : null, attritionRatePct: r1(cell(values, "attrition_rate", s as never, "month").actual) };
    }),
    monthlyTrend: { scope: scope === "company" ? "Company" : branchLabel(scope), months: ns.map((p) => ({ month: p.label, newSales: r0(p.actual), cancellations: r0(at.find((a) => a.year === p.year && a.month === p.month)?.actual ?? null) })).slice(-6) },
  };
}

const getCancellations: CopilotTool = {
  schema: {
    name: "get_cancellations",
    description:
      "Cancellation Center (PestPac Gain & Loss + Service Setup List): cancelled services for a month — lost value and count by branch, route/technician, cancel reason (grouped into life events vs service/price/competition), division and service, first-year cancellations, whole-account losses, the largest losses, budget and budget-to-date pace, the year's month-by-month actual vs budget trend, the prior month, and the official MBR cancellations when posted. Use for 'how are cancellations this month?', 'why are we losing customers in Orlando?', 'which route has the most cancellations?', 'are we over the cancellation budget?'. view='sales_attrition' returns the Executive Sales & Attrition MBR view (new sales vs cancellations, net book growth by branch and trend). Branch managers and service advisors are pinned to their branch.",
    input_schema: {
      type: "object",
      properties: {
        branch: BRANCH_PARAM,
        period: { type: "string", description: "Month YYYY-MM; defaults to the latest month loaded." },
        view: { type: "string", enum: ["detail", "sales_attrition"], description: "detail (default) = Cancellation Center; sales_attrition = Executive MBR new sales vs cancellations." },
      },
    },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "cancellations", "sales-attrition");
    if (denied) return denied;
    const canDetail = ctx.superadmin || hasAccess(ctx.grants, "cancellations");
    const canMbr = (ctx.superadmin || hasAccess(ctx.grants, "sales-attrition")) && (ctx.canExec || canManageSales(ctx.user));
    const view = str(input.view) === "sales_attrition" || !canDetail ? "sales_attrition" : "detail";
    if (view === "sales_attrition") {
      if (!canMbr) return { error: "The Sales & Attrition view is for leadership and the Sales Director; you can see the Cancellation Center detail instead." };
      return salesAttritionMbr(str(input.branch)?.toLowerCase());
    }

    // Pinning: exactly as the page — branch-locked managers to their branch; a
    // service advisor with no login branch to their employee profile's branch.
    let locked: string | null = branchLocked(ctx.user) ? ctx.user.branch : null;
    if (!locked && isServiceAdvisor(ctx.user) && ctx.user.employeeId) {
      locked = branchKeyOf((await prisma.employee.findUnique({ where: { id: ctx.user.employeeId }, select: { branch: true } }))?.branch);
    }
    const reqB = str(input.branch)?.toLowerCase();
    const scopeKey = locked ?? (reqB && BRANCH_KEYS.has(reqB) ? reqB : null);

    const months = await listCancellationMonths();
    if (!months.length) return { error: "No cancellation reports are loaded yet (an admin uploads the PestPac Gain & Loss Report in the Cancellation Center)." };
    const reqP = str(input.period);
    const month = months.find((m) => m.periodKey === reqP) ?? months[0];
    const pk = month.periodKey;
    const lastDay = new Date(Number(pk.slice(0, 4)), Number(pk.slice(5, 7)), 0).getDate();
    const throughDay = Number(month.endDate.slice(8, 10));
    const isMtd = throughDay < lastDay;
    const frac = Math.min(1, throughDay / lastDay);

    const [rows, reasons, budgets, mbr] = await Promise.all([loadCancellations([pk], scopeKey), setupsLoadedFor(pk), cancellationBudgetByBranch(pk), mbrAttritionFor(pk)]);
    const total = rows.reduce((s, r) => s + r.lossValue, 0);
    const services = rows.reduce((s, r) => s + r.lossCount, 0);
    const accounts = new Set(rows.map((r) => r.account));
    const budget = scopeKey ? budgets.get(scopeKey) ?? null : BRANCHES.every((b) => budgets.has(b.key)) ? BRANCHES.reduce((s, b) => s + (budgets.get(b.key) ?? 0), 0) : null;
    const share = (v: number) => pctOf(v, total, 0);

    const byBranch = scopeKey ? null : agg(rows, (r) => r.branch).map(([b, g]) => { const bud = budgets.get(b) ?? null; return { branch: branchLabel(b), lostValue: r0(g.value), services: g.services, budget: r0(bud), budgetToDate: r0(bud != null ? bud * frac : null), pctOfBudgetToDate: bud ? pctOf(g.value, bud * frac, 0) : null }; });
    const byRoute = agg(rows, (r) => `${r.branch}|${r.route}` as string).slice(0, 8).map(([k, g]) => { const [b, rt] = k.split("|"); const tech = rows.find((r) => r.branch === b && r.route === rt)?.techName ?? null; return { branch: branchLabel(b), route: rt, tech, lostValue: r0(g.value), services: g.services, sharePct: share(g.value) }; });
    const byReason = reasons ? agg(rows, (r) => r.reason || "(none)").slice(0, 8).map(([k, g]) => ({ reason: k, group: reasonGroup(k === "(none)" ? null : k), lostValue: r0(g.value), services: g.services, sharePct: share(g.value) })) : null;
    const groups = reasons ? agg(rows, (r) => reasonGroup(r.reason)).map(([k, g]) => ({ group: k, lostValue: r0(g.value), services: g.services, sharePct: share(g.value) })) : null;
    const byDivision = agg(rows, (r) => DIVISION_LABELS[r.division as Division] ?? r.division).slice(0, 6).map(([k, g]) => ({ division: k, lostValue: r0(g.value), services: g.services, sharePct: share(g.value) }));
    const byService = agg(rows, (r) => r.serviceCode).slice(0, 6).map(([k, g]) => ({ service: k, lostValue: r0(g.value), services: g.services }));
    const svcPerAcct = new Map<string, number>();
    for (const r of rows) svcPerAcct.set(r.account, (svcPerAcct.get(r.account) ?? 0) + 1);
    const multi = rows.filter((r) => (svcPerAcct.get(r.account) ?? 0) >= 2);
    const firstYear = reasons ? rows.filter((r) => r.serviceStart && (Date.parse(`${month.endDate}T12:00:00Z`) - Date.parse(`${r.serviceStart}T12:00:00Z`)) / (365.25 * 864e5) < 1) : [];

    // Prior month (same pinning) for comparison.
    const priorM = months.find((m) => m.periodKey < pk) ?? null;
    let priorMonth: Record<string, unknown> | null = null;
    if (priorM) {
      const pr = await loadCancellations([priorM.periodKey], scopeKey);
      const pTotal = pr.reduce((s, r) => s + r.lossValue, 0);
      priorMonth = {
        period: priorM.periodKey,
        window: `${mdy(priorM.startDate)}–${mdy(priorM.endDate)}`,
        lostValue: r0(pTotal),
        services: pr.reduce((s, r) => s + r.lossCount, 0),
        topReasons: agg(pr, (r) => r.reason || "(none)").slice(0, 4).map(([k, g]) => ({ reason: k, lostValue: r0(g.value) })),
        note: "Compare windows: the prior month may cover more (or fewer) days than this one.",
      };
    }
    const year = Number(pk.slice(0, 4));
    const yearPts = (await cancellationBudgetYear(scopeKey ?? "company", year)).filter((p) => p.actual != null || p.budget != null).filter((p) => p.m <= Number(pk.slice(5, 7)));

    return {
      scope: scopeKey ? branchLabel(scopeKey) : "All branches",
      pinnedToBranch: !!locked,
      period: pk,
      periodLabel: monthLabel(pk),
      window: `${mdy(month.startDate)}–${mdy(month.endDate)}${isMtd ? " (month to date)" : ""}`,
      sources: { gainLoss: `${month.fileName} (loaded ${etDate(month.createdAt)})`, reasons: reasons ? `Service Setup List, cancel dates through ${mdy(reasons.endDate)}` : "No Service Setup List loaded — no reasons" },
      totals: { lostValue: r0(total), services, accounts: accounts.size },
      budget: { month: r0(budget), toDate: r0(budget != null ? budget * frac : null), pctOfBudgetToDate: budget ? pctOf(total, budget * frac, 0) : null, note: "Budget = the Branch KPI workbook's monthly cancellations target (lower is better); to-date is pro-rated by days while the month is open." },
      mbrCancellationsMonth: mbr.size ? r0(mbr.get(scopeKey ?? "company") ?? null) : null,
      byBranch,
      byRoute,
      reasonGroups: groups,
      byReason,
      byDivision,
      byService,
      wholeAccountLosses: { accounts: new Set(multi.map((r) => r.account)).size, lostValue: r0(multi.reduce((s, r) => s + r.lossValue, 0)) },
      firstYearCancellations: reasons ? { services: firstYear.length, lostValue: r0(firstYear.reduce((s, r) => s + r.lossValue, 0)) } : null,
      largestLosses: rows.slice(0, 5).map((r) => ({ customer: r.customer, branch: branchLabel(r.branch), route: r.route, service: r.serviceCode, lostValue: r0(r.lossValue), reason: r.reason })),
      yearTrend: yearPts.map((p) => ({ month: p.label, actual: r0(p.actual), budget: r0(p.budget), source: p.source, ...(p.source === "upload" && p.throughDay ? { throughDay: p.throughDay } : {}) })),
      priorMonth,
      notes: [
        "Lost value is the Gain & Loss report's Loss Value; the technician is the route holder. Neither report carries each cancellation's date.",
        "Reason groups are a heuristic over PestPac cancel codes (life event = moving/passed/sold/remodel; service/price/competition = unhappy/new vendor/financial/as-needed/non-renew); OTHER-CSR and NO REASON are unspecified — a high unspecified share is itself a coaching point for CSR reason capture.",
        "yearTrend uses the official MBR cancellations when posted, else this center's upload (month to date while open).",
      ],
    };
  },
};

// ===========================================================================
// 4. get_inventory — Inventory dashboard, reports, stock, counts, alerts, activity
// ===========================================================================

type WhScope = { warehouseId: string | undefined; label: string; forced: boolean; warehouses: { id: string; name: string }[] };

/** Warehouse scope, branch-locked exactly as the Inventory dashboard / Reports. */
async function scopeWarehouse(ctx: ToolContext, branchReq: string | undefined): Promise<WhScope> {
  const all = await prisma.warehouse.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  if (!ctx.allBranches) {
    const b = (ctx.branch ?? "").toLowerCase();
    const wh = all.find((w) => w.id === ctx.user.warehouseId) ?? (b ? all.find((w) => w.name.toLowerCase().includes(b)) : undefined);
    // Never fall through to company-wide for a branch-locked principal.
    return { warehouseId: wh?.id ?? "__none__", label: wh?.name ?? "your branch", forced: true, warehouses: wh ? [wh] : [] };
  }
  const req = (branchReq ?? "").trim().toLowerCase();
  const key = req && req !== "company" ? branchKeyOf(req) : null;
  const wh = key ? all.find((w) => w.name.toLowerCase().includes(key)) : undefined;
  return { warehouseId: wh?.id, label: wh?.name ?? "All branches", forced: false, warehouses: wh ? [wh] : all };
}

/** Inventory alerts carry no warehouse; a branch-locked manager only gets alerts that
 *  don't name another warehouse (dashboard rule: never other branches' inventory). */
async function alertsInScope(sc: WhScope, take: number) {
  const rows = await prisma.alert.findMany({ where: { status: { in: ["open", "acknowledged"] }, type: { in: [...INVENTORY_ALERT_TYPES] } }, orderBy: { createdAt: "desc" }, take: sc.forced ? 200 : take, include: { product: { select: { name: true } } } });
  if (!sc.forced) return rows;
  const others = (await prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true } })).filter((w) => w.id !== sc.warehouseId).map((w) => w.name.replace(/\s*\(.*\)$/, "").toLowerCase());
  return rows.filter((a) => !others.some((o) => a.message.toLowerCase().includes(o))).slice(0, take);
}

/** Window from/to (default: this month to now) + the equal-length window before it. */
function windows(input: Record<string, unknown>) {
  const now = new Date();
  let from = parseDay(input.from, false);
  let to = parseDay(input.to, true);
  let thisMonth = false;
  if (!from && !to) { from = new Date(now.getFullYear(), now.getMonth(), 1); to = now; thisMonth = true; }
  if (!from) from = new Date(to!.getFullYear(), to!.getMonth(), 1);
  if (!to) to = now;
  // Prior window: for "this month to date" → last month's same days; else the same length immediately before.
  // Prior window: "this month to date" → last month's same days; whole calendar
  // month(s) → the same number of months before; otherwise the same length before.
  const wholeMonths = from.getDate() === 1 && new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getDate() === 1
    ? (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + 1
    : 0;
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 864e5));
  const prior = thisMonth
    ? { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), new Date(now.getFullYear(), now.getMonth(), 0).getDate()), 23, 59, 59, 999) }
    : wholeMonths
      ? { from: new Date(from.getFullYear(), from.getMonth() - wholeMonths, 1), to: new Date(from.getTime() - 1) }
      : { from: new Date(from.getFullYear(), from.getMonth(), from.getDate() - days), to: new Date(from.getTime() - 1) };
  return { from, to, prior, label: `${ymd(from)} to ${ymd(to)}`, priorLabel: `${ymd(prior.from)} to ${ymd(prior.to)}` };
}

async function findProductIds(q: string | undefined): Promise<{ ids: string[]; names: string[] } | null> {
  if (!q) return null;
  const s = q.toLowerCase();
  const ps = await prisma.product.findMany({ select: { id: true, name: true, distributorSku: true, barcode: true } });
  const hits = ps.filter((p) => p.name.toLowerCase().includes(s) || (p.distributorSku ?? "").toLowerCase() === s || (p.barcode ?? "") === q);
  return { ids: hits.map((p) => p.id), names: hits.map((p) => p.name) };
}

const INV_MODES = ["overview", "on_hand", "purchases", "dispersals", "alerts_reorder", "activity"] as const;
type InvMode = (typeof INV_MODES)[number];
const MODE_ITEMS: Record<InvMode, string[]> = {
  overview: ["dashboard", "reports"],
  on_hand: ["stock", "stock-count", "reports", "dashboard"],
  purchases: ["reports", "check-in", "dashboard"],
  dispersals: ["reports", "check-out", "technicians", "dashboard"],
  alerts_reorder: ["alerts", "dashboard"],
  activity: ["history", "reconcile", "check-in", "check-out", "stock-count"],
};

const getInventory: CopilotTool = {
  schema: {
    name: "get_inventory",
    description:
      "Inventory (chemical & materials stock) — the Inventory Dashboard, Reports, Stock, Stock Count, Check-In/Check-Out history, Reconcile and Alerts. Modes: " +
      "overview = spend by branch this period vs the prior period, spend by chemical category, top products, technician usage, on-hand value, open alerts and low-stock count; " +
      "on_hand = current on-hand by product per warehouse with $ value (filter by product text or category) — 'how much Termidor do we have?'; " +
      "purchases = Check-In purchases from distributor invoices by distributor / chemical category / branch / month vs the prior period (optional tax & freight) — 'what did we spend at SiteOne this month?'; " +
      "dispersals = Check-Out usage by technician and product with peer comparison (median, ×median) vs the prior period and technicians with no check-outs — 'is anyone using far more than peers?'; " +
      "alerts_reorder = open inventory alerts (price increases, duplicate invoices, negative stock, quantity spikes, savings) + low-stock/reorder-due products with days of cover; " +
      "activity = recent receipts, check-outs (incl. voids), reversals, adjustments and physical-count variances, invoices awaiting check-in confirmation and stock-count coverage. " +
      "Default window is this month to date (prior = last month's same days); pass from/to (YYYY-MM-DD) for another window. Branch managers always see their own warehouse.",
    input_schema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: [...INV_MODES], description: "Which view (default overview)." },
        branch: BRANCH_PARAM,
        from: { type: "string", description: "Window start YYYY-MM-DD (purchases/dispersals/overview/activity)." },
        to: { type: "string", description: "Window end YYYY-MM-DD." },
        product: { type: "string", description: "Product name text / SKU / barcode filter." },
        category: { type: "string", description: "Product category filter (e.g. Termiticide, Insecticide, Herbicide, Fertilizer, Rodenticide)." },
        technician: { type: "string", description: "Technician name filter (dispersals)." },
        distributor: { type: "string", description: "Distributor filter (purchases), e.g. SiteOne, Target Specialty." },
        includeTaxFreight: { type: "boolean", description: "Purchases: add invoice sales tax + freight (ignored with a product/category filter)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const modeReq = str(input.mode) as InvMode | undefined;
    const mode: InvMode = modeReq && INV_MODES.includes(modeReq) ? modeReq : "overview";
    const denied = gate(ctx, ...MODE_ITEMS[mode]);
    if (denied) return denied;
    if (ctx.user.boardObserver && !ctx.superadmin) return { error: "Inventory screens aren't part of the board observer view." };

    const sc = await scopeWarehouse(ctx, str(input.branch));
    const whName = new Map(sc.warehouses.map((w) => [w.id, w.name]));
    const inScope = (id: string) => !sc.warehouseId || id === sc.warehouseId;
    const w = windows(input);
    const cost = await productCostMap();
    const prodQ = await findProductIds(str(input.product));
    const category = str(input.category);
    const base = { mode, scope: sc.label, forcedToOwnBranch: sc.forced, window: w.label, priorWindow: w.priorLabel };
    if (prodQ && prodQ.ids.length === 0) return { ...base, error: `No product matches "${str(input.product)}".` };
    const oneProduct = prodQ && prodQ.ids.length === 1 ? prodQ.ids[0] : undefined;

    if (mode === "overview") {
      const [spend, spendPrior, cats, catsPrior, topP, techs, ohCat, alertsOpen, reorder] = await Promise.all([
        purchasedDollarsByWarehouse(w.from, w.to),
        purchasedDollarsByWarehouse(w.prior.from, w.prior.to),
        spendByCategory(w.from, w.to, sc.warehouseId),
        spendByCategory(w.prior.from, w.prior.to, sc.warehouseId),
        topProductsBySpend(w.from, w.to, 8, sc.warehouseId),
        dispersalsDetail({ from: w.from, to: w.to, warehouseId: sc.warehouseId }, cost),
        onHandValueByCategory(cost, sc.warehouseId),
        alertsInScope(sc, 50).then((a) => a.filter((x) => x.status === "open").length),
        computeReorderFindings(),
      ]);
      const priorCat = new Map(catsPrior.map((c) => [c.key, c.value]));
      const techVals = techs.byTech.filter((t) => t.technicianId).map((t) => t.value);
      const med = median(techVals);
      return {
        ...base,
        spendByBranch: sc.warehouses.map((x) => ({ warehouse: x.name, spend: r0(spend.get(x.id) ?? 0), priorWindow: r0(spendPrior.get(x.id) ?? 0) })),
        spendTotal: r0(sc.warehouses.reduce((s, x) => s + (spend.get(x.id) ?? 0), 0)),
        spendTotalPrior: r0(sc.warehouses.reduce((s, x) => s + (spendPrior.get(x.id) ?? 0), 0)),
        spendByCategory: cats.slice(0, 8).map((c) => ({ category: c.label, spend: r0(c.value), priorWindow: r0(priorCat.get(c.key) ?? 0) })),
        topProductsBySpend: topP.map((p) => ({ product: p.label, spend: r0(p.value), qty: r1(p.qty) })),
        technicianUsage: { dispersedValue: r0(techs.totalValue), technicians: techVals.length, medianValue: r0(med), top: techs.byTech.slice(0, 6).map((t) => ({ technician: t.technician, value: r0(t.value), checkoutLines: t.lines, xMedian: med ? r1(t.value / med) : null })) },
        onHand: { value: r0(ohCat.reduce((s, c) => s + c.value, 0)), byCategory: ohCat.slice(0, 6).map((c) => ({ category: c.label, value: r0(c.value) })) },
        openInventoryAlerts: alertsOpen,
        lowStock: { count: reorder.filter((f) => inScope(f.warehouseId)).length, critical: reorder.filter((f) => inScope(f.warehouseId) && f.severity === "critical").length },
        notes: ["Spend = confirmed distributor invoices (Check-In) by invoice date, products only (no tax/freight). Dispersed value = check-out units × latest known unit cost. On-hand = SUM of all stock movements (always current, not windowed). The dashboard's spend budgets are placeholders, so no budget comparison is given."],
      };
    }

    if (mode === "on_hand") {
      const snap = await onHandSnapshot({ warehouseId: sc.warehouseId, category, productId: oneProduct }, cost);
      let rows = snap.rows;
      if (prodQ && !oneProduct) { const ids = new Set(prodQ.ids); rows = rows.filter((r) => ids.has(r.productId)); }
      const negatives = rows.filter((r) => Object.entries(r.byWarehouse).some(([wid, q]) => inScope(wid) && q < -1e-6));
      const show = [...rows].sort((a, b) => b.totalValue - a.totalValue).slice(0, prodQ ? 15 : 20);
      return {
        ...base,
        window: undefined, priorWindow: undefined,
        asOf: etDate(snap.asOf),
        productsOnHand: rows.length,
        totalValue: r0(rows.reduce((s, r) => s + r.totalValue, 0)),
        byWarehouse: sc.warehouses.map((x) => ({
          warehouse: x.name,
          units: r1(rows.reduce((s2, r) => s2 + (r.byWarehouse[x.id] ?? 0), 0)),
          value: r0(rows.reduce((s2, r) => s2 + (r.byWarehouse[x.id] ?? 0) * r.unitCost, 0)),
        })),
        products: show.map((r) => ({
          product: r.name, category: r.category, unit: r.unit, totalQty: r1(r.totalQty), value: r0(r.totalValue),
          ...(ctx.superadmin ? { unitCost: round(r.unitCost, 2) } : {}),
          byWarehouse: Object.fromEntries(Object.entries(r.byWarehouse).filter(([wid]) => whName.has(wid)).map(([wid, q]) => [whName.get(wid)!, r1(q)])),
        })),
        truncated: rows.length > show.length,
        negativeOnHand: negatives.slice(0, 8).map((r) => r.name),
        notes: ["On-hand = SUM(quantity) of every stock movement (check-in +, check-out −, adjustments ±). Negative on-hand means check-outs were logged before stock was received or counted — a reconcile item. Value = qty × latest known unit cost."],
      };
    }

    if (mode === "purchases") {
      const f: ReportFilters = { from: w.from, to: w.to, warehouseId: sc.warehouseId, category, productId: oneProduct, distributor: str(input.distributor) };
      const tf = input.includeTaxFreight === true;
      const [rep, prior] = await Promise.all([purchasesReport(f, tf), purchasesReport({ ...f, from: w.prior.from, to: w.prior.to }, tf)]);
      const priorCat = new Map(prior.byCategory.map((c) => [c.category, c.total]));
      const priorDist = new Map(prior.byDistributor.map((d) => [d.key, d.total]));
      const byProduct = new Map<string, { value: number; qty: number; unit: string | null }>();
      for (const g of rep.invoices) for (const l of g.lines) { const p = byProduct.get(l.product) ?? { value: 0, qty: 0, unit: l.unit }; p.value += l.lineTotal; p.qty += l.qty; byProduct.set(l.product, p); }
      return {
        ...base,
        includeTaxFreight: rep.includeTaxFreight,
        ...(rep.taxFreightBlocked && tf ? { taxFreightNote: "Tax & freight are on the invoice header, so they can't be applied with a product/category filter." } : {}),
        totals: { products: r0(rep.productTotal), taxFreight: r0(rep.taxFreightTotal), total: r0(rep.total), invoices: rep.invoices.length, priorWindowTotal: r0(prior.total), changePct: prior.total ? pctOf(rep.total - prior.total, prior.total, 0) : null },
        byBranch: rep.branchTotals.map((b) => ({ warehouse: b.warehouseName, total: r0(b.total), priorWindow: r0(prior.branchTotals.find((p) => p.warehouseId === b.warehouseId)?.total ?? 0) })),
        byDistributor: rep.byDistributor.slice(0, 8).map((d) => ({ distributor: d.label, invoices: d.invoices, total: r0(d.total), priorWindow: r0(priorDist.get(d.key) ?? 0) })),
        byCategory: rep.byCategory.slice(0, 10).map((c) => ({ category: c.category, total: r0(c.total), priorWindow: r0(priorCat.get(c.category) ?? 0) })),
        byMonth: rep.byMonth.map((m) => ({ month: m.label, total: r0(m.total) })),
        topProducts: [...byProduct.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 10).map(([name, p]) => ({ product: name, qty: r1(p.qty), unit: p.unit, total: r0(p.value) })),
        recentInvoices: [...rep.invoices].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 8).map((g) => ({ date: ymd(g.date), distributor: g.distributor, invoice: g.invoiceNumber, warehouse: g.warehouseName, subtotal: r0(g.subtotal) })),
        notes: ["Purchases = confirmed distributor invoices (Check-In) by invoice date, net of receipts reversed in Reconcile. Unmatched = invoice lines not matched to a catalog product."],
      };
    }

    if (mode === "dispersals") {
      let technicianId: string | undefined;
      const techQ = str(input.technician);
      if (techQ) {
        const ts = await prisma.technician.findMany({ where: sc.warehouseId ? { homeWarehouseId: sc.warehouseId } : {}, select: { id: true, name: true } });
        const hit = ts.filter((t) => t.name.toLowerCase().includes(techQ.toLowerCase()));
        if (!hit.length) return { ...base, error: `No technician in scope matches "${techQ}".` };
        if (hit.length > 1) return { ...base, ambiguous: hit.slice(0, 8).map((t) => t.name) };
        technicianId = hit[0].id;
      }
      const f: ReportFilters = { from: w.from, to: w.to, warehouseId: sc.warehouseId, category, productId: oneProduct, technicianId };
      const [cur, prior] = await Promise.all([dispersalsDetail(f, cost), dispersalsDetail({ ...f, from: w.prior.from, to: w.prior.to }, cost)]);
      const priorTech = new Map(prior.byTech.map((t) => [t.technicianId ?? "", t.value]));
      // Peer median always over every technician in scope (even when one tech is asked about).
      const peers = technicianId ? await dispersalsDetail({ ...f, technicianId: undefined }, cost) : cur;
      const vals = peers.byTech.filter((t) => t.technicianId).map((t) => t.value);
      const med = median(vals);
      const byProduct = new Map<string, { units: number; value: number; unit: string | null }>();
      for (const l of cur.lines) { const p = byProduct.get(l.product) ?? { units: 0, value: 0, unit: l.unit }; p.units += l.qty; p.value += l.value; byProduct.set(l.product, p); }
      const active = await prisma.technician.findMany({ where: { active: true, role: "Technician", ...(sc.warehouseId ? { homeWarehouseId: sc.warehouseId } : {}) }, select: { id: true, name: true } });
      const withUse = new Set(cur.byTech.map((t) => t.technicianId));
      return {
        ...base,
        totals: { units: r1(cur.totalUnits), value: r0(cur.totalValue), lines: cur.lines.length, priorWindowValue: r0(prior.totalValue), changePct: prior.totalValue ? pctOf(cur.totalValue - prior.totalValue, prior.totalValue, 0) : null },
        technicians: { count: vals.length, medianValue: r0(med) },
        byTechnician: cur.byTech.slice(0, 15).map((t) => ({ technician: t.technician, value: r0(t.value), units: r1(t.units), lines: t.lines, priorWindow: r0(priorTech.get(t.technicianId ?? "") ?? 0), xMedian: med && t.technicianId ? r1(t.value / med) : null, ...(med && t.value > 2 * med && vals.length >= 3 ? { flag: "over 2× peer median" } : {}) })),
        byProduct: [...byProduct.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 10).map(([name, p]) => ({ product: name, units: r1(p.units), unit: p.unit, value: r0(p.value) })),
        activeTechniciansWithNoCheckouts: technicianId ? undefined : active.filter((t) => !withUse.has(t.id)).map((t) => t.name).slice(0, 15),
        notes: ["Dispersals = check-outs to technicians' trucks (not per-stop usage — we never track what's applied at a customer site). Value = units × latest known unit cost. A tech far above the median may run a bigger route or more termite/lawn work — compare with route production before concluding misuse."],
      };
    }

    if (mode === "alerts_reorder") {
      // The /alerts page is company-wide (branch-locked managers are sent to My Branch,
      // whose feed carries their branch's items); low stock is scoped to the warehouse.
      const [alerts, detail] = await Promise.all([alertsInScope(sc, 20), computeReorderDetail()]);
      const reorder = detail.findings;
      const low = reorder.filter((f) => inScope(f.warehouseId));
      const whNames = new Set(sc.warehouses.filter((x) => inScope(x.id)).map((x) => x.name));
      const notFlagged = detail.skipped.filter((x) => whNames.has(x.warehouseName));
      return {
        ...base,
        window: undefined, priorWindow: undefined,
        openAlerts: alerts.map((a) => ({ type: a.type, severity: a.severity, status: a.status, message: clip(a.message, 160), product: a.product?.name ?? null, created: etDate(a.createdAt) })),
        alertCountsByType: Object.fromEntries(INVENTORY_ALERT_TYPES.map((t) => [t, alerts.filter((a) => a.type === t).length]).filter(([, n]) => n)),
        lowStock: low.slice(0, 15).map((f) => ({ product: f.productName, warehouse: f.warehouseName, onHand: r1(f.onHand), unit: f.unit, usagePer30Days: r1(f.runRate30), daysOfCover: r0(f.coverDays), typicalReorderEveryDays: r0(f.cadenceDays), typicalReorderQty: r1(f.reorderQty), severity: f.severity, outOfStock: f.outOfStock, claudeReview: f.aiNote ?? null })),
        lowStockTotal: low.length,
        // Why stocked items were NOT flagged (equipment, no steady usage, bought to order, enough cover, marked not needed, Claude review).
        notFlagged: { count: notFlagged.length, sample: notFlagged.slice(0, 25).map((x) => ({ product: x.productName, warehouse: x.warehouseName, reason: x.reason })) },
        notes: ["Reorder rules (COO 2026-12-31): only consumables (chemicals, fertilizers, baits, rodent supplies — never equipment, tools, PPE, oil); needs steady technician use (3+ days of check-outs in 90 days, 1+ unit/30d) and a real buying pattern (2+ receipts in a year, last within 180 days); bought-to-order items (70%+ handed out within 3 days of arriving) are skipped; flagged only when out of stock or ≤ 14 days of cover. Managers can mark items 'Not needed here' (90 days) and a nightly Claude review of the real buying/usage history can suppress weak suggestions — it never adds any. Use notFlagged to explain why something isn't on the list."],
      };
    }

    // activity
    const whereWin = { createdAt: { gte: w.from, lte: w.to }, ...(sc.warehouseId ? { warehouseId: sc.warehouseId } : {}) };
    const [moves, checkouts, parsedInv, counted, onHandRows] = await Promise.all([
      prisma.stockMovement.findMany({ where: whereWin, orderBy: { createdAt: "desc" }, select: { type: true, quantity: true, reason: true, productId: true, warehouseId: true, reversalOfId: true, createdAt: true, product: { select: { name: true, unitOfMeasure: true } }, user: { select: { name: true } }, reversedBy: { select: { id: true } } } }),
      prisma.checkout.findMany({ where: whereWin, select: { status: true, voidReason: true, createdAt: true, technician: { select: { name: true } }, _count: { select: { lines: true } } } }),
      prisma.invoice.findMany({ where: { status: { not: "confirmed" }, ...(sc.warehouseId ? { warehouseId: sc.warehouseId } : {}) }, select: { distributor: true, invoiceNumber: true, invoiceDate: true, createdAt: true, warehouse: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 10 }),
      countedProductIdsByWarehouse(sc.warehouseId),
      prisma.stockMovement.groupBy({ by: ["warehouseId", "productId"], where: sc.warehouseId ? { warehouseId: sc.warehouseId } : {}, _sum: { quantity: true } }),
    ]);
    const counts = { check_in: 0, check_out: 0, adjustment: 0, reversals: 0 } as Record<string, number>;
    for (const m of moves) { counts[m.type] = (counts[m.type] ?? 0) + 1; if (m.reversalOfId) counts.reversals++; }
    const adjustments = moves.filter((m) => m.type === "adjustment" && !m.reversalOfId && !(m.reason ?? "").startsWith(BASELINE_REASON_PREFIX));
    const countAdj = adjustments.filter((m) => isCountReason(m.reason));
    const otherAdj = adjustments.filter((m) => !isCountReason(m.reason));
    const uncounted = onHandRows.filter((r) => (r._sum.quantity ?? 0) > 0 && !(counted.get(r.warehouseId)?.has(r.productId)));
    return {
      ...base,
      movements: counts,
      receipts: { lines: counts.check_in, note: "check_in movements from confirmed invoices (see purchases mode for $)." },
      checkouts: {
        submitted: checkouts.filter((c) => c.status === "SUBMITTED").length,
        voided: checkouts.filter((c) => c.status === "VOIDED").length,
        voids: checkouts.filter((c) => c.status === "VOIDED").slice(0, 5).map((c) => ({ date: etDate(c.createdAt), technician: c.technician.name, reason: clip(c.voidReason, 80) })),
      },
      reversals: moves.filter((m) => m.reversalOfId).slice(0, 6).map((m) => ({ date: etDate(m.createdAt), type: m.type, product: m.product.name, qty: r1(m.quantity), by: m.user?.name ?? null, reason: clip(m.reason, 80) })),
      physicalCountVariances: countAdj.sort((a, b) => Math.abs(b.quantity * (cost.get(b.productId) ?? 0)) - Math.abs(a.quantity * (cost.get(a.productId) ?? 0))).slice(0, 8).map((m) => ({ date: etDate(m.createdAt), product: m.product.name, varianceQty: r1(m.quantity), unit: uomLabel(m.product.unitOfMeasure), varianceValue: r0(m.quantity * (cost.get(m.productId) ?? 0)), by: m.user?.name ?? null })),
      otherAdjustments: otherAdj.slice(0, 8).map((m) => ({ date: etDate(m.createdAt), product: m.product.name, qty: r1(m.quantity), reason: clip(m.reason, 80), by: m.user?.name ?? null, reversed: !!m.reversedBy })),
      invoicesAwaitingConfirmation: parsedInv.map((i) => ({ distributor: i.distributor, invoice: i.invoiceNumber, invoiceDate: ymd(i.invoiceDate), warehouse: i.warehouse.name, uploaded: etDate(i.createdAt) })),
      stockCountCoverage: { productsOnHand: onHandRows.filter((r) => (r._sum.quantity ?? 0) > 0).length, notYetCountedOrReceived: uncounted.length },
      notes: ["Nothing is ever deleted: corrections are reversals (an offsetting movement) or adjustments, so this is the audit trail. Physical-count variances are the count adjustments (counted − system). 'Not yet counted' = on hand at a warehouse with no physical count, go-live baseline or invoice receipt there."],
    };
  },
};

// ===========================================================================
// 5. get_product — Product Profile / catalog lookup
// ===========================================================================

const getProduct: CopilotTool = {
  schema: {
    name: "get_product",
    description:
      "Look up a catalog product (Product Profile): what it is (line of service, category, form, manufacturer, active ingredient, target pest, EPA reg. no., unit / case packaging, SKU, barcodes), whether it's approved/confirmed for check-out, label photos, on-hand at every warehouse, recent movements, 30/90-day usage, last receipt and any low-stock flag. Pass a name, SKU or barcode. With no query, returns catalog health (products needing confirmation, without label photos, without EPA numbers, photos waiting to be matched in the Photo Catalog). Use for 'do we carry Alpine WSG?', 'what's the EPA number for Termidor SC?', 'where do we have Demand CS?', 'is X approved to check out?'.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Product name text, distributor SKU, barcode or EPA registration number." },
      },
    },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "product-profile", "stock", "catalog", "labels", "photo-catalog", "products", "dashboard");
    if (denied) return denied;
    const q = str(input.query);
    if (!q) {
      const [active, unconfirmed, offCatalog, noEpa, withPhotos, pendingPhotos] = await Promise.all([
        prisma.product.count({ where: { active: true } }),
        prisma.product.count({ where: { active: true, confirmed: false } }),
        prisma.product.count({ where: { active: true, approved: false } }),
        prisma.product.count({ where: { active: true, epaRegNumber: null } }),
        prisma.productPhoto.findMany({ where: { status: "assigned", productId: { not: null } }, distinct: ["productId"], select: { productId: true } }).catch(() => []),
        pendingPhotoCount().catch(() => 0),
      ]);
      return {
        catalog: { activeProducts: active, awaitingConfirmation: unconfirmed, offCatalog, missingEpaRegNumber: noEpa, withLabelPhoto: withPhotos.length, withoutLabelPhoto: Math.max(0, active - withPhotos.length), photosWaitingToBeMatched: pendingPhotos },
        notes: ["Unconfirmed products are blocked at check-out until a super admin confirms them (Catalog Review). Label photos power the AI photo-identify at check-out — products without one are harder to scan."],
      };
    }
    const s = q.toLowerCase();
    const all = await prisma.product.findMany({ select: { id: true, name: true, distributorSku: true, barcode: true, epaRegNumber: true, active: true } });
    const linked = await prisma.productBarcode.findMany({ where: { code: q }, select: { productId: true } }).catch(() => []);
    const byBarcode = new Set(linked.map((b) => b.productId));
    const exact = all.filter((p) => p.name.toLowerCase() === s || (p.distributorSku ?? "").toLowerCase() === s || p.barcode === q || byBarcode.has(p.id) || (p.epaRegNumber ?? "").toLowerCase() === s);
    const loose = exact.length ? exact : all.filter((p) => p.name.toLowerCase().includes(s));
    const words = s.split(/\s+/).filter((x) => x.length > 2);
    const hits = loose.length ? loose : all.filter((p) => words.length && words.every((wd) => p.name.toLowerCase().includes(wd)));
    if (!hits.length) return { found: false, reason: `No catalog product matches "${q}".` };
    if (hits.length > 1) {
      const sums = await prisma.stockMovement.groupBy({ by: ["productId"], where: { productId: { in: hits.slice(0, 12).map((h) => h.id) } }, _sum: { quantity: true } });
      const oh = new Map(sums.map((x) => [x.productId, x._sum.quantity ?? 0]));
      return { found: false, ambiguous: true, candidates: hits.slice(0, 12).map((h) => ({ name: h.name, active: h.active, onHandAllWarehouses: r1(oh.get(h.id) ?? 0) })), hint: "Ask which one, or call again with the exact name." };
    }
    const id = hits[0].id;
    const d90 = new Date(Date.now() - 90 * 864e5), d30 = new Date(Date.now() - 30 * 864e5);
    const [p, whs, grouped, moves, photos, barcodes, use90, use30, lastIn, reorder] = await Promise.all([
      prisma.product.findUnique({ where: { id } }),
      prisma.warehouse.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.stockMovement.groupBy({ by: ["warehouseId"], where: { productId: id }, _sum: { quantity: true } }),
      prisma.stockMovement.findMany({ where: { productId: id }, orderBy: { createdAt: "desc" }, take: 10, include: { warehouse: { select: { name: true } }, technician: { select: { name: true } } } }),
      prisma.productPhoto.count({ where: { productId: id, status: "assigned" } }).catch(() => 0),
      prisma.productBarcode.count({ where: { productId: id } }).catch(() => 0),
      prisma.stockMovement.groupBy({ by: ["warehouseId"], where: { productId: id, type: "check_out", reversedBy: null, createdAt: { gte: d90 } }, _sum: { quantity: true } }),
      prisma.stockMovement.aggregate({ where: { productId: id, type: "check_out", reversedBy: null, createdAt: { gte: d30 } }, _sum: { quantity: true } }),
      prisma.invoiceLine.findFirst({ where: { productId: id, invoice: { status: "confirmed" } }, orderBy: { invoice: { invoiceDate: "desc" } }, select: { quantity: true, unit: true, unitPrice: true, invoice: { select: { invoiceDate: true, distributor: true, warehouse: { select: { name: true } } } } } }),
      computeReorderFindings(),
    ]);
    if (!p) return { found: false };
    const oh = new Map(grouped.map((g) => [g.warehouseId, g._sum.quantity ?? 0]));
    const u90 = new Map(use90.map((g) => [g.warehouseId, -(g._sum.quantity ?? 0)]));
    const unit = uomLabel(p.unitOfMeasure);
    return {
      found: true,
      name: p.name,
      active: p.active,
      approvedOnCatalog: p.approved,
      confirmedForCheckout: p.confirmed,
      facts: {
        lineOfService: p.division ? DIVISION_LABELS[p.division as Division] ?? p.division : null,
        subcategory: p.subdivision, category: p.category, form: p.form, manufacturer: p.manufacturer,
        activeIngredient: p.activeIngredient, targetPest: p.targetPest, applicationMethod: p.applicationMethod,
        unit, unitsPerCase: (p.unitsPerCase ?? 0) >= 2 ? p.unitsPerCase : null,
        epaRegNumber: p.epaRegNumber, distributorSku: p.distributorSku, barcodes: barcodes + (p.barcode ? 1 : 0), labelPhotos: photos,
      },
      onHand: whs.map((w) => ({ warehouse: w.name, qty: r1(oh.get(w.id) ?? 0), usedLast90Days: r1(u90.get(w.id) ?? 0) })),
      totalOnHand: r1([...oh.values()].reduce((s, v) => s + v, 0)),
      usedLast30Days: r1(-(use30._sum.quantity ?? 0)),
      lastReceived: lastIn ? { date: ymd(lastIn.invoice.invoiceDate), distributor: lastIn.invoice.distributor, warehouse: lastIn.invoice.warehouse.name, qty: r1(lastIn.quantity), unit: lastIn.unit, ...(ctx.superadmin ? { unitPrice: round(lastIn.unitPrice, 2) } : {}) } : null,
      lowStock: reorder.filter((f) => f.productId === id).map((f) => ({ warehouse: f.warehouseName, daysOfCover: r0(f.coverDays), severity: f.severity })),
      recentMovements: moves.map((m) => ({ date: etDate(m.createdAt), type: m.type, qty: r1(m.quantity), warehouse: m.warehouse.name, technician: m.technician?.name ?? null, reason: clip(m.reason, 60) })),
      href: `/manage/products/${p.id}`,
      notes: ["On-hand = SUM of all movements per warehouse. Unit cost is shown to super admins only (as on the Product Profile)."],
    };
  },
};

// ===========================================================================
// 6. get_catalog_admin — catalog admin queues (super admins only)
// ===========================================================================

const getCatalogAdmin: CopilotTool = {
  schema: {
    name: "get_catalog_admin",
    description:
      "Catalog & Inventory Admin queues (SUPER ADMINS ONLY): new-product requests awaiting a decision, products awaiting confirmation (blocked at check-out), likely duplicate products and off-catalog items (Catalog Review), the read-only Inventory Data Review (negative balances, look-alike products, mixed units, duplicate invoices/receipts, mis-dated rows, voided-but-deducted lines, pending products holding stock), and Scan Intelligence — the check-out AI photo-identify accuracy (top-1 %, 30-day trend vs the 30 before, recent misses) and good scans queued to become reference photos. Use for 'what's in the catalog queue?', 'any product requests to approve?', 'how accurate is photo scanning?', 'do we have duplicate products?'.",
    input_schema: { type: "object", properties: {} },
  },
  handler: async (_input, ctx) => {
    const denied = gate(ctx, "products", "confirm", "product-requests", "scan-intel", "stock-import", "catalog", "inventory-data-review");
    if (denied) return denied;
    if (!isSuperAdmin(ctx.user)) return { error: "Catalog administration is super-admin-only." };
    const [reqs, intel, review, unconfirmed, dataReview, count1223, reset1223] = await Promise.all([
      listProductRequests(30),
      getScanIntel(),
      catalogReview(),
      prisma.product.findMany({ where: { active: true, confirmed: false }, orderBy: { name: "asc" }, select: { name: true } }),
      loadInventoryDataReview(),
      loadCountPreview1223().catch(() => null),
      readResetState().catch(() => null),
    ]);
    const s = intel.stats;
    return {
      productRequests: {
        pending: reqs.pending.length,
        items: reqs.pending.slice(0, 10).map((r) => ({ proposedName: r.proposedName, branch: r.branchLabel, requestedBy: r.requestedByName, requested: etDate(r.createdAt), reason: clip(r.reason, 80), onHandQty: r.onHandQty })),
        recentlyDecided: reqs.decided.slice(0, 5).map((r) => ({ proposedName: r.proposedName, status: r.status, decidedBy: r.decidedByName, decided: etDate(r.decidedAt) })),
      },
      awaitingConfirmation: { count: unconfirmed.length, products: unconfirmed.slice(0, 15).map((p) => p.name) },
      catalogReview: {
        duplicateClusters: review.clusters.length,
        sampleClusters: review.clusters.slice(0, 5).map((c) => c.products.map((p) => p.name)),
        offCatalogActive: review.offCatalog.length,
      },
      scanIntelligence: {
        totalAiScans: s.totalScans, scored: s.scored,
        top1AccuracyPct: s.top1Accuracy != null ? r1(100 * s.top1Accuracy) : null,
        last30DaysPct: s.recentAccuracy != null ? r1(100 * s.recentAccuracy) : null,
        prior30DaysPct: s.priorAccuracy != null ? r1(100 * s.priorAccuracy) : null,
        recentScored: s.recentScored,
        recentMisses: intel.misses.slice(0, 5).map((m) => ({ aiSuggested: m.suggestedName, managerPicked: m.confirmedName, branch: m.branch, date: etDate(m.at) })),
        referencePhotoQueue: intel.queue.length,
      },
      // Read-only production data audit (Manage → Data Review): counts per review list
      // plus the first few records, so Canopy can say where the clean-up work is.
      inventoryDataReview: {
        asOf: dataReview.generatedAt,
        lists: dataReview.sections.flatMap((sec) => sec.lists.map((l) => ({ section: sec.title, list: l.title, records: l.rows.length, sample: l.rows.slice(0, 5) }))),
      },
      // The approved 12/23/2026 inventory reset: status, totals, checks and exceptions.
      inventoryReset1223: reset1223 && {
        status: reset1223.status, at: reset1223.at, problems: reset1223.problems, posted: reset1223.posted, catalog: reset1223.catalog,
        verify: reset1223.verify && { ...reset1223.verify, mismatches: reset1223.verify.mismatches.slice(0, 10), notAvailable: reset1223.verify.notAvailable.slice(0, 15), lateInvoices: reset1223.verify.lateInvoices.slice(0, 10) },
        reversedAt: reset1223.reversedAt,
      },
      // 12/23 manager physical count — PREVIEW only (Data Review → 12/23 manager count).
      managerCount1223: count1223 && {
        countedCells: count1223.cells.length, ready: count1223.ready, held: count1223.held, alreadyPosted: count1223.postedAlready,
        wouldChange: count1223.cells.filter((c) => c.adjustment !== 0).length,
        largestChanges: [...count1223.cells].sort((a, b) => Math.abs(b.adjustment) - Math.abs(a.adjustment)).slice(0, 8)
          .map((c) => ({ warehouse: c.warehouse, product: c.product, canopyAtCount: c.balanceAtCount, sheetCount: c.count, adjustment: c.adjustment, status: c.status })),
        issues: Object.fromEntries(Object.entries(count1223.issues).map(([k, v]) => [k, { count: v.length, sample: v.slice(0, 5).map((i) => `${i.warehouse ? i.warehouse + ": " : ""}${i.text}`) }])),
      },
      notes: ["The 12/23/2026 inventory reset was approved 2026-12-30 (inventoryReset1223 shows whether it posted and its checks). Stock Import is an upload tool (no standing data). Decide requests in Manage → Product Requests; confirm/merge in Catalog Review; promote reference photos in Scan Intelligence. Data Review is read-only: it lists records for Julie to review; nothing is corrected from it."],
    };
  },
};

// ===========================================================================
// 7. get_executive_financials — Executive Branches / Financials tabs, forecasts, MBR status
// ===========================================================================

const STATEMENT_GROUPS: { group: string; keys: string[] }[] = [
  { group: "P&L", keys: ["net_revenue", "production", "route_contrib", "route_contrib_pct", "sga", "operating_income", "ebitda", "ebitda_pct", "net_income", "depreciation", "amortization", "interest_expense", "management_fee"] },
  { group: "Route costs", keys: ["tech_wages", "chemical_expense", "fuel", "vehicle_rm"] },
  { group: "Book", keys: ["new_sales", "attrition", "attrition_rate", "book_value"] },
  { group: "Balance sheet", keys: ["ending_cash", "accounts_receivable", "total_current_assets", "total_assets", "line_of_credit", "total_current_liabilities", "total_lt_debt", "total_liabilities", "total_equity"] },
  { group: "Cash flow", keys: ["cash_ops", "cash_investing", "cash_financing", "cash_net"] },
  { group: "Receivables aging", keys: ["ar_current", "ar_30_60", "ar_60_plus", "ar_stale"] },
];
const SGA_KEYS = ["back_office_total", "officer_total", "advertising", "bankcard_fees", "supplies_shop", "postage", "professional_fees", "software", "insurance_general", "non_tech_vehicle_insurance", "employer_401_contrib", "office_expense", "rent_property_tax", "repairs_maint_office", "rent_vacant_lot", "telephone", "utilities", "bank_charges", "contributions", "dues_subscriptions", "education_seminars", "equipment_rental", "entertainment_meals", "payroll_fees", "misc_sga", "travel", "uniforms", "other_cell_phones"];

const mini = (c: Cell, d = 0) => (c.actual == null && c.budget == null ? null : { actual: round(c.actual, d), budget: round(c.budget, d), favorable: c.favorable });

const getExecutiveFinancials: CopilotTool = {
  schema: {
    name: "get_executive_financials",
    description:
      "Executive financials from the Monthly Board Report. view='statements' (Financials tab): company P&L, route costs, book (new sales / cancellations / book value), balance sheet, cash flow and AR aging — month and YTD actual vs budget, prior month, the full-year forecast, the SG&A lines furthest over budget, and key ratios (net debt, net debt / EBITDA, current ratio, DSO, working capital). view='branch_pnl' (Branches tab): a branch's P&L budget-vs-actual for month / YTD / full-year (production, net after labor & margin %, stops, tech wages, real Coast fuel vs an allocated budget, chemical) — or all four branches when branch='company'. view='forecast': year-end pacing for production, new sales and cancellations by branch (projected full year vs budget) plus the company recurring-book outlook. view='mbr_status': which MBR months are loaded and whether the newest has landed. Use for 'how's EBITDA vs budget?', 'what's our cash position?', 'is Naples on pace for the year?', 'which SG&A lines are over?'. Never returns individual or manager compensation (overhead pay is only the aggregate back-office / officer lines).",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["statements", "branch_pnl", "forecast", "mbr_status"], description: "Default statements (exec) or branch_pnl (branch managers)." },
        branch: BRANCH_PARAM,
        period: { type: "string", description: "MBR month YYYY-MM; defaults to the latest loaded." },
      },
    },
  },
  handler: async (input, ctx) => {
    const exec = ctx.canExec || ctx.superadmin;
    const v = str(input.view);
    const view = v === "branch_pnl" || v === "forecast" || v === "mbr_status" || v === "statements" ? v : exec ? "statements" : "branch_pnl";

    if (view === "mbr_status") {
      const denied = gate(ctx, "upload-mbr", "board", "executive");
      if (denied) return denied;
      const [periods, status] = await Promise.all([listPeriods(), mbrLoadStatus()]);
      return { loadedMonths: periods.map((p) => p.label), newestExpected: status.label, newestLoaded: status.loaded, lastLoadError: status.error, note: "MBR months load from committed data automatically; an admin can also upload a month on Management → Upload MBR." };
    }

    const period = await resolvePeriod(isPk(str(input.period)) ? str(input.period) : undefined);
    if (!period) return { error: "No Monthly Board Report is loaded yet." };
    const values = await periodValues(period.id);

    if (view === "statements") {
      const denied = gate(ctx, "board", "insights");
      if (denied) return denied;
      if (!exec) return { error: "The company financial statements are for executives and the board." };
      const [cat, prior] = await Promise.all([kpiCatalog(), priorPeriod(period)]);
      const pv = prior ? await periodValues(prior.id) : null;
      const groups = STATEMENT_GROUPS.map((g) => ({
        group: g.group,
        lines: g.keys.map((k) => {
          const m = cell(values, k, "company", "month"), y = cell(values, k, "company", "ytd"), f = cell(values, k, "company", "cy_forecast");
          if (m.actual == null && y.actual == null) return null;
          const unit = cat.get(k)?.unit ?? "usd";
          const d = unit === "pct" ? 1 : 0;
          const pointInTime = g.group === "Balance sheet" || g.group === "Receivables aging";
          return {
            line: cat.get(k)?.label ?? k,
            ...(unit !== "usd" ? { unit } : {}),
            month: mini(m, d),
            ...(pointInTime ? {} : { ytd: mini(y, d) }),
            priorMonth: pv ? round(cell(pv, k, "company", "month").actual, d) : null,
            ...(f.actual != null ? { fullYearForecast: round(f.actual, d), fullYearBudget: round(f.budget, d) } : {}),
          };
        }).filter(Boolean),
      })).filter((g) => g.lines.length);
      const sga = SGA_KEYS.map((k) => ({ label: cat.get(k)?.label ?? k, ytd: cell(values, k, "company", "ytd") }))
        .filter((x) => x.ytd.actual != null && x.ytd.budget != null)
        .map((x) => ({ line: x.label, ytdActual: r0(x.ytd.actual), ytdBudget: r0(x.ytd.budget), overBudget: r0((x.ytd.actual ?? 0) - (x.ytd.budget ?? 0)) }))
        .sort((a, b) => (b.overBudget ?? 0) - (a.overBudget ?? 0))
        .slice(0, 6);
      const get = (k: string, b: "month" | "ytd" | "cy_forecast" = "month") => cell(values, k, "company", b).actual;
      const ltDebt = get("total_lt_debt"), loc = get("line_of_credit"), cash = get("ending_cash");
      const netDebt = ltDebt != null && loc != null && cash != null ? ltDebt + loc - cash : null;
      const fwd = get("ebitda", "cy_forecast") ?? (get("ebitda", "ytd") != null ? ((get("ebitda", "ytd") as number) * 12) / period.month : null);
      const tca = get("total_current_assets"), tcl = get("total_current_liabilities"), ar = get("accounts_receivable"), rev = get("net_revenue");
      return {
        period: period.label,
        priorPeriod: prior?.label ?? null,
        statements: groups,
        sgaLinesMostOverBudgetYTD: sga,
        ratios: {
          netDebt: r0(netDebt),
          netDebtToEbitda: netDebt != null && fwd ? round(netDebt / fwd, 2) : null,
          workingCapital: tca != null && tcl != null ? r0(tca - tcl) : null,
          currentRatio: tca != null && tcl ? round(tca / tcl, 2) : null,
          dsoDays: ar != null && rev ? r1((ar / rev) * 30.4) : null,
        },
        notes: ["Actual vs budget from the MBR; variance = actual − budget and 'favorable' follows each line's good direction. Balance-sheet lines are month-end balances (YTD = same). Net debt / EBITDA uses the CY-forecast EBITDA when posted, else annualized YTD. No individual/manager compensation exists in this data."],
      };
    }

    if (view === "forecast") {
      const denied = gate(ctx, "executive", "board", "benchmarking");
      if (denied) return denied;
      if (!exec) return { error: "Year-end forecasts are for executives and the board." };
      const [fc, book] = await Promise.all([branchForecasts(period.year), companyBookOutlook()]);
      return {
        year: period.year,
        throughPeriod: period.label,
        scopes: fc.map((s) => ({ scope: s.label, kpis: s.projections.map((p) => ({ kpi: p.label, postedMonths: p.postedMonths, ytdActual: r0(p.ytdActual), ytdBudget: r0(p.ytdBudget), attainmentPct: r1(p.attainmentPct), projectedFullYear: r0(p.projectedFullYear), fullYearBudget: r0(p.fullYearBudget), projectedAttainmentPct: r1(p.projectedAttainmentPct), status: p.status, higherIsBetter: p.higherIsBetter })) })),
        recurringBook: { current: r0(book.current), projected12Months: r0(book.projected12mo), impliedAnnualGrowthPct: r1(book.impliedAnnualGrowthPct) },
        notes: ["Projected full year = YTD actual + the remaining budgeted months × YTD attainment (a labeled estimate). For cancellations, coming in under budget is good (status 'ahead')."],
      };
    }

    // branch_pnl — Branches tab (exec) or a branch manager's own branch (Overview).
    const denied = gate(ctx, "executive", "management");
    if (denied) return denied;
    const canAll = exec && (ctx.superadmin || hasAccess(ctx.grants, "executive"));
    const { branch, forced } = canAll ? scopeBranch(ctx, str(input.branch), { companyOk: true }) : { branch: ctx.allBranches ? null : ctx.branch, forced: true };
    if (!canAll && !branch) return { error: "The per-branch P&L is on the Executive Branches tab (executives). Use get_branch_kpis for your KPIs vs budget." };
    const targets = branch ? [branch] : BRANCHES.map((b) => b.key);
    const out = [];
    let companyLines: unknown = null;
    for (const b of targets) {
      const pl = await buildBranchPnlPayload(values, b, !canAll, { year: period.year, month: period.month });
      const fmt = (m: (typeof pl.metrics)[number]) => ({
          metric: m.label, ...(m.unit !== "usd" ? { unit: m.unit } : {}), ...(m.higherIsBetter ? {} : { lowerIsBetter: true }),
          month: { actual: r0(m.series.month.actual), budget: r0(m.series.month.budget) },
          ytd: { actual: r0(m.series.ytd.actual), budget: r0(m.series.ytd.budget) },
          fullYear: { forecast: r0(m.series.fy.actual), budget: r0(m.series.fy.budget) },
          ...(m.sub ? { [m.sub.label]: { month: r1(m.sub.series.month.actual), ytd: r1(m.sub.series.ytd.actual), ytdBudget: r1(m.sub.series.ytd.budget) } } : {}),
        });
      // Company-only lines (new sales, chemical) are identical for every branch — list them once.
      companyLines ??= pl.metrics.filter((m) => m.companyWide).map(fmt);
      out.push({
        branch: pl.branchLabel,
        metrics: pl.metrics.filter((m) => !m.companyWide).map(fmt),
        ...(targets.length === 1 ? { bookGrowth: { scope: pl.bookGrowth.scopeLabel, newSalesYtd: r0(pl.bookGrowth.salesYtd), cancellationsYtd: r0(pl.bookGrowth.cancelsYtd), lastMonths: pl.bookGrowth.sales.slice(-4).map((s, i) => ({ month: s.label, newSales: r0(s.value), cancellations: r0(pl.bookGrowth.cancels.slice(-4)[i]?.value ?? null) })) } } : {}),
      });
    }
    return {
      period: period.label,
      forcedToOwnBranch: forced,
      branches: out,
      companyWideLines: companyLines,
      notes: ["companyWideLines = lines the MBR only carries at company level (new sales, chemical), shown for context. Fuel is real Coast fuel-card spend for the branch with the company fuel budget allocated by the branch's production share. fullYear.forecast = the MBR current-year forecast."],
    };
  },
};

/** Drop null / undefined fields and empty arrays so payloads stay compact for the model
 *  (a missing field reads the same as "no data"). */
function prune(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(prune);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (x == null || (Array.isArray(x) && x.length === 0)) continue;
      const y = prune(x);
      if (y && typeof y === "object" && !Array.isArray(y) && !(y instanceof Date) && Object.keys(y).length === 0) continue;
      out[k] = y;
    }
    return out;
  }
  return v;
}

export const OPERATIONS_TOOLS: CopilotTool[] = [
  getExpenses,
  getRouteCompletion,
  getCancellations,
  getInventory,
  getProduct,
  getCatalogAdmin,
  getExecutiveFinancials,
].map((t) => ({ schema: t.schema, handler: async (input, ctx) => prune(await t.handler(input, ctx)) }));
