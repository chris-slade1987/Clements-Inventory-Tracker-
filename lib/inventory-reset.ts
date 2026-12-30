import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { uomCode } from "@/lib/uom";
import { categorizeProduct } from "@/lib/constants";
import { establishesOnHand } from "@/lib/stock-count";
import { norm, type CountSheet } from "@/lib/count-sheet-preview-core";
import { planReset, totalsProblems, RESET_BATCH, RESET_CUTOFF, RESET_EXPECTED_TOTALS, RESET_REASON } from "@/lib/inventory-reset-core";
import sheet1223 from "@/prisma/data/inventory-counts/2026-12-23-branch-count.json";

// 12/23/2026 INVENTORY RESET (COO approval 2026-12-30). Runs ONCE from the hourly cron
// (app/api/weather/refresh). Steps, in order — any failed check stops it before a single
// stock movement is written:
//   1. Save a CSV of every balance (now and as of the count) → Setting RESET_SNAPSHOT_KEY.
//   2. Catalog fixes approved with the reset: LESCO Crosscheck PL EA → FB (1 unit = 1 bag,
//      no quantity conversion); new approved products "Advion WDG Insecticide 16.5 oz.
//      Bottle" (B) and "Dekko Silverfish Paks" (C) — an existing row is reused, never
//      duplicated.
//   3. Plan (lib/inventory-reset-core.ts) and refuse on any unmatched row, unit mismatch,
//      duplicate, or a total that isn't Vero 369 / Naples 38 / Stuart 266 / Orlando 490.
//   4. Post one `adjustment` per change, labelled "12/23/2026 inventory reset", dated the
//      end of 12/23 ET, batch RESET_BATCH. Nothing else is edited or deleted.
//   5. Verify and record the result (Setting RESET_KEY) for Data Review → 12/23 count.
// Reversible: reverseInventoryReset() posts an equal-and-opposite entry for every batch
// row (same date), restoring every balance exactly.

export const RESET_KEY = "inventory_reset_2026_12_23";
export const RESET_SNAPSHOT_KEY = "inventory_reset_2026_12_23_snapshot";
const REVISION = "v1";
const OWNER_EMAIL = "c.slade@clementspestcontrol.com"; // as lib/signin-send-once.ts
const APPROVAL_NOTE = "Approved onto catalog by Chris Slade with the 12/23/2026 inventory reset (2026-12-30).";
const WDG_BOTTLE = "Advion WDG Insecticide 16.5 oz. Bottle";
const DEKKO = "Dekko Silverfish Paks";
const CROSSCHECK_PL = "LESCO Crosscheck PL Granular Insecticide 25 LB. Bag";
const WDG_PACKET_ROW = /^advion wdg insecticide 5 packets/;

type Db = PrismaClient | Prisma.TransactionClient;
export type ResetState = {
  revision: string;
  status: "posted" | "failed" | "reversed";
  at: string;
  problems?: string[];
  catalog?: string[];
  posted?: { movements: number; changed: number; countedNoChange: number; byWarehouse: Record<string, { changed: number; unitsIn: number; unitsOut: number }> };
  verify?: Verify;
  reversedAt?: string;
  reversedBy?: string;
  reversal?: { movements: number; restored: boolean };
  emailed?: string;
};
type Verify = {
  totalsAtCount: Record<string, number>;
  totalsOk: boolean;
  mismatches: string[];
  negativesAtCount: string[];
  inactiveNotZero: string[];
  notAvailable: string[];
  historyUnchanged: boolean;
  activitySinceCount: Record<string, number>;
  negativesNow: string[];
  lateInvoices: string[];
  stuartWriteIns: string[];
};

const r4 = (x: number) => Math.round(x * 10000) / 10000;

async function balances(db: Db, upTo?: Date) {
  const rows = await db.stockMovement.groupBy({ by: ["warehouseId", "productId"], where: upTo ? { createdAt: { lte: upTo } } : {}, _sum: { quantity: true } });
  const m = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!m.has(r.warehouseId)) m.set(r.warehouseId, new Map());
    m.get(r.warehouseId)!.set(r.productId, r4(r._sum.quantity ?? 0));
  }
  return m;
}

async function nonBatchFingerprint(db: Db) {
  const a = await db.stockMovement.aggregate({ where: { OR: [{ importBatchId: null }, { importBatchId: { not: RESET_BATCH } }] }, _count: { _all: true }, _sum: { quantity: true } });
  return `${a._count._all}:${r4(a._sum.quantity ?? 0)}`;
}

