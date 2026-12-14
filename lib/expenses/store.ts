import "server-only";
import { prisma } from "@/lib/prisma";
import { readXlsxRows } from "./xlsx";
import { fuelByBranch } from "@/lib/fuel";
import { pdfToLines } from "./pdf-text";
import {
  isQboTxnDetail, isQboPnlByLocation, parseQboTxnDetail, parseQboPnlByLocation, reconcile, parsePaychexJournal, payrollChecks,
  ExpenseParseError, type ParsedTxnDetail, type ParsedPnl, type ParsedPayroll,
} from "./parse";
import {
  allocate, categoryFor, resolvePayrollBranch, payrollGroup, payrollNameKey, CATEGORIES, BRANCH_ORDER, BRANCH_NAME,
  type ExpBranch, type EmpRef,
} from "./model";

export const PAYROLL_OVERRIDES_KEY = "payroll_branch_overrides";

// ---- Import (preview → apply) -------------------------------------------------

export type IncomingFile = { name: string; bytes: Uint8Array };
type Detected =
  | { kind: "qbo_txn"; fileName: string; parsed: ParsedTxnDetail }
  | { kind: "qbo_pnl"; fileName: string; parsed: ParsedPnl }
  | { kind: "payroll"; fileName: string; parsed: ParsedPayroll };

async function detect(f: IncomingFile): Promise<Detected> {
  const isPdf = /\.pdf$/i.test(f.name) || (f.bytes[0] === 0x25 && f.bytes[1] === 0x50);
  if (isPdf) {
    const parsed = parsePaychexJournal(await pdfToLines(f.bytes));
    const chk = payrollChecks(parsed);
    if (!chk.ok) throw new ExpenseParseError(`${f.name}: the payroll journal doesn't add up — ${chk.problems.join("; ")}`);
    return { kind: "payroll", fileName: f.name, parsed };
  }
  const rows = readXlsxRows(f.bytes);
  if (isQboTxnDetail(rows)) return { kind: "qbo_txn", fileName: f.name, parsed: parseQboTxnDetail(rows) };
  if (isQboPnlByLocation(rows)) return { kind: "qbo_pnl", fileName: f.name, parsed: parseQboPnlByLocation(rows) };
  throw new ExpenseParseError(`${f.name}: not a recognized report. Upload QuickBooks “Transaction Detail by Account” and “Profit and Loss by Location” (Excel), or the Paychex payroll PDF.`);
}

export type ImportPreview = {
  ok: boolean;
  error?: string;
  files: { fileName: string; kind: string; periodKey: string; detail: string }[];
  reconciliation: { checked: boolean; ok: boolean; diffs: { location: string; pnl: number; detail: number }[] } | null;
};

