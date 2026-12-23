// Inventory Data Review — the READ-ONLY production data audit (COO 2026-12-23:
// "Before implementing corrections that could affect inventory balances, run a
// read-only audit against production … Do not automatically correct, merge,
// archive, delete, or adjust any production inventory during this review. Julie
// must approve any historical data cleanup.").
//
// Pure + dependency-light: takes plain rows (loaded by lib/inventory-data-review.ts)
// and returns the seven review lists. NOTHING here writes. Every row is a record for
// a super admin to look at; whether and how to correct it is Julie's decision, and
// any correction is posted later as a reversal / adjustment, never an edit.

import { isCountReason, establishesOnHand } from "@/lib/stock-count";
import { uomCode } from "@/lib/uom";
import { dupSignature, hasNearDuplicatePair } from "@/lib/product-signature";

// ---- Input rows ---------------------------------------------------------------

export type RvWarehouse = { id: string; name: string };
export type RvProduct = {
  id: string; name: string; active: boolean; approved: boolean; confirmed: boolean;
  unitOfMeasure: string; unitsPerCase: number | null; notes: string | null;
};
export type RvMovement = {
  id: string; type: string; productId: string; warehouseId: string;
  technicianId: string | null; technicianNameRaw: string | null; quantity: number; unit: string | null;
  sourceInvoiceId: string | null; reason: string | null; userId: string | null;
  reversalOfId: string | null; checkoutLineId: string | null; createdAt: Date; movementDate: Date | null;
  source: string | null; externalRef: string | null;
};
export type RvInvoice = {
  id: string; distributor: string; invoiceNumber: string; invoiceDate: Date; warehouseId: string;
  status: string; createdAt: Date; total: number | null; uploadedById: string | null; importBatchId: string | null;
};
export type RvInvoiceLine = { invoiceId: string; productId: string | null };
export type RvCheckout = {
  id: string; status: string; warehouseId: string; technicianId: string; createdAt: Date; submittedAt: Date | null;
  lines: { id: string; productId: string; quantity: number }[];
};
export type RvRequest = {
  id: string; status: string; productId: string | null; proposedName: string; requestedByName: string;
  branch: string | null; warehouseId: string | null; onHandQty: number | null; createdAt: Date; reason: string | null;
};
export type RvInput = {
  warehouses: RvWarehouse[]; products: RvProduct[]; movements: RvMovement[]; invoices: RvInvoice[];
  invoiceLines: RvInvoiceLine[]; checkouts: RvCheckout[]; requests: RvRequest[];
  technicians: { id: string; name: string }[]; users: { id: string; name: string }[];
};

// ---- Output -------------------------------------------------------------------

export type RvCell = string | number | null;
export type RvRow = Record<string, RvCell>;
export type RvList = {
  key: string;
  title: string;
  /** Plain-English: what the list is and why each record needs a look. */
  why: string;
  columns: { key: string; label: string; num?: boolean }[];
  rows: RvRow[];
};
export type RvSection = { key: string; title: string; summary: string; lists: RvList[] };
export type RvReport = { generatedAt: string; totals: { movements: number; products: number; invoices: number; checkouts: number }; sections: RvSection[] };

// ---- Helpers ------------------------------------------------------------------

const DAY = 86_400_000;
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const month = (d: Date) => d.toISOString().slice(0, 7);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Vendor name folded for comparison: "Site One", "SiteOne", "SITEONE LANDSCAPE
 *  SUPPLY, LLC" → "siteone". */
export function normVendor(v: string | null | undefined): string {
  return (v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/(landscapesupply|landscape|supply|supplies|incorporated|inc|llc|company|co|corp)+$/g, "");
}

/** Invoice number folded for comparison ("INV-0012345" ≈ "12345"). Empty for the
 *  placeholder numbers the portal writes when none was read ("NA-<time>", "(none)"). */
export function normInvoiceNumber(n: string | null | undefined): string {
  const raw = (n ?? "").trim();
  if (!raw || /^NA-\d+$/i.test(raw) || /^\(?(none|no number)\)?$/i.test(raw)) return "";
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(INV|INVOICE|NO)/, "").replace(/^0+/, "");
  return s;
}

export function productStatus(p: RvProduct | undefined): string {
  if (!p) return "Unknown";
  const notes = p.notes ?? "";
  if (!p.active) {
    if (/Merged into/i.test(notes)) return "Merged (inactive)";
    if (/Discarded/i.test(notes)) return "Discarded (inactive)";
    if (/denied|rejected/i.test(notes)) return "Denied (inactive)";
    return "Inactive";
  }
  if (!p.confirmed) return "Awaiting confirmation";
  if (!p.approved) return "Off-catalog (awaiting approval)";
  return "Approved";
}

const isReceipt = (inv: RvInvoice | undefined) => !!inv && (inv.id.startsWith("rcpt-") || /^XFER-/i.test(inv.invoiceNumber));
const invoiceSource = (inv: RvInvoice | undefined) => (!inv ? "—" : isReceipt(inv) ? "PestPac transfer receipt" : inv.importBatchId ? "Loaded invoice" : "Check-In");
/** The date a movement really happened (receipts/imports keep it in movementDate). */
const realDate = (m: RvMovement) => m.movementDate ?? m.createdAt;

