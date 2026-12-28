// Branch Command — route completion from SERVICE ORDERS (COO 2026-12-28). PURE + unit-tested.
//
// PestPac's dashboard counts a technician's month as service orders: completed = orders
// serviced (the Technician Production report, plus orders serviced but not yet committed),
// stops = completed + orders still open (the Uncommitted Orders report run with "Include
// Unposted"). That covers recurring stops, one-time and initial orders, and estimates alike.
// The Technician Schedule is the recurring plan only, so counting from it left one-time work
// out (Rob: 71 vs 167). Matching each scheduled stop to "any completion for the account this
// month" also overstated completion for weekly/multi-visit accounts (Brian L 98.7 vs 81.4)
// and zeroed remaining stops. Callbacks are counted separately (Call Back Report), so callback
// orders are not stops here.
import type { RouteProduction, PaceStatus, ProjectedStatus } from "./branch-production";

export type OrderStop = {
  order: string; account: string; route: string; techName: string; date: string; // YYYY-MM-DD work date
  dollars: number; done: boolean; customer?: string | null; service?: string | null;
};
export type OpenJob = { account: string; date: string; dollars: number; customer: string | null; service: string | null; order: string };
export type RouteOrders = RouteProduction & { openPastDue: OpenJob[] };

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
function paceStatus(d: number): PaceStatus { return d >= 3 ? "ahead" : d >= -5 ? "on_pace" : d >= -12 ? "behind" : "critical"; }
function projectedStatus(p: number): ProjectedStatus { return p >= 98 ? "on_track" : p >= 90 ? "at_risk" : "wont_finish"; }

// ---- Technician name → route number ----------------------------------------------------
// The Production report names technicians "Last, First"; the Uncommitted Orders report and
// the schedule use PestPac codes ("28 BRIAN L"). The company phone list (tech-numbers.json)
// is the authority; the codes resolve anyone it lacks (first name, plus the code's last
// initial when it has one).
export type PhoneEntry = { name: string; techNumber: string | null };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

export function techRouteResolver(codes: string[], phoneList: PhoneEntry[]) {
  const parsed = [...new Set(codes)].map((c) => {
    const m = c.trim().match(/^(\d+)\s*(.*)$/);
    return m ? { num: m[1], words: norm(m[2]).split(" ").filter(Boolean) } : null;
  }).filter((x): x is { num: string; words: string[] } => !!x);
  const phone = phoneList.filter((p) => p.techNumber).map((p) => {
    const w = norm(p.name).split(" ");
    return { first: w[0] ?? "", last: w[w.length - 1] ?? "", num: p.techNumber as string };
  });
  return (prodName: string): string | null => {
    const [lastRaw, firstRaw = ""] = prodName.split(",");
    const last = norm(lastRaw).replace(/\b(jr|sr|ii|iii)\b/g, "").trim().split(" ").pop() ?? "";
    const first = norm(firstRaw).split(" ")[0] ?? "";
    if (last) {
      const byLast = phone.filter((p) => p.last === last);
      if (byLast.length === 1) return byLast[0].num;
      const byBoth = byLast.filter((p) => first && p.first.slice(0, 3) === first.slice(0, 3));
      if (byBoth.length === 1) return byBoth[0].num;
    }
    // Codes: "315 RENZO", "28 BRIAN L", "33 INVOICE" (for "., INVOICING").
    const key = first || last;
    if (!key) return null;
    const hits = parsed.filter((c) => c.words[0] && (c.words[0] === key || (key.length >= 5 && c.words[0].slice(0, 5) === key.slice(0, 5)))
      && (!c.words[1] || c.words[1].length > 1 || c.words[1] === last[0]));
    return hits.length === 1 ? hits[0].num : null;
  };
}

