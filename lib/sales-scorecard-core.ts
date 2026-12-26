// Sales scorecard (COO 2026-12-26, Howard Cohn's Canopy sales module requests):
//   1. closing % by salesperson, branch and company
//   2. sales goals by branch
//   3. this year vs last year by branch, month to date, as % of goal and of last year
//   4. services sold ("tags")
//   5. referral source as entered in SmarterLaunch, and leads with none entered
//   6. average sale by salesperson, branch and company
//   7. who is bundling services
//
// Pure: no database, no server-only imports, so it is unit-tested directly. The
// loader (lib/sales-scorecard.ts) reads the rows; visibility (which sellers a viewer
// may see) is decided there, before anything reaches this file.

export type ScLead = {
  id: string;
  origin: string; // "smarterlaunch" | "salescenter"
  stage: string; // lead | proposal | closed | lost
  sellerKind: string; // advisor | other | unmatched
  sellerKey: string; // employee id, else "name:<seller>"
  sellerName: string;
  branch: string | null;
  customerName: string | null;
  createdAt: Date;
  sentAt: Date | null;
  wonAt: Date | null;
  sourceUpdatedAt: Date | null;
  firstYear: number; // first-year $ (firstYearValue ?? value)
  referralSource: string | null;
  services: string[] | null; // null = not captured
};

export type ServiceLine = "pest" | "lawn" | "termite" | "mosquito" | "rodent" | "other";
export const SERVICE_LINE_LABEL: Record<ServiceLine, string> = {
  pest: "Pest (GHP)",
  lawn: "Lawn & Ornamental",
  termite: "Termite",
  mosquito: "Mosquito",
  rodent: "Rodent",
  other: "Other",
};

/** The line of business a service / plan name belongs to (SmarterLaunch names or WorkWave codes). */
export function serviceLine(name: string): ServiceLine {
  const t = ` ${name.toLowerCase()} `;
  if (/termit|sentricon|\bsen-|\bt-|\bwdo\b|bora-?care|trelona|subterr|pre-?treat/.test(t)) return "termite";
  if (/mosquit|\bmist|\bmm-|in2care/.test(t)) return "mosquito";
  if (/roach|\bants?\b|fire ant|\ba-|flea|spider|bed ?bug|tick/.test(t)) return "pest";
  if (/rodent|\brats?\b|mouse|mice|\br-|exclusion|bait station|re-?fill bait|odor elim|trap/.test(t)) return "rodent";
  if (/lawn|turf|shrub|weed|fert|ornament|l&o|\bl-|^ l |\bgr |palm|tree/.test(t)) return "lawn";
  if (/pest|\bpc-|ghp|quarterly|monthly|bi-?monthly|\beom\b|one ?time|\b\d-|general|perimeter|interior|exterior/.test(t)) return "pest";
  return "other";
}

/** Distinct lines on a deal ("other" only counts when nothing else matched). */
export function serviceLines(services: string[] | null): ServiceLine[] {
  if (!services || services.length === 0) return [];
  const set = new Set<ServiceLine>(services.map(serviceLine));
  if (set.size > 1) set.delete("other");
  return [...set];
}

// ---- Eastern-time calendar helpers -------------------------------------------

const etParts = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (k: string) => Number(p.find((x) => x.type === k)!.value);
  return { y: g("year"), m: g("month"), d: g("day") };
};
export const etMonth = (d: Date) => { const p = etParts(d); return `${p.y}-${String(p.m).padStart(2, "0")}`; };

/** The month-to-date window: for the current month day 1..today (ET); for a past month the whole month. */
export function mtdWindow(periodKey: string, now: Date): { month: string; throughDay: number; lyMonth: string; daysInMonth: number; isCurrent: boolean } {
  const [y, m] = periodKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isCurrent = etMonth(now) === periodKey;
  const throughDay = isCurrent ? etParts(now).d : daysInMonth;
  return { month: periodKey, throughDay, lyMonth: `${y - 1}-${String(m).padStart(2, "0")}`, daysInMonth, isCurrent };
}
const inWindow = (d: Date, month: string, throughDay: number) => etMonth(d) === month && etParts(d).d <= throughDay;

