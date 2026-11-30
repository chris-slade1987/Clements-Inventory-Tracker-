// ---------------------------------------------------------------------------
// Expense imports — PURE parsers (no Prisma / server-only), unit-tested in
// lib/expenses/parse.test.ts with synthetic fixtures. COO 2026-11-30: weekly
// QuickBooks Online exports (accrual basis) + Paychex payroll journals feed the
// super-admin Expenses view in Command Center. See docs/EXPENSES.md.
// ---------------------------------------------------------------------------

import type { Cell } from "./xlsx";

export const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const str = (c: Cell | undefined) => (c == null ? "" : String(c).trim());
const num = (c: Cell | undefined): number => {
  if (typeof c === "number") return c;
  const n = Number(str(c).replace(/[$,]/g, "").replace(/^\((.*)\)$/, "-$1"));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** QuickBooks Location → branch key. Corporate and untagged kept distinct. */
export function branchFromLocation(loc: string | null | undefined): "vero" | "stuart" | "orlando" | "naples" | "corporate" | "unassigned" {
  const t = (loc ?? "").toLowerCase();
  if (!t || /not specified/.test(t)) return "unassigned";
  if (/vero|branch 1\b/.test(t)) return "vero";
  if (/stuart|branch 2\b/.test(t)) return "stuart";
  if (/orlando|branch 3\b/.test(t)) return "orlando";
  if (/naples|branch 4\b/.test(t)) return "naples";
  if (/corporate|corp\b|hq|head/.test(t)) return "corporate";
  return "unassigned";
}

/** "November 2026" / "November 1-29, 2026" / "Nov 1 - 29, 2026" → "2026-11". */
export function periodKeyFromLabel(label: string): string | null {
  const t = label.toLowerCase();
  const mi = MONTHS.findIndex((m) => t.includes(m) || t.includes(m.slice(0, 3) + " ") || t.startsWith(m.slice(0, 3)));
  const y = t.match(/\b(20\d\d)\b/)?.[1];
  if (mi < 0 || !y) return null;
  return `${y}-${String(mi + 1).padStart(2, "0")}`;
}

/** QBO footer "Accrual Basis Monday, November 30, 2026 09:12 AM GMT-05:00". */
function footerInfo(rows: Cell[][]): { basis: string | null; runDate: string | null } {
  for (let i = rows.length - 1; i >= Math.max(0, rows.length - 8); i--) {
    const t = (rows[i] ?? []).map(str).join(" ");
    const b = t.match(/\b(Accrual|Cash) Basis\b/i);
    if (b) {
      const d = t.match(/([A-Z][a-z]+ \d{1,2}, 20\d\d)/);
      const dt = d ? new Date(`${d[1]} 12:00:00 UTC`) : null;
      return { basis: b[1].toLowerCase(), runDate: dt && !Number.isNaN(dt.getTime()) ? dt.toISOString().slice(0, 10) : null };
    }
  }
  return { basis: null, runDate: null };
}

function excelDate(c: Cell | undefined): string | null {
  if (typeof c === "number" && c > 20000 && c < 80000) return new Date(Date.UTC(1899, 11, 30) + c * 864e5).toISOString().slice(0, 10);
  const m = str(c).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

export class ExpenseParseError extends Error {}

// ---- QuickBooks: Transaction Detail by Account ------------------------------

export type TxnLine = {
  date: string; type: string; num: string | null; name: string | null; location: string | null;
  branch: ReturnType<typeof branchFromLocation>; description: string | null; split: string | null;
  account: string; accountNo: string; amount: number;
};
export type ParsedTxnDetail = { company: string; periodLabel: string; periodKey: string; basis: string | null; runDate: string | null; lines: TxnLine[] };

export function isQboTxnDetail(rows: Cell[][]): boolean {
  return rows.slice(0, 6).some((r) => /transaction detail by account/i.test((r ?? []).map(str).join(" ")));
}

/** Only P&L accounts (numbered 4xxx–9xxx) are kept; balance-sheet sides are dropped. */
export function parseQboTxnDetail(rows: Cell[][]): ParsedTxnDetail {
  if (!isQboTxnDetail(rows)) throw new ExpenseParseError("This isn't a QuickBooks “Transaction Detail by Account” export.");
  const hi = rows.findIndex((r) => (r ?? []).some((c) => /^transaction date$/i.test(str(c))));
  if (hi < 0) throw new ExpenseParseError("Couldn't find the column headings (Transaction date, Amount…).");
  const h = (rows[hi] ?? []).map((c) => str(c).toLowerCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const C = {
    date: col("transaction date", "date"), type: col("transaction type", "type"), num: col("num", "no."), name: col("name"),
    loc: col("location full name", "location"), desc: col("description", "memo/description", "memo"), split: col("split", "split account"), amt: col("amount"),
  };
  if (C.date < 0 || C.amt < 0) throw new ExpenseParseError("The export is missing the Transaction date or Amount column.");
  if (C.loc < 0) throw new ExpenseParseError("Add the “Location” column to the report (Customize → Rows/Columns) so expenses can be split by branch.");
  const periodLabel = str(rows[2]?.[0]) || str(rows[2]?.find((c) => c != null));
  const periodKey = periodKeyFromLabel(periodLabel);
  if (!periodKey) throw new ExpenseParseError(`Couldn't read the report period (“${periodLabel}”). Run it for one month to date.`);

  const lines: TxnLine[] = [];
  let account = "";
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const c0 = str(r[0]);
    if (c0 && !/^total\b/i.test(c0) && !/^TOTAL$/.test(c0)) { account = c0; continue; }
    const date = excelDate(r[C.date]);
    if (c0 || !date) continue;
    const accountNo = account.match(/^(\d{4})/)?.[1] ?? "";
    if (!/^[4-9]/.test(accountNo)) continue;
    const loc = str(r[C.loc]) || null;
    lines.push({
      date, type: str(r[C.type]), num: str(r[C.num]) || null, name: str(r[C.name]) || null, location: loc, branch: branchFromLocation(loc),
      description: (C.desc >= 0 ? str(r[C.desc]) : "") || null, split: (C.split >= 0 ? str(r[C.split]) : "") || null,
      account, accountNo, amount: round2(num(r[C.amt])),
    });
  }
  return { company: str(rows[0]?.[0]), periodLabel, periodKey, ...footerInfo(rows), lines };
}

// ---- QuickBooks: Profit and Loss by Location (the reconciliation check) ------

export type ParsedPnl = { periodKey: string; periodLabel: string; basis: string | null; runDate: string | null; locations: string[]; netIncome: Record<string, number>; income: Record<string, number> };

export function isQboPnlByLocation(rows: Cell[][]): boolean {
  return rows.slice(0, 6).some((r) => /profit and loss by location/i.test((r ?? []).map(str).join(" ")));
}

export function parseQboPnlByLocation(rows: Cell[][]): ParsedPnl {
  if (!isQboPnlByLocation(rows)) throw new ExpenseParseError("This isn't a QuickBooks “Profit and Loss by Location” export.");
  const hi = rows.findIndex((r) => (r ?? []).map(str).some((c) => /^total$/i.test(c)) && !str((r ?? [])[0]));
  if (hi < 0) throw new ExpenseParseError("Couldn't find the location columns.");
  const header = (rows[hi] ?? []).map(str);
  const locations = header.slice(1).filter((x) => x && !/^total$/i.test(x));
  const periodLabel = str(rows[2]?.[0]);
  const periodKey = periodKeyFromLabel(periodLabel);
  if (!periodKey) throw new ExpenseParseError(`Couldn't read the report period (“${periodLabel}”).`);
  const pick = (label: RegExp) => {
    const r = rows.find((x) => label.test(str((x ?? [])[0])));
    const out: Record<string, number> = {};
    if (r) header.forEach((name, i) => { if (i > 0 && name) out[name] = round2(num(r[i])); });
    return out;
  };
  return { periodKey, periodLabel, ...footerInfo(rows), locations, netIncome: pick(/^net income$/i), income: pick(/^total income$/i) };
}

/** Net income by location rebuilt from the transaction detail (income − expense). */
export function netByLocationFromTxns(lines: TxnLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const k = l.location ?? "Not specified";
    const sign = l.accountNo.startsWith("4") ? 1 : -1; // income adds, expense subtracts
    out[k] = round2((out[k] ?? 0) + sign * l.amount);
  }
  return out;
}

/** Location-by-location check that the transaction detail matches the P&L. */
export function reconcile(pnl: ParsedPnl, lines: TxnLine[]): { ok: boolean; diffs: { location: string; pnl: number; detail: number }[] } {
  const td = netByLocationFromTxns(lines);
  const diffs: { location: string; pnl: number; detail: number }[] = [];
  const keys = new Set([...Object.keys(pnl.netIncome).filter((k) => !/^total$/i.test(k)), ...Object.keys(td)]);
  for (const k of keys) {
    const p = pnl.netIncome[k] ?? 0, d = td[k] ?? 0;
    if (Math.abs(p - d) > 0.05) diffs.push({ location: k, pnl: p, detail: d });
  }
  return { ok: diffs.length === 0, diffs };
}

// ---- Paychex: Payroll Journal (from the payroll PDF packet) -----------------

export type PayrollRow = { dept: string; deptCode: string; name: string; gross: number };
export type ParsedPayroll = {
  checkDate: string; periodStart: string | null; periodEnd: string | null;
  rows: PayrollRow[]; deptTotals: Record<string, number>; companyTotal: number;
};

const d6 = (s: string) => { const [m, d, y] = s.split("/"); return `20${y}-${m}-${d}`; };
const MONEY = /(-?[\d,]+\.\d\d)/;

/** First-name token(s) after "Last," — first name (maybe truncated "Jessic…") + optional initial/suffix. */
function cleanName(line: string): string | null {
  const m = line.match(/^([A-Z][A-Za-z'\-.]*(?: [A-Z][A-Za-z'\-.]*)*), ?(.*)$/);
  if (!m) return null;
  const toks = m[2].split(/\s+/).filter(Boolean);
  if (!toks.length || !/^[A-Za-z]/.test(toks[0])) return null;
  const first = [toks[0]];
  if (toks[1] && (/^[A-Z]\.?$/.test(toks[1]) || /\.\.\.$/.test(toks[1]) || /^(Jr|Sr|II|III|IV)\.?$/.test(toks[1]))) first.push(toks[1]);
  return `${m[1]}, ${first.join(" ")}`.replace(/\.\.\.$/, "…");
}

