import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { ensureReceiptsLoaded } from "@/lib/receipts-ensure";
import { requireUser, branchLocked, isBoardObserver } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  dispersedValueByWarehouse,
  distinctDistributors,
  onHandByProduct,
  onHandValueByWarehouse,
  parseFilters,
  productCostMap,
  purchasedDollarsByWarehouse,
  warehouseMetrics,
  warehouseProductBreakdown,
  type ReportFilters,
} from "@/lib/reporting";
import { money, qty } from "@/lib/format";
import { PRODUCT_CATEGORIES } from "@/lib/constants";
import FilterBar from "@/components/FilterBar";
import GroupedBarChart from "@/components/GroupedBarChart";
import WarehouseBreakdown from "@/components/WarehouseBreakdown";
import PurchasesView from "@/components/reports/PurchasesView";
import DispersalsView from "@/components/reports/DispersalsView";
import OnHandView from "@/components/reports/OnHandView";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "purchases", label: "Purchases" },
  { key: "dispersals", label: "Dispersals" },
  { key: "onhand", label: "On-hand" },
] as const;
type ViewKey = (typeof TABS)[number]["key"];

// Local-timezone ISO date (yyyy-mm-dd) — avoids the UTC day-shift of toISOString.
function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  await ensureReceiptsLoaded(); // receipts from PestPac transfer exports land before we read
  const sp = await searchParams;
  const filters = parseFilters(sp);
  // Spend was folded into Purchases (COO 2026-12-09) — old links land there.
  const view: ViewKey = (TABS.find((t) => t.key === (sp.view === "spend" ? "purchases" : sp.view))?.key ?? "overview") as ViewKey;

  // Branch scoping — only the NEW detail reports. Overview keeps its old behavior.
  const locked = branchLocked(user);
  const scopeDetail = view !== "overview" && locked;
  const detailWarehouseId = scopeDetail ? user.warehouseId ?? undefined : filters.warehouseId || undefined;

  // Per-view default date window (mirrors the FilterBar presets). Purchases and
  // Dispersals default to THIS month (through today) — not last month — so newly
  // logged check-ins/check-outs show up immediately (the report is force-dynamic,
  // so the only thing that could hide today's movements is an end-of-last-month
  // default `to`).
  const now = new Date();
  let effFrom = filters.from;
  let effTo = filters.to;
  if ((view === "purchases" || view === "dispersals") && !effFrom && !effTo) {
    effFrom = new Date(now.getFullYear(), now.getMonth(), 1);
    effTo = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  }
  const asOf = view === "onhand" ? filters.asOf ?? now : filters.asOf;

  const scopedFilters: ReportFilters = {
    ...filters,
    from: effFrom,
    to: effTo,
    asOf,
    warehouseId: detailWarehouseId,
  };

  const [allWarehouses, products] = await Promise.all([
    prisma.warehouse.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.product.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const detailWarehouses =
    scopeDetail && user.warehouseId ? allWarehouses.filter((w) => w.id === user.warehouseId) : allWarehouses;

  // On-Hand: managers / admins can update TODAY's figures in place (COO 2026-11-19)
  // — admins at any warehouse, a manager at their own branch. Past dates are history.
  const isToday = !filters.asOf || localIso(filters.asOf) === localIso(now);
  const canCount = (user.role === "admin" || user.role === "manager") && !isBoardObserver(user);
  const myBranch = (user.branch ?? "").trim().toLowerCase();
  const onHandEditable =
    view === "onhand" && isToday && canCount
      ? detailWarehouses
          .filter((w) => user.role === "admin" || w.id === user.warehouseId || (!!myBranch && w.name.toLowerCase().includes(myBranch)))
          .map((w) => w.id)
      : [];
  const editProducts = onHandEditable.length
    ? (await prisma.product.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unitOfMeasure: true } }))
        .map((p) => ({ id: p.id, name: p.name, unit: p.unitOfMeasure }))
    : [];

  const tabBar = (
    <div className="mb-5 flex flex-wrap gap-1.5 border-b border-line">
      {TABS.map((t) => {
        const active = t.key === view;
        return (
          <Link
            key={t.key}
            href={t.key === "overview" ? "/reports" : `/reports?view=${t.key}`}
            className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? "border-brand-600 text-brand-700"
                : "border-transparent text-muted hover:text-ink hover:border-line"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );

  // ---- Overview (unchanged behavior) ----------------------------------
  if (view === "overview") {
    const cost = await productCostMap();
    const [warehouses, metrics, productRows, purch$, disp$, onHand$, breakdown] = await Promise.all([
      Promise.resolve(allWarehouses),
      warehouseMetrics(filters),
      onHandByProduct(filters),
      purchasedDollarsByWarehouse(filters.from ?? new Date(0), filters.to),
      dispersedValueByWarehouse(filters.from ?? new Date(0), filters.to, cost),
      onHandValueByWarehouse(cost),
      warehouseProductBreakdown(filters, cost),
    ]);

    const shownWarehouses = filters.warehouseId
      ? warehouses.filter((w) => w.id === filters.warehouseId)
      : warehouses;

    const singleProduct = !!filters.productId;
    const productName = singleProduct ? products.find((p) => p.id === filters.productId)?.name ?? "Product" : null;

    const chartTitle = singleProduct ? `Units by warehouse · ${productName}` : "Inventory value by warehouse";
    const chartSeries = singleProduct
      ? [
          { key: "purchasedQty", label: "Purchased", color: "#0b6b45" },
          { key: "dispersedQty", label: "Dispersed", color: "#2f9e73" },
          { key: "onHandQty", label: "On-hand", color: "#8ed1b2" },
        ]
      : [
          { key: "purchasedValue", label: "Purchased $", color: "#0b6b45" },
          { key: "dispersedValue", label: "Dispersed $", color: "#2f9e73" },
          { key: "onHandValue", label: "On-hand $", color: "#8ed1b2" },
        ];
    const chartFormat = singleProduct ? (n: number) => qty(n) : (n: number) => money(n);
    const chartGroups = shownWarehouses.map((w) => {
      const m = metrics.get(w.id);
      const values: Record<string, number> = singleProduct
        ? { purchasedQty: m?.purchasedQty ?? 0, dispersedQty: m?.dispersedQty ?? 0, onHandQty: m?.onHandQty ?? 0 }
        : { purchasedValue: purch$.get(w.id) ?? 0, dispersedValue: disp$.get(w.id) ?? 0, onHandValue: onHand$.get(w.id)?.value ?? 0 };
      return { label: w.name.replace(" (HQ)", ""), values };
    });

    return (
      <>
        <PageHeader
          title="Reports"
          subtitle="Purchased vs. dispersed vs. on-hand, per warehouse and product."
        />
        {tabBar}

        <FilterBar
          products={products}
          warehouses={allWarehouses}
          categories={PRODUCT_CATEGORIES}
          initial={sp}
          exportBase="/api/reports/export"
          view="overview"
        />

        <Card className="p-4 mb-6">
          <h2 className="text-sm font-semibold text-ink mb-2">{chartTitle}</h2>
          {!singleProduct ? (
            <p className="text-xs text-muted mb-2">
              Across all products, quantities aren&rsquo;t comparable (a case ≠ a gallon), so this shows dollar value.
              Pick a product above to compare units by branch.
            </p>
          ) : null}
          <GroupedBarChart groups={chartGroups} series={chartSeries} formatValue={chartFormat} />
        </Card>

        {/* Warehouse summary — per-branch with a product-level breakdown */}
        <Card className="p-0 overflow-hidden mb-6">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Warehouse summary</h2>
            <span className="text-xs text-muted">Click a branch to expand its products · $ in = purchased, $ out = dispersed</span>
          </div>
          <WarehouseBreakdown
            warehouses={shownWarehouses.map((w) => ({ id: w.id, name: w.name }))}
            data={Object.fromEntries(shownWarehouses.map((w) => [w.id, breakdown.get(w.id) ?? []]))}
          />
        </Card>

        {/* On-hand by product */}
        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="text-sm font-semibold text-ink">On-hand by product</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted border-b border-line">
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  <th className="px-2 py-2 font-medium">Unit</th>
                  {shownWarehouses.map((w) => (
                    <th key={w.id} className="px-2 py-2 font-medium text-right">
                      {w.name.replace(" (HQ)", "")}
                    </th>
                  ))}
                  <th className="px-4 py-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {productRows.length === 0 ? (
                  <tr>
                    <td colSpan={shownWarehouses.length + 4} className="px-4 py-6 text-center text-muted">
                      No stock movements match these filters.
                    </td>
                  </tr>
                ) : (
                  productRows.map((p) => (
                    <tr key={p.productId} className="border-b border-line last:border-0">
                      <td className="px-4 py-2">{p.name}</td>
                      <td className="px-2 py-2 text-muted">{p.category}</td>
                      <td className="px-2 py-2 text-muted">{p.unit}</td>
                      {shownWarehouses.map((w) => (
                        <td key={w.id} className="px-2 py-2 text-right tabular-nums">
                          {p.byWarehouse[w.id] ? qty(p.byWarehouse[w.id]) : "—"}
                        </td>
                      ))}
                      <td className="px-4 py-2 text-right font-medium tabular-nums">
                        {qty(p.total)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </>
    );
  }

  // ---- Detail views ---------------------------------------------------
  const cost = await productCostMap();

  // FilterBar inputs for detail views — preselect the resolved default window.
  const detailInitial = {
    from: effFrom ? localIso(effFrom) : "",
    to: effTo ? localIso(effTo) : "",
    productId: filters.productId ?? "",
    warehouseId: scopeDetail ? user.warehouseId ?? "" : filters.warehouseId ?? "",
    category: filters.category ?? "",
    distributor: filters.distributor ?? "",
    technicianId: filters.technicianId ?? "",
    asOf: asOf ? localIso(asOf) : "",
    taxFreight: !!filters.taxFreight,
  };

  // Category choices = the categories products actually carry (the catalog uses
  // labels like "General Pest" / "Termite" beyond PRODUCT_CATEGORIES), so a
  // filter never misses a product.
  const categoryOptions = view === "onhand" || view === "purchases"
    ? [...new Set(
        (await prisma.product.findMany({ where: { category: { not: "" } }, distinct: ["category"], select: { category: true } })).map((c) => c.category),
      )].filter((c): c is string => !!c).sort((a, b) => a.localeCompare(b))
    : undefined;
  const needDistributors = view === "purchases";
  const needTechnicians = view === "dispersals";
  const [distributors, technicians] = await Promise.all([
    needDistributors ? distinctDistributors() : Promise.resolve([] as string[]),
    needTechnicians
      ? prisma.technician.findMany({
          where: { active: true, homeWarehouseId: detailWarehouseId ?? undefined },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  const subtitle =
    view === "purchases"
      ? "Distributor receipts (check-in): totals, monthly trend, by distributor and chemical category, then every invoice line."
      : view === "dispersals"
      ? "Dispersals to technicians (check-out), by technician and line item."
      : "Point-in-time on-hand per product per branch, with dollar value.";

  return (
    <>
      <PageHeader title="Reports" subtitle={subtitle} />
      {tabBar}

      <FilterBar
        products={products}
        warehouses={detailWarehouses}
        categories={categoryOptions?.length ? categoryOptions : view === "onhand" || view === "purchases" ? PRODUCT_CATEGORIES : undefined}
        distributors={needDistributors ? distributors : undefined}
        technicians={needTechnicians ? technicians : undefined}
        initial={detailInitial}
        exportBase="/api/reports/export"
        view={view}
        showDateRange={view !== "onhand"}
        showAsOf={view === "onhand"}
        showTaxFreight={view === "purchases"}
      />

      {view === "purchases" ? (
        <PurchasesView filters={scopedFilters} />
      ) : view === "dispersals" ? (
        <DispersalsView filters={scopedFilters} cost={cost} />
      ) : (
        <OnHandView filters={scopedFilters} warehouses={detailWarehouses} cost={cost}
          editableWarehouseIds={onHandEditable} products={editProducts} />
      )}
    </>
  );
}
