// Review visibility (COO 2026-12-08): reviewer, person reviewed, their direct
// supervisor and super admins — nobody else.
// Run: npx tsx --test lib/review-rules.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { canSeeReview, canConductReview, visibleRecords, type ReviewAudience } from "./review-rules";

const who = (o: Partial<ReviewAudience>): ReviewAudience => ({ superAdmin: false, userId: "u-x", employeeId: null, directReports: new Set(), ...o });
const review = { employeeId: "e-tech", reviewerUserId: "u-reviewer" };

test("super admins see and conduct every review", () => {
  assert.equal(canSeeReview(who({ superAdmin: true }), review), true);
  assert.equal(canConductReview(who({ superAdmin: true }), review), true);
});

test("the person reviewed sees it but doesn't conduct it", () => {
  const me = who({ userId: "u-tech", employeeId: "e-tech" });
  assert.equal(canSeeReview(me, review), true);
  assert.equal(canConductReview(me, review), false);
});

test("the reviewer and the direct supervisor see and conduct it", () => {
  assert.equal(canSeeReview(who({ userId: "u-reviewer" }), review), true);
  assert.equal(canConductReview(who({ userId: "u-reviewer" }), review), true);
  const boss = who({ userId: "u-boss", employeeId: "e-boss", directReports: new Set(["e-tech"]) });
  assert.equal(canSeeReview(boss, review), true);
  assert.equal(canConductReview(boss, review), true);
});

test("anyone else — another manager, HR flag, a peer — does not", () => {
  const other = who({ userId: "u-other", employeeId: "e-other", directReports: new Set(["e-someone-else"]) });
  assert.equal(canSeeReview(other, review), false);
  assert.equal(canConductReview(other, review), false);
  assert.equal(canSeeReview(who({}), { employeeId: null }), false);
});

test("filed review records are filtered; other records are not", () => {
  const recs = [
    { id: 1, category: "review", employeeId: "e-tech" },
    { id: 2, category: "scorecard", employeeId: "e-tech" },
    { id: 3, category: "writeup", employeeId: "e-tech" },
    { id: 4, category: null, employeeId: "e-tech" },
  ];
  assert.deepEqual(visibleRecords(who({ userId: "u-other" }), recs).map((r) => r.id), [3, 4]);
  assert.deepEqual(visibleRecords(who({ employeeId: "e-tech" }), recs).map((r) => r.id), [1, 2, 3, 4]);
  assert.deepEqual(visibleRecords(who({ directReports: new Set(["e-tech"]) }), recs).map((r) => r.id), [1, 2, 3, 4]);
});
