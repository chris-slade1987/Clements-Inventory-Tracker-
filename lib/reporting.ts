import { prisma } from "@/lib/prisma";
import { uomLabel } from "@/lib/uom";
import { DIVISIONS, SUBDIVISIONS } from "@/lib/constants";

export type ReportFilters = {
  from?: Date;
  to?: Date;
  productId?: string;
  warehouseId?: string;
  category?: string;
  // Tabbed Reports hub additions.
  view?: string; // overview | purchases | dispersals | onhand (spend folded into purchases 2026-12-09)
  /** Purchases: add invoice sales tax + freight to the totals. */
  taxFreight?: boolean;
  distributor?: string; // Purchases / Spend filter
  technicianId?: string; // Dispersals filter
  asOf?: Date; // On-hand snapshot "as of" date (inclusive, end of day)
};

/** Relation filter fragment applied to movement/invoice-line queries. */
function productFilter(f: ReportFilters) {
  return f.category ? { category: f.category } : undefined;
}

function dateWhere(f: ReportFilters) {
  if (!f.from && !f.to) return undefined;
  return {
    ...(f.from ? { gte: f.from } : {}),
    ...(f.to ? { lte: f.to } : {}),
  };
}

export type WarehouseMetrics = {
  purchasedQty: number;
  purchasedValue: number;
  dispersedQty: number;
  onHandQty: number;
};

/**
 * Purchased (from confirmed invoices) and dispersed (check_out movements) are
 * bounded by the date range; on-hand is always current (sum of all movements).
 * All three respect the optional product and warehouse filters.
 */
export async function warehouseMetrics(
  f: ReportFilters
): Promise<Map<string, WarehouseMetrics>> {
  const df = dateWhere(f);
  const metrics = new Map<string, WarehouseMetrics>();
  const ensure = (id: string) => {
    if (!metrics.has(id))
      metrics.set(id, {
        purchasedQty: 0,
        purchasedValue: 0,
        dispersedQty: 0,
        onHandQty: 0,
      });
    return metrics.get(id)!;
  };

  // PURCHASED — confirmed invoice lines (invoice carries the warehouse + date).
  const invLines = await prisma.invoiceLine.findMany({
    where: {
      productId: f.productId ?? undefined,
      product: productFilter(f),
      invoice: {
        status: "confirmed",
        warehouseId: f.warehouseId ?? undefined,
        ...(df ? { invoiceDate: df } : {}),
      },
    },
    select: {
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      invoice: { select: { warehouseId: true } },
    },
  });
  for (const l of invLines) {
    const m = ensure(l.invoice.warehouseId);
    m.purchasedQty += l.quantity;
    m.purchasedValue += l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
  }

  // DISPERSED — check_out movements (stored negative → flip sign).
  const outs = await prisma.stockMovement.groupBy({
    by: ["warehouseId"],
    where: {
      type: "check_out", reversedBy: null,
      productId: f.productId ?? undefined,
      product: productFilter(f),
      warehouseId: f.warehouseId ?? undefined,
      ...(df ? { createdAt: df } : {}),
    },
    _sum: { quantity: true },
  });
  for (const o of outs) {
    ensure(o.warehouseId).dispersedQty += -(o._sum.quantity ?? 0);
  }

  // ON-HAND — current, all movement types (not date-bounded).
  const onHand = await prisma.stockMovement.groupBy({
    by: ["warehouseId"],
    where: {
      productId: f.productId ?? undefined,
      product: productFilter(f),
      warehouseId: f.warehouseId ?? undefined,
    },
    _sum: { quantity: true },
  });
  for (const h of onHand) {
    ensure(h.warehouseId).onHandQty += h._sum.quantity ?? 0;
  }

  return metrics;
}

export type WarehouseProductRow = {
  productId: string;
  name: string;
  unit: string;
  purchasedQty: number;
  purchasedValue: number;
  dispersedQty: number;
  dispersedValue: number;
  onHandQty: number;
};

/**
 * Per-warehouse, per-product breakdown for the warehouse summary. Each product
 * line shows what came in (purchased qty + $) and went out (dispersed qty + $)
 * this window, plus current on-hand. Purchased/dispersed respect the date
 * range; on-hand is current. Dispersed $ is valued at the product's cost.
 */
export async function warehouseProductBreakdown(
  f: ReportFilters,
  cost: Map<string, number>
): Promise<Map<string, WarehouseProductRow[]>> {
  const df = dateWhere(f);
  const byWh = new Map<string, Map<string, WarehouseProductRow>>();
  const ensure = (w: string, p: string) => {
    if (!byWh.has(w)) byWh.set(w, new Map());
    const inner = byWh.get(w)!;
    if (!inner.has(p))
      inner.set(p, { productId: p, name: "", unit: "", purchasedQty: 0, purchasedValue: 0, dispersedQty: 0, dispersedValue: 0, onHandQty: 0 });
    return inner.get(p)!;
  };

  // PURCHASED — confirmed invoice lines.
  const invLines = await prisma.invoiceLine.findMany({
    where: {
      productId: f.productId ?? undefined,
      product: productFilter(f),
      invoice: { status: "confirmed", warehouseId: f.warehouseId ?? undefined, ...(df ? { invoiceDate: df } : {}) },
    },
    select: { productId: true, quantity: true, unitPrice: true, lineTotal: true, invoice: { select: { warehouseId: true } } },
  });
  for (const l of invLines) {
    if (!l.productId) continue; // unmatched invoice lines aren't stocked
    const r = ensure(l.invoice.warehouseId, l.productId);
    r.purchasedQty += l.quantity;
    r.purchasedValue += l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
  }

  // DISPERSED — check_out movements (stored negative).
  const outs = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "productId"],
    where: { type: "check_out", reversedBy: null, productId: f.productId ?? undefined, product: productFilter(f), warehouseId: f.warehouseId ?? undefined, ...(df ? { createdAt: df } : {}) },
    _sum: { quantity: true },
  });
  for (const o of outs) {
    const r = ensure(o.warehouseId, o.productId);
    const q = -(o._sum.quantity ?? 0);
    r.dispersedQty += q;
    r.dispersedValue += q * (cost.get(o.productId) ?? 0);
  }

  // ON-HAND — current (all movement types).
  const onHand = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "productId"],
    where: { productId: f.productId ?? undefined, product: productFilter(f), warehouseId: f.warehouseId ?? undefined },
    _sum: { quantity: true },
  });
  for (const h of onHand) ensure(h.warehouseId, h.productId).onHandQty += h._sum.quantity ?? 0;

  // Resolve names/units and drop empty rows.
  const pids = new Set<string>();
  for (const inner of byWh.values()) for (const pid of inner.keys()) pids.add(pid);
  const products = await prisma.product.findMany({ where: { id: { in: [...pids] } }, select: { id: true, name: true, unitOfMeasure: true } });
  const pById = new Map(products.map((p) => [p.id, p]));

  const out = new Map<string, WarehouseProductRow[]>();
  for (const [w, inner] of byWh) {
    const rows = [...inner.values()]
      .map((r) => ({ ...r, name: pById.get(r.productId)?.name ?? "Unknown", unit: uomLabel(pById.get(r.productId)?.unitOfMeasure) }))
      .filter((r) => r.purchasedQty > 0 || Math.abs(r.dispersedQty) > 1e-6 || Math.abs(r.onHandQty) > 1e-6)
      .sort((a, b) => a.name.localeCompare(b.name));
    out.set(w, rows);
  }
  return out;
}

