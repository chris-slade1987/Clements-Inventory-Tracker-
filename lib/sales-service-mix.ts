// Per-service recap for the monthly goal sheet, built from SmarterLaunch proposals and
// Sales Center deals (Howard 2027-01-01: "Separate boxes" — termite, pest control,
// lawn, rodent, wildlife and one-time services, each with $ proposed, $ sold and units
// sold). Pure + unit-tested (lib/sales-service-mix.test.ts); the DB read lives in
// lib/sales.ts (serviceRecapFromLeads).
//
// What a proposal tells us (see lib/smarterlaunch.ts normalizeProposal):
//   • service / plan NAMES (the `service_plan` include) → which services it carries;
//   • deal TOTALS only: first-year $, initial $, annual $ (plus the open-quote value);
//   • a price per service only if the `service_plan` include carries one
//     (SalesLead.serviceDetail) — not yet seen on a live payload (verify).
// So a one-service proposal's dollars go to that service; a bundle is split by its
// per-service prices when present, otherwise its dollars stay in "unsplit" (its
// services still each count a unit). Nothing is ever split evenly or guessed.

import { etMonth } from "@/lib/sales-scorecard-core";
import { SERVICE_KEYS, type ServiceKey, type ServiceRecap, type ServiceRow } from "@/lib/sales-goal";

/** One service item on a proposal, with its own price when SmarterLaunch sent one. */
export type ServiceItem = { name: string; amount: number | null; oneTime?: boolean | null };

/** The goal-sheet service a plan / service name belongs to (SmarterLaunch names or WorkWave codes). */
export function goalService(name: string, oneTime?: boolean | null): ServiceKey {
  const t = ` ${name.toLowerCase()} `;
  if (/termit|sentricon|\bsen-|\bt-|\bwdo\b|bora-?care|trelona|subterr|pre-?treat|drywood|fumigat|\btent\b/.test(t)) return "termite";
  if (/wildlife|raccoon|squirrel|opossum|possum|armadillo|\bbats?\b|snake|iguana|\bbirds?\b|animal|\bwl-/.test(t)) return "wildlife";
  if (oneTime === true || /one[\s-]?time|onetime|\bone-off\b|initial only|clean[\s-]?out|flush out|^\s*\d-/.test(t)) return "onetime";
  if (/mosquit|\bmist|\bmm-|in2care/.test(t)) return "mosquito";
  if (/rodent|\brats?\b|mouse|mice|\br-|exclusion|bait station|re-?fill bait|odor elim|trap/.test(t)) return "rodent";
  if (/lawn|turf|shrub|weed|fert|ornament|l&o|\bl-|^ l |\bgr |palm|tree/.test(t)) return "lawn";
  if (/pest|\bpc-|ghp|quarterly|monthly|bi-?monthly|\beom\b|general|perimeter|interior|exterior|roach|\bants?\b|fire ant|\ba-|flea|spider|bed ?bug|tick/.test(t)) return "pest";
  return "other";
}

/** Distinct goal-sheet services on a deal ("other" only when nothing else matched). */
export function dealServices(names: string[] | null, items: ServiceItem[] | null = null): ServiceKey[] {
  const keys = new Set<ServiceKey>();
  if (items && items.length) for (const i of items) keys.add(goalService(i.name, i.oneTime));
  else for (const n of names ?? []) keys.add(goalService(n));
  if (keys.size > 1) keys.delete("other");
  return SERVICE_KEYS.filter((k) => keys.has(k));
}

/**
 * Place a deal's dollars on its services. One service → all of it. A bundle → by the
 * per-service prices, scaled to the deal total, when every service has one; else the
 * whole amount is `unsplit`. No service data → `unsplit`, `unknown: true`.
 */
export function allocate(total: number, names: string[] | null, items: ServiceItem[] | null): { by: Partial<Record<ServiceKey, number>>; unsplit: number; keys: ServiceKey[]; unknown: boolean } {
  const keys = dealServices(names, items);
  if (!keys.length) return { by: {}, unsplit: total, keys, unknown: true };
  if (keys.length === 1) return { by: { [keys[0]]: total }, unsplit: 0, keys, unknown: false };
  const priced = (items ?? []).filter((i) => i.amount != null && i.amount > 0);
  const weight: Partial<Record<ServiceKey, number>> = {};
  for (const i of priced) { const k = goalService(i.name, i.oneTime); weight[k] = (weight[k] ?? 0) + (i.amount as number); }
  // "other" items fold into the first named service only if nothing else is priced for them.
  const allPriced = keys.every((k) => (weight[k] ?? 0) > 0);
  const sum = keys.reduce((a, k) => a + (weight[k] ?? 0), 0);
  if (!allPriced || sum <= 0) return { by: {}, unsplit: total, keys, unknown: false };
  const by: Partial<Record<ServiceKey, number>> = {};
  for (const k of keys) by[k] = Math.round(((weight[k] as number) / sum) * total * 100) / 100;
  return { by, unsplit: 0, keys, unknown: false };
}

