// Expense import + allocation tests (synthetic fixtures — no real payroll data).
// Run: npx tsx --test lib/expenses/parse.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQboTxnDetail, parseQboPnlByLocation, reconcile, parsePaychexJournal, payrollChecks, branchFromLocation, periodKeyFromLabel } from "./parse";
import { allocate, categoryFor, matchEmployeeBranch, payrollCheckDate, isPayrollAccount, resolvePayrollBranch } from "./model";
import type { Cell } from "./xlsx";

const TD: Cell[][] = [
  ["Acme Pest LLC"], ["Transaction Detail by Account"], ["November 2026"], [],
  [null, "Transaction date", "Transaction type", "Num", "Name", "Location full name", "Description", "Split", "Amount", "Balance"],
  ["1001 Operating Checking"],
  [null, "11/02/2026", "Expense", null, "Landlord", "Stuart - Branch 2", "Rent", "6310 Rent", -3575, -3575],
  ["Total for 1001 Operating Checking", null, null, null, null, null, null, null, null, -3575],
  ["4000 Sales"],
  [null, "11/03/2026", "Expense", null, null, null, "Charge back", "1001", -576, -576],
  ["5024 Technician Wages- COGS"],
  [null, "11/13/2026", "Journal Entry", "P111326-12345", null, null, null, null, 1000, 1000],
  ["6310 Rent"],
  [null, "11/02/2026", "Expense", null, "Landlord", "Stuart - Branch 2", "Rent", "1001", 3575, 3575],
  ["6600 Amortization Expenses"],
  [null, "11/30/2026", "Journal Entry", "P103026-99999", null, null, null, null, 500, 500],
  ["TOTAL"],
  [], [], ["Accrual Basis Monday, November 30, 2026 09:00 AM GMT-05:00"],
];
const PL: Cell[][] = [
  ["Acme Pest LLC"], ["Profit and Loss by Location"], ["November 2026"], [],
  [null, "Corporate", "Stuart - Branch 2", "Not specified", "Total"],
  ["Total Income", 0, 0, -576, -576],
  ["Net Income", 0, -3575, -2076, -5651],
];

test("QuickBooks transaction detail: P&L accounts only, location → branch, period + basis", () => {
  const p = parseQboTxnDetail(TD);
  assert.equal(p.periodKey, "2026-11");
  assert.equal(p.basis, "accrual");
  assert.equal(p.runDate, "2026-11-30");
  assert.equal(p.lines.length, 4); // bank-account side dropped
  assert.equal(p.lines.find((l) => l.accountNo === "6310")?.branch, "stuart");
  assert.equal(p.lines.find((l) => l.accountNo === "5024")?.branch, "unassigned");
});

test("reconciliation: detail rebuilds the P&L by location (income adds, expenses subtract)", () => {
  const r = reconcile(parseQboPnlByLocation(PL), parseQboTxnDetail(TD).lines);
  assert.deepEqual(r, { ok: true, diffs: [] });
  const bad = reconcile({ ...parseQboPnlByLocation(PL), netIncome: { "Stuart - Branch 2": -3000 } }, parseQboTxnDetail(TD).lines);
  assert.equal(bad.ok, false);
});

test("labels and branches", () => {
  assert.equal(periodKeyFromLabel("November 1-29, 2026"), "2026-11");
  assert.equal(branchFromLocation("Vero Beach - Branch 1"), "vero");
  assert.equal(branchFromLocation("Corporate"), "corporate");
  assert.equal(branchFromLocation(null), "unassigned");
  assert.equal(categoryFor("5024"), "tech_labor");
  assert.equal(categoryFor("5110"), "fuel");
  assert.equal(categoryFor("4000"), "income");
  assert.equal(payrollCheckDate("P111326-12345"), "2026-11-13");
  assert.equal(isPayrollAccount("6600"), false);
});

const PJ = [
  "Check Date 11/13/26", "Period Start - End Date 10/26/26 - 11/08/26",
  "PAYROLL JOURNAL",
  "**** 101 PEST CONTROL",
  "Doe, Jane Q Hourly 20.00 Social Security 50.00", "12",
  "EMPLOYEE TOTAL 1,200.00 100.00 0.00 Net Pay 1,100.00",
  "Roe, Rick... Commissions 800.00 Medicare 10.00", "13",
  "EMPLOYEE TOTAL 800.00 10.00 0.00 Net Pay 790.00",
  "101 PEST CONTROL TOTAL 2,000.00 110.00 0.00 Net Pay 1,890.00",
  "**** 100 STAFF",
  "Poe, Pam Salary 1,000.00 Social Security 62.00", "14",
  "EMPLOYEE TOTAL 1,000.00 62.00 0.00 Net Pay 938.00",
  "100 STAFF TOTAL 1,000.00 62.00 0.00 Net Pay 938.00",
  "COMPANY TOTALS", "COMPANY TOTAL 3,000.00 172.00 0.00 Net Pay 2,828.00",
  "PAYROLL JOURNAL", "COMPANY TOTAL 999.00",
];

