import { prisma } from "@/lib/prisma";

/**
 * Physical stock-count support for the scan-to-issue flow.
 *
 * A product is considered "counted at a branch" when at least one `adjustment`
 * movement whose reason marks it as a physical count/reconciliation exists for
 * that product at that warehouse. We never store a separate counted flag — like
 * on-hand, counted-state is derived from the movement ledger (CORE DATA RULE).
 *
 * The stock-count screen (`/inventory/stock-count`) writes one `adjustment`
 * movement per product = (counted − current). When the delta is zero we still
 * write a 0-quantity count adjustment so the product is recorded as counted
 * (on-hand is unchanged — adding 0 — and the audit trail shows "counted, no
 * change").
 *
 * Products that have NEVER been counted get a conservative check-out cap of 40
 * units (we can't trust their on-hand), with a "Not yet counted" badge; once
 * counted, the cap is the real on-hand.
 *
 * COO 2026-12-03 ("when we have an amount within the warehouse, it can be
 * disbursed accordingly"): on-hand is ESTABLISHED — and check-out uses the real
 * on-hand — when any of these exist for the product at that warehouse:
 *   • a shelf count / reconciliation adjustment (isCountReason);
 *   • the 10/30/2026 go-live baseline (lib/onhand-baseline.ts) — a physical
 *     count, deliberately written without the word "count" so it isn't mistaken
 *     for a later shelf count elsewhere (pack units, "counted since" warnings);
 *   • a received invoice (a positive check_in) — documented stock that arrived.
 * Before this, a product whose stock came only from the go-live count or from
 * invoices (e.g. 160 FB of LESCO 0-0-18 at Vero, all received on invoices) read
 * as "not yet counted" and was capped at 40 at check-out.
 */

/** Marker written into a count adjustment's reason (prefix). */
export const COUNT_REASON_PREFIX = "Physical count";

/** Cap on check-out quantity for a product that has never been counted. */
export const NOT_COUNTED_CAP = 40;

/** True when a movement reason marks it as a physical count / reconciliation. */
export function isCountReason(reason: string | null | undefined): boolean {
  return /count|reconcil/i.test(reason ?? "");
}

/** Reason prefix of the 10/30/2026 go-live physical-count baseline movements. */
export const BASELINE_REASON_PREFIX = "Go-live on-hand baseline";

/** Reason prefix of the 12/23/2026 inventory reset (a full physical count). */
export const RESET_REASON_PREFIX = "12/23/2026 inventory reset";

/** True when this movement establishes a product's on-hand at its warehouse. */
export function establishesOnHand(m: { type: string; reason: string | null; quantity?: number }): boolean {
  if (m.type === "adjustment") return isCountReason(m.reason) || (m.reason ?? "").startsWith(BASELINE_REASON_PREFIX) || (m.reason ?? "").startsWith(RESET_REASON_PREFIX);
  if (m.type === "check_in") return (m.quantity ?? 1) > 0;
  return false;
}

/**
 * The set of product ids whose on-hand is established at a warehouse (counted,
 * in the go-live baseline, or received on an invoice). Computed in JS so the
 * reason match is case-reliable across SQLite (local) and Postgres (prod).
 */
export async function countedProductIds(warehouseId: string): Promise<Set<string>> {
  return (await countedProductIdsByWarehouse(warehouseId)).get(warehouseId) ?? new Set<string>();
}

/** Same, for every warehouse at once (or one): warehouseId → product ids. */
export async function countedProductIdsByWarehouse(warehouseId?: string): Promise<Map<string, Set<string>>> {
  const rows = await prisma.stockMovement.findMany({
    where: { ...(warehouseId ? { warehouseId } : {}), type: { in: ["adjustment", "check_in"] } },
    select: { productId: true, warehouseId: true, type: true, reason: true, quantity: true },
  });
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!establishesOnHand(r)) continue;
    let set = out.get(r.warehouseId);
    if (!set) { set = new Set(); out.set(r.warehouseId, set); }
    set.add(r.productId);
  }
  return out;
}

/**
 * Products RECEIVED at a warehouse (a positive check_in from a confirmed invoice),
 * per warehouse. COO 2026-12-03: "if it is checked in then the product becomes
 * available to disperse and should be counted as on hand into the corresponding
 * warehouse" — so received stock is dispensable there even while the product
 * still waits in the catalog-approval queue.
 */
export async function receivedProductIdsByWarehouse(warehouseId?: string): Promise<Map<string, Set<string>>> {
  const rows = await prisma.stockMovement.findMany({
    where: { ...(warehouseId ? { warehouseId } : {}), type: "check_in", quantity: { gt: 0 } },
    select: { productId: true, warehouseId: true },
    distinct: ["productId", "warehouseId"],
  });
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    let set = out.get(r.warehouseId);
    if (!set) { set = new Set(); out.set(r.warehouseId, set); }
    set.add(r.productId);
  }
  return out;
}
