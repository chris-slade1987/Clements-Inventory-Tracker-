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
  branch: string; tyMtd: number; tySigned: number; lyMtd: number | null; lySource: "leads" | "mbr_prorated" | null;
  goal: number; budget: number | null; pctOfGoal: number | null; pctOfLy: number | null;
};
export type ScReport = {
  month: string; throughDay: number; daysInMonth: number; isCurrent: boolean; lyMonth: string;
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
  lyMbrByBranch: Record<string, number | null>; // MBR new-sales actual, same month last year (full month)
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
  const lyByBranch = new Map<string, number>();
  let lyLeadRows = 0;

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
      if (inWindow(won, w.month, w.throughDay)) { const t = tyByBranch.get(l.branch) ?? { amt: 0, n: 0 }; t.amt += l.firstYear; t.n++; tyByBranch.set(l.branch, t); }
      if (inWindow(won, w.lyMonth, w.throughDay)) { lyByBranch.set(l.branch, (lyByBranch.get(l.branch) ?? 0) + l.firstYear); lyLeadRows++; }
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

  // Last year comes from SmarterLaunch history when there is any for that window;
  // otherwise from the MBR's new-sales actual for that month, prorated to the same
  // day (labelled "prorated" — the MBR has no daily detail).
  const useLeadsForLy = lyLeadRows > 0;
  const fraction = w.throughDay / w.daysInMonth;
  const compare: BranchCompare[] = input.branches.map((b) => {
    const ty = tyByBranch.get(b) ?? { amt: 0, n: 0 };
    const goal = input.goalsByBranch[b] ?? 0;
    const mbr = input.lyMbrByBranch[b];
    const ly = useLeadsForLy ? lyByBranch.get(b) ?? 0 : mbr != null ? mbr * fraction : null;
    return {
      branch: b, tyMtd: r2(ty.amt), tySigned: ty.n, lyMtd: ly == null ? null : r2(ly),
      lySource: useLeadsForLy ? "leads" : mbr != null ? "mbr_prorated" : null,
      goal, budget: input.budgetByBranch[b] ?? null,
      pctOfGoal: pct(ty.amt, goal), pctOfLy: ly != null ? pct(ty.amt, ly) : null, // % of the MONTH's goal reached so far
    };
  });
  const sum = (f: (c: BranchCompare) => number | null) => {
    const vals = compare.map(f).filter((v): v is number => v != null);
    return vals.length ? r2(vals.reduce((s, v) => s + v, 0)) : null;
  };
  const totTy = sum((c) => c.tyMtd) ?? 0, totLy = sum((c) => c.lyMtd), totGoal = sum((c) => c.goal) ?? 0;
  const compareTotal: BranchCompare = {
    branch: "company", tyMtd: totTy, tySigned: compare.reduce((s, c) => s + c.tySigned, 0), lyMtd: totLy,
    lySource: compare.find((c) => c.lySource)?.lySource ?? null, goal: totGoal, budget: sum((c) => c.budget),
    pctOfGoal: pct(totTy, totGoal), pctOfLy: totLy != null ? pct(totTy, totLy) : null,
  };

  return {
    month: w.month, throughDay: w.throughDay, daysInMonth: w.daysInMonth, isCurrent: w.isCurrent, lyMonth: w.lyMonth,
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