test("Paychex payroll journal: employees, departments, check date; totals must add up", () => {
  const p = parsePaychexJournal(PJ);
  assert.equal(p.checkDate, "2026-11-13");
  assert.equal(p.periodEnd, "2026-11-08");
  assert.deepEqual(p.rows.map((r) => [r.name, r.deptCode, r.gross]), [["Doe, Jane Q", "101", 1200], ["Roe, Rick…", "101", 800], ["Poe, Pam", "100", 1000]]);
  assert.equal(p.companyTotal, 3000);
  assert.deepEqual(payrollChecks(p), { ok: true, problems: [] });
  assert.equal(payrollChecks({ ...p, companyTotal: 3100 }).ok, false);
});

test("payroll split: by payday and department, sums back exactly; non-payroll untouched", () => {
  const pay = [
    { checkDate: "2026-11-13", deptCode: "101", branch: "vero" as const, gross: 2000 },
    { checkDate: "2026-11-13", deptCode: "101", branch: "naples" as const, gross: 1000 },
    { checkDate: "2026-11-13", deptCode: "100", branch: "corporate" as const, gross: 1000 },
  ];
  const { splits, missingPaydays } = allocate([
    { id: "w", branch: "unassigned", type: "Journal Entry", num: "P111326-1", accountNo: "5024", amount: 1000 },
    { id: "o", branch: "unassigned", type: "Journal Entry", num: "P111326-1", accountNo: "6422", amount: 300 },
    { id: "a", branch: "unassigned", type: "Journal Entry", num: "P103026-9", accountNo: "6600", amount: 500 },
    { id: "r", branch: "unassigned", type: "Journal Entry", num: "P103026-8", accountNo: "5022", amount: 90 },
    { id: "x", branch: "unassigned", type: "Journal Entry", num: "P112726-1", accountNo: "5024", amount: 10 },
  ], pay);
  const w = splits.filter((s) => s.txnId === "w");
  assert.deepEqual(w.map((s) => [s.branch, s.amount]).sort(), [["naples", 333.33], ["vero", 666.67]]);
  assert.equal(splits.find((s) => s.txnId === "o")?.branch, "corporate");
  assert.equal(splits.find((s) => s.txnId === "a")?.branch, "unassigned"); // amortization is not payroll
  assert.equal(splits.filter((s) => s.txnId === "r").reduce((t, s) => t + s.amount, 0), 90); // month-end reclass: split by the month
  assert.deepEqual(missingPaydays, ["2026-11-27"]); // a wage journal whose PDF isn't uploaded
});

test("employee match: Last, First → Canopy profile branch; overrides win", () => {
  const emps = [{ name: "Jane Doe", nickname: null, branch: "vero" }, { name: "Richard Roe", nickname: "Rick", branch: "Naples" }];
  assert.equal(matchEmployeeBranch("Doe, Jane Q", emps, {}), "vero");
  assert.equal(matchEmployeeBranch("Roe, Rick…", emps, {}), "naples");
  assert.equal(matchEmployeeBranch("Moe, Max", emps, {}), null);
  assert.equal(matchEmployeeBranch("Moe, Max", emps, { "moe max": "stuart" }), "stuart");
  assert.equal(matchEmployeeBranch("Doe Jr, Jane", emps, {}), "vero"); // suffix in the last name
  assert.equal(matchEmployeeBranch("Roe, Mr. Richard", emps, {}), "naples"); // title before the first name
});

test("payroll branch comes from the employee profile: division → branch, no division → Corporate", () => {
  const emps = [
    { name: "Tina Tech", nickname: null, branch: "stuart", division: "General Pest" },
    { name: "Olga Office", nickname: null, branch: "vero", division: null }, // operations/leadership
    { name: "Ned Nobranch", nickname: null, branch: null, division: null },
  ];
  assert.equal(resolvePayrollBranch("Tech, Tina", "101", emps, {}), "stuart");
  assert.equal(resolvePayrollBranch("Office, Olga", "100", emps, {}), "corporate");
  assert.equal(resolvePayrollBranch("Nobranch, Ned", "104", emps, {}), "corporate");
  assert.equal(resolvePayrollBranch("Unknown, Uma", "100", emps, {}), "corporate"); // office dept, no profile
  assert.equal(resolvePayrollBranch("Unknown, Uma", "101", emps, {}), null); // technician, no profile → assign
  assert.equal(resolvePayrollBranch("Unknown, Uma", "101", emps, { "unknown uma": "naples" }), "naples");
});

test("nickname-style first names match when the first three letters single out one person", () => {
  const emps = [{ name: "Ronnie Slade", nickname: null, branch: "vero", division: "General Pest" }, { name: "Tim Slade", nickname: null, branch: null, division: null }];
  assert.equal(resolvePayrollBranch("Slade, Ronald M", "101", emps, {}), "vero");
  assert.equal(resolvePayrollBranch("Slade, Timothy", "100", emps, {}), "corporate");
});
