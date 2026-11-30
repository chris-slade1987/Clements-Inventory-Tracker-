// ---------------------------------------------------------------------------
// Expenses — PURE categorization + payroll allocation (unit-tested). See
// docs/EXPENSES.md. QuickBooks books payroll as one untagged journal entry per
// payday ("P111326-17122197" = Paychex check 11/13/26); each such line is split
// across branches by that payday's gross pay per branch from the Paychex
// Payroll Journal (department-matched), so branch labor is real, not estimated.
// ---------------------------------------------------------------------------

export const BRANCH_ORDER = ["vero", "stuart", "orlando", "naples", "corporate", "unassigned"] as const;
export type ExpBranch = (typeof BRANCH_ORDER)[number];
export const BRANCH_NAME: Record<ExpBranch, string> = { vero: "Vero Beach", stuart: "Stuart", orlando: "Orlando", naples: "Naples", corporate: "Corporate", unassigned: "Not tagged" };

export type Category = { key: string; label: string; mbrKey: string | null; operating: boolean };

/** Display order. `mbrKey` = the MBR budget line used for the budget ratio. */
export const CATEGORIES: Category[] = [
  { key: "tech_labor", label: "Technician labor", mbrKey: "tech_wages", operating: true },
  { key: "chemical", label: "Chemical & materials", mbrKey: "chemical_expense", operating: true },
  { key: "fuel", label: "Fuel", mbrKey: "fuel", operating: true },
  { key: "vehicle", label: "Vehicle repair & expense", mbrKey: "vehicle_rm", operating: true },
  { key: "vehicle_ins", label: "Vehicle insurance", mbrKey: null, operating: true },
  { key: "route_software", label: "Route software (WorkWave)", mbrKey: null, operating: true },
  { key: "office_payroll", label: "Office & sales payroll", mbrKey: null, operating: true },
  { key: "officers", label: "Officers", mbrKey: null, operating: true },
  { key: "payroll_tax_benefits", label: "Payroll taxes, benefits & workers' comp", mbrKey: null, operating: true },
  { key: "rent", label: "Rent & facilities", mbrKey: null, operating: true },
  { key: "utilities", label: "Utilities & phone", mbrKey: null, operating: true },
  { key: "marketing", label: "Advertising & marketing", mbrKey: null, operating: true },
  { key: "software", label: "Software & apps", mbrKey: null, operating: true },
  { key: "professional", label: "Professional & legal", mbrKey: null, operating: true },
  { key: "general", label: "General & admin", mbrKey: null, operating: true },
  { key: "non_operating", label: "Interest, depreciation & amortization", mbrKey: null, operating: false },
];
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));

/** QuickBooks account number → category ("income" for 4xxx, kept out of expense totals). */
export function categoryFor(accountNo: string): string {
  const n = Number(accountNo);
  if (!Number.isFinite(n) || accountNo.startsWith("4")) return "income";
  if (n >= 5021 && n <= 5029) return "tech_labor";
  if ((n >= 5010 && n <= 5019) || (n >= 5200 && n <= 5299)) return "chemical";
  if (n === 5110) return "fuel";
  if (n === 5130) return "vehicle_ins";
  if (n >= 5100 && n <= 5199) return "vehicle";
  if (n === 5050) return "route_software";
  if (n === 6421 || n === 6423) return "office_payroll";
  if (n === 6422) return "officers";
  if ((n >= 6000 && n <= 6019) || n === 6315 || n === 6424 || n === 6314) return "payroll_tax_benefits";
  if ((n >= 6300 && n <= 6313) || n === 6510) return "rent";
  if (n >= 6316 && n <= 6329) return "utilities";
  if (n === 6410 || (n >= 6520 && n <= 6529)) return "marketing";
  if (n === 6412) return "software";
  if (n === 6114 || n === 6127) return "professional";
  if ((n >= 6200 && n <= 6209) || (n >= 6600 && n <= 6699) || n >= 7000) return "non_operating";
  return "general";
}

// ---- Payroll allocation -------------------------------------------------------

/** "P111326-17122197" → "2026-11-13" (the Paychex check date). */
export function payrollCheckDate(num: string | null | undefined): string | null {
  const m = (num ?? "").match(/^P(\d{2})(\d{2})(\d{2})-/);
  return m ? `20${m[3]}-${m[1]}-${m[2]}` : null;
}

/** Which Paychex departments pay a given QuickBooks payroll account. null = Corporate (officers). */
export function payrollDepts(accountNo: string): string[] | null | "all" {
  const n = Number(accountNo);
  if (n >= 5021 && n <= 5029) return ["101", "102"]; // technicians: Pest Control + Lawn & Ornamental
  if (n === 6421) return ["100"]; // office staff
  if (n === 6422) return null; // officers → Corporate
  if (n === 6423) return ["104"]; // salespeople
  return "all"; // payroll taxes, benefits, fees: every department
}

