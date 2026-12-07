// Annual technician review — compensation estimate (pure, client-safe).
//
// COO 2026-12-01: "look at 11 months of payroll data and then just average in
// what the 12th month would look like … 26 payroll periods … if they've only
// been here for part of the year, annualize it … it should be clear to them that
// this is an annualized estimate", and "the entire gross pay should be broken out
// so they can see what the company pays and what they actually take home".
//
// Inputs are the year-to-date figures from the Nov 27 Paychex stub (24 paydays
// so far this year). Every YTD figure is scaled by 26 ÷ paydays-worked. Company
// benefits are the current monthly employer contribution × 12. Employer payroll
// taxes are estimated at 7.65% (Social Security 6.2% + Medicare 1.45%) of gross.

export type CompYtd = {
  position?: string; hireDate?: string; commissionRate?: string;
  /** Current pay structure from the last three paychecks (commission | salary | hybrid). */
  payType?: string;
  /** Current base pay a year (last three paychecks' salary/hourly × 26). */
  currentBaseAnnual?: number;
  paydaysYtd: number; paydaysFullYear: number;
  gross: number; base: number; commissions: number; bonus: number; vacation: number;
  taxesWithheld: number; employeeBenefits: number; employee401k: number; otherDeductions: number; takeHome: number;
  company401k: number; companyBenefitsMonthly: number; employeeBenefitsMonthly: number;
  benefitPlans: string[];
};

export const EMPLOYER_TAX_RATE = 0.0765;

export type CompEstimate = {
  factor: number;
  annualized: boolean;
  gross: number;
  earnings: { key: string; label: string; value: number }[]; // what makes up gross
  employeeSide: { key: string; label: string; value: number }[]; // where gross goes
  takeHome: number;
  companyPaid: { key: string; label: string; value: number }[]; // on top of gross
  companyTotal: number;
  totalComp: number;
  benefitPlans: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function estimateComp(c: CompYtd): CompEstimate {
  const factor = c.paydaysYtd > 0 ? c.paydaysFullYear / c.paydaysYtd : 1;
  const a = (n: number) => r2((n || 0) * factor);
  const gross = a(c.gross);
  // Take-home = gross less what was withheld. (The stub's net pay can also carry
  // non-taxable expense reimbursements, which aren't pay, so it isn't used here.)
  const takeHomeYtd = Math.max(0, (c.gross || 0) - (c.taxesWithheld || 0) - (c.employeeBenefits || 0) - (c.employee401k || 0) - (c.otherDeductions || 0));
  const earnings = [
    { key: "base", label: "Base pay (salary / hourly)", value: a(c.base) },
    { key: "commissions", label: "Commissions", value: a(c.commissions) },
    { key: "bonus", label: "Bonuses", value: a(c.bonus) },
    { key: "vacation", label: "Paid vacation", value: a(c.vacation) },
  ].filter((x) => x.value > 0);
  const employeeSide = [
    { key: "takeHome", label: "Take-home pay", value: a(takeHomeYtd) },
    { key: "taxes", label: "Taxes withheld", value: a(c.taxesWithheld) },
    { key: "benefits", label: "Your share of benefits", value: a(c.employeeBenefits) },
    { key: "k401", label: "Your 401(k) savings", value: a(c.employee401k) },
    { key: "other", label: "Other deductions", value: a(c.otherDeductions) },
  ].filter((x) => x.value > 0);
  const companyPaid = [
    { key: "benefits", label: "Company share of benefits", value: r2((c.companyBenefitsMonthly || 0) * 12) },
    { key: "k401", label: "Company 401(k) match", value: a(c.company401k) },
    { key: "taxes", label: "Employer payroll taxes (est.)", value: r2(gross * EMPLOYER_TAX_RATE) },
  ].filter((x) => x.value > 0);
  const companyTotal = r2(companyPaid.reduce((s, x) => s + x.value, 0));
  return {
    factor, annualized: Math.abs(factor - 1) > 0.001, gross, earnings, employeeSide,
    takeHome: a(takeHomeYtd), companyPaid, companyTotal, totalComp: r2(gross + companyTotal), benefitPlans: c.benefitPlans ?? [],
  };
}

const num = (v: string | undefined) => { const n = Number(String(v ?? "").replace(/[$,]/g, "")); return Number.isFinite(n) ? n : 0; };

/** Parse the upload CSV (technician-compensation-<year>-upload.csv) into rows. */
export function parseCompCsv(text: string): { technician: string; data: CompYtd }[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const split = (l: string) => {
    const out: string[] = []; let cur = ""; let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  const head = split(lines[0]);
  const ix = (k: string) => head.indexOf(k);
  const need = ["technician", "paydays_ytd", "ytd_gross", "ytd_take_home"];
  for (const k of need) if (ix(k) < 0) throw new Error(`Missing column: ${k}`);
  return lines.slice(1).map((l) => {
    const c = split(l); const g = (k: string) => (ix(k) >= 0 ? c[ix(k)] : "");
    return {
      technician: g("technician"),
      data: {
        position: g("position") || undefined, hireDate: g("hire_date") || undefined, commissionRate: g("commission_rate") || undefined,
        payType: g("pay_type") || undefined, currentBaseAnnual: g("current_base_annual") ? num(g("current_base_annual")) : undefined,
        paydaysYtd: num(g("paydays_ytd")), paydaysFullYear: num(g("paydays_full_year")) || 26,
        gross: num(g("ytd_gross")), base: num(g("ytd_base")), commissions: num(g("ytd_commissions")), bonus: num(g("ytd_bonus")), vacation: num(g("ytd_vacation")),
        taxesWithheld: num(g("ytd_taxes_withheld")), employeeBenefits: num(g("ytd_employee_benefits")), employee401k: num(g("ytd_employee_401k")),
        otherDeductions: num(g("ytd_other_deductions")), takeHome: num(g("ytd_take_home")), company401k: num(g("ytd_company_401k_match")),
        companyBenefitsMonthly: num(g("company_benefits_monthly")), employeeBenefitsMonthly: num(g("employee_benefits_monthly")),
        benefitPlans: g("benefit_plans").split(";").map((s) => s.trim()).filter(Boolean),
      },
    };
  }).filter((r) => r.technician);
}