export const signedAt = (l: ScLead): Date | null => (l.stage === "closed" ? l.wonAt ?? l.sourceUpdatedAt ?? l.createdAt : null);
/** When a SmarterLaunch proposal was sent (Sales Center deals were never "sent" here). */
export const sentAtOf = (l: ScLead): Date | null => (l.origin !== "smarterlaunch" ? null : l.sentAt ?? (l.stage === "lead" ? null : l.createdAt));

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

// ---- Output shapes -------------------------------------------------------------

export type ScRow = {
  key: string; name: string; kind: string; branch: string | null;
  sent: number; sentSigned: number; closingPct: number | null; // of proposals sent this month, % signed so far
  signed: number; firstYear: number; avgSale: number | null;
  withServices: number; bundled: number; bundlePct: number | null;
  referralEntered: number; referralMissing: number;
};
export type BranchCompare = {
  branch: string;
  // Sales team (service advisors) only — compared with the advisors' goals (like with like).
  teamMtd: number; teamSigned: number; goal: number; pctOfGoal: number | null;
  goalStatus: "on" | "watch" | "behind" | "nogoal"; // vs goal × share of the month elapsed
  // Everyone whose sales the viewer may see — compared with the same people's sales
  // over the same days last year. lyMtd null = data unavailable (never shown as $0).
  allMtd: number; allSigned: number; lyMtd: number | null; pctOfLy: number | null;
  budget: number | null; // MBR new-sales budget (reference only; null for service advisors)
};
export type ScReport = {
  month: string; throughDay: number; daysInMonth: number; isCurrent: boolean; lyMonth: string;
  pace: number; // share of the month elapsed (1 for a past month)
  lyAvailable: boolean; lyCoverageFrom: string; // first day sales history exists in Canopy
  sellers: ScRow[]; branches: ScRow[]; company: ScRow;
  compare: BranchCompare[]; compareTotal: BranchCompare;
  services: { name: string; line: ServiceLine; deals: number; firstYear: number }[];
  lines: { line: ServiceLine; label: string; deals: number; firstYear: number }[];
  servicesCaptured: number; servicesMissing: number; // signed deals with / without service data
  referral: { source: string; leads: number; signed: number }[];
  referralMissing: { id: string; customer: string | null; seller: string; branch: string | null; created: string; stage: string }[];
  referralMissingCount: number; referralLeads: number;
};

export type ScInput = {
  periodKey: string;
  leads: ScLead[];
  goalsByBranch: Record<string, number>; // Σ advisor goal sheets for the month
  budgetByBranch: Record<string, number | null>; // MBR new-sales budget for the month (reference)
  // First day (YYYY-MM-DD) Canopy has sales history for (SmarterLaunch went live Nov 2026).
  // A last-year window before it is DATA UNAVAILABLE for every branch — never $0.
  lyCoverageFrom: string;
  branches: string[]; // branch keys in scope, in display order
  now?: Date;
};

const emptyRow = (key: string, name: string, kind: string, branch: string | null): ScRow => ({
  key, name, kind, branch, sent: 0, sentSigned: 0, closingPct: null, signed: 0, firstYear: 0, avgSale: null,
  withServices: 0, bundled: 0, bundlePct: null, referralEntered: 0, referralMissing: 0,
});
const finish = (r: ScRow): ScRow => ({
  ...r, firstYear: r2(r.firstYear),
  closingPct: pct(r.sentSigned, r.sent), avgSale: r.signed ? r2(r.firstYear / r.signed) : null, bundlePct: pct(r.bundled, r.withServices),
});
const hasReferral = (l: ScLead) => !!l.referralSource && l.referralSource.trim() !== "" && !/^(none|n\/a|unknown|-+)$/i.test(l.referralSource.trim());