/** A proposal / deal as the recap needs it. */
export type MixLead = {
  id: string;
  origin: string;                 // "smarterlaunch" | "salescenter"
  stage: string;                  // lead | proposal | closed | lost
  proposalStatus: string | null;
  customerKey: string | null;     // SmarterLaunch customer uuid (or customer name) — one lead
  createdAt: Date;
  sentAt: Date | null;
  wonAt: Date | null;
  sourceUpdatedAt: Date | null;
  firstYear: number;              // first-year $ (what was signed)
  quoted: number;                 // the proposal's offered $ (open-quote value, else first-year)
  services: string[] | null;
  items: ServiceItem[] | null;
};

const isDeleted = (l: MixLead) => /delet|trash|remov/i.test(l.proposalStatus ?? "");
/** The month a proposal counts as proposed: sent date; past-draft with no date → created. */
export const proposedMonth = (l: MixLead) => (l.sentAt ? etMonth(l.sentAt) : l.stage === "lead" ? null : etMonth(l.createdAt));
/** The month an agreement counts as sold: signed date, else the last status change. */
export const soldMonth = (l: MixLead) => (l.stage === "closed" ? etMonth(l.wonAt ?? l.sourceUpdatedAt ?? l.createdAt) : null);

export type MixResult = {
  recap: ServiceRecap;
  proposals: number;        // distinct leads proposed (a re-quote to the same customer counts once)
  proposalRows: number;     // proposals sent before de-duplication
  duplicates: number;       // re-quotes folded into an earlier proposal for the same customer
  deleted: number;          // proposals SmarterLaunch marks deleted — left out
  agreements: number;       // agreements signed
  unsplitDeals: number;     // signed deals whose $ couldn't be placed on one service
  noServiceData: number;    // proposals/deals with no service names at all
};

const add = (rows: Partial<Record<ServiceKey, ServiceRow>>, k: ServiceKey, d: Partial<ServiceRow>) => {
  const r = rows[k] ?? { proposed: 0, sold: 0, units: 0 };
  rows[k] = { proposed: r.proposed + (d.proposed ?? 0), sold: r.sold + (d.sold ?? 0), units: r.units + (d.units ?? 0) };
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Build one advisor's per-service recap for a month (Eastern time).
 *   Proposed = SmarterLaunch proposals sent that month, minus deleted ones. A second
 *     proposal to the same customer in the month is a re-quote: the lead counts once,
 *     at its largest offer per service (so exposure isn't doubled and close rates
 *     aren't pulled down). Sales Center deals were never proposals here.
 *   Sold = agreements signed that month (SmarterLaunch + Sales Center), first-year $.
 *     Each service on a deal is one unit.
 */
export function buildServiceMix(leads: MixLead[], periodKey: string): MixResult {
  const rows: Partial<Record<ServiceKey, ServiceRow>> = {};
  const unsplit: ServiceRow = { proposed: 0, sold: 0, units: 0 };
  let deleted = 0, proposalRows = 0, agreements = 0, unsplitDeals = 0, noServiceData = 0;

  // ── Proposed ──
  type Group = { by: Partial<Record<ServiceKey, number>>; keys: Set<ServiceKey>; unsplit: number; unknown: boolean };
  const groups = new Map<string, Group>();
  for (const l of leads) {
    if (l.origin !== "smarterlaunch" || proposedMonth(l) !== periodKey) continue;
    if (isDeleted(l)) { deleted++; continue; }
    proposalRows++;
    const a = allocate(l.quoted, l.services, l.items);
    const key = l.customerKey ? `c:${l.customerKey.toLowerCase()}` : `p:${l.id}`;
    const g = groups.get(key) ?? { by: {}, keys: new Set<ServiceKey>(), unsplit: 0, unknown: true };
    for (const k of a.keys) g.keys.add(k);
    for (const [k, v] of Object.entries(a.by) as [ServiceKey, number][]) g.by[k] = Math.max(g.by[k] ?? 0, v);
    g.unsplit = Math.max(g.unsplit, a.unsplit);
    if (!a.unknown) g.unknown = false;
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    if (g.unknown) noServiceData++;
    for (const k of g.keys) add(rows, k, { proposed: g.by[k] ?? 0 });
    // A bundle whose services were priced on one quote but not another: keep the
    // larger unplaced amount only when nothing was placed per service.
    const placed = Object.values(g.by).reduce((s, v) => s + (v ?? 0), 0);
    if (placed === 0) unsplit.proposed += g.unsplit;
  }

  // ── Sold ──
  for (const l of leads) {
    if (soldMonth(l) !== periodKey) continue;
    agreements++;
    const a = allocate(l.firstYear, l.services, l.items);
    for (const k of a.keys) add(rows, k, { sold: a.by[k] ?? 0, units: 1 });
    if (a.unsplit > 0 || a.unknown) {
      unsplitDeals++;
      unsplit.sold += a.unsplit;
      if (a.unknown) { unsplit.units += 1; noServiceData++; }
    }
  }

  for (const k of Object.keys(rows) as ServiceKey[]) {
    const r = rows[k]!;
    rows[k] = { proposed: round2(r.proposed), sold: round2(r.sold), units: r.units };
  }
  const un = { proposed: round2(unsplit.proposed), sold: round2(unsplit.sold), units: unsplit.units };
  return {
    recap: { rows, ...(un.proposed + un.sold + un.units > 0 ? { unsplit: un } : {}) },
    proposals: groups.size,
    proposalRows,
    duplicates: proposalRows - groups.size,
    deleted,
    agreements,
    unsplitDeals,
    noServiceData,
  };
}