/** Parse the PAYROLL JOURNAL section of a Paychex packet (lines of text, top to bottom). */
export function parsePaychexJournal(lines: string[]): ParsedPayroll {
  let inPJ = false, done = false, dept = "", deptCode = "", cur: string | null = null, sawCompanyTotals = false;
  let checkDate: string | null = null, periodStart: string | null = null, periodEnd: string | null = null;
  const rows: PayrollRow[] = [];
  const deptTotals: Record<string, number> = {};
  let companyTotal: number | null = null;
  for (const raw of lines) {
    const ln = raw.replace(/\s+/g, " ").trim();
    if (!ln) continue;
    const per = ln.match(/(\d\d\/\d\d\/\d\d) - (\d\d\/\d\d\/\d\d)/);
    if (per && !periodStart) { periodStart = d6(per[1]); periodEnd = d6(per[2]); }
    const cd = ln.match(/Check Date:?\s*(\d\d\/\d\d\/\d\d)/);
    if (cd && !checkDate) checkDate = d6(cd[1]);
    if (/^PAYROLL JOURNAL$/.test(ln)) { if (!done) inPJ = true; continue; }
    if (!inPJ || done) continue;
    const dh = ln.match(/^\*{4} (\d{3}) (.+?)( \(cont\.\))?$/);
    if (dh) { deptCode = dh[1]; dept = `${dh[1]} ${dh[2].trim()}`; cur = null; continue; }
    if (/^COMPANY TOTALS\b/.test(ln)) { sawCompanyTotals = true; continue; }
    const ct = ln.match(/^COMPANY TOTAL (-?[\d,]+\.\d\d)/);
    if (ct && sawCompanyTotals) { companyTotal = Number(ct[1].replace(/,/g, "")); done = true; continue; }
    const dt = ln.match(/^(\d{3}) (.+?) TOTAL (-?[\d,]+\.\d\d)/);
    if (dt) { deptTotals[`${dt[1]} ${dt[2].trim()}`] = Number(dt[3].replace(/,/g, "")); continue; }
    const et = ln.match(/^EMPLOYEE TOTAL (-?[\d,]+\.\d\d)/);
    if (et) {
      if (cur && dept) rows.push({ dept, deptCode, name: cur, gross: Number(et[1].replace(/,/g, "")) });
      cur = null;
      continue;
    }
    if (/^(Other Items|Employer Liabilities|TOTAL |EMPLOYEE NAME|ID |DESCRIPTION|\d+ Person|\d+ Transaction)/.test(ln)) continue;
    const nm = cleanName(ln);
    if (nm && !MONEY.test(ln.split(",")[0])) cur = nm;
  }
  if (!checkDate) throw new ExpenseParseError("Couldn't find the payroll check date. Upload the full Paychex payroll packet (with the Payroll Journal).");
  if (!rows.length || companyTotal == null) throw new ExpenseParseError("Couldn't find the Payroll Journal in this PDF.");
  return { checkDate, periodStart, periodEnd, rows, deptTotals, companyTotal };
}

/** Every department's employees must add up to its TOTAL line, and the departments to the company total. */
export function payrollChecks(p: ParsedPayroll): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const sums: Record<string, number> = {};
  for (const r of p.rows) sums[r.dept] = round2((sums[r.dept] ?? 0) + r.gross);
  for (const [d, t] of Object.entries(p.deptTotals)) if (Math.abs((sums[d] ?? 0) - t) > 0.01) problems.push(`${d}: employees add to ${(sums[d] ?? 0).toFixed(2)}, journal says ${t.toFixed(2)}`);
  const all = round2(Object.values(sums).reduce((s, v) => s + v, 0));
  if (Math.abs(all - p.companyTotal) > 0.01) problems.push(`Employees add to ${all.toFixed(2)}, company total is ${p.companyTotal.toFixed(2)}`);
  return { ok: problems.length === 0, problems };
}
