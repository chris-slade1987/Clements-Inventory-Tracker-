import "server-only";
import { prisma } from "@/lib/prisma";
import { BRANCH_NAME, type ExpBranch } from "@/lib/expenses/model";
import type { TxnLine, ParsedPnl } from "@/lib/expenses/parse";

// Runtime loader for a committed month of Expenses (Command Center → Expenses).
// Production data only changes at runtime, so this heals the month in on first
// authenticated load. It is the data the COO handed over in chat (QuickBooks
// Transaction Detail + P&L by Location, Paychex payroll journals) — already parsed,
// reconciled and grouped:
//   • QuickBooks lines as parsed by parseQboTxnDetail (vendors, not people);
//   • payroll as BRANCH TOTALS per payday × department — never names or per-person
//     pay (standing rule). Each row carries its branch, resolved from the employee
//     profiles (PestPac route for technicians without a division).
//
// Revisioned (Setting `expenses_seed_rev:<period>`): a bumped revision replaces the
// seeded uploads; an unchanged one is a no-op. A month someone already uploaded in
// the portal (rows, no marker) is NEVER overwritten — the marker is just stamped.
//
// 2026-11 rev 1 — COO 2026-11-30: November QBO (accrual, run 11/30) + Paychex 11/13, 11/27.
// 2026-12 rev 1 — COO 2026-12-07: December QBO month to date (accrual, run 12/7); no
//                 December payroll had been run yet.
// 2026-12 rev 2 — COO 2026-12-14: December QBO Dec 1–14 (accrual, run 12/14; txns 12/1–12/11),
//                 reconciled to the Dec 1–14 P&L by Location at every location, + the 12/11
//                 Paychex payroll ($154,835.36 gross, 48 people) as branch × department totals.
// 2026-12 rev 3 — COO 2026-12-28: December QBO Dec 1–28 (accrual, run 12/28; txns 12/1–12/25), reconciled
//                 to the Dec 1–28 P&L by Location at every location, + the 12/11 and 12/24 Paychex
//                 payrolls (12/24: $140,018.69 gross, 48 people; ties to QBO journal P122426).
const MONTHS = [
  () => import("@/prisma/data/expenses/2026-11.json"),
  () => import("@/prisma/data/expenses/2026-12.json"),
];

const SEED_BY = "Loaded from chat (COO)";
export const EXPENSES_SEED_ERROR_KEY = "expenses_seed_error";
let _ran = false;
let _inflight: Promise<void> | null = null;

type SeedFile = {
  revision?: number;
  periodKey: string;
  qboTxn: { fileName: string; runDate: string | null; basis: string | null; periodLabel: string; lines: TxnLine[] };
  qboPnl: { fileName: string; pnl: ParsedPnl };
  payrolls: {
    fileName: string; checkDate: string; periodStart: string | null; periodEnd: string | null;
    deptTotals: unknown; companyTotal: number; employees: number;
    rows: { deptCode: string; dept: string; branch: ExpBranch; gross: number }[];
  }[];
};

/** Safe to call from both the app layout and the Expenses page: one run at a time. */
export async function ensureExpensesSeed(): Promise<void> {
  if (_ran) return;
  _inflight ??= run().finally(() => { _inflight = null; });
  return _inflight;
}

async function run(): Promise<void> {
  try {
    for (const load of MONTHS) await loadMonth((await load()).default as unknown as SeedFile);
    await prisma.setting.deleteMany({ where: { key: EXPENSES_SEED_ERROR_KEY } });
    _ran = true;
  } catch (e) {
    console.error("ensureExpensesSeed failed (non-fatal):", e);
    // Shown to super admins on the Expenses page so a failed load is never silent.
    const msg = String(e instanceof Error ? e.message : e).slice(0, 800);
    await prisma.setting.upsert({ where: { key: EXPENSES_SEED_ERROR_KEY }, update: { value: msg }, create: { key: EXPENSES_SEED_ERROR_KEY, value: msg } }).catch(() => {});
  }
}

