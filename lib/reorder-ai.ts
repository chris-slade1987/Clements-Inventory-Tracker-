import { prisma } from "@/lib/prisma";
import { aiModel } from "@/lib/ai-model";
import { computeReorderDetail, readReorderFeedback, runReorderChecks, REORDER_AI_KEY, type AiReview, type AiVerdict } from "@/lib/reorder";

const REFRESH_DAY_KEY = "reorder_refresh_day_v1";

/** Once per ET day: Claude review (non-fatal), then re-file low-stock alerts. Returns null if already done today. */
export async function runDailyReorderRefresh() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const done = await prisma.setting.findUnique({ where: { key: REFRESH_DAY_KEY } });
  if (done?.value === today) return null;
  await prisma.setting.upsert({ where: { key: REFRESH_DAY_KEY }, update: { value: today }, create: { key: REFRESH_DAY_KEY, value: today } });
  const ai = await runReorderAiReview().catch((e) => ({ error: (e as Error).message }));
  return { ai, ...(await runReorderChecks()) };
}

// Nightly Claude review of reorder suggestions (COO 2026-12-31: "it should be using
// Claude to learn and build from real data… real patterns of buying and usage").
//
// The rules (lib/reorder-core.ts) find candidates. Claude then reads each candidate's
// REAL history at that branch — 12 months of receipts, monthly technician usage, how many
// technicians draw it, on hand — plus the notes managers left when they marked items
// "Not needed here", and decides whether it genuinely needs reordering now. It can only
// SUPPRESS a candidate (or suggest a better reorder size); it never adds one. Verdicts are
// cached with a fingerprint of the inputs, so any new receipt, check-out or stock change
// sends the item back to the rules until the next review. No API key → rules only.

type Item = {
  key: string;
  product: string;
  category: string | null;
  unit: string;
  branch: string;
  onHand: number;
  daysOfCover: number | null;
  receipts12mo: { date: string; qty: number }[];
  usageByMonth: Record<string, number>;
  technicians90d: number;
  fingerprint: string;
};

