// Run: npx tsx --test lib/reorder-core.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, isConsumable } from "./reorder-core";

const now = new Date("2026-12-31T12:00:00Z");
const d = (daysAgo: number) => new Date(now.getTime() - daysAgo * 864e5);

test("equipment, tools and oil are never reorder items", () => {
  assert.equal(isConsumable({ name: "FLOWZONE CYCLONE 3 VARIABLE PRESSURE 18V BATTERY POWERED SPRAYER (4-GALLON)", category: "Other" }), false);
  assert.equal(isConsumable({ name: "KINETIX FULL SYNTHETIC 2-STROKE OIL 6.4 FL OZ. BOTTLE", category: "Insecticide/Pesticide" }), false);
  assert.equal(isConsumable({ name: "SAS Raven Gloves Disposable 7MIL. Nitrile", category: null, division: "GHP" }), false);
  assert.equal(isConsumable({ name: "Bifen XTS Insecticide 1 gal.", category: "Insecticide/Pesticide" }), true);
  assert.equal(isConsumable({ name: "Trapper T-Rex Plastic Snap Trap (12/case)", category: "Rodent" }), true);
  assert.equal(isConsumable({ name: "Taurus SC Insecticide 78 oz.", category: "Termite" }), true);
  assert.equal(isConsumable({ name: "Premise Foam Insecticide 18 oz.", category: "Other" }), true);
  assert.equal(isConsumable({ name: "SuffOil-X Spray Oil Emulsion 1 gal.", category: "Insecticide/Pesticide" }), true);
  assert.equal(isConsumable({ name: "Chapin 20000 Backpack Sprayer 4 gal.", category: null }), false);
  assert.equal(isConsumable({ name: "CORONA RED 1 3/4 IN. TEMPERED STEEL LONG STRAIGHT SNIPS", category: "Other" }), false);
  assert.equal(isConsumable({ name: "Non-Chemical Purchase", category: "Other" }), false);
});

const steadyUse = [80, 60, 45, 30, 20, 10].map((a) => ({ at: d(a), qty: 2 })); // 12 units / 90d
const receipts = [{ at: d(120), qty: 10 }, { at: d(60), qty: 10 }];

test("flags only real lows: out of stock or ≤ 14 days of cover", () => {
  const out = assess({ now, onHand: 0, checkouts: steadyUse, receipts, consumable: true });
  assert.equal(out.flag, true);
  assert.equal(out.flag && out.severity, "critical");
  const low = assess({ now, onHand: 1, checkouts: steadyUse, receipts, consumable: true }); // ~7.5 days
  assert.equal(low.flag, true);
  const fine = assess({ now, onHand: 8, checkouts: steadyUse, receipts, consumable: true }); // 60 days
  assert.equal(fine.flag, false);
});

test("one-off use, rare buying and stale items are skipped", () => {
  assert.equal(assess({ now, onHand: 0, checkouts: [{ at: d(20), qty: 1 }], receipts, consumable: true }).flag, false);
  assert.equal(assess({ now, onHand: 0, checkouts: steadyUse, receipts: [{ at: d(30), qty: 5 }], consumable: true }).flag, false);
  assert.equal(assess({ now, onHand: 0, checkouts: steadyUse, receipts: [{ at: d(300), qty: 5 }, { at: d(250), qty: 5 }], consumable: true }).flag, false);
});

test("bought-to-order items (handed straight to technicians) are not 'out of stock'", () => {
  const rec = [{ at: d(80), qty: 50 }, { at: d(30), qty: 50 }, { at: d(5), qty: 50 }];
  const out = [{ at: d(80), qty: 30 }, { at: d(79), qty: 20 }, { at: d(30), qty: 50 }, { at: d(4), qty: 48 }];
  const r = assess({ now, onHand: 2, checkouts: out, receipts: rec, consumable: true });
  assert.equal(r.flag, false);
  assert.match(!r.flag ? r.skip : "", /bought to order/);
});
