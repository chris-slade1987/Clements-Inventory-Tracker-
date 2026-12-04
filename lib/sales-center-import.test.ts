// WorkWave Sales Center November 2026 export (COO 2026-12-04).
// Run: npx tsx --test lib/sales-center-import.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import nov from "../prisma/data/salescenter-2026-11.json";

test("November Sales Center file matches the export's totals", () => {
  assert.equal(nov.deals.length, 27);
  assert.equal(nov.deals.reduce((s, d) => s + d.totalValue, 0), 24455);
  assert.equal(nov.deals.reduce((s, d) => s + d.annualValue, 0), 13161);
  assert.equal(nov.deals.reduce((s, d) => s + d.initialValue, 0), 13732);
});

test("every deal has a unique id, a branch and a seller", () => {
  assert.equal(new Set(nov.deals.map((d) => d.id)).size, nov.deals.length);
  for (const d of nov.deals) {
    assert.ok(["vero", "stuart", "orlando", "naples"].includes(d.branch), d.id);
    assert.ok(d.seller, d.id);
  }
});
