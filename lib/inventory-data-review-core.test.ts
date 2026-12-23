// Read-only Inventory Data Review checks (COO 2026-12-23 production audit).
// Run: npx tsx --test lib/inventory-data-review-core.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeInventoryData, normInvoiceNumber, normVendor, type RvInput, type RvMovement, type RvProduct } from "./inventory-data-review-core";
import { reportToCsv, reportSummaryText } from "./inventory-data-review-format";

const D = (s: string) => new Date(s);
let n = 0;
const P = (id: string, name: string, extra: Partial<RvProduct> = {}): RvProduct => ({ id, name, active: true, approved: true, confirmed: true, unitOfMeasure: "B", unitsPerCase: null, notes: null, ...extra });
const M = (o: Partial<RvMovement> & Pick<RvMovement, "type" | "productId" | "quantity">): RvMovement => ({
  id: `m${++n}`, warehouseId: "w1", technicianId: null, technicianNameRaw: null, unit: "B", sourceInvoiceId: null, reason: null, userId: "u1",
  reversalOfId: null, checkoutLineId: null, createdAt: D("2026-11-10T15:00:00Z"), movementDate: null, source: null, externalRef: null, ...o,
});
const base = (): RvInput => ({
  warehouses: [{ id: "w1", name: "Vero Beach" }, { id: "w2", name: "Naples" }],
  products: [], movements: [], invoices: [], invoiceLines: [], checkouts: [], requests: [],
  technicians: [{ id: "t1", name: "Tyrone Woods" }], users: [{ id: "u1", name: "Julie" }],
});
const list = (rep: ReturnType<typeof analyzeInventoryData>, key: string) => rep.sections.flatMap((s) => s.lists).find((l) => l.key === key)!;

test("vendor and invoice numbers are compared loosely", () => {
  assert.equal(normVendor("Site One"), normVendor("SITEONE LANDSCAPE SUPPLY, LLC"));
  assert.equal(normVendor("SiteOne"), "siteone");
  assert.equal(normInvoiceNumber("INV-0012345"), normInvoiceNumber("12345"));
  assert.equal(normInvoiceNumber("NA-1734567890"), "");
  assert.equal(normInvoiceNumber("(none)"), "");
});

test("negative balances are listed, with whether the product was ever counted there", () => {
  const i = base();
  i.products = [P("p1", "Termidor SC")];
  i.movements = [M({ type: "check_out", productId: "p1", quantity: -7, warehouseId: "w2" })];
  const rows = list(analyzeInventoryData(i), "negative-balances").rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].onHand, -7);
  assert.equal(rows[0].warehouse, "Naples");
  assert.match(String(rows[0].established), /Never/);
});

test("look-alike and same-name products are grouped, including inactive twins holding stock", () => {
  const i = base();
  i.products = [P("a", "Nyguard IGR Concentrate"), P("b", "Nyguard IGR Concentrate", { approved: false }), P("c", "Advion Ant Gel"), P("d", "Nyguard IGR concentrate 1 pt", { active: false, notes: "Merged into Nyguard IGR Concentrate" })];
  i.movements = [M({ type: "check_in", productId: "d", quantity: 3 })];
  const rows = list(analyzeInventoryData(i), "duplicate-products").rows;
  assert.deepEqual(rows.map((r) => r.product).sort(), ["Nyguard IGR Concentrate", "Nyguard IGR Concentrate", "Nyguard IGR concentrate 1 pt"]);
  assert.ok(rows.every((r) => r.group === 1));
});

test("fertilizers with different N-P-K grades are not look-alikes", () => {
  const i = base();
  i.products = [P("a", "LESCO Fertilizer 10-0-12 50 lb."), P("b", "LESCO Fertilizer 13-0-0 2.5 gal."), P("c", "LESCO Fertilizer 21-0-6 50 lb.")];
  assert.equal(list(analyzeInventoryData(i), "duplicate-products").rows.length, 0);
});

