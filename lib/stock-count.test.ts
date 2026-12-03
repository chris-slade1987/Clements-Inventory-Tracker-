// What establishes a product's on-hand at a warehouse (check-out uses the real
// on-hand instead of the 40-unit not-yet-counted cap). COO 2026-12-03.
// Run: npx tsx --test lib/stock-count.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { establishesOnHand, isCountReason } from "./stock-count";

test("shelf counts and reconciliations establish on-hand", () => {
  assert.equal(establishesOnHand({ type: "adjustment", reason: "Physical count 11/14/2026" }), true);
  assert.equal(establishesOnHand({ type: "adjustment", reason: "Reconcile: shelf recount" }), true);
});

test("the 10/30 go-live baseline (and its corrections) establish on-hand without reading as a shelf count", () => {
  const r = "Go-live on-hand baseline 10/30/2026";
  assert.equal(establishesOnHand({ type: "adjustment", reason: r }), true);
  assert.equal(establishesOnHand({ type: "adjustment", reason: `${r} — correction: restores activity after 10/30 that an earlier pass cancelled` }), true);
  assert.equal(isCountReason(r), false); // pack units / "counted since" warnings still ignore it
});

test("a received invoice establishes on-hand; a reversal or a check-out does not", () => {
  assert.equal(establishesOnHand({ type: "check_in", reason: "Invoice 173347394-001", quantity: 50 }), true);
  assert.equal(establishesOnHand({ type: "check_in", reason: "Reversal", quantity: -50 }), false);
  assert.equal(establishesOnHand({ type: "check_out", reason: null, quantity: -5 }), false);
  assert.equal(establishesOnHand({ type: "adjustment", reason: "Damaged bag" }), false);
});
