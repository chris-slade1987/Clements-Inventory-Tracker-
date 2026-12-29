import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCountPreview, type CountSheet } from "./count-sheet-preview-core";

const products = [
  { id: "a", name: "Bifen XTS Insecticide 1 gal.", unitOfMeasure: "J", approved: true, active: true },
  { id: "b", name: "CB-80 Dual Spray Can Aerosol Insecticide 17 oz.", unitOfMeasure: "AC", approved: true, active: true },
  { id: "c", name: "Taurus SC Insecticide 78 oz.", unitOfMeasure: "B", approved: true, active: true },
  { id: "d", name: "Crosscheck PL", unitOfMeasure: "FB", approved: true, active: true },
  { id: "e", name: "Termidor SC Termiticide/Insecticide", unitOfMeasure: "J", approved: true, active: true },
];
const warehouses = [{ id: "V", name: "Vero Beach (HQ)" }, { id: "S", name: "Stuart" }];
const m = (o: Record<string, Record<string, number>>) => new Map(Object.entries(o).map(([w, p]) => [w, new Map(Object.entries(p))]));

const sheet: CountSheet = {
  source: "t.xlsx",
  tabs: [
    { tab: "Vero Beach", branch: "Vero Beach", completedBy: null, countDate: null, rows: [
      { row: 7, product: "Bifen XTS Insecticide 1 gal.", unit: "Jug (J)", qty: 7, notes: null },
      { row: 8, product: "CB-80 Dual Spray Can Aerosol Insecticide 17 oz.", unit: "Aerosol Can (AC)", qty: 12, notes: "TB" },
      { row: 9, product: "Termidor SC Termiticide/Insecticide", unit: "Jug (J)", qty: null, notes: null },
      { row: 10, product: "Crosscheck PL", unit: "Each (EA)", qty: 6, notes: null },
      { row: 11, product: "Crosscheck PL", unit: "Granular Bag (FB)", qty: 17, notes: null },
      { row: 12, product: "TAURUS SC 78 FL OZ (QGCY)", unit: "Bottle (B)", qty: 4, notes: "Eagle 20 fungicide - 1" },
    ] },
    { tab: "Tampa", branch: "Tampa", completedBy: null, countDate: null, rows: [{ row: 7, product: "Bifen XTS Insecticide 1 gal.", unit: "Jug (J)", qty: 1, notes: null }] },
  ],
};

test("count replaces the balance at the count; later activity flows through", () => {
  const p = buildCountPreview({ sheet, products, warehouses, countCutoff: "x",
    balanceAtCount: m({ V: { a: 25, e: 3, z: 4 } }), current: m({ V: { a: 20, e: 3, z: 4 } }) });
  const bifen = p.cells.find((c) => c.productId === "a")!;
  assert.equal(bifen.adjustment, 7 - 25); // replaces, never adds (not 32)
  assert.equal(bifen.sinceCount, -5);
  assert.equal(bifen.afterPosting, 2);
  assert.equal(bifen.status, "ready");
});

test("blank is not zero; flags notes, duplicates, unmatched, unknown warehouse, missing", () => {
  const p = buildCountPreview({ sheet, products, warehouses, countCutoff: "x",
    balanceAtCount: m({ V: { a: 25, e: 3, z: 4 } }), current: m({ V: { a: 25, e: 3, z: 4 } }) });
  assert.ok(!p.cells.some((c) => c.productId === "e"), "blank cell never proposed");
  assert.equal(p.issues.blankWithStock.length, 1);
  assert.equal(p.cells.find((c) => c.productId === "b")!.status, "hold"); // note "TB"
  const pl = p.cells.filter((c) => c.productId === "d");
  assert.equal(pl.length, 2, "both rows shown separately, never combined");
  assert.ok(pl.every((c) => c.status === "hold")); // two sheet rows → one product (and EA ≠ FB)
  assert.equal(p.issues.duplicates.length, 1);
  assert.ok(p.issues.unitDiscrepancies.some((i) => /Each \(EA\)/.test(i.text)));
  assert.equal(p.issues.unmatchedProducts.length, 1); // Taurus look-alike never guessed
  assert.equal(p.issues.offListItems.length, 1);
  assert.equal(p.issues.unmatchedWarehouses.length, 1); // Tampa
  assert.equal(p.issues.notOnSheetWithStock.length, 1); // product z
  assert.equal(p.issues.other.length, 1); // no count date
});
