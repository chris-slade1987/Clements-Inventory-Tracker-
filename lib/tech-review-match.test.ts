// Run: npx tsx --test lib/tech-review-match.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchTechByLastName } from "./tech-review-match";

const emps = [
  { id: "a", name: "Steve Liberti", nickname: null, branch: "orlando" }, { id: "b", name: "Mike Verderame", nickname: null, branch: "stuart" },
  { id: "c", name: "Gus Ludriecus", nickname: null, branch: "vero" }, { id: "d", name: "Matt Potter", nickname: null, branch: "vero" },
  { id: "e", name: "John Schultz Jr.", nickname: null, branch: "vero" }, { id: "f", name: "Rusty Stevens", nickname: null, branch: "vero" },
  { id: "g", name: "Pat Rodriguez", nickname: null, branch: "vero" }, { id: "h", name: "Renzo Rodriguez", nickname: null, branch: "orlando" },
];

test("payroll names link to profile names by nickname + last name", () => {
  assert.equal(matchTechByLastName("Steven Liberti", "orlando", emps), "a");
  assert.equal(matchTechByLastName("Michael Verderame", "stuart", emps), "b");
  assert.equal(matchTechByLastName("Augustus Ludriecus", "vero", emps), "c");
  assert.equal(matchTechByLastName("Matthew Potter", "vero", emps), "d");
  assert.equal(matchTechByLastName("John Schultz", "vero", emps), "e");
  assert.equal(matchTechByLastName("Renzo Rodriguez", "orlando", emps), "h");
});

test("never links on first name alone or a shared last name elsewhere", () => {
  assert.equal(matchTechByLastName("Olivia Leahy", "orlando", emps), null);
  assert.equal(matchTechByLastName("Charles Stevens", "orlando", emps), "f"); // unique last name company-wide
  assert.equal(matchTechByLastName("Maria Rodriguez", "naples", emps), null); // two Rodriguezes, neither in Naples
});

import { pickReviewEmployee, linkMatchesReview, type LinkEmployee } from "./tech-review-match";
const L = (id: string, name: string, o: Partial<LinkEmployee> = {}): LinkEmployee => ({ id, name, nickname: null, branch: "vero", routeNumber: null, hasSupervisor: false, ...o });
const phone = [{ name: "Matt Potter", techNumber: "12", branch: "vero" }, { name: "Brian Lasneski", techNumber: "28", branch: "vero" }];

test("review links by phone-list name, then route, then last name", () => {
  const emps = [L("mp", "Matt Potter", { hasSupervisor: true }), L("bk", "Brian Krause", { hasSupervisor: true })];
  assert.equal(pickReviewEmployee({ technician: "Matthew Potter", route: "12", branch: "vero" }, phone, emps), "mp");
  // first name alone never links (Lasneski is not Krause)
  assert.equal(pickReviewEmployee({ technician: "Brian Lasneski", route: "28", branch: "vero" }, phone, emps), null);
  assert.equal(pickReviewEmployee({ technician: "Brian Lasneski", route: "28", branch: "vero" }, phone, [...emps, L("bl", "Brian Lasneski")]), "bl");
  // route # on the profile, same branch, same last name
  assert.equal(pickReviewEmployee({ technician: "Robert Segroves", route: "26", branch: "vero" }, [], [L("rs", "Bobby Segroves", { routeNumber: "026" })]), "rs");
  assert.equal(pickReviewEmployee({ technician: "Robert Segroves", route: "26", branch: "vero" }, [], [L("x", "Rob Other", { routeNumber: "26" })]), null);
});

test("a duplicate profile resolves to the one on the org chart", () => {
  const emps = [L("dup", "Matthew Potter"), L("mp", "Matt Potter", { hasSupervisor: true })];
  assert.equal(pickReviewEmployee({ technician: "Matthew Potter", route: "12", branch: "vero" }, phone, emps), "mp");
  const tie = [L("a", "Matt Potter"), L("b", "Matt Potter")];
  assert.equal(pickReviewEmployee({ technician: "Matthew Potter", route: "12", branch: "vero" }, phone, tie), null);
});

test("a link is kept only when it shares the review's last name", () => {
  assert.equal(linkMatchesReview("Brian Lasneski", { name: "Brian Krause", nickname: null }), false);
  assert.equal(linkMatchesReview("Matthew Potter", { name: "Matt Potter", nickname: null }), true);
  assert.equal(linkMatchesReview("Matthew Potter", null), false);
});