export async function importExpenseFiles(files: IncomingFile[], opts: { apply: boolean; uploadedBy: string }): Promise<ImportPreview> {
  if (!files.length) return { ok: false, error: "Choose the files to upload.", files: [], reconciliation: null };
  let found: Detected[];
  try { found = []; for (const f of files) found.push(await detect(f)); } catch (e) {
    return { ok: false, error: e instanceof ExpenseParseError ? e.message : "Couldn't read one of the files.", files: [], reconciliation: null };
  }
  const td = found.filter((f) => f.kind === "qbo_txn") as Extract<Detected, { kind: "qbo_txn" }>[];
  const pl = found.filter((f) => f.kind === "qbo_pnl") as Extract<Detected, { kind: "qbo_pnl" }>[];
  if (td.length > 1 || pl.length > 1) return { ok: false, error: "Upload one Transaction Detail and one Profit and Loss at a time.", files: [], reconciliation: null };

  const summary = found.map((f) => {
    if (f.kind === "qbo_txn") {
      const exp = f.parsed.lines.filter((l) => !l.accountNo.startsWith("4")).reduce((s, l) => s + l.amount, 0);
      return { fileName: f.fileName, kind: "QuickBooks Transaction Detail", periodKey: f.parsed.periodKey, detail: `${f.parsed.lines.length} P&L transactions · $${exp.toFixed(2)} expenses · ${f.parsed.basis ?? "?"} basis · run ${f.parsed.runDate ?? "?"}` };
    }
    if (f.kind === "qbo_pnl") return { fileName: f.fileName, kind: "QuickBooks P&L by Location", periodKey: f.parsed.periodKey, detail: `${f.parsed.locations.length} locations · run ${f.parsed.runDate ?? "?"}` };
    return { fileName: f.fileName, kind: "Paychex payroll journal", periodKey: f.parsed.checkDate.slice(0, 7), detail: `Check date ${f.parsed.checkDate} · pay period ${f.parsed.periodStart} – ${f.parsed.periodEnd} · ${f.parsed.rows.length} employees · gross $${f.parsed.companyTotal.toFixed(2)}` };
  });

  // Reconcile the transaction detail against the P&L (from this upload, or the stored one for the same run).
  let reconciliation: ImportPreview["reconciliation"] = null;
  if (td[0]) {
    let pnl: ParsedPnl | null = pl[0]?.parsed ?? null;
    if (!pnl) {
      const stored = await prisma.expenseUpload.findFirst({ where: { periodKey: td[0].parsed.periodKey, kind: "qbo_pnl", active: true }, orderBy: { createdAt: "desc" } });
      const s = stored ? JSON.parse(stored.summary) as { pnl?: ParsedPnl } : null;
      if (s?.pnl && stored?.runDate === td[0].parsed.runDate) pnl = s.pnl;
    }
    if (pnl) {
      if (pnl.periodKey !== td[0].parsed.periodKey) return { ok: false, error: "The P&L and the Transaction Detail are for different months.", files: summary, reconciliation: null };
      const r = reconcile(pnl, td[0].parsed.lines);
      reconciliation = { checked: true, ...r };
      if (!r.ok) return { ok: false, error: "The Transaction Detail doesn't match the P&L by Location — re-run both reports for the same dates and upload them together.", files: summary, reconciliation };
    } else reconciliation = { checked: false, ok: true, diffs: [] };
  }
  if (!opts.apply) return { ok: true, files: summary, reconciliation };

  for (const f of found) {
    if (f.kind === "qbo_txn") {
      await prisma.expenseUpload.deleteMany({ where: { periodKey: f.parsed.periodKey, kind: "qbo_txn" } });
      const up = await prisma.expenseUpload.create({ data: { periodKey: f.parsed.periodKey, kind: "qbo_txn", fileName: f.fileName, runDate: f.parsed.runDate, basis: f.parsed.basis, uploadedBy: opts.uploadedBy, summary: JSON.stringify({ lines: f.parsed.lines.length, periodLabel: f.parsed.periodLabel, reconciled: reconciliation?.checked ?? false }) } });
      const data = f.parsed.lines.map((l) => ({ uploadId: up.id, periodKey: f.parsed.periodKey, date: l.date, type: l.type, num: l.num, name: l.name, location: l.location, branch: l.branch, account: l.account, accountNo: l.accountNo, description: l.description, split: l.split, amount: l.amount }));
      for (let i = 0; i < data.length; i += 500) await prisma.expenseTxn.createMany({ data: data.slice(i, i + 500) });
    } else if (f.kind === "qbo_pnl") {
      await prisma.expenseUpload.deleteMany({ where: { periodKey: f.parsed.periodKey, kind: "qbo_pnl" } });
      await prisma.expenseUpload.create({ data: { periodKey: f.parsed.periodKey, kind: "qbo_pnl", fileName: f.fileName, runDate: f.parsed.runDate, basis: f.parsed.basis, uploadedBy: opts.uploadedBy, summary: JSON.stringify({ pnl: f.parsed }) } });
    } else {
      const p = f.parsed;
      await prisma.expenseUpload.deleteMany({ where: { kind: "payroll", checkDate: p.checkDate } });
      const up = await prisma.expenseUpload.create({ data: { periodKey: p.checkDate.slice(0, 7), kind: "payroll", fileName: f.fileName, checkDate: p.checkDate, uploadedBy: opts.uploadedBy, summary: JSON.stringify({ periodStart: p.periodStart, periodEnd: p.periodEnd, deptTotals: p.deptTotals, companyTotal: p.companyTotal, employees: p.rows.length }) } });
      await prisma.payrollLine.createMany({ data: p.rows.map((r) => ({ uploadId: up.id, periodKey: p.checkDate.slice(0, 7), checkDate: p.checkDate, periodStart: p.periodStart, periodEnd: p.periodEnd, deptCode: r.deptCode, dept: r.dept, employeeName: r.name, gross: r.gross })) });
    }
  }
  return { ok: true, files: summary, reconciliation };
}

// ---- Overrides (payroll employee → branch) ------------------------------------

export async function payrollOverrides(): Promise<Record<string, string>> {
  const s = await prisma.setting.findUnique({ where: { key: PAYROLL_OVERRIDES_KEY } }).catch(() => null);
  try { return s?.value ? JSON.parse(s.value) : {}; } catch { return {}; }
}
export async function setPayrollOverride(paychexName: string, branch: string | null) {
  const cur = await payrollOverrides();
  const k = payrollNameKey(paychexName);
  if (branch && (BRANCH_ORDER as readonly string[]).includes(branch) && branch !== "unassigned") cur[k] = branch; else delete cur[k];
  await prisma.setting.upsert({ where: { key: PAYROLL_OVERRIDES_KEY }, update: { value: JSON.stringify(cur) }, create: { key: PAYROLL_OVERRIDES_KEY, value: JSON.stringify(cur) } });
}

