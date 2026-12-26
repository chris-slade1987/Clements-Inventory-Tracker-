import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalBranch, leadBranch } from "./sales-branch-fix";

test("canonicalBranch reads stored spellings", () => {
  assert.equal(canonicalBranch("naples"), "naples");
  assert.equal(canonicalBranch("Naples - Branch 4"), "naples");
  assert.equal(canonicalBranch("Vero Beach"), "vero");
  assert.equal(canonicalBranch(""), null);
  assert.equal(canonicalBranch("Corporate"), null);
});

test("an advisor's sale counts for the advisor's own branch, not the SmarterLaunch location", () => {
  assert.equal(leadBranch({ isAdvisor: true, branch: "naples" }, "stuart"), "naples");
  assert.equal(leadBranch({ isAdvisor: true, branch: null }, "stuart"), "stuart");
  assert.equal(leadBranch({ isAdvisor: false, branch: "vero" }, "stuart"), "stuart"); // technician / manager: location
  assert.equal(leadBranch({ isAdvisor: false, branch: "vero" }, null), "vero");
  assert.equal(leadBranch(null, null), null);
});