/** Payroll-funded QuickBooks accounts (technician labor, benefits, payroll taxes/fees, office/officer/sales pay). */
export function isPayrollAccount(accountNo: string): boolean {
  const n = Number(accountNo);
  return (n >= 5021 && n <= 5029) || (n >= 6010 && n <= 6019) || n === 6314 || n === 6315 || (n >= 6421 && n <= 6424);
}
const WAGE_ACCOUNTS = new Set(["5024", "6421", "6422", "6423"]);

export type TxnIn = { id: string; branch: string; type: string; num: string | null; accountNo: string; amount: number };
export type PayIn = { checkDate: string; deptCode: string; branch: ExpBranch | null; gross: number };
export type Split = { txnId: string; branch: ExpBranch; amount: number; allocated: boolean; note?: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

function splitBy(t: TxnIn, rows: PayIn[], note: string): Split[] {
  const total = rows.reduce((s, r) => s + r.gross, 0);
  const byBranch = new Map<ExpBranch, number>();
  for (const r of rows) { const b = r.branch ?? "unassigned"; byBranch.set(b, (byBranch.get(b) ?? 0) + r.gross); }
  const parts = [...byBranch.entries()].map(([b, g]) => ({ branch: b, amount: round2((t.amount * g) / total) }));
  const diff = round2(t.amount - parts.reduce((s, p) => s + p.amount, 0));
  if (diff !== 0) { parts.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)); parts[0].amount = round2(parts[0].amount + diff); }
  return parts.map((p) => ({ txnId: t.id, branch: p.branch, amount: p.amount, allocated: true, note }));
}

/**
 * Every txn becomes one or more splits. Tagged txns pass through. An UNTAGGED line
 * in a payroll account is split by gross pay per branch for the matching Paychex
 * departments — by its own payday when that payroll journal is uploaded
 * (journal number "P<mmddyy>-…" = check date), otherwise by the month's uploaded
 * payrolls (e.g. month-end benefit reclasses). Officers go to Corporate. Employees
 * without a branch stay "Not tagged". Rounding remainders go to the largest share,
 * so splits always add back to the original line. Non-payroll lines are untouched.
 * `missingPaydays` lists wage journals whose payroll PDF hasn't been uploaded.
 */
export function allocate(txns: TxnIn[], pay: PayIn[]): { splits: Split[]; missingPaydays: string[] } {
  const splits: Split[] = [];
  const missing = new Set<string>();
  const paydays = new Set(pay.map((p) => p.checkDate));
  for (const t of txns) {
    const br = (BRANCH_ORDER as readonly string[]).includes(t.branch) ? (t.branch as ExpBranch) : "unassigned";
    if (br !== "unassigned" || !isPayrollAccount(t.accountNo)) { splits.push({ txnId: t.id, branch: br, amount: t.amount, allocated: false }); continue; }
    const depts = payrollDepts(t.accountNo);
    if (depts === null) { splits.push({ txnId: t.id, branch: "corporate", amount: t.amount, allocated: true, note: "Officers payroll" }); continue; }
    const cd = /journal/i.test(t.type) ? payrollCheckDate(t.num) : null;
    const inDepts = (p: PayIn) => depts === "all" || depts.includes(p.deptCode);
    if (cd && paydays.has(cd)) {
      const rows = pay.filter((p) => p.checkDate === cd && inDepts(p));
      if (rows.reduce((s, r) => s + r.gross, 0) > 0) { splits.push(...splitBy(t, rows, `Split by the ${cd} payroll`)); continue; }
    }
    if (cd && WAGE_ACCOUNTS.has(t.accountNo) && !paydays.has(cd)) missing.add(cd);
    const monthRows = pay.filter(inDepts);
    if (monthRows.reduce((s, r) => s + r.gross, 0) > 0) { splits.push(...splitBy(t, monthRows, "Split by this month's payroll")); continue; }
    splits.push({ txnId: t.id, branch: "unassigned", amount: t.amount, allocated: false, note: "No payroll journal uploaded to split this by branch" });
  }
  return { splits, missingPaydays: [...missing].sort() };
}

// ---- Employee → branch (Paychex "Last, First" vs Canopy "First Last") --------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
export const payrollNameKey = (paychexName: string) => norm(paychexName.replace(/…$/, ""));

export type EmpRef = { name: string; nickname: string | null; branch: string | null; division?: string | null };

/** Paychex departments that are corporate & operations (office staff, owners/officers):
 *  their pay is always grouped under Corporate (COO 2026-11-30). */
export const CORPORATE_DEPTS = new Set(["100", "103"]);

