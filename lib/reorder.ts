import { prisma } from "@/lib/prisma";
import { qty } from "@/lib/format";

import { assess, fingerprint, isConsumable, RULES } from "@/lib/reorder-core";

// The reorder / low-stock agent. Rules live in lib/reorder-core.ts (rebuilt COO
// 2026-12-31 — consumables only, real usage + buying patterns, bought-to-order items
// skipped, flag only out of stock or ≤ 14 days of cover). On top of the rules:
//   - managers can mark an item "Not needed here" (Setting REORDER_FEEDBACK_KEY, 90 days);
//   - the nightly Claude review (lib/reorder-ai.ts) can suppress an item it judges not
//     needed for the CURRENT data (verdict keyed by a fingerprint of the inputs, so it
//     goes stale as soon as stock or usage changes). Claude can only remove noise; it
//     never adds an item the rules didn't find.
// Files "low_stock" alerts upserted by a stable dedupeKey; recovered items auto-close.

export const REORDER_FEEDBACK_KEY = "reorder_feedback";
export const REORDER_AI_KEY = "reorder_ai_review";
export const FEEDBACK_DAYS = 90;

export type ReorderFinding = {
  productId: string;
  productName: string;
  unit: string;
  category: string | null;
  warehouseId: string;
  warehouseName: string;
  branch: string | null; // branch key (vero|stuart|orlando|naples), from the warehouse name
  onHand: number;
  dailyRunRate: number;
  runRate30: number; // usage units per 30 days (display)
  coverDays: number; // how many days current on-hand lasts at the run-rate
  cadenceDays: number; // typical interval between reorders (check-ins)
  reorderQty: number; // typical (or Claude-suggested) reorder size
  reorderPointUnits: number;
  regular: boolean; // low cadence variance ⇒ a dependable purchasing pattern
  outOfStock: boolean;
  severity: "warning" | "critical";
  message: string;
  usageDays: number;
  receipts: number;
  fingerprint: string;
  aiNote?: string; // Claude's one-line read of the pattern, when reviewed
};

export type ReorderSkip = { productId: string; productName: string; warehouseName: string; reason: string };
export type ReorderSummary = { low_stock: number };
export type ReorderFeedback = Record<string, { by: string; at: string; note?: string }>;
export type AiVerdict = { fingerprint: string; verdict: "reorder" | "not_needed"; reason: string; qty?: number | null };
export type AiReview = { at: string; model: string; verdicts: Record<string, AiVerdict> };

/** Map a warehouse name ("Vero Beach (HQ)", "Stuart", …) to a branch key. */
function branchKeyFromWarehouseName(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes("vero")) return "vero";
  if (n.includes("stuart")) return "stuart";
  if (n.includes("orlando")) return "orlando";
  if (n.includes("naples")) return "naples";
  return null;
}

async function readJsonSetting<T>(key: string): Promise<T | null> {
  const s = await prisma.setting.findUnique({ where: { key } }).catch(() => null);
  try { return s ? (JSON.parse(s.value) as T) : null; } catch { return null; }
}
export const readReorderFeedback = () => readJsonSetting<ReorderFeedback>(REORDER_FEEDBACK_KEY).then((x) => x ?? {});
export const readAiReview = () => readJsonSetting<AiReview>(REORDER_AI_KEY);

/**
 * Low-stock / reorder-due findings across every product+warehouse, plus (when asked)
 * the reason each other stocked item was NOT flagged. Pure read — files nothing.
 * `raw: true` skips the manager + Claude suppression (used by the Claude review itself).
 */
