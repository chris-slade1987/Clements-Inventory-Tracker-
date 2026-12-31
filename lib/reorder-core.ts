// Reorder / low-stock rules — pure logic, unit-tested (lib/reorder-core.test.ts).
//
// Rebuilt COO 2026-12-31 after managers saw noise ("why is it saying we're low on
// backpacks — that's not even a chemical"). A product+warehouse is flagged ONLY when
// ALL of these hold:
//   1. It is a CONSUMABLE the warehouse stocks: a chemical / fertilizer / bait / rodent
//      category — never equipment, tools, PPE, oil or parts (sprayers, backpacks, snips,
//      gloves, 2-stroke oil, measuring containers, Arborplugs…).
//   2. It has a REAL usage pattern: technicians drew it down on ≥ 3 different days in the
//      last 90 days, at ≥ 1 unit per 30 days.
//   3. It has a REAL buying pattern at that branch: ≥ 2 receipts in the last 365 days,
//      the latest within 180 days.
//   4. It is not BOUGHT-TO-ORDER: if most of what went out (≥ 70%) left within 3 days of
//      arriving, it never sits on the shelf — 0 on hand is normal, not "out of stock".
//   5. It is ACTUALLY low: out of stock, or ≤ 14 days of cover at the real run-rate.
//   6. A manager hasn't marked it "Not needed here" (90 days), and the nightly Claude
//      review (lib/reorder-ai.ts) hasn't judged it not needed for the current data.
// Every skipped item keeps a reason, so Canopy can explain why something isn't flagged.

export const RULES = {
  usageWindowDays: 90,
  minUsageDays: 3,
  minRunRate30: 1,
  receiptWindowDays: 365,
  minReceipts: 2,
  maxDaysSinceReceipt: 180,
  passThroughDays: 3,
  passThroughShare: 0.7,
  lowCoverDays: 14,
};

// Equipment, tools, PPE, engine oil and parts — never reorder alerts. Matched on the
// product name (categories are inconsistent: real chemicals sit under "Other", and the
// FLOWZONE sprayer was filed as a chemical), plus any equipment-type category.
const NOT_CONSUMABLE = /\b(sprayers?|backpacks?|snips|shears|pruners?|gloves?|2-stroke|two-stroke|bar oil|engine oil|motor oil|measuring|battery|batteries|chargers?|nozzles?|wands?|hoses?|respirators?|goggles|masks?|tyvek|boots|arborplugs?|tip n pour|non-chemical|spreaders?|dusters?|buckets?|flowzone|chapin|birchmeier|replacement|gaskets?|o-rings?|filters?|tape|flags?|labels?)\b/i;
const EQUIPMENT_CATEGORY = /equipment|tool|ppe|safety|non-chemical|parts|supplies/i;

export function isConsumable(p: { name: string; category: string | null; division?: string | null }): boolean {
  if (NOT_CONSUMABLE.test(p.name)) return false;
  if (p.category && EQUIPMENT_CATEGORY.test(p.category)) return false;
  return true;
}

export type Movement = { at: Date; qty: number }; // qty positive (units)
export type Assessment =
  | { flag: true; onHand: number; dailyRunRate: number; runRate30: number; coverDays: number; cadenceDays: number; reorderQty: number; regular: boolean; outOfStock: boolean; severity: "warning" | "critical"; usageDays: number; receipts: number; passThroughShare: number }
  | { flag: false; skip: string };

const DAY = 864e5;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

export function assess(input: { now: Date; onHand: number; checkouts: Movement[]; receipts: Movement[]; consumable: boolean }): Assessment {
  const { now, onHand } = input;
  if (!input.consumable) return { flag: false, skip: "not a consumable (equipment, tools, PPE or parts)" };

  const usageSince = now.getTime() - RULES.usageWindowDays * DAY;
  const usage = input.checkouts.filter((c) => c.at.getTime() >= usageSince && c.qty > 0);
  const usageDays = new Set(usage.map((c) => c.at.toISOString().slice(0, 10))).size;
  const used = usage.reduce((s, c) => s + c.qty, 0);
  const runRate30 = (used / RULES.usageWindowDays) * 30;
  if (usageDays < RULES.minUsageDays || runRate30 < RULES.minRunRate30) return { flag: false, skip: `no steady usage (${usageDays} day(s) of check-outs in ${RULES.usageWindowDays} days)` };

  const recSince = now.getTime() - RULES.receiptWindowDays * DAY;
  const receipts = input.receipts.filter((r) => r.at.getTime() >= recSince && r.qty > 0).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (receipts.length < RULES.minReceipts) return { flag: false, skip: `not bought regularly here (${receipts.length} receipt(s) in a year)` };
  const last = receipts[receipts.length - 1];
  if (now.getTime() - last.at.getTime() > RULES.maxDaysSinceReceipt * DAY) return { flag: false, skip: `not bought here in ${Math.round((now.getTime() - last.at.getTime()) / DAY)} days` };

  // Bought-to-order: share of usage that left within N days after a receipt arrived.
  let quick = 0;
  for (const c of usage) {
    if (receipts.some((r) => c.at.getTime() >= r.at.getTime() && c.at.getTime() - r.at.getTime() <= RULES.passThroughDays * DAY)) quick += c.qty;
  }
  const passThroughShare = used > 0 ? quick / used : 0;
  if (passThroughShare >= RULES.passThroughShare) return { flag: false, skip: `bought to order — ${Math.round(passThroughShare * 100)}% goes straight out to technicians within ${RULES.passThroughDays} days of arriving` };

  const dailyRunRate = used / RULES.usageWindowDays;
  const coverDays = onHand / dailyRunRate;
  const outOfStock = onHand <= 0;
  if (!outOfStock && coverDays > RULES.lowCoverDays) return { flag: false, skip: `${Math.round(coverDays)} days of cover` };

  const intervals: number[] = [];
  for (let i = 1; i < receipts.length; i++) intervals.push((receipts[i].at.getTime() - receipts[i - 1].at.getTime()) / DAY);
  const cadenceDays = mean(intervals);
  let regular = false;
  if (intervals.length >= 2 && cadenceDays > 0) {
    const cv = Math.sqrt(mean(intervals.map((d) => (d - cadenceDays) ** 2))) / cadenceDays;
    regular = cv <= 0.4;
  }
  return {
    flag: true, onHand, dailyRunRate, runRate30, coverDays, cadenceDays, reorderQty: mean(receipts.map((r) => r.qty)), regular, outOfStock,
    severity: outOfStock ? "critical" : "warning", usageDays, receipts: receipts.length, passThroughShare,
  };
}

/** Changes whenever the inputs that matter change, so a cached AI verdict goes stale. */
export function fingerprint(onHand: number, receipts: number, usageDays: number): string {
  return `${Math.round(onHand)}|${receipts}|${usageDays}`;
}