export type PayrollGroup = "technicians" | "sales" | "corporate";
export function payrollGroup(deptCode: string): PayrollGroup {
  if (deptCode === "101" || deptCode === "102") return "technicians";
  if (deptCode === "104") return "sales";
  return "corporate";
}

/**
 * Where one employee's pay belongs — the Canopy EMPLOYEE PROFILE is the source of
 * truth (COO 2026-11-30: "you have the employee profiles … use that to cross
 * reference"):
 *   1. an explicit super-admin assignment wins;
 *   2. a matched profile WITH a division (General Pest / Lawn / Service) → its branch;
 *   3. a matched profile with NO division (office, leadership, operations) → Corporate;
 *   4. no profile: Paychex office staff (100) / owners (103) → Corporate; technicians
 *      and salespeople → null (listed by name, without pay, to assign once).
 */
export function resolvePayrollBranch(paychexName: string, deptCode: string, emps: EmpRef[], overrides: Record<string, string>): ExpBranch | null {
  const o = overrides[payrollNameKey(paychexName)];
  if (o && (BRANCH_ORDER as readonly string[]).includes(o)) return o as ExpBranch;
  const emp = findEmployee(paychexName, emps);
  if (emp) {
    if (!(emp.division ?? "").trim()) return "corporate";
    return branchKey(emp.branch) ?? "corporate";
  }
  return CORPORATE_DEPTS.has(deptCode) ? "corporate" : null;
}

function branchKey(raw: string | null | undefined): ExpBranch | null {
  const b = (raw ?? "").toLowerCase().trim();
  if (/vero/.test(b)) return "vero";
  if (/stuart/.test(b)) return "stuart";
  if (/orlando/.test(b)) return "orlando";
  if (/naples/.test(b)) return "naples";
  if (/corp|hq|office|operations/.test(b)) return "corporate";
  return null;
}

function findEmployee(paychexName: string, emps: EmpRef[]): EmpRef | undefined {
  const [lastRaw, firstRaw = ""] = paychexName.replace(/…$/, "").split(",");
  const last = norm(lastRaw).replace(/\b(jr|sr|ii|iii|iv)\b/g, "").trim();
  const first = norm(firstRaw).replace(/\b(mr|mrs|ms|dr)\b/g, "").trim().split(" ")[0] ?? "";
  const cands = emps.filter((e) => norm(e.name).split(" ").slice(-1)[0] === last.split(" ").slice(-1)[0] || norm(e.name).endsWith(` ${last}`));
  const exact = cands.find((e) => first && (norm(e.name).startsWith(first) || (e.nickname && norm(e.nickname).startsWith(first)) || first.startsWith(norm(e.name).split(" ")[0])));
  if (exact) return exact;
  if (cands.length === 1) return cands[0];
  // "Ronald" ↔ "Ronnie": same first three letters, when that singles out one person.
  const pre = first.slice(0, 3);
  const loose = pre.length === 3 ? cands.filter((e) => norm(e.name).startsWith(pre) || (e.nickname && norm(e.nickname).startsWith(pre))) : [];
  return loose.length === 1 ? loose[0] : undefined;
}

export function matchEmployeeBranch(paychexName: string, emps: EmpRef[], overrides: Record<string, string>): ExpBranch | null {
  const o = overrides[payrollNameKey(paychexName)];
  if (o && (BRANCH_ORDER as readonly string[]).includes(o)) return o as ExpBranch;
  const [lastRaw, firstRaw = ""] = paychexName.replace(/…$/, "").split(",");
  // Drop suffixes/titles Paychex keeps in the name ("Carter Jr, Corey", "McCormack, Mrs. H").
  const last = norm(lastRaw).replace(/\b(jr|sr|ii|iii|iv)\b/g, "").trim();
  const first = norm(firstRaw).replace(/\b(mr|mrs|ms|dr)\b/g, "").trim().split(" ")[0] ?? "";
  const cands = emps.filter((e) => norm(e.name).split(" ").slice(-1)[0] === last.split(" ").slice(-1)[0] || norm(e.name).endsWith(` ${last}`));
  const hit = cands.find((e) => first && (norm(e.name).startsWith(first) || (e.nickname && norm(e.nickname).startsWith(first)) || first.startsWith(norm(e.name).split(" ")[0])))
    ?? (cands.length === 1 ? cands[0] : undefined);
  const b = hit?.branch?.toLowerCase().trim() ?? "";
  if (/vero/.test(b)) return "vero";
  if (/stuart/.test(b)) return "stuart";
  if (/orlando/.test(b)) return "orlando";
  if (/naples/.test(b)) return "naples";
  if (/corp|hq|office/.test(b)) return "corporate";
  return null;
}