test("products whose history mixes units are flagged", () => {
  const i = base();
  i.products = [P("p1", "Optigard Ant Gel", { unitOfMeasure: "T", unitsPerCase: 4 }), P("p2", "Talak", { unitOfMeasure: "B" })];
  i.movements = [M({ type: "check_in", productId: "p1", quantity: 20, unit: "C" }), M({ type: "check_in", productId: "p1", quantity: 56, unit: "T" }), M({ type: "check_in", productId: "p2", quantity: 5, unit: "B" })];
  const rows = list(analyzeInventoryData(i), "mixed-units").rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].product, "Optigard Ant Gel");
  assert.equal(rows[0].rowsInOtherUnits, 1);
});

test("the same invoice entered twice is caught across warehouses and vendor spellings; blank numbers are listed", () => {
  const i = base();
  i.invoices = [
    { id: "i1", distributor: "SiteOne", invoiceNumber: "123456", invoiceDate: D("2026-12-01"), warehouseId: "w1", status: "confirmed", createdAt: D("2026-12-01T14:00:00Z"), total: 100, uploadedById: "u1", importBatchId: null },
    { id: "i2", distributor: "SiteOne Landscape Supply", invoiceNumber: "INV-123456", invoiceDate: D("2026-12-01"), warehouseId: "w2", status: "confirmed", createdAt: D("2026-12-02T14:00:00Z"), total: 100, uploadedById: "u1", importBatchId: null },
    { id: "i3", distributor: "SiteOne", invoiceNumber: "123456", invoiceDate: D("2026-12-01"), warehouseId: "w1", status: "voided", createdAt: D("2026-12-03T14:00:00Z"), total: 100, uploadedById: "u1", importBatchId: null },
    { id: "i4", distributor: "SiteOne", invoiceNumber: "NA-1765000000000", invoiceDate: D("2026-12-04"), warehouseId: "w1", status: "confirmed", createdAt: D("2026-12-04T14:00:00Z"), total: 50, uploadedById: "u1", importBatchId: null },
  ];
  const rep = analyzeInventoryData(i);
  assert.equal(list(rep, "duplicate-invoice-numbers").rows.length, 2); // voided copy excluded
  assert.equal(list(rep, "blank-invoice-numbers").rows.length, 1);
});

test("a PestPac transfer receipt and an in-app check-in of the same delivery are paired", () => {
  const i = base();
  i.products = [P("p1", "LESCO 16-0-8", { unitOfMeasure: "FB" })];
  i.invoices = [
    { id: "rcpt-1", distributor: "SiteOne", invoiceNumber: "XFER-2026-11-04-VERO", invoiceDate: D("2026-11-04"), warehouseId: "w1", status: "confirmed", createdAt: D("2026-12-01"), total: null, uploadedById: null, importBatchId: null },
    { id: "i9", distributor: "SiteOne", invoiceNumber: "778899", invoiceDate: D("2026-11-06"), warehouseId: "w1", status: "confirmed", createdAt: D("2026-11-06"), total: 900, uploadedById: "u1", importBatchId: null },
  ];
  i.movements = [M({ type: "check_in", productId: "p1", quantity: 40, sourceInvoiceId: "rcpt-1", unit: "FB" }), M({ type: "check_in", productId: "p1", quantity: 40, sourceInvoiceId: "i9", unit: "FB" })];
  const rows = list(analyzeInventoryData(i), "possible-double-receipts").rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].daysApart, 2);
  assert.match(String(rows[0].firstInvoice), /PestPac transfer receipt/);
});