export type ProductRow = {
  productId: string;
  name: string;
  unit: string;
  category: string;
  byWarehouse: Record<string, number>;
  total: number;
};

/** Current on-hand per product per warehouse (for the on-hand table). */
export async function onHandByProduct(
  f: Pick<ReportFilters, "productId" | "warehouseId" | "category">
): Promise<ProductRow[]> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["productId", "warehouseId"],
    where: {
      productId: f.productId ?? undefined,
      product: f.category ? { category: f.category } : undefined,
      warehouseId: f.warehouseId ?? undefined,
    },
    _sum: { quantity: true },
  });

  const productIds = [...new Set(rows.map((r) => r.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, name: true, unitOfMeasure: true, category: true },
  });
  const pById = new Map(products.map((p) => [p.id, p]));

  const byProduct = new Map<string, ProductRow>();
  for (const r of rows) {
    const p = pById.get(r.productId);
    if (!p) continue;
    if (!byProduct.has(r.productId)) {
      byProduct.set(r.productId, {
        productId: r.productId,
        name: p.name,
        unit: uomLabel(p.unitOfMeasure),
        category: p.category ?? "Other",
        byWarehouse: {},
        total: 0,
      });
    }
    const row = byProduct.get(r.productId)!;
    const q = r._sum.quantity ?? 0;
    row.byWarehouse[r.warehouseId] = q;
    row.total += q;
  }

  return [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---- On-hand by line of service (division / subdivision) ----------------
export type DivisionOnHand = {
  division: string; // canonical code, or "UNCLASSIFIED"
  products: number; // distinct products with on-hand > 0
  qty: number; // total on-hand units
  subdivisions: { subdivision: string; products: number; qty: number }[];
};

/**
 * Current on-hand (SUM of movements per product) rolled up by division and
 * subdivision. Point-in-time snapshot — never date-bounded. Scoped to a branch
 * when `warehouseId` is given. Only products with positive on-hand are counted.
 */
export async function onHandByDivision(warehouseId?: string): Promise<DivisionOnHand[]> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["productId"],
    where: { warehouseId: warehouseId ?? undefined },
    _sum: { quantity: true },
  });
  const withStock = rows
    .map((r) => ({ productId: r.productId, qty: r._sum.quantity ?? 0 }))
    .filter((r) => r.qty > 0);
  if (withStock.length === 0) return [];

  const products = await prisma.product.findMany({
    where: { id: { in: withStock.map((r) => r.productId) } },
    select: { id: true, division: true, subdivision: true },
  });
  const pById = new Map(products.map((p) => [p.id, p]));

  const byDiv = new Map<string, { products: number; qty: number; subs: Map<string, { products: number; qty: number }> }>();
  for (const r of withStock) {
    const p = pById.get(r.productId);
    const division = p?.division ?? "UNCLASSIFIED";
    const subdivision = p?.subdivision ?? "—";
    if (!byDiv.has(division)) byDiv.set(division, { products: 0, qty: 0, subs: new Map() });
    const d = byDiv.get(division)!;
    d.products += 1;
    d.qty += r.qty;
    if (!d.subs.has(subdivision)) d.subs.set(subdivision, { products: 0, qty: 0 });
    const s = d.subs.get(subdivision)!;
    s.products += 1;
    s.qty += r.qty;
  }

  return [...byDiv.entries()].map(([division, d]) => ({
    division,
    products: d.products,
    qty: d.qty,
    subdivisions: [...d.subs.entries()]
      .map(([subdivision, s]) => ({ subdivision, products: s.products, qty: s.qty }))
      .sort((a, b) => b.qty - a.qty),
  }));
}

// ---- Consolidated ledger: line of service → subcategory → product ------
// One hierarchy carrying, per product, current on-hand (point-in-time, all
// movements) plus purchased (check_in) and dispersed (abs check_out) for the
// selected window. Rolled up at subdivision + division level. This is the
// single source for the dashboard's "On-hand by line of service" panel and
// replaces the separate on-hand-matrix and product-movement views.
export type LedgerProduct = {
  productId: string;
  name: string;
  unit: string | null;
  onHand: number;
  purchased: number;
  dispersed: number;
};
export type LedgerSub = {
  subdivision: string;
  onHand: number;
  purchased: number;
  dispersed: number;
  products: LedgerProduct[];
};
export type DivisionLedger = {
  division: string; // canonical code, or "UNCLASSIFIED"
  onHand: number;
  purchased: number;
  dispersed: number;
  productCount: number;
  subdivisions: LedgerSub[];
};

const LEDGER_OTHER_SUB = "Other"; // trailing bucket for products with no subdivision

/**
 * Product ledger grouped by division → subdivision. For each active product:
 *  - onHand    = SUM of ALL movements (point-in-time; NOT window-bounded)
 *  - purchased = check_in quantity within [from, to]
 *  - dispersed = |check_out quantity| within [from, to]
 * A product row is INCLUDED when it has nonzero on-hand OR moved (purchased or
 * dispersed) in the window, so "what moved" shows even at zero on-hand. Scoped
 * to a branch when `warehouseId` is given. Divisions sort by DIVISIONS order
 * (Unclassified last); subdivisions by SUBDIVISIONS order ("Other" last);
 * products by name. Aggregated in memory — no N+1.
 */
