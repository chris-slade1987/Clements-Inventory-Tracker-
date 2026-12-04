import "server-only";
import { prisma } from "@/lib/prisma";
import { etMonthKey } from "@/lib/smarterlaunch";
import { wonMonth, firstYear } from "@/lib/smarterlaunch-rollup";

// Agreements from SmarterLaunch (COO 2026-11-30): signed this month and outstanding
// (sent, not yet signed), with first-year and annual revenue, per seller.
//
// VISIBILITY (COO): service advisors compete as a team and may see each other's
// numbers — but sales by technicians, branch managers and leadership ("other") are
// for super admins, admins, managers and the Sales Director only. Callers choose
// `kinds`; an advisor-facing page must pass ["advisor"] so other sellers' rows are
// never even loaded.

export type SellerKind = "advisor" | "other" | "unmatched";
export type AgreementRow = {
  key: string; name: string; kind: SellerKind; branch: string | null; employeeId: string | null;
  signed: number; firstYear: number; annual: number;
  /** Of `signed`: deals hardcoded from WorkWave Sales Center (pre-SmarterLaunch). */
  salesCenter: number; salesCenterFirstYear: number;
  open: number; openValue: number; oldestOpenDays: number | null; expiringSoon: number;
};
export type OpenAgreement = {
  id: string; customer: string | null; seller: string | null; kind: SellerKind; branch: string | null;
  sentAt: string | null; ageDays: number | null; value: number; expiresAt: string | null; expiringSoon: boolean;
};