test("two identical check-outs within three minutes are flagged as a possible double tap", () => {
  const i = base();
  i.products = [P("p1", "Taurus SC")];
  i.checkouts = [
    { id: "c1", status: "SUBMITTED", warehouseId: "w1", technicianId: "t1", createdAt: D("2026-12-10T14:00:00Z"), submittedAt: D("2026-12-10T14:00:00Z"), lines: [{ id: "l1", productId: "p1", quantity: 5 }] },
    { id: "c2", status: "SUBMITTED", warehouseId: "w1", technicianId: "t1", createdAt: D("2026-12-10T14:01:00Z"), submittedAt: D("2026-12-10T14:01:00Z"), lines: [{ id: "l2", productId: "p1", quantity: 5 }] },
  ];
  i.movements = [
    M({ type: "check_out", productId: "p1", quantity: -5, technicianId: "t1", checkoutLineId: "l1", createdAt: D("2026-12-10T14:00:00Z") }),
    M({ type: "check_out", productId: "p1", quantity: -5, technicianId: "t1", checkoutLineId: "l2", createdAt: D("2026-12-10T14:01:00Z") }),
  ];
  const rows = list(analyzeInventoryData(i), "possible-double-checkouts").rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stillCounted, "Both");
});

test("rows recorded long after the real date, late-month corrections and unread invoice dates are listed", () => {
  const i = base();
  i.products = [P("p1", "Demand CS")];
  const orig = M({ type: "check_out", productId: "p1", quantity: -2, technicianId: "t1", createdAt: D("2026-11-28T15:00:00Z") });
  i.movements = [
    M({ type: "check_in", productId: "p1", quantity: 10, movementDate: D("2026-11-03T12:00:00Z"), createdAt: D("2026-12-20T12:00:00Z"), source: "receipt" }),
    orig,
    M({ type: "adjustment", productId: "p1", quantity: 2, reversalOfId: orig.id, createdAt: D("2026-12-02T15:00:00Z"), reason: "Reversed: wrong tech" }),
    M({ type: "check_out", productId: "p1", quantity: -2, technicianId: "t1", createdAt: D("2026-12-02T15:00:01Z"), reason: "Corrected (technician): wrong tech" }),
    M({ type: "check_out", productId: "p1", quantity: -1, technicianNameRaw: "BRIAN L", createdAt: D("2026-09-01T12:00:00Z") }),
  ];
  i.invoices = [{ id: "i1", distributor: "SiteOne", invoiceNumber: "555", invoiceDate: D("2026-12-05T16:42:13.120Z"), warehouseId: "w1", status: "confirmed", createdAt: D("2026-12-05T16:42:13.500Z"), total: 10, uploadedById: "u1", importBatchId: null }];
  const rep = analyzeInventoryData(i);
  const late = list(rep, "recorded-later").rows;
  assert.equal(late.length, 1);
  assert.equal(late[0].changesMonth, "Yes");
  assert.equal(list(rep, "corrections-later-month").rows.length, 2); // the reversal + its replacement
  assert.equal(list(rep, "unread-invoice-dates").rows.length, 1);
  assert.equal(list(rep, "checkouts-no-technician").rows[0].nameOnRecord, "BRIAN L");
});