export async function productLedgerByDivision(
  from: Date,
  to: Date,
  warehouseId?: string
): Promise<DivisionLedger[]> {
  const [products, onHandRows, purchasedRows, dispersedRows] = await Promise.all([
    prisma.product.findMany({
      where: { active: true },
      select: { id: true, name: true, unitOfMeasure: true, division: true, subdivision: true },
    }),
    // ON-HAND — current, all movement types (not date-bounded).
    prisma.stockMovement.groupBy({
      by: ["productId"],
      where: { warehouseId: warehouseId ?? undefined },
      _sum: { quantity: true },
    }),
    // PURCHASED — check_in quantity within the window.
    prisma.stockMovement.groupBy({
      by: ["productId"],
      where: { type: "check_in", warehouseId: warehouseId ?? undefined, createdAt: { gte: from, lte: to } },
      _sum: { quantity: true },
    }),
    // DISPERSED — check_out quantity within the window (stored negative).
    prisma.stockMovement.groupBy({
      by: ["productId"],
      where: { type: "check_out", reversedBy: null, warehouseId: warehouseId ?? undefined, createdAt: { gte: from, lte: to } },
      _sum: { quantity: true },
    }),
  ]);

  const onHand = new Map<string, number>();
  for (const r of onHandRows) onHand.set(r.productId, r._sum.quantity ?? 0);
  const purchased = new Map<string, number>();
  for (const r of purchasedRows) purchased.set(r.productId, r._sum.quantity ?? 0);
  const dispersed = new Map<string, number>();
  for (const r of dispersedRows) dispersed.set(r.productId, Math.abs(r._sum.quantity ?? 0));

  const EPS = 1e-6;
  type SubAgg = { subdivision: string; onHand: number; purchased: number; dispersed: number; products: LedgerProduct[] };
  type DivAgg = { division: string; onHand: number; purchased: number; dispersed: number; subs: Map<string, SubAgg> };
  const byDiv = new Map<string, DivAgg>();

  for (const p of products) {
    const oh = onHand.get(p.id) ?? 0;
    const pu = purchased.get(p.id) ?? 0;
    const di = dispersed.get(p.id) ?? 0;
    if (Math.abs(oh) < EPS && pu < EPS && di < EPS) continue; // nothing on hand, nothing moved

    const division = p.division ?? "UNCLASSIFIED";
    const subdivision = p.subdivision ?? LEDGER_OTHER_SUB;
    if (!byDiv.has(division)) byDiv.set(division, { division, onHand: 0, purchased: 0, dispersed: 0, subs: new Map() });
    const d = byDiv.get(division)!;
    d.onHand += oh; d.purchased += pu; d.dispersed += di;
    if (!d.subs.has(subdivision)) d.subs.set(subdivision, { subdivision, onHand: 0, purchased: 0, dispersed: 0, products: [] });
    const s = d.subs.get(subdivision)!;
    s.onHand += oh; s.purchased += pu; s.dispersed += di;
    s.products.push({ productId: p.id, name: p.name, unit: uomLabel(p.unitOfMeasure) || null, onHand: oh, purchased: pu, dispersed: di });
  }

  const known = DIVISIONS as readonly string[];
  const divOrder = (code: string) => {
    const i = known.indexOf(code);
    return i === -1 ? known.length + 1 : i; // unknown / UNCLASSIFIED trail the canonical order
  };
  const subOrder = (division: string, sub: string) => {
    if (sub === LEDGER_OTHER_SUB) return 1e6; // trailing "Other" bucket last
    const list = (SUBDIVISIONS as Record<string, string[]>)[division] ?? [];
    const i = list.indexOf(sub);
    return i === -1 ? 1e5 : i;
  };

  return [...byDiv.values()]
    .sort((a, b) => divOrder(a.division) - divOrder(b.division) || a.division.localeCompare(b.division))
    .map((d) => ({
      division: d.division,
      onHand: d.onHand,
      purchased: d.purchased,
      dispersed: d.dispersed,
      productCount: [...d.subs.values()].reduce((n, s) => n + s.products.length, 0),
      subdivisions: [...d.subs.values()]
        .sort((a, b) => subOrder(d.division, a.subdivision) - subOrder(d.division, b.subdivision) || a.subdivision.localeCompare(b.subdivision))
        .map((s) => ({
          subdivision: s.subdivision,
          onHand: s.onHand,
          purchased: s.purchased,
          dispersed: s.dispersed,
          products: s.products.sort((x, y) => x.name.localeCompare(y.name)),
        })),
    }));
}

/** On-hand totals grouped by product category. */
export type CategoryRow = { category: string; qty: number };
export async function onHandByCategory(
  f: Pick<ReportFilters, "warehouseId" | "category">
): Promise<CategoryRow[]> {
  const rows = await onHandByProduct(f);
  const totals = new Map<string, number>();
  for (const r of rows) {
    totals.set(r.category, (totals.get(r.category) ?? 0) + r.total);
  }
  return [...totals.entries()]
    .map(([category, qty]) => ({ category, qty }))
    .sort((a, b) => b.qty - a.qty);
}

// ---- Dashboard: purchasing $ per warehouse for a date range ------------
export async function purchasedDollarsByWarehouse(
  from: Date,
  to?: Date
): Promise<Map<string, number>> {
  const lines = await prisma.invoiceLine.findMany({
    where: {
      invoice: { status: "confirmed", invoiceDate: { gte: from, ...(to ? { lte: to } : {}) } },
    },
    select: {
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      invoice: { select: { warehouseId: true } },
    },
  });
  const map = new Map<string, number>();
  for (const l of lines) {
    const v = l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
    map.set(l.invoice.warehouseId, (map.get(l.invoice.warehouseId) ?? 0) + v);
  }
  return map;
}

export type PurchasedProduct = { name: string; qty: number; value: number };

