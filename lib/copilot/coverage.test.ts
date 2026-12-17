// Every Access Rights item must be connected to Canopy (or say why not), and every tool
// named in the coverage map must exist. Run: npx tsx --test lib/copilot/coverage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MODULES } from "../access-catalog";
import { COPILOT_COVERAGE } from "./coverage";

const dir = join(__dirname);
const toolNames = new Set<string>();
for (const f of readdirSync(dir).filter((f) => /^tools.*\.ts$/.test(f) && !f.endsWith(".test.ts"))) {
  for (const m of readFileSync(join(dir, f), "utf8").matchAll(/name:\s*"([a-z_]+)",\s*\n\s*description:/g)) toolNames.add(m[1]);
}
const items = MODULES.flatMap((m) => m.items.map((i) => i.id));

test("every Access Rights item is connected to Canopy (or says why not)", () => {
  const missing = items.filter((id) => !(id in COPILOT_COVERAGE));
  assert.deepEqual(missing, [], `Add these items to lib/copilot/coverage.ts: ${missing.join(", ")}`);
});

test("coverage names only tools that exist", () => {
  const bad = Object.entries(COPILOT_COVERAGE).flatMap(([id, c]) => (Array.isArray(c) ? c.filter((t) => !toolNames.has(t)).map((t) => `${id} → ${t}`) : []));
  assert.deepEqual(bad, [], `Unknown tools: ${bad.join(", ")} (known: ${[...toolNames].sort().join(", ")})`);
});

test("no stale coverage entries and every 'none' has a reason", () => {
  const known = new Set(items);
  assert.deepEqual(Object.keys(COPILOT_COVERAGE).filter((id) => !known.has(id)), []);
  for (const [id, c] of Object.entries(COPILOT_COVERAGE)) if (!Array.isArray(c)) assert.ok((c as { none: string }).none.trim().length > 10, `${id}: give a real reason`);
});

test("most screens are connected", () => {
  const connected = items.filter((id) => Array.isArray(COPILOT_COVERAGE[id]) && (COPILOT_COVERAGE[id] as string[]).length > 0).length;
  assert.ok(connected / items.length >= 0.85, `only ${connected}/${items.length} screens connected`);
});
