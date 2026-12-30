// 12/23/2026 inventory reset — pure planning logic (COO 2026-12-30 approval). No
// database here, so it is unit-tested (lib/inventory-reset-core.test.ts).
//
// The reset sets EVERY product at the four warehouses to the managers' 12/23 count as of
// the end of 12/23/2026 (Eastern). Blank or unlisted = 0 — including inactive, merged and
// negative balances. Each change is ONE `adjustment` movement = target − balance at the
// cutoff, dated at the cutoff, so activity after the count still flows through. Counted
// cells whose balance already matches get a 0-quantity entry so they read as counted.

import type { CountSheet } from "./count-sheet-preview-core";
import { norm, unitCodeOf } from "./count-sheet-preview-core";

export const RESET_BATCH = "inventory-reset-2026-12-23";
export const RESET_REASON = "12/23/2026 inventory reset";
/** End of 12/23/2026 in Eastern time (EST = UTC−5). Balances "as of the count" include
 *  every movement dated on or before this instant; the reset is dated at it. */
export const RESET_CUTOFF = new Date("2026-12-24T04:59:59.999Z");
/** Manager-confirmed totals (units as of the count) — the reset refuses to post otherwise. */
export const RESET_EXPECTED_TOTALS: Record<string, number> = { "Vero Beach (HQ)": 369, Naples: 38, Stuart: 266, Orlando: 490 };

const TAB_TO_WAREHOUSE: Record<string, string> = { "vero beach": "Vero Beach (HQ)", stuart: "Stuart", orlando: "Orlando", naples: "Naples" };

export type ResetProduct = { id: string; name: string; unitOfMeasure: string | null; active: boolean };
export type ResetMove = { warehouseId: string; productId: string; quantity: number; counted: boolean };
export type ResetPlan = {
  targets: Map<string, Map<string, number>>; // warehouseId -> productId -> target
  moves: ResetMove[];
  problems: string[];
  totals: Record<string, number>; // warehouse name -> sum of targets
  countedCells: number;
};

const r4 = (x: number) => Math.round(x * 10000) / 10000;

export function planReset(input: {
  sheet: CountSheet;
  products: ResetProduct[]; // ALL products (active and inactive)
  warehouses: { id: string; name: string }[];
  balanceAtCutoff: Map<string, Map<string, number>>;
  /** Approved per-row decisions: returns the product a row posts to (unit check skipped). */
  override?: (tab: string, row: { row: number; product: string }) => string | null;
  unitCode?: (uom: string | null) => string | null;
}): ResetPlan {
  const unitCode = input.unitCode ?? ((u: string | null) => (u ? u.toUpperCase() : null));
  const problems: string[] = [];
  const targets = new Map<string, Map<string, number>>();
  const totals: Record<string, number> = {};
  let countedCells = 0;

  const active = input.products.filter((p) => p.active);
  const byNorm = new Map<string, ResetProduct[]>();
  for (const p of active) byNorm.set(norm(p.name), [...(byNorm.get(norm(p.name)) ?? []), p]);
  const productIds = new Set(input.products.map((p) => p.id));

  const covered = new Set<string>();
  for (const tab of input.sheet.tabs) {
    const whName = TAB_TO_WAREHOUSE[norm(tab.tab)] ?? TAB_TO_WAREHOUSE[norm(tab.branch)];
    const wh = input.warehouses.find((w) => norm(w.name) === norm(whName));
    if (!wh) { problems.push(`Sheet tab "${tab.tab}" matches no warehouse.`); continue; }
    if (covered.has(wh.id)) { problems.push(`Two sheet tabs map to ${wh.name}.`); continue; }
    covered.add(wh.id);
    const t = new Map<string, number>();
    const fromRow = new Map<string, number>();
    for (const r of tab.rows) {
      if (r.qty === null) continue; // blank → 0 (handled below as "unlisted")
      countedCells++;
      if (typeof r.qty !== "number" || !Number.isFinite(r.qty) || r.qty < 0) { problems.push(`${wh.name} row ${r.row}: quantity "${r.qty}" is not usable.`); continue; }
      let pid = input.override?.(tab.tab, r) ?? null;
      if (pid && !productIds.has(pid)) { problems.push(`${wh.name} row ${r.row}: approved product for "${r.product}" not found.`); continue; }
      if (!pid) {
        const hits = byNorm.get(norm(r.product)) ?? [];
        if (hits.length !== 1) { problems.push(`${wh.name} row ${r.row}: "${r.product}" = ${r.qty} ${hits.length ? `matches ${hits.length} active products` : "matches no active catalog product"}.`); continue; }
        const sheetCode = unitCodeOf(r.unit);
        const catCode = unitCode(hits[0].unitOfMeasure);
        if (!sheetCode || sheetCode !== catCode) { problems.push(`${wh.name} row ${r.row}: "${r.product}" unit "${r.unit}" ≠ catalog unit "${hits[0].unitOfMeasure}".`); continue; }
        pid = hits[0].id;
      }
      if (fromRow.has(pid)) { problems.push(`${wh.name}: rows ${fromRow.get(pid)} and ${r.row} both count the same product.`); continue; }
      fromRow.set(pid, r.row);
      t.set(pid, r.qty);
    }
    targets.set(wh.id, t);
    totals[wh.name] = r4([...t.values()].reduce((s, x) => s + x, 0));
  }
  for (const w of input.warehouses) if (RESET_EXPECTED_TOTALS[w.name] !== undefined && !covered.has(w.id)) problems.push(`No sheet tab for ${w.name}.`);

  const moves: ResetMove[] = [];
  for (const [whId, t] of targets) {
    const bal = input.balanceAtCutoff.get(whId) ?? new Map<string, number>();
    const ids = new Set<string>([...productIds, ...bal.keys()]);
    for (const pid of ids) {
      const target = t.get(pid) ?? 0;
      const delta = r4(target - (bal.get(pid) ?? 0));
      const counted = t.has(pid);
      if (Math.abs(delta) > 1e-6 || counted) moves.push({ warehouseId: whId, productId: pid, quantity: Math.abs(delta) > 1e-6 ? delta : 0, counted });
    }
  }
  return { targets, moves, problems, totals, countedCells };
}

/** Totals check against the manager-confirmed figures. */
export function totalsProblems(totals: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [wh, want] of Object.entries(RESET_EXPECTED_TOTALS)) {
    if (Math.abs((totals[wh] ?? 0) - want) > 1e-6) out.push(`${wh}: sheet total ${totals[wh] ?? 0} ≠ confirmed ${want}.`);
  }
  return out;
}
