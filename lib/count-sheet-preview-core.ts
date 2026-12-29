// Physical-count sheet PREVIEW (COO 2026-12-29, "Update On-Hand Quantities from Manager
// Inventory Spreadsheet"). Pure logic — no database — so it is unit-tested.
//
// READ-ONLY. This only works out what WOULD be posted; nothing here writes. Posting is a
// separate step after Julie approves, and then only as `adjustment` movements (never edits
// or deletes), the same mechanism as Inventory → Stock count.
//
// Rules (from the request):
//  - A sheet count REPLACES the balance: adjustment = count − balance (never added on top).
//  - The balance compared is the balance AS OF THE COUNT (end of the count date), so stock
//    checked in or out after the count still flows through and nothing is cancelled or
//    counted twice. Activity since the count is shown separately.
//  - Blank ≠ zero. A blank cell is never proposed; blanks where Canopy shows stock are
//    listed for a decision.
//  - Products match the catalog by exact name (case/spacing ignored) and the unit must
//    agree. Anything else — a look-alike, an alias, a different unit, two rows landing on
//    one product — is flagged, never guessed or combined.
//  - Products and warehouses the sheet does not cover are never changed.

export type SheetRow = { row: number; product: string; unit: string | null; qty: number | null; notes: string | null };
export type SheetTab = { tab: string; branch: string | null; completedBy: string | null; countDate: string | null; rows: SheetRow[] };
export type CountSheet = { source: string; tabs: SheetTab[] };

export type CatalogProduct = { id: string; name: string; unitOfMeasure: string | null; approved: boolean; active: boolean };
export type WarehouseRef = { id: string; name: string };

export type CellStatus = "ready" | "hold";
export type PreviewCell = {
  warehouse: string;
  warehouseId: string;
  sheetRow: number;
  sheetProduct: string;
  sheetUnit: string | null;
  productId: string;
  product: string;
  unit: string | null;
  balanceAtCount: number;
  sinceCount: number; // net movements after the count cutoff
  current: number;
  count: number;
  adjustment: number; // count − balanceAtCount
  afterPosting: number; // count + sinceCount (= what On-hand would read today)
  status: CellStatus;
  holds: string[];
  large: boolean;
};

export type Issue = { kind: string; warehouse?: string; sheetRow?: number; text: string };

export type CountPreview = {
  source: string;
  countCutoff: string;
  cells: PreviewCell[];
  ready: number;
  held: number;
  issues: {
    unmatchedProducts: Issue[];
    unmatchedWarehouses: Issue[];
    duplicates: Issue[];
    unclearQuantities: Issue[];
    unitDiscrepancies: Issue[];
    blankWithStock: Issue[];
    notOnSheetWithStock: Issue[];
    offListItems: Issue[];
    other: Issue[];
  };
};

const TAB_TO_WAREHOUSE: Record<string, string> = { "vero beach": "Vero Beach (HQ)", stuart: "Stuart", orlando: "Orlando", naples: "Naples" };