export async function runReorderAiReview(): Promise<{ reviewed: number; notNeeded: number; skipped?: string }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { reviewed: 0, notNeeded: 0, skipped: "no ANTHROPIC_API_KEY" };
  const { findings } = await computeReorderDetail({ raw: true });
  if (!findings.length) {
    await save({ at: new Date().toISOString(), model: aiModel.cheap(), verdicts: {} });
    return { reviewed: 0, notNeeded: 0 };
  }
  const cand = findings.slice(0, 60);
  const since = new Date(Date.now() - 365 * 864e5);
  const rows = await prisma.stockMovement.findMany({
    where: { productId: { in: cand.map((f) => f.productId) }, warehouseId: { in: [...new Set(cand.map((f) => f.warehouseId))] }, type: { in: ["check_in", "check_out"] }, reversedBy: null, createdAt: { gte: since } },
    select: { productId: true, warehouseId: true, type: true, quantity: true, createdAt: true, technicianId: true },
  });
  const t90 = Date.now() - 90 * 864e5;
  const items: Item[] = cand.map((f) => {
    const mine = rows.filter((r) => r.productId === f.productId && r.warehouseId === f.warehouseId);
    const usageByMonth: Record<string, number> = {};
    for (const r of mine.filter((x) => x.type === "check_out")) {
      const m = r.createdAt.toISOString().slice(0, 7);
      usageByMonth[m] = (usageByMonth[m] ?? 0) + Math.abs(r.quantity);
    }
    return {
      key: `${f.productId}:${f.warehouseId}`,
      product: f.productName, category: f.category, unit: f.unit, branch: f.warehouseName,
      onHand: Math.round(f.onHand * 100) / 100, daysOfCover: f.outOfStock ? 0 : Math.round(f.coverDays),
      receipts12mo: mine.filter((x) => x.type === "check_in" && x.quantity > 0).map((x) => ({ date: x.createdAt.toISOString().slice(0, 10), qty: x.quantity })),
      usageByMonth,
      technicians90d: new Set(mine.filter((x) => x.type === "check_out" && x.createdAt.getTime() >= t90 && x.technicianId).map((x) => x.technicianId)).size,
      fingerprint: f.fingerprint,
    };
  });
  const feedback = Object.entries(await readReorderFeedback()).slice(-30);
  const names = new Map(cand.map((f) => [`${f.productId}:${f.warehouseId}`, `${f.productName} @ ${f.warehouseName}`]));
  const fbText = feedback.length
    ? feedback.map(([k, v]) => `- ${names.get(k) ?? k}: marked not needed by ${v.by}${v.note ? ` ("${v.note}")` : ""}`).join("\n")
    : "(none yet)";

  const prompt = `You review reorder suggestions for the four branch warehouses of a Florida pest-control company (Vero Beach, Stuart, Orlando, Naples). Technicians draw chemicals, fertilizers, baits and rodent supplies from the warehouse onto their trucks; managers buy from distributors (mostly SiteOne). Managers lose trust when the system flags things they don't need.

For EACH item decide, from its real history at that branch, whether the manager genuinely needs to reorder it now:
- "reorder": steady, ongoing technician use and it is out or close to out at the current pace.
- "not_needed": a one-time or seasonal buy that's finished, usage that stopped or is tapering off, stock that's bought only for specific jobs and goes straight out, a product the branch is switching away from, or anything that matches the managers' "not needed" notes below.
Be conservative: when the pattern is weak or unclear, choose "not_needed". Never invent data.
Also give "qty": a sensible reorder quantity in the item's unit (whole number) based on how much the branch actually buys at a time and uses per month, or null.
"reason": one plain sentence (max 18 words) a branch manager would understand, citing the pattern (e.g. "Used every week, ~12 jugs/month; last bought 5 weeks ago.").

Managers' "Not needed here" notes (learn from these):
${fbText}

Items (JSON):
${JSON.stringify(items.map((i) => ({ key: i.key, product: i.product, category: i.category, unit: i.unit, branch: i.branch, onHand: i.onHand, daysOfCover: i.daysOfCover, receipts12mo: i.receipts12mo, usageByMonth: i.usageByMonth, technicians90d: i.technicians90d })))}

Respond with ONLY a JSON array, no prose: [{"key": string, "verdict": "reorder"|"not_needed", "qty": number|null, "reason": string}]`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: aiModel.cheap(), max_tokens: 4000, messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] }),
  });
  if (!res.ok) throw new Error(`Anthropic API error ${res.status}`);
  const data = (await res.json()) as { content?: { text?: string }[] };
  const text = data.content?.map((c) => c.text ?? "").join("") ?? "";
  const s = text.indexOf("["), e = text.lastIndexOf("]");
  if (s === -1 || e === -1) throw new Error("Claude returned no verdicts");
  const parsed = JSON.parse(text.slice(s, e + 1)) as Record<string, unknown>[];
  const fpByKey = new Map(items.map((i) => [i.key, i.fingerprint]));
  const verdicts: Record<string, AiVerdict> = {};
  for (const r of parsed) {
    const k = String(r.key ?? "");
    if (!fpByKey.has(k) || (r.verdict !== "reorder" && r.verdict !== "not_needed")) continue;
    const q = Number(r.qty);
    verdicts[k] = { fingerprint: fpByKey.get(k)!, verdict: r.verdict, reason: String(r.reason ?? "").slice(0, 160), qty: Number.isFinite(q) && q > 0 ? Math.round(q) : null };
  }
  await save({ at: new Date().toISOString(), model: aiModel.cheap(), verdicts });
  return { reviewed: Object.keys(verdicts).length, notNeeded: Object.values(verdicts).filter((v) => v.verdict === "not_needed").length };
}

async function save(review: AiReview) {
  const value = JSON.stringify(review);
  await prisma.setting.upsert({ where: { key: REORDER_AI_KEY }, update: { value }, create: { key: REORDER_AI_KEY, value } });
}