export async function readResetState(): Promise<ResetState | null> {
  const s = await prisma.setting.findUnique({ where: { key: RESET_KEY } });
  try { return s ? (JSON.parse(s.value) as ResetState) : null; } catch { return null; }
}
async function saveState(st: ResetState) {
  const value = JSON.stringify(st);
  await prisma.setting.upsert({ where: { key: RESET_KEY }, update: { value }, create: { key: RESET_KEY, value } });
}

const csv = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Every product × warehouse with a non-zero balance now or at the count. */
export async function buildBalanceSnapshotCsv(): Promise<string> {
  const [products, warehouses, now, atCount] = await Promise.all([
    prisma.product.findMany({ select: { id: true, name: true, unitOfMeasure: true, active: true, approved: true } }),
    prisma.warehouse.findMany({ select: { id: true, name: true } }),
    balances(prisma),
    balances(prisma, RESET_CUTOFF),
  ]);
  const pById = new Map(products.map((p) => [p.id, p]));
  const lines = [["Warehouse", "Product", "Product id", "Unit", "Active", "Approved", "Balance at end of 12/23/2026", "Balance now"].join(",")];
  for (const w of warehouses) {
    const ids = new Set([...(now.get(w.id)?.keys() ?? []), ...(atCount.get(w.id)?.keys() ?? [])]);
    for (const id of ids) {
      const a = atCount.get(w.id)?.get(id) ?? 0, n = now.get(w.id)?.get(id) ?? 0;
      if (Math.abs(a) < 1e-6 && Math.abs(n) < 1e-6) continue;
      const p = pById.get(id);
      lines.push([w.name, p?.name ?? id, id, p?.unitOfMeasure, p?.active, p?.approved, a, n].map(csv).join(","));
    }
  }
  return lines.join("\n");
}