/** Products purchased (confirmed invoices) per warehouse within a range. */
export async function productsPurchasedByWarehouse(
  from: Date,
  to?: Date
): Promise<Map<string, PurchasedProduct[]>> {
  const lines = await prisma.invoiceLine.findMany({
    where: {
      invoice: { status: "confirmed", invoiceDate: { gte: from, ...(to ? { lte: to } : {}) } },
    },
    select: {
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      descriptionRaw: true,
      product: { select: { name: true } },
      invoice: { select: { warehouseId: true } },
    },
  });
  const byWh = new Map<string, Map<string, PurchasedProduct>>();
  for (const l of lines) {
    const wid = l.invoice.warehouseId;
    const name = l.product?.name ?? l.descriptionRaw;
    if (!byWh.has(wid)) byWh.set(wid, new Map());
    const inner = byWh.get(wid)!;
    const row = inner.get(name) ?? { name, qty: 0, value: 0 };
    row.qty += l.quantity;
    row.value += l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
    inner.set(name, row);
  }
  const out = new Map<string, PurchasedProduct[]>();
  for (const [wid, inner] of byWh) {
    out.set(wid, [...inner.values()].sort((a, b) => b.value - a.value));
  }
  return out;
}

export type ProductFlow = { name: string; purchased: number; dispersed: number; onHand: number };

/**
 * Per-product view, optionally scoped to one warehouse:
 *  - purchased  = quantity checked IN this window (confirmed receipts)
 *  - dispersed  = quantity checked OUT this window (to technicians)
 *  - onHand     = current stock (SUM of ALL movements, all-time — includes the
 *                 stock-count import, so this is accurate from day one even
 *                 before any invoices/check-outs are entered)
 * Returns every product that has stock on hand OR movement in the window,
 * most stock first. This is the "what we have / what moved" view.
 */
export async function productFlow(
  from: Date,
  to: Date | undefined,
  warehouseId?: string
): Promise<ProductFlow[]> {
  const [flowRows, onHandRows] = await Promise.all([
    prisma.stockMovement.groupBy({
      by: ["productId", "type"],
      where: {
        type: { in: ["check_in", "check_out"] },
        warehouseId: warehouseId ?? undefined,
        createdAt: { gte: from, ...(to ? { lte: to } : {}) },
      },
      _sum: { quantity: true },
    }),
    prisma.stockMovement.groupBy({
      by: ["productId"],
      where: { warehouseId: warehouseId ?? undefined },
      _sum: { quantity: true },
    }),
  ]);
  const byProduct = new Map<string, { purchased: number; dispersed: number; onHand: number }>();
  const ensure = (id: string) => {
    if (!byProduct.has(id)) byProduct.set(id, { purchased: 0, dispersed: 0, onHand: 0 });
    return byProduct.get(id)!;
  };
  for (const r of flowRows) {
    const cur = ensure(r.productId);
    const q = r._sum.quantity ?? 0;
    if (r.type === "check_in") cur.purchased += q;
    else cur.dispersed += Math.abs(q);
  }
  for (const r of onHandRows) ensure(r.productId).onHand = r._sum.quantity ?? 0;

  const ids = [...byProduct.keys()];
  if (ids.length === 0) return [];
  const products = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  const nameById = new Map(products.map((p) => [p.id, p.name]));
  return ids
    .map((id) => ({ name: nameById.get(id) ?? "Unknown", ...byProduct.get(id)! }))
    .filter((r) => r.purchased > 0 || r.dispersed > 0 || Math.abs(r.onHand) > 1e-6)
    .sort((a, b) => b.onHand - a.onHand || b.purchased + b.dispersed - (a.purchased + a.dispersed));
}

export type EmployeeDispersal = { technicianId: string; name: string; units: number; lines: number };

/** Dispersed (check_out) per employee per warehouse within a range. */
export async function dispersedByEmployeeByWarehouse(
  from: Date,
  to?: Date
): Promise<Map<string, EmployeeDispersal[]>> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "technicianId"],
    where: { type: "check_out", reversedBy: null, createdAt: { gte: from, ...(to ? { lte: to } : {}) } },
    _sum: { quantity: true },
    _count: true,
  });
  const techIds = [...new Set(rows.map((r) => r.technicianId).filter(Boolean))] as string[];
  const techs = await prisma.technician.findMany({
    where: { id: { in: techIds } },
    select: { id: true, name: true },
  });
  const nameById = new Map(techs.map((t) => [t.id, t.name]));
  const out = new Map<string, EmployeeDispersal[]>();
  for (const r of rows) {
    if (!r.technicianId) continue;
    if (!out.has(r.warehouseId)) out.set(r.warehouseId, []);
    out.get(r.warehouseId)!.push({
      technicianId: r.technicianId,
      name: nameById.get(r.technicianId) ?? "Unknown",
      units: -(r._sum.quantity ?? 0),
      lines: r._count,
    });
  }
  for (const list of out.values()) list.sort((a, b) => b.units - a.units);
  return out;
}

// ---- Dollar valuation: latest known unit cost per product -------------
// Uses the most recent priced movement (check-in or stock-count import), so
// on-hand and dispersal can be valued in $ even before invoicing begins.
export async function productCostMap(): Promise<Map<string, number>> {
  const rows = await prisma.stockMovement.findMany({
    where: { unitPrice: { not: null } },
    select: { productId: true, unitPrice: true },
    orderBy: { createdAt: "asc" },
  });
  const m = new Map<string, number>();
  for (const r of rows) if (r.unitPrice != null) m.set(r.productId, r.unitPrice);
  return m;
}

export type Ranked = { key: string; label: string; value: number; qty: number };

/** Spend ($) by product category from confirmed invoices in a range. */
export async function spendByCategory(
  from: Date,
  to?: Date,
  warehouseId?: string,
  distributor?: string
): Promise<Ranked[]> {
  const lines = await prisma.invoiceLine.findMany({
    where: {
      invoice: {
        status: "confirmed",
        warehouseId: warehouseId ?? undefined,
        distributor: distributor ?? undefined,
        invoiceDate: { gte: from, ...(to ? { lte: to } : {}) },
      },
    },
    select: {
      quantity: true, unitPrice: true, lineTotal: true,
      product: { select: { category: true } },
    },
  });
  const m = new Map<string, Ranked>();
  for (const l of lines) {
    const cat = l.product?.category ?? "Other";
    const v = l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
    const r = m.get(cat) ?? { key: cat, label: cat, value: 0, qty: 0 };
    r.value += v; r.qty += l.quantity;
    m.set(cat, r);
  }
  return [...m.values()].sort((a, b) => b.value - a.value);
}