test("historically suspect balances: wrong sign, voided-but-deducted, undone-receipt hand-offs, backdated after a count, never counted", () => {
  const i = base();
  i.products = [P("p1", "Suspend SC"), P("p2", "Advion Roach Gel", { unitOfMeasure: "T" })];
  i.invoices = [{ id: "iv", distributor: "SiteOne", invoiceNumber: "9", invoiceDate: D("2026-12-01"), warehouseId: "w1", status: "voided", createdAt: D("2026-12-01"), total: 10, uploadedById: "u1", importBatchId: null }];
  const line = M({ type: "check_out", productId: "p1", quantity: -3, technicianId: "t1", checkoutLineId: "l1", createdAt: D("2026-12-03T14:00:00Z") });
  const rev = M({ type: "adjustment", productId: "p1", quantity: 3, reversalOfId: line.id, createdAt: D("2026-12-04T14:00:00Z") });
  const repl = M({ type: "check_out", productId: "p1", quantity: -2, technicianId: "t1", createdAt: D("2026-12-04T14:00:01Z"), reason: "Corrected (quantity): miscounted" });
  i.checkouts = [
    { id: "c1", status: "VOIDED", warehouseId: "w1", technicianId: "t1", createdAt: D("2026-12-03T14:00:00Z"), submittedAt: D("2026-12-03T14:00:00Z"), lines: [{ id: "l1", productId: "p1", quantity: 3 }] },
    { id: "c2", status: "SUBMITTED", warehouseId: "w1", technicianId: "t1", createdAt: D("2026-12-05T12:00:00Z"), submittedAt: D("2026-12-08T12:00:00Z"), lines: [{ id: "l2", productId: "p1", quantity: 1 }] },
  ];
  i.movements = [
    M({ type: "adjustment", productId: "p1", quantity: 10, reason: "Physical count", createdAt: D("2026-12-01T12:00:00Z") }),
    line, rev, repl,
    M({ type: "check_out", productId: "p1", quantity: 2, reason: "Corrected (quantity): typo", createdAt: D("2026-12-06T12:00:00Z") }),
    M({ type: "adjustment", productId: "p1", quantity: 0, reason: "Physical count", createdAt: D("2026-12-06T13:00:00Z") }),
    M({ type: "check_out", productId: "p1", quantity: -1, technicianId: "t1", checkoutLineId: "l2", createdAt: D("2026-12-05T12:00:00Z") }),
    M({ type: "check_out", productId: "p1", quantity: -4, technicianId: "t1", sourceInvoiceId: "iv", createdAt: D("2026-12-01T13:00:00Z") }),
    M({ type: "check_out", productId: "p2", quantity: -6, technicianId: "t1", unit: "T", createdAt: D("2026-11-20T12:00:00Z") }),
    M({ type: "adjustment", productId: "p2", quantity: 1, unit: "T", reason: "Moved to the right account", createdAt: D("2026-11-21T12:00:00Z") }),
  ];
  const rep = analyzeInventoryData(i);
  assert.equal(list(rep, "wrong-sign-checkouts").rows.length, 1);
  const voided = list(rep, "voided-still-deducted").rows;
  assert.equal(voided.length, 1);
  assert.equal(voided[0].stillDeducted, 2);
  assert.equal(voided[0].via, "Reconcile correction");
  assert.equal(list(rep, "handoffs-from-undone-receipts").rows.length, 1);
  assert.equal(list(rep, "backdated-after-count").rows.length, 1);
  const exempt = list(rep, "dispensed-before-count").rows;
  assert.equal(exempt.length, 1);
  assert.equal(exempt[0].product, "Advion Roach Gel");
  assert.equal(list(rep, "account-adjustments").rows.length, 1);
});

test("pending products with stock, open requests and inactive products holding stock", () => {
  const i = base();
  i.products = [P("p1", "Fuel Surcharge", { approved: false, confirmed: false }), P("p2", "Old Gel", { active: false, notes: "Discarded from confirm queue" }), P("p3", "Talak")];
  i.movements = [M({ type: "check_in", productId: "p1", quantity: 1 }), M({ type: "check_in", productId: "p2", quantity: 4 })];
  i.requests = [{ id: "r1", status: "pending", productId: "p1", proposedName: "Fuel Surcharge", requestedByName: "Check-In", branch: "vero", warehouseId: "w1", onHandQty: null, createdAt: D("2026-12-01"), reason: null }];
  const rep = analyzeInventoryData(i);
  const pend = list(rep, "pending-products").rows;
  assert.equal(pend.length, 1);
  assert.equal(pend[0].onHand, 1);
  assert.equal(pend[0].pendingRequest, "Yes");
  assert.equal(list(rep, "pending-requests").rows.length, 1);
  assert.equal(list(rep, "inactive-with-stock").rows[0].status, "Discarded (inactive)");
});

test("the review never mutates its input, and exports every row", () => {
  const i = base();
  i.products = [P("p1", "Termidor SC")];
  i.movements = [M({ type: "check_out", productId: "p1", quantity: -7 })];
  const before = JSON.stringify(i);
  const rep = analyzeInventoryData(i);
  assert.equal(JSON.stringify(i), before);
  assert.match(reportToCsv(rep), /Termidor SC/);
  assert.match(reportSummaryText(rep), /Balances below zero: 1/);
});