/** Approved catalog changes that go with the reset. Reuses an existing row; never duplicates. */
async function prepareCatalog(): Promise<{ notes: string[]; problems: string[]; ids: { wdg?: string; dekko?: string; pl?: string } }> {
  const notes: string[] = [];
  const problems: string[] = [];
  const ids: { wdg?: string; dekko?: string; pl?: string } = {};
  const all = await prisma.product.findMany({ select: { id: true, name: true, unitOfMeasure: true, active: true, approved: true, confirmed: true, notes: true, category: true, division: true, subdivision: true, manufacturer: true, activeIngredient: true, targetPest: true, applicationMethod: true, epaRegNumber: true, sdsUrl: true } });
  const withNote = (n: string | null) => (n?.includes(APPROVAL_NOTE) ? n : [n, APPROVAL_NOTE].filter(Boolean).join("\n"));

  // Crosscheck PL: EA → FB.
  const pl = all.filter((p) => p.active && norm(p.name) === norm(CROSSCHECK_PL));
  if (pl.length !== 1) problems.push(`"${CROSSCHECK_PL}": found ${pl.length} active products (need exactly 1).`);
  else {
    ids.pl = pl[0].id;
    if (uomCode(pl[0].unitOfMeasure) !== "FB") {
      await prisma.product.update({ where: { id: pl[0].id }, data: { unitOfMeasure: "FB" } });
      notes.push(`${CROSSCHECK_PL}: unit ${pl[0].unitOfMeasure} → FB (1 unit = 1 bag; quantities not converted).`);
    } else notes.push(`${CROSSCHECK_PL}: unit already FB.`);
  }

  // Advion WDG 16.5 oz. bottle (separate from the 5-packet product).
  const wdgHits = all.filter((p) => /advion\s*wdg/i.test(p.name) && /16\.5/.test(p.name));
  const packet = all.find((p) => p.active && /^advion wdg insecticide 5 packets/i.test(p.name));
  if (wdgHits.length > 1) problems.push(`Advion WDG 16.5 oz.: ${wdgHits.length} existing products look like it (${wdgHits.map((p) => p.name).join(" / ")}) — not merged automatically.`);
  else if (wdgHits.length === 1) {
    const p = wdgHits[0];
    await prisma.product.update({ where: { id: p.id }, data: { name: WDG_BOTTLE, unitOfMeasure: "B", active: true, approved: true, confirmed: true, notes: withNote(p.notes) } });
    ids.wdg = p.id;
    notes.push(`Advion WDG bottle: existing product "${p.name}" made the approved "${WDG_BOTTLE}" (unit B) — no duplicate created.`);
  } else {
    const p = await prisma.product.create({ data: {
      name: WDG_BOTTLE, unitOfMeasure: "B", approved: true, confirmed: true, active: true,
      category: packet?.category ?? categorizeProduct(WDG_BOTTLE), division: packet?.division ?? "GHP", subdivision: packet?.subdivision ?? "General Insecticide",
      manufacturer: packet?.manufacturer ?? null, activeIngredient: packet?.activeIngredient ?? null, targetPest: packet?.targetPest ?? null,
      applicationMethod: packet?.applicationMethod ?? null, epaRegNumber: packet?.epaRegNumber ?? null, sdsUrl: packet?.sdsUrl ?? null,
      distributorSku: "63953N", vendorItemNumbers: "63953N",
      notes: `${APPROVAL_NOTE}\nSize 16.5 oz. confirmed from purchase records: SiteOne item 63953N "Advion WDG Insecticide 16.5 oz." (Sept 2026 Vero invoice). Separate from the 5-packet product.`,
    } });
    ids.wdg = p.id;
    notes.push(`Created approved product "${WDG_BOTTLE}" (unit B; SiteOne 63953N).`);
  }

  // Dekko Silverfish Paks (case).
  const dekkoHits = all.filter((p) => /dekko|silverfish\s*pak/i.test(p.name));
  if (dekkoHits.length > 1) problems.push(`Dekko: ${dekkoHits.length} existing products look like it (${dekkoHits.map((p) => p.name).join(" / ")}) — not merged automatically.`);
  else if (dekkoHits.length === 1) {
    const p = dekkoHits[0];
    await prisma.product.update({ where: { id: p.id }, data: { name: DEKKO, unitOfMeasure: "C", active: true, approved: true, confirmed: true, notes: withNote(p.notes) } });
    ids.dekko = p.id;
    notes.push(`Dekko: existing product "${p.name}" made the approved "${DEKKO}" (unit C) — no duplicate created.`);
  } else {
    const p = await prisma.product.create({ data: { name: DEKKO, unitOfMeasure: "C", approved: true, confirmed: true, active: true, category: categorizeProduct(DEKKO, "", "silverfish", "C"), division: "GHP", subdivision: "Bait", notes: APPROVAL_NOTE } });
    ids.dekko = p.id;
    notes.push(`Created approved product "${DEKKO}" (unit C).`);
  }
  return { notes, problems, ids };
}