async function loadMonth(data: SeedFile): Promise<void> {
    const rev = String(data.revision ?? 1);
    const markerKey = `expenses_seed_rev:${data.periodKey}`;
    const marker = await prisma.setting.findUnique({ where: { key: markerKey } });
    if (marker?.value === rev) return;
    const stamp = () => prisma.setting.upsert({ where: { key: markerKey }, update: { value: rev }, create: { key: markerKey, value: rev } });

    // First time and the month was already uploaded in the portal → keep the real upload.
    if (!marker) {
      const real = await prisma.expenseUpload.count({ where: { periodKey: data.periodKey, kind: "qbo_txn", NOT: { uploadedBy: SEED_BY } } });
      if (real > 0) { await stamp(); return; }
    }

    const p = data.periodKey;
    const checkDates = data.payrolls.map((x) => x.checkDate);
    // Replace only what this loader put there before.
    await prisma.expenseUpload.deleteMany({ where: { uploadedBy: SEED_BY, OR: [{ periodKey: p, kind: { in: ["qbo_txn", "qbo_pnl"] } }, { kind: "payroll", checkDate: { in: checkDates } }] } });
    // Skip any payday a person has since uploaded for real.
    const realPay = new Set((await prisma.expenseUpload.findMany({ where: { kind: "payroll", checkDate: { in: checkDates } }, select: { checkDate: true } })).map((u) => u.checkDate));
    const realTxn = await prisma.expenseUpload.count({ where: { periodKey: p, kind: "qbo_txn" } });

    if (!realTxn) {
      const t = data.qboTxn;
      const up = await prisma.expenseUpload.create({ data: { periodKey: p, kind: "qbo_txn", fileName: t.fileName, runDate: t.runDate, basis: t.basis, uploadedBy: SEED_BY, summary: JSON.stringify({ lines: t.lines.length, periodLabel: t.periodLabel, reconciled: true }) } });
      const rows = t.lines.map((l) => ({ uploadId: up.id, periodKey: p, date: l.date, type: l.type, num: l.num, name: l.name, location: l.location, branch: l.branch, account: l.account, accountNo: l.accountNo, description: l.description, split: l.split, amount: l.amount }));
      for (let i = 0; i < rows.length; i += 500) await prisma.expenseTxn.createMany({ data: rows.slice(i, i + 500) });
      await prisma.expenseUpload.create({ data: { periodKey: p, kind: "qbo_pnl", fileName: data.qboPnl.fileName, runDate: data.qboPnl.pnl.runDate, basis: data.qboPnl.pnl.basis, uploadedBy: SEED_BY, summary: JSON.stringify({ pnl: data.qboPnl.pnl }) } });
    }
    for (const pr of data.payrolls) {
      if (realPay.has(pr.checkDate)) continue;
      const up = await prisma.expenseUpload.create({ data: { periodKey: pr.checkDate.slice(0, 7), kind: "payroll", fileName: pr.fileName, checkDate: pr.checkDate, uploadedBy: SEED_BY, summary: JSON.stringify({ periodStart: pr.periodStart, periodEnd: pr.periodEnd, deptTotals: pr.deptTotals, companyTotal: pr.companyTotal, employees: pr.employees, branchTotals: true }) } });
      await prisma.payrollLine.createMany({ data: pr.rows.map((r) => ({ uploadId: up.id, periodKey: pr.checkDate.slice(0, 7), checkDate: pr.checkDate, periodStart: pr.periodStart, periodEnd: pr.periodEnd, deptCode: r.deptCode, dept: r.dept, employeeName: `${BRANCH_NAME[r.branch]} — ${r.dept} (branch total)`, branch: r.branch, gross: r.gross })) });
    }
    await stamp();
    console.log(`ensureExpensesSeed: loaded ${p} rev ${rev}`);
}