// ---- The month-to-date view ---------------------------------------------------

export async function listExpensePeriods(): Promise<string[]> {
  const ups = await prisma.expenseUpload.findMany({ where: { kind: "qbo_txn", active: true }, select: { periodKey: true }, distinct: ["periodKey"], orderBy: { periodKey: "desc" } });
  return ups.map((u) => u.periodKey);
}

type Cellv = { amount: number; allocated: number };

export async function buildExpenseView(periodKey: string) {
  const [y, m] = periodKey.split("-").map(Number);
  const [txUp, plUp, payUps, txns, pay, emps, overrides, routeMonths, prodUploads, targets] = await Promise.all([
    prisma.expenseUpload.findFirst({ where: { periodKey, kind: "qbo_txn", active: true }, orderBy: { createdAt: "desc" } }),
    prisma.expenseUpload.findFirst({ where: { periodKey, kind: "qbo_pnl", active: true }, orderBy: { createdAt: "desc" } }),
    prisma.expenseUpload.findMany({ where: { periodKey, kind: "payroll", active: true }, orderBy: { checkDate: "asc" } }),
    prisma.expenseTxn.findMany({ where: { periodKey, upload: { active: true } }, orderBy: { date: "asc" } }),
    prisma.payrollLine.findMany({ where: { periodKey, upload: { active: true, kind: "payroll" } } }),
    prisma.employee.findMany({ select: { name: true, nickname: true, branch: true, division: true } }),
    payrollOverrides(),
    prisma.routeMonth.findMany({ where: { periodKey }, select: { branch: true, completedDollars: true, completedCount: true } }).catch(() => []),
    // "Production through" = the Technician Production report itself, not whichever
    // report was loaded last (a newer callback report doesn't move production forward).
    prisma.productionReportUpload.findMany({ where: { periodKey, reportType: "production" }, orderBy: { uploadedAt: "desc" }, take: 1 }).catch(() => []),
    prisma.branchKpiTarget.findMany({ where: { year: y, month: m, kpiKey: "production" } }).catch(() => []),
  ]);
  if (!txUp) return null;

  // Payroll rows → branch (Canopy employee match, then admin overrides).
  const empRefs: EmpRef[] = emps.map((e) => ({ name: e.name, nickname: e.nickname, branch: e.branch, division: e.division }));
  // Pay is only ever shown grouped by branch — never per person (COO 2026-11-30).
  const branchOf = new Map<string, ExpBranch | null>();
  const key = (p: { employeeName: string; deptCode: string }) => `${p.employeeName}|${p.deptCode}`;
  const payIn = pay.map((p) => {
    // Rows loaded as branch totals carry their branch already (see expenses-seed-ensure).
    if (p.branch && (BRANCH_ORDER as readonly string[]).includes(p.branch)) return { checkDate: p.checkDate, deptCode: p.deptCode, branch: p.branch as ExpBranch, gross: p.gross };
    if (!branchOf.has(key(p))) branchOf.set(key(p), resolvePayrollBranch(p.employeeName, p.deptCode, empRefs, overrides));
    return { checkDate: p.checkDate, deptCode: p.deptCode, branch: branchOf.get(key(p)) ?? null, gross: p.gross };
  });
  const unmatched = [...new Map(pay.filter((p) => !p.branch && !branchOf.get(key(p))).map((p) => [p.employeeName, { name: p.employeeName, dept: p.dept }])).values()]
    .sort((a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name));
  // Gross pay by branch × group (technicians / sales / corporate & operations), all paydays this month.
  const payrollByBranch: Record<string, { technicians: number; sales: number; corporate: number; total: number }> = {};
  for (const p of payIn) {
    const b = p.branch ?? "unassigned";
    const r = (payrollByBranch[b] ??= { technicians: 0, sales: 0, corporate: 0, total: 0 });
    const g = payrollGroup(p.deptCode);
    r[g] = Math.round((r[g] + p.gross) * 100) / 100;
    r.total = Math.round((r.total + p.gross) * 100) / 100;
  }

  const { splits, missingPaydays } = allocate(txns.map((t) => ({ id: t.id, branch: t.branch, type: t.type, num: t.num, accountNo: t.accountNo, amount: t.amount })), payIn);
  const txById = new Map(txns.map((t) => [t.id, t]));

  // Branch × category matrix (expenses only; income kept separately).
  // RULE (COO 2026-11-30, standing): FUEL ALWAYS COMES FROM COAST, NEVER QUICKBOOKS.
  // QuickBooks fuel lines (category "fuel", account 5110) are excluded from every
  // total and listed as excluded; the fuel row is the Coast fuel-card spend per
  // branch for the month (fuelByBranch — the same source as the Fuel page/Branch P&L).
  const grid: Record<string, Record<string, Cellv>> = {};
  const income: Record<string, number> = {};
  let qboFuelExcluded = 0;
  for (const s of splits) {
    const t = txById.get(s.txnId)!;
    const cat = categoryFor(t.accountNo);
    if (cat === "fuel") { qboFuelExcluded = Math.round((qboFuelExcluded + s.amount) * 100) / 100; continue; }
    if (cat === "income") { income[s.branch] = Math.round(((income[s.branch] ?? 0) + s.amount) * 100) / 100; continue; }
    grid[s.branch] ??= {};
    const c = (grid[s.branch][cat] ??= { amount: 0, allocated: 0 });
    c.amount = Math.round((c.amount + s.amount) * 100) / 100;
    if (s.allocated) c.allocated = Math.round((c.allocated + s.amount) * 100) / 100;
  }

  const coast = await fuelByBranch(y, m).catch(() => ({} as Record<string, { month: number; ytd: number }>));
  for (const [b, v] of Object.entries(coast)) {
    if (!v.month) continue;
    grid[b] ??= {};
    grid[b].fuel = { amount: Math.round(v.month * 100) / 100, allocated: 0 };
  }

  // Production month to date (Command Center) + targets.
  const production: Record<string, { dollars: number; stops: number }> = {};
  for (const r of routeMonths) {
    const p = (production[r.branch] ??= { dollars: 0, stops: 0 });
    p.dollars += r.completedDollars; p.stops += r.completedCount;
  }
  const prodTarget: Record<string, number> = Object.fromEntries(targets.filter((t) => t.target != null).map((t) => [t.branch, t.target as number]));

  // Budget ratios (category budget ÷ production budget) from the latest MBR with budgets.
  const period = await prisma.reportPeriod.findFirst({ where: { kpiValues: { some: { kpiKey: "production", basis: "month", budget: { not: null } } } }, orderBy: [{ year: "desc" }, { month: "desc" }] });
  const ratios: Record<string, Record<string, number | null>> = {};
  if (period) {
    const vals = await prisma.kpiValue.findMany({ where: { periodId: period.id, basis: "month", kpiKey: { in: ["production", ...CATEGORIES.map((c) => c.mbrKey).filter(Boolean) as string[]] } } });
    const bud = (k: string, s: string) => vals.find((v) => v.kpiKey === k && v.scope === s)?.budget ?? null;
    for (const b of ["vero", "stuart", "orlando", "naples", "company"]) {
      ratios[b] = {};
      for (const c of CATEGORIES) {
        if (!c.mbrKey) continue;
        const own = bud(c.mbrKey, b), prod = bud("production", b);
        const comp = bud(c.mbrKey, "company"), cprod = bud("production", "company");
        ratios[b][c.key] = own != null && prod ? own / prod : comp != null && cprod ? comp / cprod : null;
      }
    }
  }

  const paydays = payUps.map((u) => { const s = JSON.parse(u.summary) as { periodStart?: string; periodEnd?: string }; return { checkDate: u.checkDate!, periodStart: s.periodStart ?? null, periodEnd: s.periodEnd ?? null, fileName: u.fileName }; });
  const txnRows = splits.filter((s) => categoryFor(txById.get(s.txnId)!.accountNo) !== "fuel").map((s) => {
    const t = txById.get(s.txnId)!;
    return { id: `${t.id}:${s.branch}`, date: t.date, name: t.name, description: t.description, account: t.account, category: categoryFor(t.accountNo), branch: s.branch, amount: s.amount, allocated: s.allocated, note: s.note ?? null, type: t.type };
  });

  return {
    periodKey,
    asOf: { qboRunDate: txUp.runDate, qboUploadedAt: txUp.createdAt.toISOString(), basis: txUp.basis, reconciled: plUp?.runDate === txUp.runDate, productionAsOf: prodUploads[0]?.uploadedAt.toISOString() ?? null, mbrBudgetPeriod: period ? `${period.label}` : null },
    paydays, missingPaydays, unmatched, payrollByBranch,
    branches: BRANCH_ORDER.map((b) => ({ key: b, name: BRANCH_NAME[b] })),
    categories: CATEGORIES,
    grid, income, production, prodTarget, ratios,
    fuel: { source: "coast" as const, qboExcluded: qboFuelExcluded, coastTotal: Math.round(Object.values(coast).reduce((s, v) => s + v.month, 0) * 100) / 100 },
    txns: txnRows,
  };
}
export type ExpenseView = NonNullable<Awaited<ReturnType<typeof buildExpenseView>>>;