export async function computeReorderDetail(opts: { raw?: boolean } = {}): Promise<{ findings: ReorderFinding[]; skipped: ReorderSkip[] }> {
  const now = new Date();
  const usageSince = new Date(now.getTime() - RULES.usageWindowDays * 864e5);
  const recSince = new Date(now.getTime() - RULES.receiptWindowDays * 864e5);
  const [onHandRows, outs, ins, warehouses, feedback, ai] = await Promise.all([
    prisma.stockMovement.groupBy({ by: ["productId", "warehouseId"], _sum: { quantity: true } }),
    prisma.stockMovement.findMany({ where: { type: "check_out", reversedBy: null, createdAt: { gte: usageSince } }, select: { productId: true, warehouseId: true, quantity: true, createdAt: true } }),
    prisma.stockMovement.findMany({ where: { type: "check_in", reversedBy: null, quantity: { gt: 0 }, createdAt: { gte: recSince } }, select: { productId: true, warehouseId: true, quantity: true, createdAt: true } }),
    prisma.warehouse.findMany({ select: { id: true, name: true } }),
    opts.raw ? Promise.resolve({} as ReorderFeedback) : readReorderFeedback(),
    opts.raw ? Promise.resolve(null) : readAiReview(),
  ]);
  const key = (p: string, w: string) => `${p}::${w}`;
  const onHand = new Map(onHandRows.map((r) => [key(r.productId, r.warehouseId), r._sum.quantity ?? 0]));
  const group = (rows: { productId: string; warehouseId: string; quantity: number; createdAt: Date }[]) => {
    const m = new Map<string, { at: Date; qty: number }[]>();
    for (const r of rows) {
      const k = key(r.productId, r.warehouseId);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push({ at: r.createdAt, qty: Math.abs(r.quantity) });
    }
    return m;
  };
  const usage = group(outs);
  const receipts = group(ins);
  const pairs = new Set([...usage.keys(), ...receipts.keys()]);
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set([...pairs].map((k) => k.split("::")[0]))] } },
    select: { id: true, name: true, unitOfMeasure: true, active: true, category: true, division: true },
  });
  const pById = new Map(products.map((p) => [p.id, p]));
  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  const findings: ReorderFinding[] = [];
  const skipped: ReorderSkip[] = [];
  const fbCutoff = now.getTime() - FEEDBACK_DAYS * 864e5;

  for (const k of pairs) {
    const [productId, warehouseId] = k.split("::");
    const product = pById.get(productId);
    if (!product || !product.active) continue;
    const whFull = whName.get(warehouseId) ?? "warehouse";
    const skip = (reason: string) => skipped.push({ productId, productName: product.name, warehouseName: whFull, reason });
    const stock = onHand.get(k) ?? 0;
    const a = assess({ now, onHand: stock, checkouts: usage.get(k) ?? [], receipts: receipts.get(k) ?? [], consumable: isConsumable(product) });
    if (!a.flag) { skip(a.skip); continue; }
    const fp = fingerprint(stock, a.receipts, a.usageDays);
    const fb = feedback[`${productId}:${warehouseId}`];
    if (fb && new Date(fb.at).getTime() >= fbCutoff) { skip(`marked "Not needed here" by ${fb.by}${fb.note ? ` — ${fb.note}` : ""}`); continue; }
    const v = ai?.verdicts[`${productId}:${warehouseId}`];
    const verdict = v && v.fingerprint === fp ? v : null;
    if (verdict?.verdict === "not_needed") { skip(`Claude review: ${verdict.reason}`); continue; }

    const reorderQty = verdict?.qty && verdict.qty > 0 && verdict.qty <= a.reorderQty * 3 + 5 ? verdict.qty : a.reorderQty;
    const unit = product.unitOfMeasure;
    const wh = whFull.replace(" (HQ)", "");
    const rq = `Reorder ~${qty(Math.round(reorderQty))} ${unit}.`;
    const message = a.outOfStock
      ? `${product.name} — ${wh}: OUT OF STOCK; technicians use ~${qty(Math.round(a.runRate30))}/30d${a.regular ? `, usually reordered every ~${Math.round(a.cadenceDays)} days` : ""}. ${rq}`
      : `${product.name} — ${wh}: ${qty(stock)} on hand (~${Math.max(0, Math.round(a.coverDays))} days left at ~${qty(Math.round(a.runRate30))}/30d). ${rq}`;
    findings.push({
      productId, productName: product.name, unit, category: product.category, warehouseId, warehouseName: whFull, branch: branchKeyFromWarehouseName(whFull),
      onHand: stock, dailyRunRate: a.dailyRunRate, runRate30: a.runRate30, coverDays: a.coverDays, cadenceDays: a.cadenceDays, reorderQty,
      reorderPointUnits: a.dailyRunRate * RULES.lowCoverDays, regular: a.regular, outOfStock: a.outOfStock, severity: a.severity,
      message: verdict?.reason ? `${message} ${verdict.reason}` : message, usageDays: a.usageDays, receipts: a.receipts, fingerprint: fp,
      aiNote: verdict?.reason,
    });
  }
  const rank = { critical: 0, warning: 1 } as const;
  findings.sort((x, y) => rank[x.severity] - rank[y.severity] || x.coverDays - y.coverDays);
  return { findings, skipped };
}

/** Low-stock / reorder-due findings (after manager + Claude review). */
export async function computeReorderFindings(): Promise<ReorderFinding[]> {
  return (await computeReorderDetail()).findings;
}

/**
 * Low-stock findings for a branch (or all branches when branch is null/omitted).
 * Reused by manager reminders and the dashboard tile.
 */
export async function lowStockForBranch(branch?: string | null): Promise<ReorderFinding[]> {
  const findings = await computeReorderFindings();
  return branch ? findings.filter((f) => f.branch === branch) : findings;
}

/**
 * File low-stock findings as alerts, mirroring the anomaly agent: upsert by a
 * stable dedupeKey (never overriding the user's status), and auto-close open
 * low-stock alerts whose product+warehouse has recovered so the list stays true.
 */
export async function runReorderChecks(): Promise<ReorderSummary> {
  const findings = await computeReorderFindings();
  const live = new Set<string>();

  for (const f of findings) {
    const dedupeKey = `low_stock:${f.productId}:${f.warehouseId}`;
    live.add(dedupeKey);
    await prisma.alert.upsert({
      where: { dedupeKey },
      create: {
        dedupeKey,
        type: "low_stock",
        productId: f.productId,
        message: f.message,
        severity: f.severity,
        status: "open",
      },
      // Refresh wording/severity but never override the user's status choice.
      update: { message: f.message, severity: f.severity },
    });
  }

  // Recovered items: close any still-open low-stock alert that no longer trips,
  // so a restocked product drops off the active list on the next scan.
  const openLow = await prisma.alert.findMany({
    where: { type: "low_stock", status: { in: ["open", "acknowledged"] } },
    select: { id: true, dedupeKey: true },
  });
  const stale = openLow.filter((a) => a.dedupeKey && !live.has(a.dedupeKey)).map((a) => a.id);
  if (stale.length > 0) {
    await prisma.alert.updateMany({ where: { id: { in: stale } }, data: { status: "dismissed" } });
  }

  return { low_stock: findings.length };
}