/** The one-time reset. Safe to call repeatedly; does nothing once posted, failed or reversed. */
export async function runInventoryReset1223(): Promise<{ ran: boolean; state?: ResetState }> {
  const prior = await readResetState();
  if (prior && prior.revision === REVISION) return { ran: false, state: prior };
  if (prior && prior.status !== "failed") return { ran: false, state: prior };

  // One runner only (cron and the button could overlap): a unique Setting key is the lock.
  try {
    await prisma.setting.create({ data: { key: `${RESET_KEY}_lock_${REVISION}`, value: new Date().toISOString() } });
  } catch {
    return { ran: false, state: prior ?? undefined };
  }
  const at = new Date().toISOString();
  const already = await prisma.stockMovement.count({ where: { importBatchId: RESET_BATCH } });
  if (already > 0) {
    const st: ResetState = { revision: REVISION, status: "failed", at, problems: [`${already} reset movements already exist — not posting again.`] };
    await saveState(st);
    return { ran: true, state: st };
  }

  // 1) Snapshot first — read back to be sure it is stored before anything changes.
  const snap = await buildBalanceSnapshotCsv();
  await prisma.setting.upsert({ where: { key: RESET_SNAPSHOT_KEY }, update: { value: snap }, create: { key: RESET_SNAPSHOT_KEY, value: snap } });
  const back = await prisma.setting.findUnique({ where: { key: RESET_SNAPSHOT_KEY } });
  if (back?.value !== snap) {
    const st: ResetState = { revision: REVISION, status: "failed", at, problems: ["Balance snapshot could not be saved — nothing posted."] };
    await saveState(st);
    return { ran: true, state: st };
  }

  // 2) Catalog fixes, 3) plan + checks.
  const cat = await prepareCatalog();
  const [products, warehouses, atCount] = await Promise.all([
    prisma.product.findMany({ select: { id: true, name: true, unitOfMeasure: true, active: true, approved: true, confirmed: true } }),
    prisma.warehouse.findMany({ where: { name: { in: Object.keys(RESET_EXPECTED_TOTALS) } }, select: { id: true, name: true } }),
    balances(prisma, RESET_CUTOFF),
  ]);
  const plan = planReset({
    sheet: sheet1223 as CountSheet,
    products,
    warehouses,
    balanceAtCutoff: atCount,
    unitCode: uomCode,
    override: (tab, row) => {
      const n = norm(row.product);
      if (WDG_PACKET_ROW.test(n)) return norm(tab) === "vero beach" ? cat.ids.wdg ?? "missing-wdg" : null;
      if (n === norm(DEKKO)) return cat.ids.dekko ?? "missing-dekko";
      if (n === norm(CROSSCHECK_PL)) return cat.ids.pl ?? "missing-pl";
      return null;
    },
  });
  const problems = [...cat.problems, ...plan.problems, ...totalsProblems(plan.totals)];
  if (warehouses.length !== 4) problems.push(`Found ${warehouses.length} of the 4 warehouses.`);
  if (problems.length) {
    const st: ResetState = { revision: REVISION, status: "failed", at, problems, catalog: cat.notes };
    await saveState(st);
    st.emailed = await emailSummary(st);
    await saveState(st);
    return { ran: true, state: st };
  }

  // 4) Post — one transaction, re-checking nothing was posted meanwhile.
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL }, select: { id: true } });
  const uById = new Map(products.map((p) => [p.id, uomCode(p.unitOfMeasure)]));
  const before = await nonBatchFingerprint(prisma);
  await prisma.$transaction(async (tx) => {
    if ((await tx.stockMovement.count({ where: { importBatchId: RESET_BATCH } })) > 0) throw new Error("reset already posted");
    await tx.stockMovement.createMany({
      data: plan.moves.map((mv) => ({
        type: "adjustment", productId: mv.productId, warehouseId: mv.warehouseId, quantity: mv.quantity, unit: uById.get(mv.productId) ?? null,
        reason: RESET_REASON, createdAt: RESET_CUTOFF, movementDate: RESET_CUTOFF, importBatchId: RESET_BATCH, source: "count-sheet-2026-12-23", userId: owner?.id ?? null,
      })),
    });
  }, { timeout: 60000 });

  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  const byWarehouse: Record<string, { changed: number; unitsIn: number; unitsOut: number }> = {};
  for (const mv of plan.moves) {
    const k = whName.get(mv.warehouseId)!;
    byWarehouse[k] ??= { changed: 0, unitsIn: 0, unitsOut: 0 };
    if (mv.quantity !== 0) byWarehouse[k].changed++;
    if (mv.quantity > 0) byWarehouse[k].unitsIn = r4(byWarehouse[k].unitsIn + mv.quantity);
    if (mv.quantity < 0) byWarehouse[k].unitsOut = r4(byWarehouse[k].unitsOut - mv.quantity);
  }
  const st: ResetState = {
    revision: REVISION, status: "posted", at, catalog: cat.notes,
    posted: { movements: plan.moves.length, changed: plan.moves.filter((m) => m.quantity !== 0).length, countedNoChange: plan.moves.filter((m) => m.quantity === 0).length, byWarehouse },
  };
  st.verify = await verifyReset(plan.targets, warehouses, before);
  await saveState(st);
  st.emailed = await emailSummary(st);
  await saveState(st);
  return { ran: true, state: st };
}

