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