const DAY = 864e5;
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function agreementsSummary(opts: {
  periodKey: string;
  branch?: string | null;
  kinds: SellerKind[];
  advisorId?: string | null; // one person only (their own page) — as advisor or as seller
  detailLimit?: number; // 0 = no per-customer list
  now?: Date;
}) {
  await (await import("@/lib/sales-center-import")).ensureSalesCenterImports();
  const now = opts.now ?? new Date();
  const [y, m] = opts.periodKey.split("-").map(Number);
  const range = { gte: new Date(Date.UTC(y, m - 1, 1) - DAY), lt: new Date(Date.UTC(y, m, 1) + 2 * DAY) };
  const where = {
    origin: { in: ["smarterlaunch", "salescenter"] },
    sellerKind: { in: opts.kinds },
    ...(opts.branch ? { branch: opts.branch } : {}),
    ...(opts.advisorId ? { AND: [{ OR: [{ advisorEmployeeId: opts.advisorId }, { sellerEmployeeId: opts.advisorId }] }] } : {}),
  };
  const select = {
    id: true, origin: true, stage: true, sellerKind: true, sellerEmployeeId: true, advisorEmployeeId: true, sellerName: true, advisorName: true,
    branch: true, customerName: true, createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true, expiresAt: true,
    value: true, firstYearValue: true, recurringAnnualValue: true, quotedValue: true,
  } as const;
  const [signedRows, openRows] = await Promise.all([
    prisma.salesLead.findMany({ where: { ...where, stage: "closed", OR: [{ wonAt: range }, { wonAt: null, sourceUpdatedAt: range }] }, select }),
    prisma.salesLead.findMany({ where: { ...where, origin: "smarterlaunch", stage: "proposal", OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] }, select, orderBy: { sentAt: "asc" } }),
  ]);
  const signed = signedRows.filter((l) => wonMonth(l) === opts.periodKey);

  const rows = new Map<string, AgreementRow>();
  const rowFor = (l: (typeof signedRows)[number]) => {
    const empId = l.advisorEmployeeId ?? l.sellerEmployeeId;
    const key = empId ?? `name:${l.sellerName ?? "Unknown"}`;
    let r = rows.get(key);
    if (!r) {
      r = { key, name: l.advisorName ?? l.sellerName ?? "Unknown", kind: l.sellerKind as SellerKind, branch: l.branch, employeeId: empId, signed: 0, firstYear: 0, annual: 0, salesCenter: 0, salesCenterFirstYear: 0, open: 0, openValue: 0, oldestOpenDays: null, expiringSoon: 0 };
      rows.set(key, r);
    }
    return r;
  };
  for (const l of signed) {
    const r = rowFor(l);
    r.signed++; r.firstYear = r2(r.firstYear + firstYear(l)); r.annual = r2(r.annual + (l.recurringAnnualValue ?? 0));
    if (l.origin === "salescenter") { r.salesCenter++; r.salesCenterFirstYear = r2(r.salesCenterFirstYear + firstYear(l)); }
  }
  const open: OpenAgreement[] = [];
  for (const l of openRows) {
    const r = rowFor(l);
    const value = l.quotedValue ?? l.firstYearValue ?? l.value ?? 0;
    const since = l.sentAt ?? l.createdAt;
    const age = Math.max(0, Math.floor((now.getTime() - since.getTime()) / DAY));
    const soon = !!l.expiresAt && l.expiresAt.getTime() - now.getTime() <= 14 * DAY;
    r.open++; r.openValue = r2(r.openValue + value); r.oldestOpenDays = Math.max(r.oldestOpenDays ?? 0, age);
    if (soon) r.expiringSoon++;
    open.push({ id: l.id, customer: l.customerName, seller: l.advisorName ?? l.sellerName, kind: l.sellerKind as SellerKind, branch: l.branch, sentAt: l.sentAt?.toISOString() ?? null, ageDays: age, value, expiresAt: l.expiresAt?.toISOString() ?? null, expiringSoon: soon });
  }

  const list = [...rows.values()].sort((a, b) => b.firstYear - a.firstYear || b.signed - a.signed || b.openValue - a.openValue || a.name.localeCompare(b.name));
  const sum = (rs: AgreementRow[]) => ({
    signed: rs.reduce((s, r) => s + r.signed, 0), salesCenter: rs.reduce((s, r) => s + r.salesCenter, 0), salesCenterFirstYear: r2(rs.reduce((s, r) => s + r.salesCenterFirstYear, 0)), firstYear: r2(rs.reduce((s, r) => s + r.firstYear, 0)), annual: r2(rs.reduce((s, r) => s + r.annual, 0)),
    open: rs.reduce((s, r) => s + r.open, 0), openValue: r2(rs.reduce((s, r) => s + r.openValue, 0)), expiringSoon: rs.reduce((s, r) => s + r.expiringSoon, 0),
  });
  const detailLimit = opts.detailLimit ?? 0;
  const detail = detailLimit > 0
    ? [...open].sort((a, b) => Number(b.expiringSoon) - Number(a.expiringSoon) || (b.ageDays ?? 0) - (a.ageDays ?? 0)).slice(0, detailLimit)
    : [];
  return {
    periodKey: opts.periodKey,
    team: list.filter((r) => r.kind === "advisor"),
    other: list.filter((r) => r.kind !== "advisor"),
    teamTotals: sum(list.filter((r) => r.kind === "advisor")),
    otherTotals: sum(list.filter((r) => r.kind !== "advisor")),
    detail,
  };
}
export type AgreementsData = Awaited<ReturnType<typeof agreementsSummary>>;

/** SmarterLaunch sellers not matched to an employee profile (super admins assign them). */
export async function unmatchedSellers() {
  const rows = await prisma.salesLead.groupBy({
    by: ["sellerName"],
    where: { origin: { in: ["smarterlaunch", "salescenter"] }, sellerKind: "unmatched" },
    _count: { _all: true },
  });
  return rows.filter((r) => r.sellerName).map((r) => ({ name: r.sellerName as string, proposals: r._count._all })).sort((a, b) => b.proposals - a.proposals);
}

/** When the SmarterLaunch data was last refreshed (newest successful sync / lead update). */
export async function smarterLaunchFreshness(): Promise<string | null> {
  const [s, last] = await Promise.all([
    prisma.setting.findUnique({ where: { key: "smarterlaunch:last_backfill_ok" } }).catch(() => null),
    prisma.salesLead.findFirst({ where: { origin: "smarterlaunch" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
  ]);
  const a = s?.value ? new Date(s.value) : null;
  const b = last?.updatedAt ?? null;
  const t = a && b ? (a > b ? a : b) : a ?? b;
  return t ? t.toISOString() : null;
}

export { etMonthKey };