export const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
/** Looser key — punctuation/spacing ignored — used ONLY to suggest a possible match, never to post. */
const loose = (s: string) => norm(s).replace(/[^a-z0-9]/g, "");
export const unitCodeOf = (sheetUnit: string | null) => (sheetUnit ?? "").match(/\(([A-Za-z]+)\)\s*$/)?.[1]?.toUpperCase() ?? null;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function buildCountPreview(input: {
  sheet: CountSheet;
  products: CatalogProduct[];
  warehouses: WarehouseRef[];
  balanceAtCount: Map<string, Map<string, number>>; // warehouseId -> productId -> qty
  current: Map<string, Map<string, number>>;
  countCutoff: string;
  aliasOf?: (name: string) => string | null; // catalog alias lookup (suggestion only)
  unitCode?: (uom: string | null) => string | null;
}): CountPreview {
  const { sheet, products, warehouses } = input;
  const unitCode = input.unitCode ?? ((u: string | null) => (u ? u.toUpperCase() : null));
  const issues: CountPreview["issues"] = {
    unmatchedProducts: [], unmatchedWarehouses: [], duplicates: [], unclearQuantities: [],
    unitDiscrepancies: [], blankWithStock: [], notOnSheetWithStock: [], offListItems: [], other: [],
  };
  const live = products.filter((p) => p.active);
  const byNorm = new Map<string, CatalogProduct[]>();
  for (const p of live) byNorm.set(norm(p.name), [...(byNorm.get(norm(p.name)) ?? []), p]);
  const byLoose = new Map<string, CatalogProduct[]>();
  for (const p of live) byLoose.set(loose(p.name), [...(byLoose.get(loose(p.name)) ?? []), p]);
  const nameById = new Map(products.map((p) => [p.id, p.name]));

  // Resolve every distinct sheet product name once (same name on every tab).
  type Res = { product: CatalogProduct | null; why?: string };
  const resolved = new Map<string, Res>();
  const resolve = (name: string): Res => {
    const key = norm(name);
    if (resolved.has(key)) return resolved.get(key)!;
    let res: Res;
    const exact = byNorm.get(key) ?? [];
    const approved = exact.filter((p) => p.approved);
    if (exact.length === 1) res = { product: exact[0] };
    else if (approved.length === 1) res = { product: approved[0] };
    else if (exact.length > 1) res = { product: null, why: `matches ${exact.length} catalog products with the same name` };
    else {
      const hints = new Set<string>();
      for (const p of byLoose.get(loose(name)) ?? []) hints.add(p.name);
      const alias = input.aliasOf?.(name);
      if (alias) hints.add(alias);
      res = { product: null, why: hints.size ? `not an exact catalog name — possible match: ${[...hints].join(" / ")} (needs confirmation)` : "no catalog product with this name" };
    }
    resolved.set(key, res);
    return res;
  };

  const sheetHasCounts = sheet.tabs.some((t) => t.rows.some((r) => r.qty !== null));
  const cells: PreviewCell[] = [];
  const seenNoDate = new Set<string>();

  for (const tab of sheet.tabs) {
    const whName = TAB_TO_WAREHOUSE[norm(tab.branch ?? tab.tab)] ?? TAB_TO_WAREHOUSE[norm(tab.tab)];
    const wh = warehouses.find((w) => norm(w.name) === norm(whName));
    if (!wh) {
      issues.unmatchedWarehouses.push({ kind: "warehouse", text: `Sheet tab "${tab.tab}" (branch "${tab.branch ?? ""}") does not match a Canopy warehouse — nothing on it is proposed.` });
      continue;
    }
    if (!tab.completedBy || !tab.countDate) {
      seenNoDate.add(wh.name);
    }
    const bal = input.balanceAtCount.get(wh.id) ?? new Map<string, number>();
    const cur = input.current.get(wh.id) ?? new Map<string, number>();

    // Which catalog product each sheet row lands on (to catch two rows → one product).
    const rowsByProduct = new Map<string, SheetRow[]>();
    const rowsOnSheet = new Set<string>();

    for (const r of tab.rows) {
      // Notes like "Eagle 20 fungicide - 1" are separate items not on the list (the
      // template's Notes column), not a note about this row's product.
      const note = (r.notes ?? "").trim();
      const offList = note.match(/^(.+?)\s+-\s+(\d+(?:\.\d+)?)$/);
      if (offList) issues.offListItems.push({ kind: "off-list", warehouse: wh.name, sheetRow: r.row, text: `"${offList[1].trim()}" — ${offList[2]} (written in the Notes column; not a catalog row, not posted)` });

      if (!r.product) {
        if (r.qty !== null) issues.unclearQuantities.push({ kind: "no product", warehouse: wh.name, sheetRow: r.row, text: `Quantity ${r.qty} with no product name.` });
        continue;
      }
      const res = resolve(r.product);
      if (res.product) {
        rowsOnSheet.add(res.product.id);
        rowsByProduct.set(res.product.id, [...(rowsByProduct.get(res.product.id) ?? []), r]);
      }
      if (r.qty === null) continue; // blank = not counted (never assumed zero)

      if (!res.product) {
        issues.unmatchedProducts.push({ kind: "product", warehouse: wh.name, sheetRow: r.row, text: `"${r.product}" [${r.unit ?? "no unit"}] = ${fmt(r.qty)} — ${res.why}.` });
        continue;
      }
      const p = res.product;
      const holds: string[] = [];
      if (typeof r.qty !== "number" || !Number.isFinite(r.qty) || r.qty < 0) {
        issues.unclearQuantities.push({ kind: "qty", warehouse: wh.name, sheetRow: r.row, text: `${r.product}: quantity "${r.qty}" is not a usable number.` });
        continue;
      }
      if (!Number.isInteger(r.qty)) holds.push(`partial quantity ${fmt(r.qty)} (sheet asks for full units)`);
      const sheetCode = unitCodeOf(r.unit);
      const catCode = unitCode(p.unitOfMeasure);
      if (!sheetCode || !catCode || sheetCode !== catCode) {
        const t = `${r.product}: sheet unit "${r.unit ?? "none"}" vs catalog unit "${p.unitOfMeasure ?? "none"}".`;
        issues.unitDiscrepancies.push({ kind: "unit", warehouse: wh.name, sheetRow: r.row, text: t });
        holds.push("unit differs from the catalog");
      }
      if (note && !offList) {
        issues.unitDiscrepancies.push({ kind: "note", warehouse: wh.name, sheetRow: r.row, text: `${r.product} = ${fmt(r.qty)} with note "${note}" — confirm the ${fmt(r.qty)} is in the listed unit (${r.unit ?? "?"}).` });
        holds.push(`note "${note}" — confirm unit`);
      }
      const b = bal.get(p.id) ?? 0;
      const c = cur.get(p.id) ?? 0;
      const since = Math.round((c - b) * 10000) / 10000;
      const adj = Math.round((r.qty - b) * 10000) / 10000;
      cells.push({
        warehouse: wh.name, warehouseId: wh.id, sheetRow: r.row, sheetProduct: r.product, sheetUnit: r.unit,
        productId: p.id, product: p.name, unit: p.unitOfMeasure, balanceAtCount: b, sinceCount: since, current: c,
        count: r.qty, adjustment: adj, afterPosting: Math.round((r.qty + since) * 10000) / 10000,
        status: "ready", holds, large: Math.abs(adj) >= 10 && Math.abs(adj) >= 0.5 * Math.max(Math.abs(b), r.qty, 1),
      });
    }

    // Two sheet rows landing on one catalog product at this warehouse.
    for (const [pid, rs] of rowsByProduct) {
      if (rs.length < 2) continue;
      const withQty = rs.filter((x) => x.qty !== null);
      issues.duplicates.push({ kind: "dup", warehouse: wh.name, text: `${nameById.get(pid)}: ${rs.length} sheet rows (${rs.map((x) => `row ${x.row} [${x.unit ?? "?"}] = ${x.qty ?? "blank"}`).join("; ")}) — shown separately, not combined.` });
      if (withQty.length) for (const cell of cells) if (cell.warehouseId === wh.id && cell.productId === pid) cell.holds.push("more than one sheet row for this product");
    }

    // Canopy shows stock, sheet cell blank → decision needed (blank is not zero).
    for (const [pid, rs] of rowsByProduct) {
      if (rs.some((x) => x.qty !== null)) continue;
      const b = bal.get(pid) ?? 0;
      if (Math.abs(b) > 1e-6) issues.blankWithStock.push({ kind: "blank", warehouse: wh.name, sheetRow: rs[0].row, text: `${nameById.get(pid)}: Canopy shows ${fmt(b)} at the count date; the sheet cell is blank. Not changed unless blank is confirmed to mean 0.` });
    }
    // Canopy shows stock for a product not on this tab at all.
    for (const [pid, b] of bal) {
      if (rowsOnSheet.has(pid) || Math.abs(b) < 1e-6) continue;
      issues.notOnSheetWithStock.push({ kind: "missing", warehouse: wh.name, text: `${nameById.get(pid) ?? pid}: Canopy shows ${fmt(b)}; not on the sheet. Not changed.` });
    }
  }

  for (const c of cells) if (c.holds.length) c.status = "hold";
  if (seenNoDate.size) issues.other.push({ kind: "date", text: `"Completed by" and "Count date" are blank on every tab (${[...seenNoDate].join(", ")}). The preview uses the end of the date in the file name as the count time; confirm the date, and whether counts were taken before or after that day's check-ins/check-outs.` });
  if (!sheetHasCounts) issues.other.push({ kind: "empty", text: "The sheet has no quantities." });

  return {
    source: sheet.source,
    countCutoff: input.countCutoff,
    cells,
    ready: cells.filter((c) => c.status === "ready").length,
    held: cells.filter((c) => c.status === "hold").length,
    issues,
  };
}
