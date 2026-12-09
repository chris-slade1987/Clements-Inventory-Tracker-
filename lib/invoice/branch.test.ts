// Invoice → warehouse from the invoice's local branch (Julie 2026-12-09).
// Run: npx tsx --test lib/invoice/branch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveInvoiceWarehouse } from "./branch";

const WH = [
  { id: "n", name: "Naples" }, { id: "o", name: "Orlando" }, { id: "s", name: "Stuart" }, { id: "v", name: "Vero Beach (HQ)" },
];
const pick = (o: Parameters<typeof resolveInvoiceWarehouse>[0]) => resolveInvoiceWarehouse(o, WH)?.warehouseId ?? null;

test("SiteOne local branch store number → branch", () => {
  assert.equal(pick({ distributor: "SiteOne Landscape Supply", localBranch: "SiteOne #549 Vero Beach, FL" }), "v");
  assert.equal(pick({ distributor: "SiteOne", localBranch: "Branch 407 - PORT ST LUCIE" }), "s");
  assert.equal(pick({ distributor: "SiteOne", localBranch: "#516" }), "o");
  assert.equal(pick({ distributor: "SiteOne", localBranch: "Kissimmee FL #10" }), "o");
});

test("city in the local branch, then the ship-to", () => {
  assert.equal(pick({ distributor: "Target Specialty", localBranch: "Orlando, FL" }), "o");
  assert.equal(pick({ distributor: "Univar", localBranch: null, shipTo: "Clements Pest Control, 3901 US-1, Vero Beach FL 32960" }), "v");
  assert.equal(pick({ distributor: "Helena", localBranch: "Delray Beach T&O (Boynton Beach FL)" }), "s");
});

test("no branch on the invoice → no guess (never Naples by default)", () => {
  assert.equal(pick({ distributor: "SiteOne", localBranch: null, shipTo: null }), null);
  assert.equal(pick({ distributor: "SiteOne", localBranch: "Miami FL #99" }), null);
});
