import { test } from "node:test";
import assert from "node:assert/strict";
import { passwordProblem, afterFailedLogin, lockMinutesLeft, LOCK_AFTER_FAILS } from "./password-rules";

test("password rules", () => {
  assert.match(passwordProblem("short") ?? "", /at least 10/);
  assert.match(passwordProblem("Clements123!x") ?? "", /old shared/);
  assert.match(passwordProblem("hcohn-sunshine", "hcohn@clementspestcontrol.com") ?? "", /email name/);
  assert.match(passwordProblem("aaaaaaaaaaaa") ?? "", /repeat/);
  assert.equal(passwordProblem("Treasure Coast 2027"), null);
});

test("lockout after repeated wrong passwords", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  let f = 0;
  for (let i = 1; i < LOCK_AFTER_FAILS; i++) { const r = afterFailedLogin(f, now); assert.equal(r.lockedUntil, null); f = r.failedLogins; }
  const r = afterFailedLogin(f, now);
  assert.equal(r.failedLogins, 0);
  assert.equal(lockMinutesLeft(r.lockedUntil, now), 15);
  assert.equal(lockMinutesLeft(r.lockedUntil, new Date(now.getTime() + 16 * 60_000)), 0);
});