export function buildScorecard(input: ScInput): ScReport {
  const now = input.now ?? new Date();
  const w = mtdWindow(input.periodKey, now);
  const sellers = new Map<string, ScRow>();
  const branches = new Map<string, ScRow>(input.branches.map((b) => [b, emptyRow(b, b, "branch", b)]));
  const company = emptyRow("company", "Company", "company", null);
  const rowsFor = (l: ScLead) => {
    let s = sellers.get(l.sellerKey);
    if (!s) { s = emptyRow(l.sellerKey, l.sellerName, l.sellerKind, l.branch); sellers.set(l.sellerKey, s); }
    const out = [s, company];
    const b = l.branch ? branches.get(l.branch) : undefined;
    if (b) out.push(b);
    return out;
  };

  const serviceTally = new Map<string, { name: string; line: ServiceLine; deals: number; firstYear: number }>();
  const lineTally = new Map<ServiceLine, { deals: number; firstYear: number }>();
  const refTally = new Map<string, { source: string; leads: number; signed: number }>();
  const missing: ScReport["referralMissing"] = [];
  let servicesCaptured = 0, servicesMissing = 0, referralLeads = 0;
  const tyByBranch = new Map<string, { amt: number; n: number }>();
  const teamByBranch = new Map<string, { amt: number; n: number }>();
  const lyByBranch = new Map<string, number>();

  for (const l of input.leads) {
    const sent = sentAtOf(l);
    const won = signedAt(l);
    const wonThisMonth = !!won && etMonth(won) === w.month;

    // 1. Closing %: proposals sent this month, and how many of those are signed so far.
    if (sent && etMonth(sent) === w.month) for (const r of rowsFor(l)) { r.sent++; if (l.stage === "closed") r.sentSigned++; }

    // 6/7. Signed this month: count, first-year $, services and bundling.
    if (wonThisMonth) {
      const lines = serviceLines(l.services);
      const captured = !!l.services && l.services.length > 0;
      for (const r of rowsFor(l)) {
        r.signed++; r.firstYear += l.firstYear;
        if (captured) { r.withServices++; if (lines.length >= 2) r.bundled++; }
      }
      if (captured) {
        servicesCaptured++;
        for (const name of l.services!) {
          const k = name.toLowerCase();
          const t = serviceTally.get(k) ?? { name, line: serviceLine(name), deals: 0, firstYear: 0 };
          t.deals++; t.firstYear += l.firstYear / l.services!.length;
          serviceTally.set(k, t);
        }
        for (const ln of lines) { const t = lineTally.get(ln) ?? { deals: 0, firstYear: 0 }; t.deals++; t.firstYear += l.firstYear / lines.length; lineTally.set(ln, t); }
      } else servicesMissing++;
    }

    // 3. This year vs last year, month to date, by branch.
    if (won && l.branch) {
      if (inWindow(won, w.month, w.throughDay)) {
        const t = tyByBranch.get(l.branch) ?? { amt: 0, n: 0 }; t.amt += l.firstYear; t.n++; tyByBranch.set(l.branch, t);
        if (l.sellerKind === "advisor") { const a = teamByBranch.get(l.branch) ?? { amt: 0, n: 0 }; a.amt += l.firstYear; a.n++; teamByBranch.set(l.branch, a); }
      }
      if (inWindow(won, w.lyMonth, w.throughDay)) lyByBranch.set(l.branch, (lyByBranch.get(l.branch) ?? 0) + l.firstYear);
    }

    // 5. Referral source on SmarterLaunch leads created this month (Sales Center has none).
    if (l.origin === "smarterlaunch" && etMonth(l.createdAt) === w.month) {
      referralLeads++;
      const ok = hasReferral(l);
      for (const r of rowsFor(l)) { if (ok) r.referralEntered++; else r.referralMissing++; }
      const src = ok ? l.referralSource!.trim() : "Not entered";
      const t = refTally.get(src.toLowerCase()) ?? { source: src, leads: 0, signed: 0 };
      t.leads++; if (l.stage === "closed") t.signed++;
      refTally.set(src.toLowerCase(), t);
      if (!ok) missing.push({ id: l.id, customer: l.customerName, seller: l.sellerName, branch: l.branch, created: l.createdAt.toISOString().slice(0, 10), stage: l.stage });
    }
  }

  // Last year = the same people's signed sales over the same days a year earlier, from
  // the same source (no MBR fallback: a different measure). Only when that window is
  // inside the history Canopy holds; otherwise data unavailable (null) for every branch,
  // and the company total is never built from only some branches.
  const lyAvailable = `${w.lyMonth}-01` >= input.lyCoverageFrom;
  const pace = w.isCurrent ? w.throughDay / w.daysInMonth : 1;
  const status = (actual: number, goal: number): BranchCompare["goalStatus"] => {
    if (goal <= 0) return "nogoal";
    const expected = goal * pace;
    return actual >= expected ? "on" : actual >= expected * 0.8 ? "watch" : "behind";
  };
  const mk = (b: string, team: { amt: number; n: number }, all: { amt: number; n: number }, goal: number, ly: number | null, budget: number | null): BranchCompare => ({
    branch: b, teamMtd: r2(team.amt), teamSigned: team.n, goal, pctOfGoal: pct(team.amt, goal), goalStatus: status(team.amt, goal),
    allMtd: r2(all.amt), allSigned: all.n, lyMtd: ly == null ? null : r2(ly), pctOfLy: ly != null && ly > 0 ? pct(all.amt, ly) : null,
    budget,
  });
  const zero = { amt: 0, n: 0 };
  const compare: BranchCompare[] = input.branches.map((b) =>
    mk(b, teamByBranch.get(b) ?? zero, tyByBranch.get(b) ?? zero, input.goalsByBranch[b] ?? 0, lyAvailable ? lyByBranch.get(b) ?? 0 : null, input.budgetByBranch[b] ?? null),
  );
  const add = (k: "teamMtd" | "teamSigned" | "allMtd" | "allSigned" | "goal") => compare.reduce((t, c) => t + c[k], 0);
  const lyAll = compare.every((c) => c.lyMtd != null) ? compare.reduce((t, c) => t + (c.lyMtd ?? 0), 0) : null;
  const budgets = compare.map((c) => c.budget);
  const compareTotal = mk(
    "company", { amt: add("teamMtd"), n: add("teamSigned") }, { amt: add("allMtd"), n: add("allSigned") }, add("goal"), lyAll,
    budgets.every((v) => v != null) ? budgets.reduce((t, v) => t + (v ?? 0), 0) : null,
  );

  return {
    month: w.month, throughDay: w.throughDay, daysInMonth: w.daysInMonth, isCurrent: w.isCurrent, lyMonth: w.lyMonth,
    pace, lyAvailable, lyCoverageFrom: input.lyCoverageFrom,
    sellers: [...sellers.values()].map(finish).filter((r) => r.sent || r.signed || r.referralEntered || r.referralMissing)
      .sort((a, b) => b.firstYear - a.firstYear || b.signed - a.signed || a.name.localeCompare(b.name)),
    branches: [...branches.values()].map(finish),
    company: finish(company),
    compare, compareTotal,
    services: [...serviceTally.values()].map((s) => ({ ...s, firstYear: r2(s.firstYear) })).sort((a, b) => b.deals - a.deals || b.firstYear - a.firstYear).slice(0, 25),
    lines: [...lineTally.entries()].map(([line, t]) => ({ line, label: SERVICE_LINE_LABEL[line], deals: t.deals, firstYear: r2(t.firstYear) })).sort((a, b) => b.deals - a.deals),
    servicesCaptured, servicesMissing,
    referral: [...refTally.values()].sort((a, b) => Number(a.source === "Not entered") - Number(b.source === "Not entered") || b.leads - a.leads),
    referralMissing: missing.sort((a, b) => b.created.localeCompare(a.created)).slice(0, 50),
    referralMissingCount: missing.length, referralLeads,
  };
}
