// Run: npx tsx --test lib/inventory-reset-core.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planReset, totalsProblems } from "./inventory-reset-core";
import type { CountSheet } from "./count-sheet-preview-core";

const products = [
  { id: "bifen", name: "Bifen XTS Insecticide 1 gal.", unitOfMeasure: "J", active: true },
  { id: "gel", name: "Advion Ant Gel Bait 4 x 30 gm tube (1pk/4 tubes)", unitOfMeasure: "T", active: true },
  { id: "pl", name: "LESCO Crosscheck PL Granular Insecticide 25 LB. Bag", unitOfMeasure: "FB", active: true },
  { id: "old", name: "Merged Away", unitOfMeasure: "J", active: false },
  { id: "neg", name: "Termidor SC Termiticide/Insecticide", unitOfMeasure: "J", active: true },
  { id: "wdgb", name: "Advion WDG Insecticide 16.5 oz. Bottle", unitOfMeasure: "B", active: true },
];
const warehouses = [{ id: "V", name: "Vero Beach (HQ)" }, { id: "N", name: "Naples" }];
const m = (o: Record<string, Record<string, number>>) => new Map(Object.entries(o).map(([w, p]) => [w, new Map(Object.entries(p))]));
const sheet: CountSheet = {
  source: "t",
  tabs: [
    { tab: "Vero Beach", branch: "Vero Beach", completedBy: null, countDate: null, rows: [
      { row: 7, product: "Bifen XTS Insecticide 1 gal.", unit: "Jug (J)", qty: 18, notes: null },
      { row: 8, product: "Advion Ant Gel Bait 4 x 30 gm tube (1pk/4 tubes)", unit: "Prepackaged Tube (T)", qty: 4, notes: "TB" },
      { row: 9, product: "Advion WDG Insecticide 5 Packets x 0.33oz (must be sold in 5 packets x 0.33oz)", unit: "Packet (PK)", qty: 1, notes: "16.5 OZ" },
      { row: 10, product: "Termidor SC Termiticide/Insecticide", unit: "Jug (J)", qty: null, notes: null },
    ] },
    { tab: "Naples", branch: "Naples", completedBy: null, countDate: null, rows: [
      { row: 7, product: "LESCO Crosscheck PL Granular Insecticide 25 LB. Bag", unit: "Each (EA)", qty: 6, notes: null },
    ] },
  ],
};
const override = (tab: string, r: { product: string }) =>
  /^Advion WDG Insecticide 5 Packets/.test(r.product) && tab === "Vero Beach" ? "wdgb" : /Crosscheck PL/.test(r.product) ? "pl" : null;

test("count replaces the balance (25 → 18 posts −7, not +18); blanks, inactive and negatives go to 0", () => {
  const p = planReset({ sheet, products, warehouses, override, balanceAtCutoff: m({ V: { bifen: 25, gel: 4, old: 3, neg: -2 }, N: { pl: 2 } }) });
  assert.deepEqual(p.problems, []);
  const mv = (w: string, id: string) => p.moves.find((x) => x.warehouseId === w && x.productId === id);
  assert.equal(mv("V", "bifen")!.quantity, -7);
  assert.equal(mv("V", "gel")!.quantity, 0); // already right → 0-qty "counted" entry
  assert.equal(mv("V", "gel")!.counted, true);
  assert.equal(mv("V", "old")!.quantity, -3); // inactive/merged → 0
  assert.equal(mv("V", "neg")!.quantity, 2); // negative → 0 (blank row)
  assert.equal(mv("V", "wdgb")!.quantity, 1); // approved override onto the bottle product
  assert.equal(mv("N", "pl")!.quantity, 4); // EA row posted as bags via the approved override
  assert.equal(p.totals["Vero Beach (HQ)"], 23);
  assert.equal(mv("N", "bifen"), undefined); // nothing to change → no entry
});

test("refuses to guess: unknown names, unit mismatches, two rows for one product", () => {
  const bad: CountSheet = { source: "t", tabs: [{ tab: "Naples", branch: "Naples", completedBy: null, countDate: null, rows: [
    { row: 7, product: "Bifen XTS 1 gal", unit: "Jug (J)", qty: 1, notes: null },
    { row: 8, product: "Bifen XTS Insecticide 1 gal.", unit: "Bottle (B)", qty: 1, notes: null },
    { row: 9, product: "LESCO Crosscheck PL Granular Insecticide 25 LB. Bag", unit: "Each (EA)", qty: 1, notes: null },
    { row: 10, product: "LESCO Crosscheck PL Granular Insecticide 25 LB. Bag", unit: "Granular Bag (FB)", qty: 2, notes: null },
  ] }] };
  const p = planReset({ sheet: bad, products, warehouses, override, balanceAtCutoff: m({}) });
  assert.equal(p.problems.length, 4); // unknown, unit, duplicate, and no Vero tab
  assert.equal(totalsProblems({ "Vero Beach (HQ)": 369, Naples: 38, Stuart: 266, Orlando: 490 }).length, 0);
  assert.equal(totalsProblems({ "Vero Beach (HQ)": 368, Naples: 38, Stuart: 266, Orlando: 490 }).length, 1);
});