// ---- The review ---------------------------------------------------------------

export function analyzeInventoryData(input: RvInput, now = new Date()): RvReport {
  const wh = new Map(input.warehouses.map((w) => [w.id, w.name]));
  const prod = new Map(input.products.map((p) => [p.id, p]));
  const inv = new Map(input.invoices.map((i) => [i.id, i]));
  const tech = new Map(input.technicians.map((t) => [t.id, t.name]));
  const usr = new Map(input.users.map((u) => [u.id, u.name]));
  const pName = (id: string) => prod.get(id)?.name ?? id;
  const wName = (id: string | null) => (id ? wh.get(id) ?? id : "—");
  const unitOf = (id: string) => prod.get(id)?.unitOfMeasure ?? "";

  const mvById = new Map(input.movements.map((m) => [m.id, m]));
  const reversed = new Set(input.movements.filter((m) => m.reversalOfId).map((m) => m.reversalOfId as string));
  const live = (m: RvMovement) => !reversed.has(m.id);

  // Balances per product × warehouse, and the establishing (count / baseline /
  // receipt) history the check-out guard relies on.
  const bal = new Map<string, number>();
  const byPW = new Map<string, RvMovement[]>();
  for (const m of input.movements) {
    const k = `${m.productId}|${m.warehouseId}`;
    bal.set(k, (bal.get(k) ?? 0) + m.quantity);
    (byPW.get(k) ?? byPW.set(k, []).get(k)!).push(m);
  }
  for (const list of byPW.values()) list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const balancesFor = (productId: string) =>
    input.warehouses
      .map((w) => ({ w, q: bal.get(`${productId}|${w.id}`) ?? 0 }))
      .filter((x) => Math.abs(x.q) > 1e-9)
      .map((x) => `${x.w.name} ${r2(x.q)}`)
      .join(" · ") || "0";
  const totalFor = (productId: string) => input.warehouses.reduce((s, w) => s + (bal.get(`${productId}|${w.id}`) ?? 0), 0);

  // ===== 1. Negative balances ====================================================
  const negRows: RvRow[] = [];
  for (const [k, q] of bal) {
    if (q >= -1e-9) continue;
    const [pid, wid] = k.split("|");
    const list = byPW.get(k) ?? [];
    const est = list.filter((m) => establishesOnHand(m));
    const lastEst = est.length ? est[est.length - 1] : null;
    const outsSince = list.filter((m) => m.type === "check_out" && m.quantity < 0 && (!lastEst || m.createdAt > lastEst.createdAt)).length;
    negRows.push({
      product: pName(pid), warehouse: wName(wid), onHand: r2(q), unit: unitOf(pid), status: productStatus(prod.get(pid)),
      established: lastEst ? `Yes, ${day(lastEst.createdAt)}` : "Never counted or received",
      checkOutsSince: outsSince, lastMovement: day(list[list.length - 1]?.createdAt),
    });
  }
  negRows.sort((a, b) => (a.onHand as number) - (b.onHand as number));

  // ===== 2. Potential duplicate products ==========================================
  const invLinesByProduct = new Map<string, number>();
  for (const l of input.invoiceLines) if (l.productId) invLinesByProduct.set(l.productId, (invLinesByProduct.get(l.productId) ?? 0) + 1);
  const mvCount = new Map<string, number>();
  const lastIn = new Map<string, Date>();
  for (const m of input.movements) {
    mvCount.set(m.productId, (mvCount.get(m.productId) ?? 0) + 1);
    if (m.type === "check_in" && m.quantity > 0) {
      const d = realDate(m);
      if (!lastIn.has(m.productId) || d > lastIn.get(m.productId)!) lastIn.set(m.productId, d);
    }
  }
  // Active products, plus inactive ones still holding stock (a merged/discarded twin
  // with a balance is exactly what Julie needs to see beside its survivor).
  const candidates = input.products.filter((p) => p.active || Math.abs(totalFor(p.id)) > 1e-9);
  const sigGroups = new Map<string, RvProduct[]>();
  for (const p of candidates) {
    const sig = dupSignature(p.name);
    if (sig.length < 4) continue;
    (sigGroups.get(sig) ?? sigGroups.set(sig, []).get(sig)!).push(p);
  }
  const exactName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const dupRows: RvRow[] = [];
  let group = 0;
  for (const [, ps] of [...sigGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (ps.length < 2) continue;
    // Fertilizer grades are different products: "13-0-0" vs "21-0-6" never group.
    const npk = ps.map((p) => p.name.match(/\b\d{1,2}-\d{1,2}-\d{1,2}\b/)?.[0] ?? null);
    if (npk.every((g) => g) && new Set(npk).size === ps.length) continue;
    const sameName = new Set(ps.map((p) => exactName(p.name))).size < ps.length;
    const unresolved = ps.some((p) => !(p.active && p.approved && p.confirmed));
    if (!sameName && !unresolved && !hasNearDuplicatePair(ps)) continue;
    group++;
    for (const p of ps.sort((a, b) => a.name.localeCompare(b.name))) {
      dupRows.push({
        group, product: p.name, status: productStatus(p), unit: p.unitOfMeasure, packSize: p.unitsPerCase,
        onHand: r2(totalFor(p.id)), byWarehouse: balancesFor(p.id), movements: mvCount.get(p.id) ?? 0,
        invoiceLines: invLinesByProduct.get(p.id) ?? 0, lastReceived: day(lastIn.get(p.id)),
        reason: sameName ? "Same name" : "Look-alike name",
      });
    }
  }

  // ===== 3. Inconsistent units ====================================================
  const unitRows: RvRow[] = [];
  const unitsByProduct = new Map<string, Map<string, { n: number; q: number }>>();
  for (const m of input.movements) {
    if (!m.unit) continue;
    const code = uomCode(m.unit) ?? m.unit.toUpperCase();
    const u = unitsByProduct.get(m.productId) ?? unitsByProduct.set(m.productId, new Map()).get(m.productId)!;
    const cur = u.get(code) ?? { n: 0, q: 0 };
    cur.n++; cur.q += m.quantity;
    u.set(code, cur);
  }
  for (const [pid, units] of unitsByProduct) {
    const p = prod.get(pid);
    const pCode = uomCode(p?.unitOfMeasure) ?? (p?.unitOfMeasure ?? "").toUpperCase();
    const other = [...units.keys()].filter((c) => c !== pCode);
    if (other.length === 0) continue;
    unitRows.push({
      product: pName(pid), status: productStatus(p), productUnit: pCode || "—", packSize: p?.unitsPerCase ?? null,
      unitsInHistory: [...units.entries()].map(([c, v]) => `${c}: ${v.n} rows, net ${r2(v.q)}`).join(" · "),
      rowsInOtherUnits: other.reduce((s, c) => s + (units.get(c)?.n ?? 0), 0),
      onHand: r2(totalFor(pid)), byWarehouse: balancesFor(pid),
    });
  }
  unitRows.sort((a, b) => (b.rowsInOtherUnits as number) - (a.rowsInOtherUnits as number));

  // ===== 4. Duplicate invoices, receipts and submissions ==========================
  const confirmed = input.invoices.filter((i) => i.status === "confirmed");
  const invRow = (i: RvInvoice, extra: RvRow = {}): RvRow => ({
    invoiceNumber: i.invoiceNumber, vendor: i.distributor, invoiceDate: day(i.invoiceDate), warehouse: wName(i.warehouseId),
    total: i.total != null ? r2(i.total) : null, entered: day(i.createdAt), enteredBy: i.uploadedById ? usr.get(i.uploadedById) ?? "—" : "—",
    source: invoiceSource(i), ...extra,
  });
  const byInvKey = new Map<string, RvInvoice[]>();
  for (const i of confirmed) {
    const n = normInvoiceNumber(i.invoiceNumber);
    if (!n) continue;
    const k = `${normVendor(i.distributor)}|${n}`;
    (byInvKey.get(k) ?? byInvKey.set(k, []).get(k)!).push(i);
  }
  const dupInvRows: RvRow[] = [];
  let ig = 0;
  for (const list of byInvKey.values()) {
    if (list.length < 2) continue;
    ig++;
    for (const i of list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) dupInvRows.push(invRow(i, { group: ig }));
  }
  const blankRows = confirmed.filter((i) => !normInvoiceNumber(i.invoiceNumber) && !isReceipt(i)).map((i) => invRow(i));

  // Same product + quantity received at the same warehouse on two different
  // invoices within 7 days — e.g. a PestPac transfer receipt AND an in-app check-in
  // of the same delivery. Possible double receipt; Julie checks the paperwork.
  const ins = input.movements.filter((m) => m.type === "check_in" && m.quantity > 0 && m.sourceInvoiceId && live(m) && inv.get(m.sourceInvoiceId)?.status === "confirmed");
  const insByKey = new Map<string, RvMovement[]>();
  for (const m of ins) {
    const k = `${m.productId}|${m.warehouseId}|${r2(m.quantity)}`;
    (insByKey.get(k) ?? insByKey.set(k, []).get(k)!).push(m);
  }
  const recvRows: RvRow[] = [];
  for (const list of insByKey.values()) {
    if (list.length < 2) continue;
    const dated = list.map((m) => ({ m, d: inv.get(m.sourceInvoiceId!)?.invoiceDate ?? realDate(m) })).sort((a, b) => a.d.getTime() - b.d.getTime());
    for (let i = 0; i < dated.length; i++) {
      for (let j = i + 1; j < dated.length; j++) {
        if (dated[j].d.getTime() - dated[i].d.getTime() > 7 * DAY) break;
        if (dated[i].m.sourceInvoiceId === dated[j].m.sourceInvoiceId) continue;
        const a = inv.get(dated[i].m.sourceInvoiceId!)!, b = inv.get(dated[j].m.sourceInvoiceId!)!;
        if (normVendor(a.distributor) === normVendor(b.distributor) && normInvoiceNumber(a.invoiceNumber) && normInvoiceNumber(a.invoiceNumber) === normInvoiceNumber(b.invoiceNumber)) continue; // already in the duplicate-number list
        recvRows.push({
          product: pName(dated[i].m.productId), warehouse: wName(dated[i].m.warehouseId), quantity: r2(dated[i].m.quantity),
          firstInvoice: `${a.invoiceNumber} (${day(a.invoiceDate)}, ${invoiceSource(a)})`,
          secondInvoice: `${b.invoiceNumber} (${day(b.invoiceDate)}, ${invoiceSource(b)})`,
          daysApart: Math.round((dated[j].d.getTime() - dated[i].d.getTime()) / DAY),
        });
      }
    }
  }

  // Double submissions: the same check-out (product, warehouse, technician,
  // quantity) entered on two different check-outs within 3 minutes.
  const lineInfo = new Map<string, { checkout: RvCheckout }>();
  for (const c of input.checkouts) for (const l of c.lines) lineInfo.set(l.id, { checkout: c });
  const outs = input.movements.filter((m) => m.type === "check_out" && m.quantity < 0 && !m.reversalOfId);
  const outsByKey = new Map<string, { m: RvMovement; at: Date; co: string }[]>();
  for (const m of outs) {
    const co = m.checkoutLineId ? lineInfo.get(m.checkoutLineId)?.checkout : undefined;
    const at = co?.submittedAt ?? m.createdAt;
    const k = `${m.productId}|${m.warehouseId}|${m.technicianId ?? m.technicianNameRaw ?? ""}|${r2(m.quantity)}`;
    (outsByKey.get(k) ?? outsByKey.set(k, []).get(k)!).push({ m, at, co: co?.id ?? m.id });
  }
  const dblRows: RvRow[] = [];
  for (const list of outsByKey.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.at.getTime() - b.at.getTime());
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.co === b.co || b.at.getTime() - a.at.getTime() > 3 * 60_000) continue;
      dblRows.push({
        product: pName(b.m.productId), warehouse: wName(b.m.warehouseId),
        technician: b.m.technicianId ? tech.get(b.m.technicianId) ?? "—" : b.m.technicianNameRaw ?? "—",
        quantity: r2(-b.m.quantity), firstEntered: a.at.toISOString().slice(0, 16).replace("T", " "),
        secondEntered: b.at.toISOString().slice(0, 16).replace("T", " "),
        stillCounted: [a.m, b.m].filter(live).length === 2 ? "Both" : "One was undone",
        enteredBy: b.m.userId ? usr.get(b.m.userId) ?? "—" : "—",
      });
    }
  }

  // ===== 5. Incorrectly dated transactions ========================================
  const dateRows: RvRow[] = [];
  for (const m of input.movements) {
    if (!m.movementDate) continue;
    const gap = Math.abs(m.createdAt.getTime() - m.movementDate.getTime());
    if (gap <= 2 * DAY) continue;
    dateRows.push({
      product: pName(m.productId), warehouse: wName(m.warehouseId), type: m.type, quantity: r2(m.quantity),
      realDate: day(m.movementDate), recordedDate: day(m.createdAt), changesMonth: month(m.movementDate) !== month(m.createdAt) ? "Yes" : "No",
      source: m.source ?? (m.sourceInvoiceId ? invoiceSource(inv.get(m.sourceInvoiceId)) : "—"),
    });
  }
  dateRows.sort((a, b) => String(a.realDate).localeCompare(String(b.realDate)));

  // Corrections (reversals and their replacements) dated in a later month than the
  // entry they correct — reports put the change in the correction's month.
  const corrRows: RvRow[] = [];
  const reversalRows = input.movements.filter((m) => m.reversalOfId);
  for (const r of reversalRows) {
    const orig = mvById.get(r.reversalOfId!);
    if (!orig) continue;
    if (month(r.createdAt) === month(realDate(orig))) continue;
    corrRows.push({
      product: pName(orig.productId), warehouse: wName(orig.warehouseId), originalType: orig.type, originalQuantity: r2(orig.quantity),
      originalDate: day(realDate(orig)), correctionDate: day(r.createdAt), correctedBy: r.userId ? usr.get(r.userId) ?? "—" : "—",
      reason: (r.reason ?? "").slice(0, 120),
    });
  }
  for (const m of input.movements) {
    if (!/^Corrected \(/.test(m.reason ?? "")) continue;
    // Its reversal partner: same product, posted within 5 s, reversing an earlier row.
    const rev = reversalRows.find((r) => r.productId === m.productId && Math.abs(r.createdAt.getTime() - m.createdAt.getTime()) < 5000);
    const orig = rev ? mvById.get(rev.reversalOfId!) : undefined;
    if (!orig || month(m.createdAt) === month(realDate(orig))) continue;
    corrRows.push({
      product: pName(m.productId), warehouse: wName(m.warehouseId), originalType: `${orig.type} (replacement)`, originalQuantity: r2(m.quantity),
      originalDate: day(realDate(orig)), correctionDate: day(m.createdAt), correctedBy: m.userId ? usr.get(m.userId) ?? "—" : "—",
      reason: (m.reason ?? "").slice(0, 120),
    });
  }

  // In-app invoices whose date was not read: the confirm screen falls back to the
  // moment it was posted (a non-midnight timestamp within minutes of entry).
  const invDateRows = confirmed
    .filter((i) => !isReceipt(i) && !i.importBatchId)
    .filter((i) => i.invoiceDate.toISOString().slice(11) !== "00:00:00.000Z" && Math.abs(i.invoiceDate.getTime() - i.createdAt.getTime()) < 10 * 60_000)
    .map((i) => invRow(i, { note: "Invoice date looks like the moment it was entered; check the paper invoice" }));

  const noTechRows = outs
    .filter((m) => !m.technicianId)
    .map((m) => ({ product: pName(m.productId), warehouse: wName(m.warehouseId), quantity: r2(-m.quantity), date: day(realDate(m)), nameOnRecord: m.technicianNameRaw ?? "—", source: m.source ?? "—" }));

  // ===== 6. Balances that may be historically inaccurate ==========================
  const signRows = input.movements
    .filter((m) => m.type === "check_out" && m.quantity > 0)
    .map((m) => ({ product: pName(m.productId), warehouse: wName(m.warehouseId), quantity: r2(m.quantity), date: day(m.createdAt), enteredBy: m.userId ? usr.get(m.userId) ?? "—" : "—", reason: (m.reason ?? "").slice(0, 120), live: live(m) ? "Counted" : "Since reversed" }));

  const voidRows: RvRow[] = [];
  const lineMv = new Map<string, RvMovement>();
  for (const m of input.movements) if (m.checkoutLineId) lineMv.set(m.checkoutLineId, m);
  for (const c of input.checkouts.filter((x) => x.status === "VOIDED")) {
    for (const l of c.lines) {
      const m = lineMv.get(l.id);
      if (!m) continue;
      let still: RvMovement | undefined;
      if (live(m)) still = m;
      else {
        const rev = input.movements.find((r) => r.reversalOfId === m.id);
        still = rev ? input.movements.find((x) => /^Corrected \(/.test(x.reason ?? "") && x.productId === m.productId && Math.abs(x.createdAt.getTime() - rev.createdAt.getTime()) < 5000 && live(x)) : undefined;
      }
      if (!still) continue;
      voidRows.push({ product: pName(m.productId), warehouse: wName(c.warehouseId), technician: tech.get(c.technicianId) ?? "—", checkoutDate: day(c.createdAt), stillDeducted: r2(-still.quantity), via: still === m ? "Original line" : "Reconcile correction" });
    }
  }

  const handoffRows = input.movements
    .filter((m) => m.type === "check_out" && m.sourceInvoiceId && live(m) && inv.get(m.sourceInvoiceId)?.status === "voided")
    .map((m) => {
      const i = inv.get(m.sourceInvoiceId!)!;
      return { product: pName(m.productId), warehouse: wName(m.warehouseId), technician: m.technicianId ? tech.get(m.technicianId) ?? "—" : "—", quantity: r2(-m.quantity), invoice: i.invoiceNumber, date: day(m.createdAt) };
    });

  const backdatedRows: RvRow[] = [];
  for (const c of input.checkouts) {
    if (!c.submittedAt || c.submittedAt.getTime() - c.createdAt.getTime() < 3600_000 || c.status === "VOIDED") continue;
    for (const l of c.lines) {
      const list = byPW.get(`${l.productId}|${c.warehouseId}`) ?? [];
      const count = list.find((m) => m.type === "adjustment" && isCountReason(m.reason) && m.createdAt > c.createdAt && m.createdAt < c.submittedAt!);
      if (!count) continue;
      backdatedRows.push({ product: pName(l.productId), warehouse: wName(c.warehouseId), technician: tech.get(c.technicianId) ?? "—", quantity: l.quantity, dateTaken: day(c.createdAt), countedOn: day(count.createdAt), enteredOn: day(c.submittedAt) });
    }
  }

  const exemptRows: RvRow[] = [];
  for (const [k, list] of byPW) {
    let established = false;
    let exemptUnits = 0, exemptCount = 0;
    let first: Date | null = null;
    for (const m of list) {
      if (establishesOnHand(m)) established = true;
      if (!established && m.type === "check_out" && m.quantity < 0 && live(m)) { exemptUnits += -m.quantity; exemptCount++; first ??= m.createdAt; }
    }
    if (!exemptCount) continue;
    const [pid, wid] = k.split("|");
    exemptRows.push({ product: pName(pid), warehouse: wName(wid), unitsOut: r2(exemptUnits), checkOuts: exemptCount, firstOut: day(first), establishedLater: established ? "Yes" : "No", onHand: r2(bal.get(k) ?? 0) });
  }
  exemptRows.sort((a, b) => (a.onHand as number) - (b.onHand as number));

  const acctRows = input.movements
    // "count" only because of the word "account" — not a real shelf count.
    .filter((m) => m.type === "adjustment" && /account/i.test(m.reason ?? "") && !isCountReason((m.reason ?? "").replace(/account/gi, "")))
    .map((m) => ({ product: pName(m.productId), warehouse: wName(m.warehouseId), quantity: r2(m.quantity), date: day(m.createdAt), reason: (m.reason ?? "").slice(0, 120) }));

  // ===== 7. Pending approvals with stock =========================================
  const receivedQty = new Map<string, number>(), dispensedQty = new Map<string, number>(), firstIn = new Map<string, Date>();
  const invNums = new Map<string, Set<string>>();
  for (const m of input.movements) {
    if (m.type === "check_in" && live(m)) {
      receivedQty.set(m.productId, (receivedQty.get(m.productId) ?? 0) + m.quantity);
      const d = realDate(m);
      if (m.quantity > 0 && (!firstIn.has(m.productId) || d < firstIn.get(m.productId)!)) firstIn.set(m.productId, d);
      if (m.sourceInvoiceId) (invNums.get(m.productId) ?? invNums.set(m.productId, new Set()).get(m.productId)!).add(inv.get(m.sourceInvoiceId)?.invoiceNumber ?? "?");
    }
    if (m.type === "check_out" && live(m)) dispensedQty.set(m.productId, (dispensedQty.get(m.productId) ?? 0) - m.quantity);
  }
  const pendingReqByProduct = new Set(input.requests.filter((r) => r.status === "pending" && r.productId).map((r) => r.productId as string));
  const pendingRows = input.products
    .filter((p) => p.active && !(p.approved && p.confirmed))
    .map((p) => ({
      product: p.name, status: productStatus(p), unit: p.unitOfMeasure, onHand: r2(totalFor(p.id)), byWarehouse: balancesFor(p.id),
      received: r2(receivedQty.get(p.id) ?? 0), dispensed: r2(dispensedQty.get(p.id) ?? 0), firstReceived: day(firstIn.get(p.id)),
      invoices: [...(invNums.get(p.id) ?? [])].slice(0, 4).join(", ") || "—", pendingRequest: pendingReqByProduct.has(p.id) ? "Yes" : "No",
    }))
    .sort((a, b) => Math.abs(b.onHand) - Math.abs(a.onHand) || a.product.localeCompare(b.product));
  const reqRows = input.requests
    .filter((r) => r.status === "pending")
    .map((r) => ({
      proposedName: r.proposedName, requestedBy: r.requestedByName, branch: r.branch ?? wName(r.warehouseId), requested: day(r.createdAt),
      linkedProduct: r.productId ? `${pName(r.productId)} (${productStatus(prod.get(r.productId))})` : "—",
      linkedOnHand: r.productId ? r2(totalFor(r.productId)) : null, typedOnHand: r.onHandQty, reason: (r.reason ?? "").slice(0, 100),
    }));
  const lastMv = new Map<string, Date>();
  for (const m of input.movements) if (!lastMv.has(m.productId) || m.createdAt > lastMv.get(m.productId)!) lastMv.set(m.productId, m.createdAt);
  const inactiveStockRows = input.products
    .filter((p) => !p.active && Math.abs(totalFor(p.id)) > 1e-9)
    .map((p) => ({ product: p.name, status: productStatus(p), unit: p.unitOfMeasure, onHand: r2(totalFor(p.id)), byWarehouse: balancesFor(p.id), lastMovement: day(lastMv.get(p.id)), note: (p.notes ?? "").slice(0, 140) }));

  // ---- Assemble ------------------------------------------------------------------
  const C = (key: string, label: string, num = false) => ({ key, label, num });
  const sections: RvSection[] = [
    {
      key: "negative", title: "1. Negative inventory balances",
      summary: `${negRows.length} product-warehouse balance${negRows.length === 1 ? "" : "s"} below zero.`,
      lists: [{
        key: "negative-balances", title: "Balances below zero",
        why: "On-hand can't really be below zero. Each one is stock that left without the matching receipt or count on the books. A shelf count (posted as an adjustment) is the usual correction, once Julie approves.",
        columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("onHand", "On hand", true), C("unit", "Unit"), C("status", "Status"), C("established", "Counted / received"), C("checkOutsSince", "Check-outs since", true), C("lastMovement", "Last movement")],
        rows: negRows,
      }],
    },
    {
      key: "duplicates", title: "2. Potential duplicate products",
      summary: `${group} group${group === 1 ? "" : "s"} of look-alike products (${dupRows.length} rows).`,
      lists: [{
        key: "duplicate-products", title: "Look-alike product groups",
        why: "Products in the same group may be one real item under two catalog rows, which splits its stock and spend. Julie decides same-or-different. Any merge would move history with a unit check; nothing is merged automatically.",
        columns: [C("group", "Group", true), C("product", "Product"), C("status", "Status"), C("unit", "Unit"), C("packSize", "Pack", true), C("onHand", "On hand", true), C("byWarehouse", "By warehouse"), C("movements", "Movements", true), C("invoiceLines", "Invoice lines", true), C("lastReceived", "Last received"), C("reason", "Why grouped")],
        rows: dupRows,
      }],
    },
    {
      key: "units", title: "3. Products with inconsistent units",
      summary: `${unitRows.length} product${unitRows.length === 1 ? "" : "s"} whose history mixes units.`,
      lists: [{
        key: "mixed-units", title: "History recorded in more than one unit",
        why: "On-hand adds every row together, so rows recorded in another unit (cases vs tubes, pallets vs bags) make the total wrong. Each needs the right conversion confirmed before any adjustment.",
        columns: [C("product", "Product"), C("status", "Status"), C("productUnit", "Product unit"), C("packSize", "Pack", true), C("unitsInHistory", "Units in history"), C("rowsInOtherUnits", "Rows in other units", true), C("onHand", "On hand", true), C("byWarehouse", "By warehouse")],
        rows: unitRows,
      }],
    },
    {
      key: "dup-transactions", title: "4. Possible duplicate invoices, receipts and entries",
      summary: `${ig} invoice number${ig === 1 ? "" : "s"} entered more than once · ${blankRows.length} invoice${blankRows.length === 1 ? "" : "s"} with no number · ${recvRows.length} possible double receipt${recvRows.length === 1 ? "" : "s"} · ${dblRows.length} possible double check-out${dblRows.length === 1 ? "" : "s"}.`,
      lists: [
        { key: "duplicate-invoice-numbers", title: "Same vendor and invoice number entered more than once", why: "Matched across warehouses and vendor spellings. If both copies are real check-ins, the stock and the spend were counted twice.", columns: [C("group", "Group", true), C("invoiceNumber", "Invoice #"), C("vendor", "Vendor"), C("invoiceDate", "Invoice date"), C("warehouse", "Warehouse"), C("total", "Total", true), C("entered", "Entered"), C("enteredBy", "Entered by"), C("source", "Source")], rows: dupInvRows },
        { key: "blank-invoice-numbers", title: "Invoices saved with no invoice number", why: "The duplicate check can't protect these. Compare with the paper invoices.", columns: [C("invoiceNumber", "Saved as"), C("vendor", "Vendor"), C("invoiceDate", "Invoice date"), C("warehouse", "Warehouse"), C("total", "Total", true), C("entered", "Entered"), C("enteredBy", "Entered by")], rows: blankRows },
        { key: "possible-double-receipts", title: "Same product and quantity received twice within 7 days", why: "Two different invoices put the same quantity of the same product into the same warehouse within a week, e.g. a PestPac transfer receipt and an in-app check-in of one delivery. Could be a real repeat order; check the paperwork.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("quantity", "Qty", true), C("firstInvoice", "First invoice"), C("secondInvoice", "Second invoice"), C("daysApart", "Days apart", true)], rows: recvRows },
        { key: "possible-double-checkouts", title: "Same check-out entered twice within 3 minutes", why: "Same product, warehouse, technician and quantity on two check-outs minutes apart, which usually means a double tap.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("technician", "Technician"), C("quantity", "Qty", true), C("firstEntered", "First entered (UTC)"), C("secondEntered", "Second entered (UTC)"), C("stillCounted", "Still counted"), C("enteredBy", "Entered by")], rows: dblRows },
      ],
    },
    {
      key: "dates", title: "5. Incorrectly dated transactions",
      summary: `${dateRows.length} row${dateRows.length === 1 ? "" : "s"} recorded days after they happened (${dateRows.filter((r) => r.changesMonth === "Yes").length} change month) · ${corrRows.length} correction${corrRows.length === 1 ? "" : "s"} dated in a later month · ${invDateRows.length} invoice${invDateRows.length === 1 ? "" : "s"} with an unread date · ${noTechRows.length} check-out${noTechRows.length === 1 ? "" : "s"} with no technician.`,
      lists: [
        { key: "recorded-later", title: "Recorded days after the real date", why: "Reports that filter by entry date put these in the wrong period. The real date is already stored, so this is fixed in the reports, not by editing the rows.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("type", "Type"), C("quantity", "Qty", true), C("realDate", "Real date"), C("recordedDate", "Recorded"), C("changesMonth", "Changes month"), C("source", "Source")], rows: dateRows },
        { key: "corrections-later-month", title: "Corrections dated in a later month than the entry they correct", why: "The correction moves the quantity (and spend) out of the original month.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("originalType", "Corrects"), C("originalQuantity", "Qty", true), C("originalDate", "Original date"), C("correctionDate", "Correction date"), C("correctedBy", "By"), C("reason", "Reason")], rows: corrRows },
        { key: "unread-invoice-dates", title: "Invoices whose date wasn't read", why: "When the reader can't read the date, the portal saves the moment it was posted, which can put the spend in the wrong month.", columns: [C("invoiceNumber", "Invoice #"), C("vendor", "Vendor"), C("invoiceDate", "Saved date"), C("warehouse", "Warehouse"), C("total", "Total", true), C("enteredBy", "Entered by"), C("note", "Note")], rows: invDateRows },
        { key: "checkouts-no-technician", title: "Check-outs with no technician linked", why: "Only a name was recorded, so these don't count toward any technician's totals.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("quantity", "Qty", true), C("date", "Date"), C("nameOnRecord", "Name on record"), C("source", "Source")], rows: noTechRows },
      ],
    },
    {
      key: "history", title: "6. Products with potentially inaccurate historical quantities",
      summary: `${signRows.length} check-out${signRows.length === 1 ? "" : "s"} with the wrong sign · ${voidRows.length} voided line${voidRows.length === 1 ? "" : "s"} still deducted · ${handoffRows.length} hand-off${handoffRows.length === 1 ? "" : "s"} from undone receipts · ${backdatedRows.length} backdated after a count · ${exemptRows.length} balance${exemptRows.length === 1 ? "" : "s"} dispensed before any count · ${acctRows.length} "account" adjustment${acctRows.length === 1 ? "" : "s"}.`,
      lists: [
        { key: "wrong-sign-checkouts", title: "Check-outs recorded as additions", why: "A check-out should always subtract. These added stock (typically a Reconcile correction entered without the minus sign).", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("quantity", "Qty", true), C("date", "Date"), C("enteredBy", "By"), C("reason", "Reason"), C("live", "Status")], rows: signRows },
        { key: "voided-still-deducted", title: "Voided check-outs still deducting stock", why: "The check-out shows Voided but a line (or its Reconcile correction) still takes stock off the books and charges the technician.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("technician", "Technician"), C("checkoutDate", "Check-out date"), C("stillDeducted", "Still deducted", true), C("via", "Via")], rows: voidRows },
        { key: "handoffs-from-undone-receipts", title: "Hand-offs from receipts that were later undone", why: "Stock handed to a technician from a receipt, after which the receipt itself was undone, so the books went short.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("technician", "Technician"), C("quantity", "Qty", true), C("invoice", "Invoice"), C("date", "Date")], rows: handoffRows },
        { key: "backdated-after-count", title: "Backdated check-outs entered after a later shelf count", why: "The count already reflected the product leaving, so it may have come off twice.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("technician", "Technician"), C("quantity", "Qty", true), C("dateTaken", "Date taken"), C("countedOn", "Counted on"), C("enteredOn", "Entered on")], rows: backdatedRows },
        { key: "dispensed-before-count", title: "Dispensed before the product was ever counted or received there", why: "The check-out guard is skipped until a product is counted or received at a warehouse, so these balances may never have been right.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("unitsOut", "Units out", true), C("checkOuts", "Check-outs", true), C("firstOut", "First"), C("establishedLater", "Counted/received later"), C("onHand", "On hand now", true)], rows: exemptRows },
        { key: "account-adjustments", title: "Adjustments whose reason says \"account\"", why: "The portal treats any reason containing \"count\" as a shelf count, including \"account\", which can switch on the stock guard by mistake.", columns: [C("product", "Product"), C("warehouse", "Warehouse"), C("quantity", "Qty", true), C("date", "Date"), C("reason", "Reason")], rows: acctRows },
      ],
    },
    {
      key: "pending", title: "7. Pending approvals and inventory already received",
      summary: `${pendingRows.length} active product${pendingRows.length === 1 ? "" : "s"} awaiting approval (${pendingRows.filter((r) => r.onHand !== 0).length} holding stock) · ${reqRows.length} pending request${reqRows.length === 1 ? "" : "s"} · ${inactiveStockRows.length} inactive product${inactiveStockRows.length === 1 ? "" : "s"} still holding stock.`,
      lists: [
        { key: "pending-products", title: "Products awaiting approval", why: "Not yet on the approved catalog, but stock may already have been received (and even dispensed) under them.", columns: [C("product", "Product"), C("status", "Status"), C("unit", "Unit"), C("onHand", "On hand", true), C("byWarehouse", "By warehouse"), C("received", "Received", true), C("dispensed", "Dispensed", true), C("firstReceived", "First received"), C("invoices", "Invoices"), C("pendingRequest", "Request open")], rows: pendingRows },
        { key: "pending-requests", title: "Open product requests", why: "Requests still waiting for a decision, with any stock already held by the linked product.", columns: [C("proposedName", "Proposed name"), C("requestedBy", "Requested by"), C("branch", "Branch"), C("requested", "Requested"), C("linkedProduct", "Linked product"), C("linkedOnHand", "Linked on hand", true), C("typedOnHand", "Typed on hand", true), C("reason", "Reason")], rows: reqRows },
        { key: "inactive-with-stock", title: "Inactive (merged, discarded or denied) products still holding stock", why: "Stock sitting on a product nobody can select any more. It is invisible at check-out and off the catalog.", columns: [C("product", "Product"), C("status", "Status"), C("unit", "Unit"), C("onHand", "On hand", true), C("byWarehouse", "By warehouse"), C("lastMovement", "Last movement"), C("note", "Note")], rows: inactiveStockRows },
      ],
    },
  ];

  return {
    generatedAt: now.toISOString(),
    totals: { movements: input.movements.length, products: input.products.length, invoices: input.invoices.length, checkouts: input.checkouts.length },
    sections,
  };
}