/** Top products by spend ($) from confirmed invoices in a range. */
export async function topProductsBySpend(from: Date, to: Date | undefined, limit = 8, warehouseId?: string): Promise<Ranked[]> {
  const lines = await prisma.invoiceLine.findMany({
    where: {
      invoice: {
        status: "confirmed",
        warehouseId: warehouseId ?? undefined,
        invoiceDate: { gte: from, ...(to ? { lte: to } : {}) },
      },
    },
    select: { quantity: true, unitPrice: true, lineTotal: true, descriptionRaw: true, product: { select: { name: true } } },
  });
  const m = new Map<string, Ranked>();
  for (const l of lines) {
    const name = l.product?.name ?? l.descriptionRaw;
    const v = l.lineTotal ?? l.quantity * (l.unitPrice ?? 0);
    const r = m.get(name) ?? { key: name, label: name, value: 0, qty: 0 };
    r.value += v; r.qty += l.quantity;
    m.set(name, r);
  }
  return [...m.values()].sort((a, b) => b.value - a.value).slice(0, limit);
}

export type TechUsage = { name: string; branch: string; units: number; value: number; lines: number };

/**
 * Technicians by product consumed (check_out) in a range, valued via cost map,
 * sorted by value desc. `limit` caps the list; pass `undefined` for every
 * technician with usage in scope (see `allTechniciansByUsage`).
 */
export async function topTechniciansByUsage(
  from: Date,
  to: Date | undefined,
  cost: Map<string, number>,
  limit?: number,
  warehouseId?: string
): Promise<TechUsage[]> {
  const movements = await prisma.stockMovement.findMany({
    where: {
      type: "check_out", reversedBy: null,
      technicianId: { not: null },
      warehouseId: warehouseId ?? undefined,
      createdAt: { gte: from, ...(to ? { lte: to } : {}) },
    },
    select: {
      productId: true, quantity: true, technicianId: true,
      technician: { select: { name: true, homeWarehouse: { select: { name: true } } } },
    },
  });
  const m = new Map<string, TechUsage>();
  for (const mv of movements) {
    if (!mv.technicianId) continue;
    const units = -mv.quantity;
    const r = m.get(mv.technicianId) ?? {
      name: mv.technician?.name ?? "Unknown",
      branch: mv.technician?.homeWarehouse?.name ?? "—",
      units: 0, value: 0, lines: 0,
    };
    r.units += units;
    r.value += units * (cost.get(mv.productId) ?? 0);
    r.lines += 1;
    m.set(mv.technicianId, r);
  }
  return [...m.values()].sort((a, b) => b.value - a.value || b.units - a.units).slice(0, limit);
}

/** Every technician with usage (check_out) in scope, valued via cost map, value desc — no limit. */
export async function allTechniciansByUsage(
  from: Date,
  to: Date | undefined,
  cost: Map<string, number>,
  warehouseId?: string
): Promise<TechUsage[]> {
  return topTechniciansByUsage(from, to, cost, undefined, warehouseId);
}

/** Dispersed (check_out) $ value per warehouse within a range, valued at cost. */
export async function dispersedValueByWarehouse(
  from: Date,
  to: Date | undefined,
  cost: Map<string, number>
): Promise<Map<string, number>> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "productId"],
    where: { type: "check_out", reversedBy: null, createdAt: { gte: from, ...(to ? { lte: to } : {}) } },
    _sum: { quantity: true },
  });
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = Math.abs(r._sum.quantity ?? 0) * (cost.get(r.productId) ?? 0);
    m.set(r.warehouseId, (m.get(r.warehouseId) ?? 0) + v);
  }
  return m;
}

/** Current on-hand units + $ value per warehouse. */
export async function onHandValueByWarehouse(
  cost: Map<string, number>
): Promise<Map<string, { units: number; value: number }>> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "productId"],
    _sum: { quantity: true },
  });
  const out = new Map<string, { units: number; value: number }>();
  for (const r of rows) {
    const q = r._sum.quantity ?? 0;
    const cur = out.get(r.warehouseId) ?? { units: 0, value: 0 };
    cur.units += q;
    cur.value += q * (cost.get(r.productId) ?? 0);
    out.set(r.warehouseId, cur);
  }
  return out;
}

/** Current on-hand $ value grouped by product category. */
export async function onHandValueByCategory(cost: Map<string, number>, warehouseId?: string): Promise<Ranked[]> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["productId"],
    where: warehouseId ? { warehouseId } : undefined,
    _sum: { quantity: true },
  });
  const productIds = rows.map((r) => r.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, category: true },
  });
  const catById = new Map(products.map((p) => [p.id, p.category ?? "Other"]));
  const m = new Map<string, Ranked>();
  for (const r of rows) {
    const cat = catById.get(r.productId) ?? "Other";
    const q = r._sum.quantity ?? 0;
    const rk = m.get(cat) ?? { key: cat, label: cat, value: 0, qty: 0 };
    rk.value += q * (cost.get(r.productId) ?? 0);
    rk.qty += q;
    m.set(cat, rk);
  }
  return [...m.values()].sort((a, b) => b.value - a.value);
}