/** Post-reset checks. Re-runnable (the page re-checks live). */
export async function verifyReset(targets: Map<string, Map<string, number>>, warehouses: { id: string; name: string }[], historyBefore?: string): Promise<Verify> {
  const [products, atCount, now] = await Promise.all([
    prisma.product.findMany({ select: { id: true, name: true, active: true, approved: true, confirmed: true } }),
    balances(prisma, RESET_CUTOFF),
    balances(prisma),
  ]);
  const pById = new Map(products.map((p) => [p.id, p]));
  const name = (id: string) => pById.get(id)?.name ?? id;
  const v: Verify = { totalsAtCount: {}, totalsOk: true, mismatches: [], negativesAtCount: [], inactiveNotZero: [], notAvailable: [], historyUnchanged: true, activitySinceCount: {}, negativesNow: [], lateInvoices: [], stuartWriteIns: [] };
  const established = new Map<string, Set<string>>();
  const est = await prisma.stockMovement.findMany({ where: { type: { in: ["adjustment", "check_in"] } }, select: { productId: true, warehouseId: true, type: true, reason: true, quantity: true } });
  for (const r of est) if (establishesOnHand(r)) { if (!established.has(r.warehouseId)) established.set(r.warehouseId, new Set()); established.get(r.warehouseId)!.add(r.productId); }

  for (const w of warehouses) {
    const a = atCount.get(w.id) ?? new Map<string, number>();
    const n = now.get(w.id) ?? new Map<string, number>();
    const t = targets.get(w.id) ?? new Map<string, number>();
    v.totalsAtCount[w.name] = r4([...a.values()].reduce((s, x) => s + x, 0));
    if (Math.abs(v.totalsAtCount[w.name] - (RESET_EXPECTED_TOTALS[w.name] ?? 0)) > 1e-6) v.totalsOk = false;
    for (const id of new Set([...a.keys(), ...t.keys()])) {
      const got = a.get(id) ?? 0, want = t.get(id) ?? 0;
      if (Math.abs(got - want) > 1e-6) v.mismatches.push(`${w.name}: ${name(id)} is ${got} at the count, sheet says ${want}.`);
      if (got < -1e-6) v.negativesAtCount.push(`${w.name}: ${name(id)} ${got}`);
      if (pById.get(id) && !pById.get(id)!.active && Math.abs(got) > 1e-6) v.inactiveNotZero.push(`${w.name}: ${name(id)} ${got}`);
    }
    v.activitySinceCount[w.name] = r4([...n.values()].reduce((s, x) => s + x, 0) - v.totalsAtCount[w.name]);
    for (const [id, q] of n) if (q < -1e-6) v.negativesNow.push(`${w.name}: ${name(id)} ${q} now (activity after the count)`);
    for (const [id, q] of t) {
      if (q <= 0) continue;
      const p = pById.get(id);
      const why = [!p?.active && "inactive", !p?.approved && "not approved", p?.confirmed === false && "unconfirmed", !established.get(w.id)?.has(id) && "not marked counted", (n.get(id) ?? 0) < 1 && `on-hand now ${n.get(id) ?? 0}`].filter(Boolean);
      if (why.length) v.notAvailable.push(`${w.name}: ${name(id)} — ${why.join(", ")}`);
    }
  }
  if (historyBefore) v.historyUnchanged = (await nonBatchFingerprint(prisma)) === historyBefore;

  // Receipts dated on/before the count but entered after it are counted ON TOP of the count.
  const late = await prisma.invoice.findMany({
    where: { invoiceDate: { lte: RESET_CUTOFF }, createdAt: { gt: RESET_CUTOFF } },
    select: { invoiceNumber: true, distributor: true, invoiceDate: true, createdAt: true, warehouse: { select: { name: true } } },
  }).catch(() => []);
  v.lateInvoices = late.map((i) => `${i.warehouse?.name ?? "?"}: ${i.distributor ?? ""} invoice ${i.invoiceNumber} dated ${i.invoiceDate.toISOString().slice(0, 10)}, entered ${i.createdAt.toISOString().slice(0, 10)}`);

  // Catalog products that look like Stuart's six write-ins (held until details arrive).
  const stuart = warehouses.find((w) => w.name === "Stuart");
  const before = await prisma.stockMovement.groupBy({ by: ["productId"], where: { warehouseId: stuart?.id ?? "-", createdAt: { lte: RESET_CUTOFF }, NOT: { importBatchId: RESET_BATCH } }, _sum: { quantity: true } });
  const bMap = new Map(before.map((b) => [b.productId, r4(b._sum.quantity ?? 0)]));
  for (const p of products) if (/eagle\s*20|pageant|12-0-12|fusilade|three[- ]?way|3[- ]way|maxforce.*roach/i.test(p.name)) v.stuartWriteIns.push(`${p.name}: Stuart had ${bMap.get(p.id) ?? 0} before the reset → now ${atCount.get(stuart?.id ?? "-")?.get(p.id) ?? 0} at the count`);
  return v;
}

