// Purchases report — tax & freight per invoice (COO 2026-12-09).
// Run: npx tsx --conditions=react-server --test lib/reporting-taxfreight.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { invoiceTaxFreight } from "./reporting";

test("itemized tax + freight win", () => {
  assert.equal(invoiceTaxFreight({ salesTax: 12.5, freight: 30, subtotal: 100, total: 999 }), 42.5);
  assert.equal(invoiceTaxFreight({ salesTax: 7, freight: null }), 7);
});
test("else total − subtotal from the invoice reader", () => {
  assert.equal(invoiceTaxFreight({ subtotal: 1000, total: 1070.25 }), 70.25);
});
test("nothing on file → 0", () => {
  assert.equal(invoiceTaxFreight({ subtotal: 1000, total: 1000 }), 0);
  assert.equal(invoiceTaxFreight({ subtotal: null, total: 50 }), 0);
  assert.equal(invoiceTaxFreight({}), 0);
});