/** Per-route completion from service-order lines. */
export function computeRouteProductionFromOrders(opts: {
  today: string; stops: OrderStop[]; techNameByRoute?: Map<string, string>;
  cancellations?: { route: string; dollars?: number }[]; newStarts?: { route: string; dollars?: number }[];
}): RouteOrders[] {
  const { today } = opts;
  // PestPac counts each service line (a 3-service order is 3 stops), so lines are kept. An
  // order already completed is not counted again if it also shows as open elsewhere.
  const doneOrders = new Set(opts.stops.filter((s) => s.done && s.order).map((s) => s.order));
  const byRoute = new Map<string, OrderStop[]>();
  for (const s of opts.stops) {
    if (!s.done && s.order && doneOrders.has(s.order)) continue;
    if (!byRoute.has(s.route)) byRoute.set(s.route, []);
    byRoute.get(s.route)!.push(s);
  }
  const group = (xs: { route: string; dollars?: number }[] = []) => {
    const m = new Map<string, { route: string; dollars?: number }[]>();
    for (const x of xs) { if (!m.has(x.route)) m.set(x.route, []); m.get(x.route)!.push(x); }
    return m;
  };
  const canc = group(opts.cancellations), starts = group(opts.newStarts);

  const out: RouteOrders[] = [];
  for (const [route, stops] of byRoute) {
    const done = stops.filter((s) => s.done);
    const open = stops.filter((s) => !s.done);
    const remaining = open.filter((s) => s.date >= today); // today's open orders are still in play
    const pastDue = open.filter((s) => s.date < today);
    const scheduledCount = stops.length, completedCount = done.length;
    const expectedByTodayCount = stops.filter((s) => s.date <= today).length;
    const completionPct = pct(completedCount, scheduledCount);
    const expectedPct = pct(expectedByTodayCount, scheduledCount);
    const paceDeltaPct = Math.round((completionPct - expectedPct) * 10) / 10;
    const elapsedDays = new Set(stops.filter((s) => s.date <= today).map((s) => s.date)).size;
    const remainingDays = new Set(remaining.filter((s) => s.date > today).map((s) => s.date)).size;
    const dailyRate = completedCount / Math.max(elapsedDays, 1);
    const projectedCompletionPct = pct(Math.min(scheduledCount, completedCount + dailyRate * remainingDays), scheduledCount);
    const c = canc.get(route) ?? [], n = starts.get(route) ?? [];
    const cD = sum(c.map((x) => x.dollars || 0)), nD = sum(n.map((x) => x.dollars || 0));
    const scheduledDollars = r2(sum(stops.map((s) => s.dollars || 0)));
    const completedDollars = r2(sum(done.map((s) => s.dollars || 0)));
    out.push({
      route, techName: opts.techNameByRoute?.get(route) ?? stops.find((s) => s.techName)?.techName ?? route,
      scheduledCount, scheduledDollars, completedCount, completedDollars,
      completionPct, completionPctDollars: pct(completedDollars, scheduledDollars),
      expectedByTodayCount, expectedPct, paceDeltaPct, status: paceStatus(paceDeltaPct),
      remainingCount: remaining.length, remainingDollars: r2(sum(remaining.map((s) => s.dollars || 0))), remainingPct: pct(remaining.length, scheduledCount),
      leftBehind: pastDue.map((s) => ({ account: s.account, date: s.date })), leftBehindCount: pastDue.length,
      projectedCompletionPct, projectedStatus: projectedStatus(projectedCompletionPct),
      cancellations: c.length, cancellationDollars: r2(cD), newStarts: n.length, newStartDollars: r2(nD),
      netRouteChange: n.length - c.length, netRouteChangeDollars: r2(nD - cD),
      openPastDue: pastDue.map((s) => ({ account: s.account, date: s.date, dollars: s.dollars, customer: s.customer ?? null, service: s.service ?? null, order: s.order })),
    });
  }
  return out.sort((a, b) => b.scheduledCount - a.scheduledCount);
}

// ---- Gain & Loss without Tech 1 headings ------------------------------------------------
// PestPac drops the group headings when the G&L's second sort is Service (Tech 1, Service /
// Branch, Service), so a row carries no route. Fill it from facts, never a guess: (1) the same
// account + service in another G&L run that has Tech 1 headings; (2) the account + service on
// this month's Technician Schedule (the setup's route); (3) the account's only route on that
// schedule. Anything else stays unrouted and is reported, not assigned.
export type GlRow = { account: string; service: string; route: string };
export function fillGainLossRoutes<T extends GlRow>(rows: T[], headed: GlRow[], schedule: GlRow[]): { rows: T[]; unrouted: T[] } {
  const uniq = (pairs: [string, string][]) => {
    const m = new Map<string, Set<string>>();
    for (const [k, r] of pairs) if (r) { if (!m.has(k)) m.set(k, new Set()); m.get(k)!.add(r); }
    const out = new Map<string, string>();
    for (const [k, s] of m) if (s.size === 1) out.set(k, [...s][0]);
    return out;
  };
  const byHeaded = uniq(headed.map((h) => [`${h.account}|${h.service}`, h.route]));
  const bySchedSvc = uniq(schedule.map((s) => [`${s.account}|${s.service}`, s.route]));
  const bySchedAcct = uniq(schedule.map((s) => [s.account, s.route]));
  const filled: T[] = [], unrouted: T[] = [];
  for (const r of rows) {
    const route = r.route || byHeaded.get(`${r.account}|${r.service}`) || bySchedSvc.get(`${r.account}|${r.service}`) || bySchedAcct.get(r.account) || "";
    (route ? filled : unrouted).push({ ...r, route });
  }
  return { rows: filled, unrouted };
}