/** Undo the whole batch: an equal-and-opposite entry per batch row, same date. */
export async function reverseInventoryReset(by: { id: string; name: string }): Promise<ResetState> {
  const st = await readResetState();
  if (!st || st.status !== "posted") throw new Error("No posted reset to reverse.");
  const rows = await prisma.stockMovement.findMany({ where: { importBatchId: RESET_BATCH, reversedBy: null } });
  await prisma.$transaction(async (tx) => {
    for (const mv of rows) {
      await tx.stockMovement.create({ data: {
        type: "adjustment", productId: mv.productId, warehouseId: mv.warehouseId, quantity: -mv.quantity, unit: mv.unit,
        reason: `Reversal of ${RESET_REASON}`, reversalOfId: mv.id, createdAt: mv.createdAt, movementDate: mv.movementDate,
        importBatchId: `${RESET_BATCH}-reversal`, userId: by.id,
      } });
    }
  }, { timeout: 60000 });
  const left = await prisma.stockMovement.count({ where: { importBatchId: RESET_BATCH, reversedBy: null } });
  const next: ResetState = { ...st, status: "reversed", reversedAt: new Date().toISOString(), reversedBy: by.name, reversal: { movements: rows.length, restored: left === 0 } };
  await saveState(next);
  return next;
}

/**
 * Guard against double-counting after the reset (COO 2026-12-30). The count is the truth
 * for everything dated on or before 12/23. When an entry made AFTER the reset changes a
 * balance on or before the count — a check-out backdated to ≤ 12/23, or a void / undo /
 * reversal / correction of a movement dated ≤ 12/23 — this posts an offsetting entry so the
 * product is not deducted (or added) a second time. The original entry still stands in the
 * history (technician usage, invoices). Part of the reset batch, so reversing the reset
 * reverses these too. No-op unless the reset is posted.
 */
export async function offsetIfCoveredByReset(
  db: Db,
  e: { warehouseId: string; productId: string; effect: number; originalAt: Date; originalBatchId?: string | null; at: Date; note: string; userId?: string | null; unit?: string | null },
): Promise<boolean> {
  if (!e.effect || e.originalAt > RESET_CUTOFF || e.originalBatchId === RESET_BATCH) return false;
  const s = await db.setting.findUnique({ where: { key: RESET_KEY } });
  if (!s || !s.value.includes('"status":"posted"')) return false;
  await db.stockMovement.create({ data: {
    type: "adjustment", productId: e.productId, warehouseId: e.warehouseId, quantity: -e.effect, unit: e.unit ?? null,
    reason: `${RESET_REASON} — already reflected in the count (${e.note})`, createdAt: e.at, movementDate: e.at,
    importBatchId: RESET_BATCH, source: "reset-guard", userId: e.userId ?? null,
  } });
  return true;
}

async function emailSummary(st: ResetState): Promise<string> {
  try {
    const { sendEmail } = await import("@/lib/email");
    const lines: string[] = [];
    if (st.status === "failed") {
      lines.push("The 12/23/2026 inventory reset was NOT posted. Nothing changed in stock.", "", "Why:", ...(st.problems ?? []).map((p) => `- ${p}`));
    } else {
      const v = st.verify!;
      lines.push("The 12/23/2026 inventory reset is posted.", "");
      for (const [w, t] of Object.entries(v.totalsAtCount)) lines.push(`- ${w}: ${t} units as of the count (expected ${RESET_EXPECTED_TOTALS[w]})`);
      lines.push("", `Entries: ${st.posted!.movements} (${st.posted!.changed} changes, ${st.posted!.countedNoChange} counted with no change).`);
      lines.push(`Totals match: ${v.totalsOk ? "yes" : "NO"} · mismatches ${v.mismatches.length} · negatives at count ${v.negativesAtCount.length} · inactive not zero ${v.inactiveNotZero.length} · history unchanged: ${v.historyUnchanged ? "yes" : "NO"}`);
      lines.push(`Counted products not available for check-out: ${v.notAvailable.length}`, `Invoices dated on/before 12/23 but entered later: ${v.lateInvoices.length}`);
      lines.push("", "Details, the balance snapshot and the reverse button: Inventory Administration → Data Review → 12/23 count.");
    }
    const text = lines.join("\n");
    const r = await sendEmail({ to: OWNER_EMAIL, subject: st.status === "failed" ? "Inventory reset NOT posted — action needed" : "12/23/2026 inventory reset posted", text, html: `<pre style="font-family:inherit;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`, kind: "inventory_reset" });
    return String((r as { status?: string })?.status ?? "sent");
  } catch (e) {
    return `email failed: ${(e as Error).message.slice(0, 80)}`;
  }
}