/** Top products on hand by $ value, optionally scoped to one warehouse. */
export async function topProductsOnHand(
  cost: Map<string, number>,
  warehouseId?: string,
  limit = 8
): Promise<Ranked[]> {
  const rows = await prisma.stockMovement.groupBy({
    by: ["productId"],
    where: warehouseId ? { warehouseId } : undefined,
    _sum: { quantity: true },
  });
  const products = await prisma.product.findMany({
    where: { id: { in: rows.map((r) => r.productId) } },
    select: { id: true, name: true },
  });
  const nameById = new Map(products.map((p) => [p.id, p.name]));
  return rows
    .map((r) => {
      const q = r._sum.quantity ?? 0;
      return {
        key: r.productId,
        label: nameById.get(r.productId) ?? "Unknown",
        qty: q,
        value: q * (cost.get(r.productId) ?? 0),
      };
    })
    .filter((r) => r.qty > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

export function parseFilters(sp: Record<string, string | undefined>): ReportFilters {
  const from = sp.from ? new Date(sp.from) : undefined;
  const to = sp.to ? new Date(sp.to + "T23:59:59") : undefined;
  const asOf = sp.asOf ? new Date(sp.asOf + "T23:59:59") : undefined;
  return {
    from: from && !isNaN(from.getTime()) ? from : undefined,
    to: to && !isNaN(to.getTime()) ? to : undefined,
    productId: sp.productId || undefined,
    warehouseId: sp.warehouseId || undefined,
    category: sp.category || undefined,
    view: sp.view || undefined,
    distributor: sp.distributor || undefined,
    technicianId: sp.technicianId || undefined,
    taxFreight: sp.taxFreight === "1",
    asOf: asOf && !isNaN(asOf.getTime()) ? asOf : undefined,
  };
}

// ---- Default date windows for the report views ------------------------
// Mirror the FilterBar presets so a view's server default matches what the
// "Last month" / "Last 3 months" preset buttons produce.
export function lastMonthRange(now: Date = new Date()): { from: Date; to: Date } {
  const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
  return { from, to };
}
export function last3MonthsRange(now: Date = new Date()): { from: Date; to: Date } {
  const from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
  return { from, to };
}

// =======================================================================
// Tabbed Reports hub — detail reports (Purchases / Dispersals / Spend / On-hand)
// =======================================================================

// ---- 1) Purchases (check-in) detail -----------------------------------
export type PurchaseLineRow = {
  invoiceId: string;
  date: Date;
  distributor: string;
  invoiceNumber: string;
  warehouseId: string;
  warehouseName: string;
  productId: string | null;
  product: string; // product name, or descriptionRaw when unmatched
  qty: number;
  unit: string | null;
  unitCost: number | null;
  lineTotal: number;
  /** Chemical category of the matched product ("Unmatched" when no product). */
  category: string;
};
export type PurchaseInvoiceGroup = {
  invoiceId: string;
  date: Date;
  distributor: string;
  invoiceNumber: string;
  warehouseId: string;
  warehouseName: string;
  lines: PurchaseLineRow[];
  /** Product lines only (net of reversals). */
  subtotal: number;
  /** Sales tax + freight on the invoice header (0 when none or not on file). */
  taxFreight: number;
};
export type BranchSubtotal = { warehouseId: string; warehouseName: string; subtotal: number };
export type PurchasesDetail = {
  invoices: PurchaseInvoiceGroup[];
  byBranch: BranchSubtotal[];
  grandTotal: number;
};

/** Sales tax + freight from an invoice header: the itemized fields when present,
 *  else total − subtotal (what the invoice reader captured), else 0. */
export function invoiceTaxFreight(inv: { salesTax?: number | null; freight?: number | null; subtotal?: number | null; total?: number | null }): number {
  if (inv.salesTax != null || inv.freight != null) return Math.max(0, (inv.salesTax ?? 0) + (inv.freight ?? 0));
  if (inv.total != null && inv.subtotal != null && inv.total - inv.subtotal > 0.005) return Math.round((inv.total - inv.subtotal) * 100) / 100;
  return 0;
}

/**
 * Confirmed distributor receipts as one row per invoice line, grouped by invoice
 * (sorted by invoiceDate then invoice #) with an invoice subtotal, per-branch
 * subtotals and a grand total in DOLLARS (qty isn't comparable across units).
 * Date range applies to `invoiceDate`. Respects branch / distributor / product.
 */
export async function purchasesDetail(f: ReportFilters): Promise<PurchasesDetail> {
  const df = dateWhere(f);
  const lines = await prisma.invoiceLine.findMany({
    where: {
      productId: f.productId ?? undefined,
      product: productFilter(f),
      invoice: {
        status: "confirmed",
        warehouseId: f.warehouseId ?? undefined,
        distributor: f.distributor ?? undefined,
        ...(df ? { invoiceDate: df } : {}),
      },
    },
    select: {
      quantity: true,
      unit: true,
      unitPrice: true,
      lineTotal: true,
      descriptionRaw: true,
      productId: true,
      product: { select: { name: true, category: true } },
      invoice: {
        select: {
          id: true,
          distributor: true,
          invoiceNumber: true,
          invoiceDate: true,
          warehouseId: true,
          warehouse: { select: { name: true } },
          subtotal: true,
          total: true,
          salesTax: true,
          freight: true,
        },
      },
    },
  });

  // Receipts later reversed in Reconcile (an offsetting adjustment linked to the
  // check_in) are no longer in stock, so Purchases must not keep counting them —
  // otherwise Purchases says "received 160" while On-hand only ever got 120.
  // Net each line by the share of its invoice+product check_in units that were
  // reversed (a reversal always cancels a whole movement). Undo of a whole
  // check-in voids the invoice and is already excluded by status above.
  const invIds = [...new Set(lines.map((l) => l.invoice.id))];
  const ins = invIds.length
    ? await prisma.stockMovement.findMany({
        where: { sourceInvoiceId: { in: invIds }, type: "check_in" },
        select: { sourceInvoiceId: true, productId: true, quantity: true, reversedBy: { select: { id: true } } },
      })
    : [];
  const inUnits = new Map<string, { all: number; reversed: number }>();
  for (const m of ins) {
    const k = `${m.sourceInvoiceId}:${m.productId}`;
    const r = inUnits.get(k) ?? { all: 0, reversed: 0 };
    r.all += m.quantity;
    if (m.reversedBy) r.reversed += m.quantity;
    inUnits.set(k, r);
  }
  const keptShare = (invoiceId: string, productId: string | null) => {
    if (!productId) return 1;
    const r = inUnits.get(`${invoiceId}:${productId}`);
    if (!r || r.all <= 0 || r.reversed <= 0) return 1;
    return Math.max(0, (r.all - r.reversed) / r.all);
  };

  const byInvoice = new Map<string, PurchaseInvoiceGroup>();
  const byBranch = new Map<string, BranchSubtotal>();
  let grandTotal = 0;

  for (const l of lines) {
    const inv = l.invoice;
    const share = keptShare(inv.id, l.productId);
    if (share <= 1e-6) continue; // fully reversed — not a purchase any more
    const lineTotal = (l.lineTotal ?? l.quantity * (l.unitPrice ?? 0)) * share;
    const rowWarehouseName = inv.warehouse?.name ?? "Unknown";
    const g =
      byInvoice.get(inv.id) ??
      ({
        invoiceId: inv.id,
        date: inv.invoiceDate,
        distributor: inv.distributor,
        invoiceNumber: inv.invoiceNumber,
        warehouseId: inv.warehouseId,
        warehouseName: rowWarehouseName,
        lines: [],
        subtotal: 0,
        taxFreight: invoiceTaxFreight(inv),
      } as PurchaseInvoiceGroup);
    g.lines.push({
      invoiceId: inv.id,
      date: inv.invoiceDate,
      distributor: inv.distributor,
      invoiceNumber: inv.invoiceNumber,
      warehouseId: inv.warehouseId,
      warehouseName: rowWarehouseName,
      productId: l.productId,
      product: l.product?.name ?? l.descriptionRaw,
      qty: Math.round(l.quantity * share * 1000) / 1000,
      unit: l.unit ?? null,
      unitCost: l.unitPrice ?? null,
      lineTotal,
      category: l.product ? l.product.category || "Other" : "Unmatched",
    });
    g.subtotal += lineTotal;
    byInvoice.set(inv.id, g);

    const b =
      byBranch.get(inv.warehouseId) ??
      ({ warehouseId: inv.warehouseId, warehouseName: rowWarehouseName, subtotal: 0 } as BranchSubtotal);
    b.subtotal += lineTotal;
    byBranch.set(inv.warehouseId, b);

    grandTotal += lineTotal;
  }

  const invoices = [...byInvoice.values()].sort(
    (a, b) => a.date.getTime() - b.date.getTime() || a.invoiceNumber.localeCompare(b.invoiceNumber)
  );
  for (const g of invoices) g.lines.sort((a, b) => a.product.localeCompare(b.product));

  return {
    invoices,
    byBranch: [...byBranch.values()].sort((a, b) => a.warehouseName.localeCompare(b.warehouseName)),
    grandTotal,
  };
}

// ---- Purchases report (detail + spend summaries) ----------------------
// COO 2026-12-09: Purchases and Spend were two reports over the same invoices with
// different defaults and rules, so their totals disagreed. They are now ONE report
// built from `purchasesDetail` (confirmed invoices, net of Reconcile reversals,
// honoring branch / distributor / category / product), with an "Include tax &
// freight" switch. Tax & freight live on the invoice header, so they can't be split
// by category or product: while either filter is on they're left out.
export type PurchasesSummaryRow = { key: string; label: string; invoices: number; products: number; taxFreight: number; total: number };
export type PurchasesReport = PurchasesDetail & {
  includeTaxFreight: boolean;
  /** Tax & freight can't be applied (category / product filter on). */
  taxFreightBlocked: boolean;
  productTotal: number;
  taxFreightTotal: number;
  total: number;
  byDistributor: PurchasesSummaryRow[];
  byCategory: { category: string; total: number }[];
  byMonth: { month: string; label: string; products: number; taxFreight: number; total: number }[];
  branchTotals: { warehouseId: string; warehouseName: string; products: number; taxFreight: number; total: number }[];
};

export async function purchasesReport(f: ReportFilters, includeTaxFreight: boolean): Promise<PurchasesReport> {
  const detail = await purchasesDetail(f);
  const taxFreightBlocked = !!(f.category || f.productId);
  const withTF = includeTaxFreight && !taxFreightBlocked;
  const tfOf = (g: PurchaseInvoiceGroup) => (withTF ? g.taxFreight : 0);

  const dist = new Map<string, PurchasesSummaryRow>();
  const cat = new Map<string, number>();
  const month = new Map<string, { products: number; taxFreight: number }>();
  const branch = new Map<string, { warehouseName: string; products: number; taxFreight: number }>();
  let productTotal = 0, taxFreightTotal = 0;
  for (const g of detail.invoices) {
    const tf = tfOf(g);
    productTotal += g.subtotal; taxFreightTotal += tf;
    const d = dist.get(g.distributor) ?? { key: g.distributor, label: g.distributor, invoices: 0, products: 0, taxFreight: 0, total: 0 };
    d.invoices++; d.products += g.subtotal; d.taxFreight += tf; d.total += g.subtotal + tf;
    dist.set(g.distributor, d);
    for (const l of g.lines) cat.set(l.category, (cat.get(l.category) ?? 0) + l.lineTotal);
    const mk = `${g.date.getFullYear()}-${String(g.date.getMonth() + 1).padStart(2, "0")}`;
    const m = month.get(mk) ?? { products: 0, taxFreight: 0 };
    m.products += g.subtotal; m.taxFreight += tf; month.set(mk, m);
    const b = branch.get(g.warehouseId) ?? { warehouseName: g.warehouseName, products: 0, taxFreight: 0 };
    b.products += g.subtotal; b.taxFreight += tf; branch.set(g.warehouseId, b);
  }
  if (taxFreightTotal > 0) cat.set("Tax & freight", taxFreightTotal);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return {
    ...detail,
    includeTaxFreight: withTF,
    taxFreightBlocked,
    productTotal,
    taxFreightTotal,
    total: productTotal + taxFreightTotal,
    byDistributor: [...dist.values()].sort((a, b) => b.total - a.total),
    byCategory: [...cat.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => (a.category === "Tax & freight" ? 1 : b.category === "Tax & freight" ? -1 : b.total - a.total)),
    byMonth: [...month.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => {
      const [y, mo] = k.split("-").map(Number);
      return { month: k, label: `${MON[mo - 1]} ${String(y).slice(2)}`, products: v.products, taxFreight: v.taxFreight, total: v.products + v.taxFreight };
    }),
    branchTotals: [...branch.entries()].map(([warehouseId, v]) => ({ warehouseId, warehouseName: v.warehouseName, products: v.products, taxFreight: v.taxFreight, total: v.products + v.taxFreight }))
      .sort((a, b) => a.warehouseName.localeCompare(b.warehouseName)),
  };
}

// ---- 2) Dispersals (check-out) detail ---------------------------------
export type DispersalLineRow = {
  id: string;
  date: Date;
  warehouseId: string;
  warehouseName: string;
  technicianId: string | null;
  technician: string; // name, or "—" when null
  productId: string;
  product: string;
  qty: number; // absolute units
  unit: string | null;
  value: number; // abs qty × cost
};
export type DispersalTechRollup = {
  technicianId: string | null;
  technician: string;
  units: number;
  value: number;
  lines: number;
};
export type DispersalsDetail = {
  lines: DispersalLineRow[];
  byTech: DispersalTechRollup[];
  totalUnits: number;
  totalValue: number;
};

/**
 * check_out movements (quantity stored negative → shown absolute) as one row per
 * movement, plus a by-technician rollup. Date range applies to `createdAt`.
 * Respects branch / technician / product. Est. value = abs qty × product cost.
 */
export async function dispersalsDetail(
  f: ReportFilters,
  cost: Map<string, number>
): Promise<DispersalsDetail> {
  const df = dateWhere(f);
  const movements = await prisma.stockMovement.findMany({
    where: {
      type: "check_out", reversedBy: null,
      productId: f.productId ?? undefined,
      product: productFilter(f),
      warehouseId: f.warehouseId ?? undefined,
      technicianId: f.technicianId ?? undefined,
      ...(df ? { createdAt: df } : {}),
    },
    select: {
      id: true,
      createdAt: true,
      quantity: true,
      unit: true,
      productId: true,
      warehouseId: true,
      technicianId: true,
      product: { select: { name: true } },
      warehouse: { select: { name: true } },
      technician: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const lines: DispersalLineRow[] = [];
  const byTechMap = new Map<string, DispersalTechRollup>();
  let totalUnits = 0;
  let totalValue = 0;

  for (const m of movements) {
    const units = Math.abs(m.quantity);
    const value = units * (cost.get(m.productId) ?? 0);
    const techName = m.technician?.name ?? "—";
    lines.push({
      id: m.id,
      date: m.createdAt,
      warehouseId: m.warehouseId,
      warehouseName: m.warehouse?.name ?? "Unknown",
      technicianId: m.technicianId,
      technician: techName,
      productId: m.productId,
      product: m.product?.name ?? "Unknown",
      qty: units,
      unit: m.unit ?? null,
      value,
    });
    totalUnits += units;
    totalValue += value;

    const key = m.technicianId ?? "__none__";
    const r =
      byTechMap.get(key) ??
      ({ technicianId: m.technicianId, technician: techName, units: 0, value: 0, lines: 0 } as DispersalTechRollup);
    r.units += units;
    r.value += value;
    r.lines += 1;
    byTechMap.set(key, r);
  }

  return {
    lines,
    byTech: [...byTechMap.values()].sort((a, b) => b.value - a.value || b.units - a.units),
    totalUnits,
    totalValue,
  };
}

// ---- 4) On-hand snapshot (point-in-time, with value) ------------------
export type OnHandSnapshotRow = {
  productId: string;
  name: string;
  category: string;
  unit: string;
  byWarehouse: Record<string, number>;
  totalQty: number;
  unitCost: number;
  totalValue: number;
};
export type OnHandSnapshot = {
  asOf: Date;
  rows: OnHandSnapshotRow[];
  byWarehouseValue: Record<string, { units: number; value: number }>;
  grandTotalQty: number;
  grandTotalValue: number;
};

/**
 * Point-in-time on-hand per product per warehouse with $ value. On-hand as of a
 * date = SUM(quantity) of movements with createdAt <= asOf (default now). Value =
 * qty × product cost (latest known unit cost). Respects branch / category /
 * product. Only products with nonzero on-hand are returned.
 */
export async function onHandSnapshot(
  opts: { asOf?: Date; warehouseId?: string; category?: string; productId?: string },
  cost: Map<string, number>
): Promise<OnHandSnapshot> {
  const asOf = opts.asOf ?? new Date();
  const rows = await prisma.stockMovement.groupBy({
    by: ["productId", "warehouseId"],
    where: {
      productId: opts.productId ?? undefined,
      product: opts.category ? { category: opts.category } : undefined,
      warehouseId: opts.warehouseId ?? undefined,
      createdAt: { lte: asOf },
    },
    _sum: { quantity: true },
  });

  const productIds = [...new Set(rows.map((r) => r.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, name: true, unitOfMeasure: true, category: true },
  });
  const pById = new Map(products.map((p) => [p.id, p]));

  const byProduct = new Map<string, OnHandSnapshotRow>();
  const byWarehouseValue: Record<string, { units: number; value: number }> = {};
  for (const r of rows) {
    const p = pById.get(r.productId);
    if (!p) continue;
    const q = r._sum.quantity ?? 0;
    if (!byProduct.has(r.productId)) {
      byProduct.set(r.productId, {
        productId: r.productId,
        name: p.name,
        category: p.category ?? "Other",
        unit: uomLabel(p.unitOfMeasure),
        byWarehouse: {},
        totalQty: 0,
        unitCost: cost.get(r.productId) ?? 0,
        totalValue: 0,
      });
    }
    const row = byProduct.get(r.productId)!;
    row.byWarehouse[r.warehouseId] = q;
    row.totalQty += q;
    row.totalValue += q * row.unitCost;

    const wv = byWarehouseValue[r.warehouseId] ?? { units: 0, value: 0 };
    wv.units += q;
    wv.value += q * (cost.get(r.productId) ?? 0);
    byWarehouseValue[r.warehouseId] = wv;
  }

  const outRows = [...byProduct.values()]
    .filter((r) => Math.abs(r.totalQty) > 1e-6)
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    asOf,
    rows: outRows,
    byWarehouseValue,
    grandTotalQty: outRows.reduce((s, r) => s + r.totalQty, 0),
    grandTotalValue: outRows.reduce((s, r) => s + r.totalValue, 0),
  };
}

/** Distinct distributors across confirmed invoices (for the FilterBar select). */
export async function distinctDistributors(): Promise<string[]> {
  const rows = await prisma.invoice.findMany({
    where: { status: "confirmed" },
    select: { distributor: true },
    distinct: ["distributor"],
    orderBy: { distributor: "asc" },
  });
  return rows.map((r) => r.distributor).filter(Boolean);
}
