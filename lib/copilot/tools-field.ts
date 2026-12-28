import "server-only";
import { branchLocked, isBoardObserver } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { BRANCHES, branchLabel } from "@/lib/management";
import { managerTodoPeriod } from "@/lib/date";
import { listVehicles, vehicleDetail, isDueSoon, serviceLabel, dispositionLabel, type VehicleRow } from "@/lib/fleet";
import { fleetFuelRows, vehicleFuel, PLAUSIBLE_MPG, PLAUSIBLE_CPG, type FleetFuelRow } from "@/lib/fuel";
import { managerReminders } from "@/lib/reminders";
import { docsForVehicle, expiringDocs, pendingDocs, recentFiledDocs, categoryLabel } from "@/lib/documents";
import {
  inspectionStatus,
  technicianGrades,
  vehicleCoverageGaps,
  vehicleInspections,
  criticalFailures as vehicleCriticalFailures,
  maxScoreFor,
  quarterInspectionCompliance,
  parseJson,
} from "@/lib/inspection";
import {
  warehouseStatus,
  warehouseHistory,
  openWarehouseNeeds,
  weeklyCheckStatus,
  priorInspection,
  repeatFailures,
  criticalFailures as warehouseCriticalFailures,
  quarterWarehouseCompliance,
  WAREHOUSE_ITEMS,
  type Checks as WarehouseChecks,
} from "@/lib/warehouse";
import {
  monthlyQcProgress,
  listQcInspections,
  quarterQcCompliance,
  parseResults,
  qcItems,
  qcTypeShort,
  monthKey as qcMonthKey,
  isQcWaivedMonth,
  QC_STARTS_LABEL,
} from "@/lib/qc";
import { listAudits, openFollowUps, normStatus, auditStatusLabel, signedAuditsForBranch } from "@/lib/audit";
import { canViewCompliance, branchHealth, needsAttention as complianceNeedsAttention, renewalCalendar, obligations, complianceItems } from "@/lib/compliance";
import { insuranceSummary, annualCostByLine, upcomingRenewals, monthlyForecast, lineLabel } from "@/lib/insurance";
import { certifiedOperators, branchContacts, rentIncreasePct } from "@/lib/branch-hub";
import { checklistStatusForBranch, openMisses, missCountsByBranch } from "@/lib/checklists";
import { listSopTemplates, openAssignments, recentSopCompletions, openAssignmentCountByTemplate, canManageSops } from "@/lib/sop";
import { listMyWork, listProjects, type WorkItemDTO } from "@/lib/groundwork";
import { postTypeLabel, calendarKindLabel, calendarFeed, myAckedPostIds, canAuthorBulletin, ACTIVE_DAYS } from "@/lib/bulletin";
import { UNIFORMS, UNIFORM_BY_KEY, uniformKeyForLevel } from "@/lib/uniforms";
import { gate, scopeBranch, str, numIn, round, BRANCH_PARAM, type ToolContext, type CopilotTool } from "./tool-kit";

// ===========================================================================
// Canopy Copilot — FLEET, FIELD & COMPLIANCE data tools.
// ===========================================================================
//
// Covers the Fleet module (overview, vehicle detail, fuel, maintenance, retired,
// driver assignments), the monthly field inspections (vehicle, warehouse, QC),
// branch audits / compliance / insurance / documents / Branch Hub, Weather Ops,
// the branch operating duties (Branch Dashboard, Field Ops Center, checklists +
// oversight), SOPs (runner + library), the caller's own Groundwork, and the
// company bulletin / calendar / uniform standard.
//
// Every handler is READ-ONLY, re-checks the caller's Access Rights with gate() on
// the same item(s) as the screen, applies the screen's own stricter role guard,
// and branch-locks exactly like the page (`scopedBranch`: a branch-locked manager
// is ALWAYS pinned to their own branch — see pageScope below). Numbers come from
// the same lib functions the screens call. Payloads are compact (top-N, rounded)
// and carry comparisons (prior period, other branches, targets) + `notes`/`asOf`.
//
// Deliberately NOT called here (they write): the inspections page's one-time
// clean-ups (ensure*), sweepMissedChecklists / sweepMissedRouting, and the
// bulletin's scheduled-post promotion. Data reads reflect the last time a screen
// ran those, which is noted where it matters.

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const BRANCH_KEYS_LIST: string[] = BRANCHES.map((b) => b.key);
const DAY = 864e5;

/** Branch scope EXACTLY like the pages (`scopedBranch(user, requested)`): a
 *  branch-locked principal (non-admin with a home branch) is pinned to their own
 *  branch even if they hold an exec flag; others get the requested branch or null
 *  (= all branches). `defaultFirst` mirrors pages that always show ONE branch
 *  (Warehouse, QC, Branch Hub, SOPs) by falling back to the first branch. */
function pageScope(ctx: ToolContext, requested: string | undefined, opts: { defaultFirst?: boolean } = {}): { branch: string | null; locked: boolean } {
  if (branchLocked(ctx.user)) return { branch: ctx.user.branch, locked: true };
  const s = scopeBranch(ctx, requested, { companyOk: true });
  return { branch: s.branch ?? (opts.defaultFirst ? BRANCH_KEYS_LIST[0] : null), locked: false };
}

const lbl = (b: string | null | undefined): string | null => (b ? branchLabel(b) : null);
const day = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const x = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const shiftMonth = (key: string, delta: number): string => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
};
const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};
function parseMonthParam(v: unknown): { year: number; month: number } | null {
  const s = str(v);
  const m = s?.match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null;
}
const quarterOf = (month: number) => Math.floor((month - 1) / 3) + 1;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
const pctChange = (cur: number | null, prev: number | null) => (cur == null || prev == null || prev === 0 ? null : round(((cur - prev) / Math.abs(prev)) * 100, 1));
const trunc = (s: string | null | undefined, n = 200) => (s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null);
const unitLabel = (v: { unitNumber?: string | null; name?: string | null }) => `${v.unitNumber ? `#${v.unitNumber} ` : ""}${v.name ?? "Vehicle"}`.trim();
const scopeOut = (branch: string | null, locked: boolean) => ({ scope: branch ? branchLabel(branch) : "All branches", branchKey: branch, lockedToOwnBranch: locked });
const viewOf = (v: unknown, allowed: readonly string[], fallback: string) => {
  const s = str(v)?.toLowerCase().replace(/[\s-]+/g, "_");
  return s && allowed.includes(s) ? s : fallback;
};

// ===========================================================================
// 1. get_fleet — Fleet module (overview · vehicle · fuel · maintenance · retired · assignments)
// ===========================================================================

const FLEET_VIEWS = ["overview", "vehicle", "fuel", "maintenance", "retired", "assignments"] as const;
const NOT_A_DRIVER = /spare|trailer|unassigned|^n\/?a$/i;
const FLEET_REMINDER_KINDS = new Set(["inspection_due", "oil_change_due", "maintenance_due", "registration_expiring", "loan_payoff"]);

function fleetSummary(vs: VehicleRow[]) {
  const cpm = vs.map((v) => v.costPerMile).filter((n): n is number => n != null);
  const due = vs.filter((v) => isDueSoon(v)).length;
  return {
    activeVehicles: vs.length,
    maintenanceYtd: Math.round(vs.reduce((s, v) => s + v.ytdCost, 0)),
    avgCostPerMile: round(mean(cpm), 3),
    dueForService: due,
    serviceCurrentPct: vs.length ? round(((vs.length - due) / vs.length) * 100, 0) : null,
    unassigned: vs.filter((v) => !(v.assignedTo ?? "").trim()).length,
    financed: vs.filter((v) => v.hasLoan).length,
    monthlyLoanPayments: Math.round(vs.reduce((s, v) => s + (v.monthlyPayment ?? 0), 0)),
  };
}

function dueRow(v: VehicleRow, now: number) {
  const milesToGo = v.nextDueMileage != null && v.currentMileage != null ? v.nextDueMileage - v.currentMileage : null;
  const overdue = (!!v.nextDueDate && v.nextDueDate.getTime() < now) || (milesToGo != null && milesToGo < 0);
  return { vehicle: unitLabel(v), branch: lbl(v.branch), driver: v.assignedTo, nextDueDate: day(v.nextDueDate), nextDueMileage: v.nextDueMileage, milesToGo, overdue, lastService: day(v.lastServiceDate) };
}

async function fleetOverview(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const [vehicles, inactive, reminders] = await Promise.all([
    listVehicles(branch ?? undefined, "active"),
    listVehicles(branch ?? undefined, "inactive"),
    managerReminders(branch ?? undefined).catch(() => []),
  ]);
  const now = Date.now();
  const due = vehicles.filter((v) => isDueSoon(v)).map((v) => dueRow(v, now)).sort((a, b) => Number(b.overdue) - Number(a.overdue));
  const byDriver = new Map<string, number>();
  for (const v of vehicles) {
    const d = (v.assignedTo ?? "").trim();
    if (d && !NOT_A_DRIVER.test(d)) byDriver.set(d, (byDriver.get(d) ?? 0) + 1);
  }
  const fleetReminders = reminders.filter((r) => FLEET_REMINDER_KINDS.has(r.kind));
  const reminderCounts: Record<string, number> = {};
  for (const r of fleetReminders) reminderCounts[r.kind] = (reminderCounts[r.kind] ?? 0) + 1;
  return {
    view: "overview",
    ...scopeOut(branch, locked),
    totals: { ...fleetSummary(vehicles), retiredOrSold: inactive.length },
    byBranch: branch
      ? undefined
      : BRANCH_KEYS_LIST.map((b) => ({ branch: branchLabel(b), ...fleetSummary(vehicles.filter((v) => v.branch === b)) })),
    dueForService: due.slice(0, 12),
    highestCostPerMile: vehicles.filter((v) => (v.costPerMile ?? 0) > 0).sort((a, b) => b.costPerMile! - a.costPerMile!).slice(0, 5)
      .map((v) => ({ vehicle: unitLabel(v), branch: lbl(v.branch), costPerMile: round(v.costPerMile, 3), lifetimeMaintenance: Math.round(v.totalCost), mileage: v.currentMileage })),
    highestMaintenanceYtd: vehicles.filter((v) => v.ytdCost > 0).sort((a, b) => b.ytdCost - a.ytdCost).slice(0, 5)
      .map((v) => ({ vehicle: unitLabel(v), branch: lbl(v.branch), ytd: Math.round(v.ytdCost), serviceCount: v.serviceCount })),
    highestMileage: vehicles.filter((v) => v.currentMileage != null).sort((a, b) => b.currentMileage! - a.currentMileage!).slice(0, 5)
      .map((v) => ({ vehicle: unitLabel(v), year: v.year, branch: lbl(v.branch), mileage: v.currentMileage })),
    unassignedVehicles: vehicles.filter((v) => !(v.assignedTo ?? "").trim()).slice(0, 10).map((v) => ({ vehicle: unitLabel(v), branch: lbl(v.branch) })),
    driversWithMultipleVehicles: [...byDriver.entries()].filter(([, n]) => n > 1).map(([driver, n]) => ({ driver, vehicles: n })),
    fleetReminders: { total: fleetReminders.length, byKind: reminderCounts, items: fleetReminders.filter((r) => r.kind !== "inspection_due").slice(0, 8).map((r) => ({ kind: r.kind, severity: r.severity, title: r.title, detail: r.detail, dueDate: day(r.dueDate) })) },
    notes: "Missing monthly inspections are counted in fleetReminders.byKind.inspection_due — use get_inspections for who/which. Due for service = next-due date within 30 days or next-due mileage within 1,000 mi (same rule as the Fleet page). Cost per mile = lifetime maintenance ÷ current odometer. Maintenance only — fuel is separate (view 'fuel', Coast card).",
  };
}

async function fleetVehicle(ctx: ToolContext, input: Record<string, unknown>) {
  const q = str(input.vehicle);
  if (!q) return { error: "Tell me which vehicle — a unit number, plate, VIN, driver name or vehicle name." };
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const all = await listVehicles(branch ?? undefined, "all");
  const qq = q.replace(/^#/, "").replace(/^(unit|truck)\s+/i, "").trim().toLowerCase();
  const has = (s: string | null | undefined) => !!s && s.toLowerCase().includes(qq);
  let hits = all.filter((v) => (v.unitNumber ?? "").toLowerCase() === qq || (v.plate ?? "").toLowerCase() === qq);
  // A bare number is a unit number — never fuzzy-match it against years/plates/VINs.
  if (!hits.length && !/^\d+$/.test(qq)) hits = all.filter((v) => has(v.unitNumber) || has(v.plate) || has(v.vin) || has(v.assignedTo) || has(v.name));
  if (!hits.length) return { found: false, reason: `No vehicle matches "${q}"${locked ? ` at ${lbl(branch)}` : ""}.` };
  if (hits.length > 1) {
    const active = hits.filter((v) => v.status === "active");
    if (active.length === 1) hits = active;
    else return { found: false, ambiguous: true, candidates: hits.slice(0, 8).map((v) => ({ vehicle: unitLabel(v), branch: lbl(v.branch), driver: v.assignedTo, status: v.status })) };
  }
  const row = hits[0];
  const detail = await vehicleDetail(row.id);
  if (!detail) return { found: false, reason: "That vehicle no longer exists." };
  const v = detail.vehicle;
  // Same guard as the Vehicle Detail page: a branch-locked manager can't open another branch's vehicle.
  if (branchLocked(ctx.user) && v.branch && v.branch !== ctx.user.branch) return { found: false, reason: "That vehicle isn't at your branch." };
  const [inspections, fuel, docs] = await Promise.all([vehicleInspections(v.id), vehicleFuel(v.id, 1000), docsForVehicle(v.id)]);
  const since90 = Date.now() - 90 * DAY;
  const recentFuel = fuel.rows.filter((r) => (r.type === "Purchase" || r.amount > 0) && r.date.getTime() >= since90);
  const advisorMax = maxScoreFor("advisor");
  return {
    view: "vehicle",
    found: true,
    vehicle: {
      label: unitLabel(v), year: v.year, make: v.make, model: v.model, plate: v.plate, branch: lbl(v.branch), status: v.status,
      disposition: v.status !== "active" ? dispositionLabel(v.disposition) : null, driver: v.assignedTo,
      mileage: v.currentMileage, mileageAsOf: day(v.mileageAsOf), registrationRenewal: day(v.registrationRenewal), gps: v.gps, statusNotes: trunc(v.statusNotes),
    },
    maintenance: {
      lifetimeCost: Math.round(detail.totalCost), ytdCost: Math.round(row.ytdCost), costPerMile: round(row.costPerMile, 3), serviceCount: row.serviceCount,
      lastService: day(row.lastServiceDate), nextDueDate: day(row.nextDueDate), nextDueMileage: row.nextDueMileage, dueSoon: v.status === "active" && isDueSoon(row),
      recent: detail.services.slice(0, 8).map((s) => ({ date: day(s.date), type: serviceLabel(s.type), cost: Math.round(s.cost), vendor: s.vendor, mileage: s.mileage, description: trunc(s.description, 120) })),
    },
    inspections: inspections.slice(0, 6).map((i) => ({
      period: ym(i.year, i.month), grade: i.grade, scorePct: i.scorePct, score: `${i.score}/${i.maxScore}`, driver: i.technicianName, inspector: i.inspectorName,
      criticalFailures: vehicleCriticalFailures(parseJson(i.checks, {}), i.maxScore === advisorMax ? "advisor" : "technician").map((c) => c.label),
      oilChangeNext: day(i.oilChangeNext), oilChangeNextMileage: i.oilChangeNextMileage,
    })),
    fuel: {
      lifetime: { spend: Math.round(fuel.summary.totalSpend), gallons: Math.round(fuel.summary.totalGallons), fills: fuel.summary.txCount, avgMpg: round(fuel.summary.avgMpg, 1), avgCostPerGallon: round(fuel.summary.avgCostPerGallon, 2), lastFill: day(fuel.summary.lastFuelDate) },
      last90Days: { spend: Math.round(recentFuel.reduce((s, r) => s + r.amount, 0)), gallons: Math.round(recentFuel.reduce((s, r) => s + (r.gallons ?? 0), 0)), fills: recentFuel.length, avgMpg: round(mean(recentFuel.map((r) => r.calculatedMpg).filter(PLAUSIBLE_MPG)), 1) },
    },
    financing: row.hasLoan ? { lender: v.loanBank, monthlyPayment: v.monthlyPayment, loanBalance: v.loanBalance, payoffDate: day(v.payoffDate) } : { owned: true },
    documents: docs.slice(0, 8).map((d) => ({ category: categoryLabel(d.category), title: d.title, expires: day(d.expirationDate) })),
    notes: "Fuel is Coast fuel-card data (MPG relies on drivers keying the odometer; readings outside 2–40 mpg are ignored).",
  };
}

async function fleetFuel(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const data = await fleetFuelRows(branch);
  const purchases = data.rows.filter((r) => r.type === "Purchase" || r.amount > 0);
  if (!purchases.length) return { view: "fuel", ...scopeOut(branch, locked), note: "No Coast fuel-card data is linked to vehicles in this scope yet." };

  const latestIso = purchases.reduce((m, r) => (r.date > m ? r.date : m), purchases[0].date);
  const latestKey = latestIso.slice(0, 7);
  const prevKey = shiftMonth(latestKey, -1);
  const nowKey = new Date().toISOString().slice(0, 7);
  const agg = (rows: FleetFuelRow[]) => {
    const spend = rows.reduce((s, r) => s + r.amount, 0);
    const gallons = rows.reduce((s, r) => s + (r.gallons ?? 0), 0);
    return {
      spend: Math.round(spend), gallons: Math.round(gallons), fills: rows.length, vehicles: new Set(rows.map((r) => r.vehicleId)).size,
      avgCostPerGallon: round(mean(rows.map((r) => r.costPerGallon).filter(PLAUSIBLE_CPG)), 2),
      avgMpg: round(mean(rows.map((r) => r.calculatedMpg).filter(PLAUSIBLE_MPG)), 1),
    };
  };
  const inMonth = (k: string) => purchases.filter((r) => r.date.slice(0, 7) === k);
  const latest = agg(inMonth(latestKey));
  const prior = agg(inMonth(prevKey));
  const trend = Array.from({ length: 6 }, (_, i) => shiftMonth(latestKey, i - 5)).map((k) => ({ month: k, ...agg(inMonth(k)) }));
  const year = latestKey.slice(0, 4);
  const ytdRows = purchases.filter((r) => r.date.slice(0, 4) === year && r.date.slice(0, 7) <= latestKey);

  // Per-vehicle + per-driver over the trailing 90 days of data.
  const windowStart = new Date(new Date(latestIso).getTime() - 90 * DAY).toISOString();
  const windowRows = purchases.filter((r) => r.date >= windowStart);
  const vehicles = await listVehicles(branch ?? undefined, "all");
  const driverOf = new Map(vehicles.map((v) => [v.id, v.assignedTo]));
  const byVeh = new Map<string, FleetFuelRow[]>();
  for (const r of windowRows) (byVeh.get(r.vehicleId) ?? byVeh.set(r.vehicleId, []).get(r.vehicleId)!).push(r);
  const vehStats = [...byVeh.entries()].map(([id, rows]) => ({ id, vehicle: unitLabel({ unitNumber: rows[0].unit, name: rows[0].name }), branch: lbl(rows[0].branch), driver: driverOf.get(id) ?? null, ...agg(rows) }));
  const medSpend = median(vehStats.map((v) => v.spend));
  const medMpg = median(vehStats.map((v) => v.avgMpg).filter((x): x is number => x != null));
  const medCpg = median(vehStats.map((v) => v.avgCostPerGallon).filter((x): x is number => x != null));
  type VehStat = (typeof vehStats)[number];
  const strip = (v: VehStat) => ({ vehicle: v.vehicle, branch: v.branch, driver: v.driver, spend: v.spend, gallons: v.gallons, fills: v.fills, avgMpg: v.avgMpg, avgCostPerGallon: v.avgCostPerGallon });
  const brief = (v: VehStat) => ({ vehicle: v.vehicle, branch: v.branch, driver: v.driver });
  const enough = vehStats.filter((v) => v.fills >= 4); // ignore 1–3 fills (too noisy for MPG / $-per-gallon)

  // Coast cardholder (driver) as keyed at the pump — same window, same scope.
  const driverRows = await prisma.fuelTransaction.findMany({
    where: { date: { gte: new Date(windowStart) }, amount: { gt: 0 }, vehicleId: { not: null }, ...(branch ? { vehicle: { branch } } : {}) },
    select: { driverName: true, amount: true, gallons: true },
  });
  const byDriver = new Map<string, { spend: number; gallons: number; fills: number }>();
  for (const r of driverRows) {
    const k = (r.driverName ?? "").trim() || "Unknown cardholder";
    const e = byDriver.get(k) ?? { spend: 0, gallons: 0, fills: 0 };
    e.spend += r.amount; e.gallons += r.gallons ?? 0; e.fills += 1;
    byDriver.set(k, e);
  }

  const staleDays = Math.round((Date.now() - new Date(latestIso).getTime()) / DAY);
  return {
    view: "fuel",
    ...scopeOut(branch, locked),
    asOf: latestIso.slice(0, 10),
    dataFreshness: staleDays > 45 ? `Latest Coast fuel row is ${staleDays} days old — the Coast sync/statement import may be behind.` : latestKey === nowKey ? "Latest month is month-to-date (partial)." : "Current.",
    latestMonth: { month: monthLabel(latestKey), ...latest },
    priorMonth: { month: monthLabel(prevKey), ...prior },
    changeVsPriorPct: { spend: pctChange(latest.spend, prior.spend), gallons: pctChange(latest.gallons, prior.gallons), avgCostPerGallon: pctChange(latest.avgCostPerGallon, prior.avgCostPerGallon) },
    ytd: { year: Number(year), throughMonth: monthLabel(latestKey), ...agg(ytdRows) },
    monthlyTrend: trend,
    byBranch: branch
      ? undefined
      : BRANCH_KEYS_LIST.map((b) => {
          const cur = agg(inMonth(latestKey).filter((r) => r.branch === b));
          const prv = agg(inMonth(prevKey).filter((r) => r.branch === b));
          return { branch: branchLabel(b), latestMonthSpend: cur.spend, priorMonthSpend: prv.spend, changePct: pctChange(cur.spend, prv.spend), spendPerVehicle: cur.vehicles ? Math.round(cur.spend / cur.vehicles) : null, avgMpg: cur.avgMpg, ytdSpend: agg(ytdRows.filter((r) => r.branch === b)).spend };
        }),
    last90Days: {
      window: `${windowStart.slice(0, 10)} → ${latestIso.slice(0, 10)}`,
      medianSpendPerVehicle: medSpend == null ? null : Math.round(medSpend),
      fleetMedianMpg: round(medMpg, 1),
      topVehiclesBySpend: [...vehStats].sort((a, b) => b.spend - a.spend).slice(0, 6).map(strip),
      outliers: {
        highSpend: medSpend ? vehStats.filter((v) => v.spend > medSpend * 1.75).sort((a, b) => b.spend - a.spend).slice(0, 5).map((v) => ({ ...brief(v), spend: v.spend, xMedian: round(v.spend / medSpend, 1) })) : [],
        lowMpg: medMpg ? enough.filter((v) => v.avgMpg != null && v.avgMpg < medMpg * 0.75).sort((a, b) => a.avgMpg! - b.avgMpg!).slice(0, 5).map((v) => ({ ...brief(v), avgMpg: v.avgMpg, fills: v.fills })) : [],
        highCostPerGallon: medCpg ? enough.filter((v) => v.avgCostPerGallon != null && v.avgCostPerGallon > medCpg * 1.12).sort((a, b) => b.avgCostPerGallon! - a.avgCostPerGallon!).slice(0, 5).map((v) => ({ ...brief(v), avgCostPerGallon: v.avgCostPerGallon, fleetMedian: round(medCpg, 2) })) : [],
      },
      topCardholdersBySpend: [...byDriver.entries()].sort((a, b) => b[1].spend - a[1].spend).slice(0, 8).map(([driver, e]) => ({ driver, spend: Math.round(e.spend), gallons: Math.round(e.gallons), fills: e.fills })),
    },
    accountLevel: branch ? undefined : { fees: Math.round(data.fees), rebates: Math.round(data.rebates), note: "Company-wide Coast fees/rebates (not attributable to a branch)." },
    notes: "Fuel ALWAYS comes from Coast fuel-card data (never QuickBooks account 5110). Branch = the linked vehicle's branch. MPG uses pump odometer entries (2–40 mpg kept); $/gal kept 1.5–8. Outliers: spend >1.75× the median vehicle, MPG <75% of the fleet median, $/gal >12% above median (premium grade / off-network stations); MPG and $/gal outliers need ≥4 fills. Box trucks (NPR, F450/F550) naturally run lower MPG than pickups — compare like classes before calling a driver out.",
  };
}

async function fleetMaintenance(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const services = await prisma.vehicleService.findMany({
    where: { date: { gte: since }, ...(branch ? { vehicle: { branch } } : {}) },
    include: { vehicle: { select: { id: true, unitNumber: true, name: true, branch: true } } },
    orderBy: { date: "desc" },
  });
  const sum = (xs: { cost: number }[]) => Math.round(xs.reduce((s, x) => s + x.cost, 0));
  const group = <K extends string>(key: (s: (typeof services)[number]) => K) => {
    const m = new Map<K, (typeof services)[number][]>();
    for (const s of services) (m.get(key(s)) ?? m.set(key(s), []).get(key(s))!).push(s);
    return m;
  };
  const thisKey = ym(now.getUTCFullYear(), now.getUTCMonth() + 1);
  const byMonth = Array.from({ length: 12 }, (_, i) => shiftMonth(thisKey, i - 11)).map((k) => {
    const rows = services.filter((s) => day(s.date)!.slice(0, 7) === k);
    return { month: k, spend: sum(rows), services: rows.length };
  });
  const byVehicle = [...group((s) => s.vehicleId).entries()].map(([, rows]) => ({ vehicle: unitLabel(rows[0].vehicle), branch: lbl(rows[0].vehicle.branch), spend: sum(rows), services: rows.length })).sort((a, b) => b.spend - a.spend);
  return {
    view: "maintenance",
    ...scopeOut(branch, locked),
    window: `${day(since)} → ${day(now)}`,
    totals: { spend: sum(services), services: services.length, vehiclesServiced: new Set(services.map((s) => s.vehicleId)).size },
    byMonth,
    byType: [...group((s) => s.type).entries()].map(([t, rows]) => ({ type: serviceLabel(t), spend: sum(rows), count: rows.length })).sort((a, b) => b.spend - a.spend),
    topVendors: [...group((s) => (s.vendor ?? "").trim() || "Unspecified").entries()].map(([vendor, rows]) => ({ vendor, spend: sum(rows), count: rows.length })).sort((a, b) => b.spend - a.spend).slice(0, 6),
    byBranch: branch ? undefined : BRANCH_KEYS_LIST.map((b) => { const rows = services.filter((s) => s.vehicle.branch === b); return { branch: branchLabel(b), spend: sum(rows), services: rows.length }; }),
    topVehiclesBySpend: byVehicle.slice(0, 6),
    recent: services.slice(0, 10).map((s) => ({ date: day(s.date), vehicle: unitLabel(s.vehicle), type: serviceLabel(s.type), cost: Math.round(s.cost), vendor: s.vendor })),
    notes: services.length ? "Logged service records (Fleet → Log Service / vehicle pages), trailing 12 months." : "No service records have been logged in the last 12 months for this scope.",
  };
}

async function fleetRetired(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const vs = await listVehicles(branch ?? undefined, "inactive");
  const byDisp = new Map<string, number>();
  for (const v of vs) byDisp.set(dispositionLabel(v.disposition), (byDisp.get(dispositionLabel(v.disposition)) ?? 0) + 1);
  return {
    view: "retired",
    ...scopeOut(branch, locked),
    totals: { outOfService: vs.length, saleProceeds: Math.round(vs.reduce((s, v) => s + (v.salePrice ?? 0), 0)), lifetimeMaintenance: Math.round(vs.reduce((s, v) => s + v.totalCost, 0)) },
    byDisposition: [...byDisp.entries()].map(([disposition, count]) => ({ disposition, count })),
    vehicles: [...vs].sort((a, b) => (b.dispositionDate?.getTime() ?? 0) - (a.dispositionDate?.getTime() ?? 0)).slice(0, 15).map((v) => ({
      vehicle: unitLabel(v), year: v.year, branch: lbl(v.branch), disposition: dispositionLabel(v.disposition), date: day(v.dispositionDate),
      salePrice: v.salePrice, lastMileage: v.currentMileage, lifetimeMaintenance: Math.round(v.totalCost),
    })),
  };
}

async function fleetAssignments(ctx: ToolContext) {
  // Same guard as /fleet/assignments: admin or manager login role only.
  if (ctx.user.role !== "admin" && ctx.user.role !== "manager") return { error: "Driver assignments are for managers and admins." };
  const branch = branchLocked(ctx.user) ? ctx.user.branch ?? undefined : undefined;
  const [vehicles, gaps] = await Promise.all([
    prisma.vehicle.findMany({
      where: { status: "active", ...(branch ? { branch } : {}) },
      select: { unitNumber: true, name: true, year: true, branch: true, assignedEmployeeId: true, assignedTo: true },
      orderBy: [{ branch: "asc" }, { year: "asc" }],
    }),
    vehicleCoverageGaps(branch),
  ]);
  const unassigned = vehicles.filter((v) => !v.assignedEmployeeId);
  const perDriver = new Map<string, number>();
  for (const v of vehicles) if (v.assignedEmployeeId) perDriver.set(v.assignedTo ?? v.assignedEmployeeId, (perDriver.get(v.assignedTo ?? v.assignedEmployeeId) ?? 0) + 1);
  return {
    view: "assignments",
    ...scopeOut(branch ?? null, !!branch),
    totals: { trucks: vehicles.length, assigned: vehicles.length - unassigned.length, unassigned: unassigned.length, linkedNameOnly: unassigned.filter((v) => (v.assignedTo ?? "").trim()).length },
    byBranch: branch ? undefined : BRANCH_KEYS_LIST.map((b) => { const vs = vehicles.filter((v) => v.branch === b); return { branch: branchLabel(b), trucks: vs.length, unassigned: vs.filter((v) => !v.assignedEmployeeId).length }; }),
    unassignedTrucks: unassigned.slice(0, 12).map((v) => ({ vehicle: unitLabel(v), year: v.year, branch: lbl(v.branch), fleetSheetName: v.assignedTo })),
    driversOnMultipleTrucks: [...perDriver.entries()].filter(([, n]) => n > 1).map(([driver, trucks]) => ({ driver, trucks })),
    fieldStaffWithoutTruck: { count: gaps.length, people: gaps.slice(0, 10).map((g) => ({ name: g.name, role: g.role, branch: lbl(g.branch) })) },
    notes: "Assigned = linked to an employee profile on Fleet → Driver assignments. 'linkedNameOnly' trucks carry a fleet-sheet driver name but no profile link (they won't feed inspections/grades until linked). Field staff without truck = active technicians/advisors who drive no inspectable vehicle.",
  };
}

const getFleet: CopilotTool = {
  schema: {
    name: "get_fleet",
    description:
      "Fleet data (the Fleet module). Use for ANY vehicle / truck / fuel / maintenance question. Views: " +
      "'overview' (default) — vehicle counts, maintenance spend YTD, cost per mile, vehicles due/overdue for service, unassigned trucks, highest cost/mileage units, fleet reminders, per-branch comparison; " +
      "'vehicle' — one vehicle's full record (pass `vehicle` = unit #, plate, VIN, driver or name): mileage, service history, next due, inspections & grades, fuel MPG/spend, financing, documents; " +
      "'fuel' — Coast fuel-card spend by month/branch/vehicle/cardholder, gallons, $/gal, MPG, latest month vs prior, YTD, and outliers (high spend, low MPG); " +
      "'maintenance' — logged service spend over 12 months by month/type/vendor/vehicle; 'retired' — sold & retired vehicles; 'assignments' — driver↔truck links, unassigned trucks, field staff without a truck. " +
      "Examples: 'which trucks are due for service?', 'what's Stuart's fuel spend vs last month?', 'which vehicles get bad MPG?', 'tell me about unit 42', 'who doesn't have a truck?', 'cost per mile by branch'. Branch-locked managers always get their own branch.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: [...FLEET_VIEWS], description: "Which slice (default overview)." },
        branch: BRANCH_PARAM,
        vehicle: { type: "string", description: "For view 'vehicle': unit number, plate, VIN, driver name or vehicle name." },
      },
    },
  },
  handler: async (input, ctx) => {
    const view = viewOf(input.view, FLEET_VIEWS, str(input.vehicle) ? "vehicle" : "overview");
    const item = { overview: ["fleet"], vehicle: ["fleet-detail"], fuel: ["fleet-fuel"], maintenance: ["fleet", "fleet-detail", "fleet-service"], retired: ["fleet-retired"], assignments: ["fleet-assign"] }[view] ?? ["fleet"];
    const denied = gate(ctx, ...item);
    if (denied) return denied;
    if (view === "vehicle") return fleetVehicle(ctx, input);
    if (view === "fuel") return fleetFuel(ctx, input);
    if (view === "maintenance") return fleetMaintenance(ctx, input);
    if (view === "retired") return fleetRetired(ctx, input);
    if (view === "assignments") return fleetAssignments(ctx);
    return fleetOverview(ctx, input);
  },
};

// ===========================================================================
// 2. get_inspections — vehicle · warehouse · QC inspections
// ===========================================================================

const INSPECTION_KINDS = ["vehicle", "warehouse", "qc"] as const;

async function vehicleInspectionData(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const todo = managerTodoPeriod();
  const sel = parseMonthParam(input.month) ?? { year: todo.year, month: todo.month };
  const b = branch ?? undefined;
  const [insp, grades, gaps, filed, history] = await Promise.all([
    inspectionStatus(sel.year, sel.month, b),
    technicianGrades(b),
    vehicleCoverageGaps(b),
    prisma.vehicleInspection.findMany({
      where: { year: sel.year, month: sel.month, ...(b ? { branch: b } : {}) },
      select: { checks: true, maxScore: true, scorePct: true, grade: true, technicianName: true, branch: true, employee: { select: { name: true } }, vehicle: { select: { unitNumber: true, name: true } } },
    }),
    prisma.vehicleInspection.groupBy({ by: ["year", "month"], where: b ? { branch: b } : {}, _count: { _all: true }, _avg: { scorePct: true }, orderBy: [{ year: "desc" }, { month: "desc" }], take: 6 }),
  ]);
  const advisorMax = maxScoreFor("advisor");
  const gradeDist: Record<string, number> = {};
  for (const f of filed) gradeDist[f.grade || "?"] = (gradeDist[f.grade || "?"] ?? 0) + 1;
  const critical = filed.flatMap((f) => {
    const fails = vehicleCriticalFailures(parseJson(f.checks, {}), f.maxScore === advisorMax ? "advisor" : "technician");
    return fails.length ? [{ vehicle: unitLabel(f.vehicle), driver: f.employee?.name ?? f.technicianName, branch: lbl(f.branch), failed: fails.map((x) => x.label) }] : [];
  });
  const missing = insp.rows.filter((r) => !r.inspection);
  return {
    kind: "vehicle",
    ...scopeOut(branch, locked),
    period: ym(sel.year, sel.month),
    isGraceMonth: todo.isOctoberGrace && sel.year === todo.year && sel.month === todo.month,
    completion: { required: insp.total, completed: insp.completed, pending: insp.pending, pct: insp.total ? round((insp.completed / insp.total) * 100, 0) : null, extraSpareInspections: insp.extraRows.length },
    byBranch: branch ? undefined : BRANCH_KEYS_LIST.map((k) => { const rows = insp.rows.filter((r) => r.branch === k); const done = rows.filter((r) => r.inspection).length; return { branch: branchLabel(k), required: rows.length, completed: done, pct: rows.length ? round((done / rows.length) * 100, 0) : null }; }),
    missing: missing.slice(0, 15).map((r) => ({ vehicle: unitLabel(r), driver: r.assignedTo, branch: lbl(r.branch) })),
    scores: {
      avgScorePct: round(mean(filed.map((f) => f.scorePct)), 1),
      gradeDistribution: gradeDist,
      lowScores: filed.filter((f) => f.scorePct < 70).sort((a, b) => a.scorePct - b.scorePct).slice(0, 8).map((f) => ({ vehicle: unitLabel(f.vehicle), driver: f.employee?.name ?? f.technicianName, scorePct: f.scorePct, grade: f.grade })),
      criticalFailures: critical.slice(0, 10),
    },
    monthlyTrend: history.map((h) => ({ period: ym(h.year, h.month), inspections: h._count._all, avgScorePct: round(h._avg.scorePct, 1) })).reverse(),
    technicianGrades: { technicians: grades.length, lowest: [...grades].reverse().slice(0, 5).map((g) => ({ name: g.technicianName, avgPct: g.avgPct, grade: g.grade, inspections: g.count })), highest: grades.slice(0, 5).map((g) => ({ name: g.technicianName, avgPct: g.avgPct, grade: g.grade, inspections: g.count })) },
    fieldStaffWithoutTruck: { count: gaps.length, people: gaps.slice(0, 8).map((g) => ({ name: g.name, role: g.role, branch: lbl(g.branch) })) },
    notes: "Only vehicles driven by a technician / service advisor are required (trailers, spares, exempt and leadership vehicles excluded); spare-truck inspections count as extras. Technician vehicles are scored /20, advisor vehicles /9. Rolling technician grades average every inspection on record. Grades: A ≥90, B ≥80, C ≥70, D ≥60.",
  };
}

async function warehouseInspectionData(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const todo = managerTodoPeriod();
  const sel = parseMonthParam(input.month) ?? { year: todo.year, month: todo.month };
  const q = quarterOf(sel.month);
  const label = (k: string) => WAREHOUSE_ITEMS.find((i) => i.key === k)?.label ?? k;
  const branches = branch ? [branch] : BRANCH_KEYS_LIST;
  const rows = await Promise.all(branches.map(async (b) => {
    const [status, prior, weekly, history, needs, quarter] = await Promise.all([
      warehouseStatus(sel.year, sel.month, b), priorInspection(b, sel.year, sel.month), weeklyCheckStatus(b), warehouseHistory(b), openWarehouseNeeds(b), quarterWarehouseCompliance(sel.year, q, b),
    ]);
    const ins = status.inspection;
    const checks = ins ? parseJson<WarehouseChecks>(ins.checks, {}) : {};
    const repeats = ins ? [...repeatFailures(checks, prior ? parseJson<WarehouseChecks>(prior.checks, {}) : null)].map(label) : [];
    return {
      branch: branchLabel(b),
      done: status.done,
      inspection: ins ? {
        date: day(ins.date), inspector: ins.inspectorName, scorePct: ins.scorePct, grade: ins.grade, signed: !!ins.inspectorSignedAt,
        criticalFailures: warehouseCriticalFailures(checks).map((c) => c.label),
        failedItems: WAREHOUSE_ITEMS.filter((i) => checks[i.key] === false).map((i) => i.label).slice(0, 10),
        repeatFindingsVsPrior: repeats,
        changeVsPriorPts: prior ? round(ins.scorePct - prior.scorePct, 1) : null,
      } : null,
      weeklyEquipmentCheckThisWeek: weekly.done,
      openNeeds: { count: needs.length, items: needs.slice(0, 5).map((n) => ({ request: trunc(n.request, 120), item: n.label, raised: day(n.createdAt) })) },
      quarterCompliance: { quarter: `Q${q} ${sel.year}`, done: quarter.done, expected: quarter.expected, pct: quarter.pct },
      trend: history.slice(0, 6).map((h) => ({ period: ym(h.year, h.month), scorePct: h.scorePct, grade: h.grade })).reverse(),
    };
  }));
  return {
    kind: "warehouse",
    ...scopeOut(branch, locked),
    period: ym(sel.year, sel.month),
    summary: { branchesDone: rows.filter((r) => r.done).length, of: rows.length, avgScorePct: round(mean(rows.flatMap((r) => (r.inspection ? [r.inspection.scorePct] : []))), 1) },
    branches: rows,
    notes: "Monthly warehouse safety inspection (FL 482 / FDACS + OSHA). N/A items are excluded from scoring. Repeat findings = failed this month AND on the prior inspection. Weekly check = the OSHA emergency-equipment check (eyewash, spill kit, exits, extinguishers).",
  };
}

async function qcInspectionData(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const sel = parseMonthParam(input.month);
  const key = sel ? ym(sel.year, sel.month) : qcMonthKey();
  const [y, m] = key.split("-").map(Number);
  const q = quarterOf(m);
  const branches = branch ? [branch] : BRANCH_KEYS_LIST;
  const rows = await Promise.all(branches.map(async (b) => {
    const [progress, p1, p2, recent, quarter] = await Promise.all([
      monthlyQcProgress(b, key), monthlyQcProgress(b, shiftMonth(key, -1)), monthlyQcProgress(b, shiftMonth(key, -2)), listQcInspections(b, 100), quarterQcCompliance(y, q, b),
    ]);
    const techs = new Map<string, { inspections: number; pass: number; fail: number }>();
    const itemFails = new Map<string, number>();
    for (const r of recent) {
      const t = techs.get(r.technicianName) ?? { inspections: 0, pass: 0, fail: 0 };
      t.inspections += 1; t.pass += r.passCount; t.fail += r.failCount;
      techs.set(r.technicianName, t);
      for (const res of parseResults(r.results)) if (res.result === "fail") {
        const k = `${qcTypeShort(r.type)}: ${qcItems(r.type).find((i) => i.id === res.itemId)?.label ?? res.itemId}`;
        itemFails.set(k, (itemFails.get(k) ?? 0) + 1);
      }
    }
    const techRows = [...techs.entries()].map(([name, t]) => ({ technician: name, inspections: t.inspections, passRatePct: t.pass + t.fail ? round((t.pass / (t.pass + t.fail)) * 100, 0) : null, fails: t.fail }));
    return {
      branch: branchLabel(b),
      month: { ghp: progress.ghp, lo: progress.lo, goalPerType: progress.goalPerType, complete: progress.complete },
      priorMonths: [{ month: p1.monthKey, total: p1.total }, { month: p2.monthKey, total: p2.total }],
      quarterCompliance: { quarter: `Q${q} ${y}`, actual: quarter.actual, credited: quarter.credited, expected: quarter.expected, pct: quarter.pct },
      technicians: { lowestPassRate: [...techRows].sort((a, b) => (a.passRatePct ?? 101) - (b.passRatePct ?? 101)).slice(0, 5), count: techRows.length },
      mostFailedItems: [...itemFails.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([item, fails]) => ({ item, fails })),
      recent: recent.slice(0, 5).map((r) => ({ date: day(r.inspectionDate), type: qcTypeShort(r.type), technician: r.technicianName, pass: r.passCount, fail: r.failCount })),
    };
  }));
  return {
    kind: "qc",
    ...scopeOut(branch, locked),
    month: key,
    waivedThisMonth: isQcWaivedMonth(key),
    requirementStarts: QC_STARTS_LABEL,
    branches: rows,
    notes: `Field QC ride-behinds: goal 10 GHP + 10 L&O per branch per month. Waived months (Oct–Dec 2026) are credited their full goal on the quarterly scorecard and are NOT on the to-do list; the monthly requirement starts ${QC_STARTS_LABEL}. Technician pass rates use the last 100 QC forms on file; customer details are omitted.`,
  };
}

const getInspections: CopilotTool = {
  schema: {
    name: "get_inspections",
    description:
      "Monthly field inspections. kind 'vehicle' (default) — vehicle inspection completion for a month (required vs done, who's missing), scores & grade mix, critical failures, low scores, trend over months, technician rolling grades (best/worst), field staff without a truck; " +
      "kind 'warehouse' — monthly warehouse safety inspection per branch: done?, score/grade, critical failures, repeat findings vs prior month, open supply/facility needs, weekly equipment check, quarter compliance, score trend; " +
      "kind 'qc' — field QC ride-behinds: GHP / L&O counts vs the 10+10 goal, waived months, quarter compliance, technicians with the lowest pass rate, most-failed checklist items. " +
      "Examples: 'who hasn't done their truck inspection this month?', 'which techs have the worst inspection grades?', 'did every branch do its warehouse inspection?', 'what keeps failing on QC?'. Branch-locked managers get their own branch; others get all branches unless they pass a branch.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...INSPECTION_KINDS], description: "vehicle (default) | warehouse | qc" },
        branch: BRANCH_PARAM,
        month: { type: "string", description: "YYYY-MM. Defaults to the current manager to-do month (QC: current month)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const kind = viewOf(input.kind, INSPECTION_KINDS, "vehicle");
    const denied = kind === "warehouse" ? gate(ctx, "warehouse") : kind === "qc" ? gate(ctx, "qc") : gate(ctx, "inspections", "fleet-inspect");
    if (denied) return denied;
    if (kind === "warehouse") return warehouseInspectionData(ctx, input);
    if (kind === "qc") return qcInspectionData(ctx, input);
    return vehicleInspectionData(ctx, input);
  },
};

// ===========================================================================
// 3. get_audits_compliance — audits · compliance · insurance · documents · branch hub
// ===========================================================================

const COMPLIANCE_VIEWS = ["audits", "compliance", "insurance", "documents", "branch_hub"] as const;

const complianceItemOut = (i: { categoryLabel: string; title: string; branch: string | null; entity: string | null; detail: string | null; status: string; expiration: Date | null; daysOut: number | null }) => ({
  category: i.categoryLabel, title: i.title, branch: lbl(i.branch), holder: i.entity, detail: i.detail, status: i.status, expires: day(i.expiration), daysOut: i.daysOut,
});

async function auditsView(ctx: ToolContext, input: Record<string, unknown>) {
  if (isBoardObserver(ctx.user)) return { error: "Branch audits aren't part of the board view." };
  const { branch, locked } = pageScope(ctx, str(input.branch));
  const [audits, followUps] = await Promise.all([listAudits(branch ?? undefined), openFollowUps(branch ?? undefined)]);
  const now = new Date();
  const year = now.getFullYear();
  const quarter = Math.floor(now.getMonth() / 3) + 1;
  const branches = branch ? [branch] : BRANCH_KEYS_LIST;
  return {
    view: "audits",
    ...scopeOut(branch, locked),
    currentQuarter: `Q${quarter} ${year}`,
    currentQuarterStatus: branches.map((b) => {
      const a = audits.find((x) => x.branch === b && x.year === year && x.quarter === quarter);
      return { branch: branchLabel(b), status: a ? auditStatusLabel(a.status) : "Not started", scorePct: a && normStatus(a.status) !== "draft" ? a.scorePct : null };
    }),
    scoreTrend: branches.map((b) => ({
      branch: branchLabel(b),
      quarters: audits.filter((a) => a.branch === b && normStatus(a.status) !== "draft").slice(0, 4).map((a) => ({ quarter: `Q${a.quarter} ${a.year}`, scorePct: a.scorePct })).reverse(),
    })),
    latestFindings: branches.flatMap((b) => {
      const a = audits.find((x) => x.branch === b && normStatus(x.status) !== "draft");
      return a ? [{ branch: branchLabel(b), quarter: `Q${a.quarter} ${a.year}`, scorePct: a.scorePct, facilityIssues: trunc(a.facilityIssues, 300), concerns: trunc(a.concerns, 300), nextQuarterPlan: trunc(a.nextQuarterPlan, 300) }] : [];
    }),
    recentAudits: audits.slice(0, 8).map((a) => ({ branch: branchLabel(a.branch), quarter: `Q${a.quarter} ${a.year}`, status: auditStatusLabel(a.status), scorePct: a.scorePct, visitDate: day(a.visitDate), auditor: a.auditorName, rideAlongs: a.rideAlongs.length, openFollowUps: a.followUps.filter((f) => f.status === "open").length })),
    openFollowUps: {
      total: followUps.length,
      overdue: followUps.filter((f) => f.dueDate && f.dueDate.getTime() < now.getTime()).length,
      items: followUps.slice(0, 12).map((f) => ({ branch: branchLabel(f.branch), fromAudit: `Q${f.audit.quarter} ${f.audit.year}`, description: trunc(f.description, 160), due: day(f.dueDate), overdue: !!f.dueDate && f.dueDate.getTime() < now.getTime() })),
    },
    notes: "Quarterly Director of Field Ops branch audit. Status: Draft → Awaiting manager (auditor signed) → Signed & filed. Score bands on the screen: ≥85 green, ≥70 amber, below red.",
  };
}

async function complianceView(ctx: ToolContext) {
  if (!canViewCompliance(ctx.user)) return { error: "The Compliance Command Center is senior leadership only." };
  const [health, attention, renewals, obl] = await Promise.all([branchHealth(), complianceNeedsAttention(), renewalCalendar(90), obligations(6)]);
  return {
    view: "compliance",
    asOf: day(new Date()),
    branchHealth: health.map((h) => ({ branch: h.label, status: h.status, issues: h.issues.map((i) => i.text) })),
    needsAttention: { total: attention.length, items: attention.slice(0, 15).map(complianceItemOut) },
    renewalsNext90Days: { total: renewals.length, items: renewals.slice(0, 15).map(complianceItemOut) },
    obligationsNext6Months: { total: Math.round(obl.items.reduce((s, i) => s + i.amount, 0)), byMonth: obl.byMonth.map((m) => ({ month: m.month, total: Math.round(m.total) })) },
    notes: "Reads licenses (certified operator + FDACS business), leases (Branch Hub), insurance policies and vehicle insurance/registration documents. Status: ok · warning (≤90d; leases ≤270d) · critical (≤30d) · expired · missing. Obligations = unpaid insurance installments + monthly rent.",
  };
}

async function insuranceView(ctx: ToolContext) {
  const u = ctx.user;
  if (!(u.role === "admin" || u.seniorLeadership || u.hrAccess)) return { error: "Insurance is available to admins, senior leadership and HR." };
  const [summary, costs, renewals, forecast] = await Promise.all([insuranceSummary(), annualCostByLine(), upcomingRenewals(90), monthlyForecast(12)]);
  return {
    view: "insurance",
    summary: { annualPremium: Math.round(summary.totalAnnual), activePolicies: summary.activeCount, renewalsNext90Days: summary.renewalsCount, dueThisMonth: Math.round(summary.thisMonthDue) },
    annualCostByLine: costs.lines.map((l) => ({ line: l.label, total: Math.round(l.total), sharePct: costs.grandTotal ? round((l.total / costs.grandTotal) * 100, 0) : null, policies: l.policies.map((p) => ({ name: p.name, carrier: p.carrier, premium: p.premium, status: p.status, needsReview: p.needsReview })) })),
    upcomingRenewals: renewals.map((r) => ({ line: lineLabel(r.line), name: r.name, carrier: r.carrier, expires: day(r.expirationDate), daysOut: r.daysOut, expired: r.daysOut < 0, premium: r.annualPremium })),
    paymentForecast12Months: { total: Math.round(forecast.total), byMonth: forecast.series.map((m) => ({ month: m.month, total: Math.round(m.total) })) },
  };
}

async function documentsView(ctx: ToolContext) {
  const u = ctx.user;
  if (isBoardObserver(u)) return { error: "Documents aren't part of the board view." };
  const canSeeFiled = u.role === "admin" || !!u.seniorLeadership || !!u.hrAccess;
  if (!canSeeFiled) return { error: "The filed vehicle-document library is for admins, senior leadership and HR. For your branch's licenses, lease and contacts, ask about your Branch Hub (view 'branch_hub')." };
  const [expiring, pending, recent] = await Promise.all([expiringDocs(45), pendingDocs(), recentFiledDocs(10)]);
  const now = Date.now();
  return {
    view: "documents",
    expiringWithin45Days: expiring.map((d) => ({ vehicle: d.vehicle ? unitLabel(d.vehicle) : null, branch: lbl(d.vehicle?.branch), category: categoryLabel(d.category), title: d.title, expires: day(d.expirationDate), expired: !!d.expirationDate && d.expirationDate.getTime() < now })).slice(0, 15),
    pendingReview: { count: pending.length, items: pending.slice(0, 5).map((d) => ({ title: d.title, category: categoryLabel(d.category), suggestedVehicle: d.vehicle ? unitLabel(d.vehicle) : null, uploaded: day(d.createdAt) })) },
    recentlyFiled: recent.map((d) => ({ title: d.title, category: categoryLabel(d.category), vehicle: d.vehicle ? unitLabel(d.vehicle) : null, filed: day(d.createdAt), expires: day(d.expirationDate) })),
    notes: "Vehicle document library (insurance cards, registrations, titles) filed through Documents → Add. Branch licenses/leases live in each Branch Hub (view 'branch_hub').",
  };
}

async function branchHubView(ctx: ToolContext, input: Record<string, unknown>) {
  const { branch, locked } = pageScope(ctx, str(input.branch), { defaultFirst: true });
  const b = branch!;
  const [items, operators, contacts, audits, qc, leases] = await Promise.all([
    complianceItems(b), certifiedOperators(b), branchContacts(b), signedAuditsForBranch(b), listQcInspections(b, 12),
    prisma.branchDocument.findMany({ where: { branch: b, category: "lease" }, select: { title: true, landlord: true, monthlyRent: true, priorMonthlyRent: true, leaseStart: true, leaseEnd: true } }),
  ]);
  return {
    view: "branch_hub",
    ...scopeOut(b, locked),
    licensesLeasesAndVehicleDocs: items.sort((x, y) => (x.daysOut ?? 1e9) - (y.daysOut ?? 1e9)).slice(0, 20).map(complianceItemOut),
    attentionCount: items.filter((i) => i.status !== "ok").length,
    certifiedOperators: operators.map((o) => ({ holder: o.holder, licenseNumber: o.licenseNumber, categories: o.categories, expires: day(o.expirationDate), daysOut: o.daysOut })),
    leases: leases.map((l) => ({ title: l.title, landlord: l.landlord, monthlyRent: l.monthlyRent, rentIncreasePct: round(rentIncreasePct(l.monthlyRent, l.priorMonthlyRent), 1), leaseStart: day(l.leaseStart), leaseEnd: day(l.leaseEnd) })),
    keyContacts: contacts.flatMap((g) => g.items.map((c) => ({ category: g.label, name: c.name, company: c.company, role: c.role, phone: c.phone, email: c.email }))).slice(0, 25),
    signedAudits: audits.map((a) => ({ quarter: `Q${a.quarter} ${a.year}`, scorePct: a.scorePct, auditor: a.auditorName, filed: day(a.filedAt) })),
    qcArchive: { recentForms: qc.length, latest: day(qc[0]?.inspectionDate) },
    notes: "Branch Hub (My Branch → Documents). Archived manager scorecards are private reviews and are not returned here (use get_scorecard).",
  };
}

const getAuditsCompliance: CopilotTool = {
  schema: {
    name: "get_audits_compliance",
    description:
      "Audits, compliance, insurance and documents. Views: 'audits' (default) — quarterly branch audits: this quarter's status per branch, score trend, latest findings/concerns, open & overdue follow-ups; " +
      "'compliance' — Compliance Command Center (senior leadership): branch RAG health, expired/missing/expiring licenses, leases, policies and vehicle registrations, 90-day renewal calendar, 6-month obligations; " +
      "'insurance' — premiums by line, policies, renewals, 12-month payment forecast (admin/senior/HR); 'documents' — vehicle documents expiring/pending/filed (admin/senior/HR); " +
      "'branch_hub' — one branch's licenses (certified operators), lease & rent, key contacts, signed audits, QC archive. " +
      "Examples: 'how did Naples score on its last audit?', 'what audit follow-ups are overdue?', 'which licenses expire soon?', 'what do we spend on insurance?', 'who is our certified operator in Orlando?', 'who's the landlord contact for Stuart?'.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: [...COMPLIANCE_VIEWS], description: "audits (default) | compliance | insurance | documents | branch_hub" },
        branch: BRANCH_PARAM,
      },
    },
  },
  handler: async (input, ctx) => {
    const view = viewOf(input.view, COMPLIANCE_VIEWS, "audits");
    const item = { audits: ["audits"], compliance: ["compliance"], insurance: ["insurance", "compliance"], documents: ["documents"], branch_hub: ["branch-hub"] }[view] ?? ["audits"];
    const denied = gate(ctx, ...item);
    if (denied) return denied;
    if (view === "compliance") return complianceView(ctx);
    if (view === "insurance") return insuranceView(ctx);
    if (view === "documents") return documentsView(ctx);
    if (view === "branch_hub") return branchHubView(ctx, input);
    return auditsView(ctx, input);
  },
};

// ===========================================================================
// 4. get_weather — Weather Ops (forecast/risk/briefing) + admin settings
// ===========================================================================

async function weatherForecast(ctx: ToolContext, input: Record<string, unknown>) {
  const { getTerritory, todayET } = await import("@/lib/weather/service");
  const { fiveDay, dayParts } = await import("@/lib/weather/ui");
  const { pestPressure, pressureDomainLabel } = await import("@/lib/weather/pests");
  type Territory = Awaited<ReturnType<typeof getTerritory>>;

  // Same rule as the Weather page: managers see their own territory; admins,
  // non-locked users and senior leadership may see every station.
  const canSeeAll = !branchLocked(ctx.user) || ctx.user.seniorLeadership;
  const req = str(input.branch)?.toLowerCase();
  const reqBranch = req && BRANCH_KEYS_LIST.includes(req) ? req : null;
  if (!canSeeAll && !ctx.user.branch) return { error: "No weather territory is assigned to your account." };
  const date = todayET();

  // The AI ops brief is read from what the Weather page last generated (the tool
  // never triggers a new paid generation).
  const briefingFor = async (b: string) => {
    const row = await prisma.weatherBriefing.findFirst({ where: { branch: b, forDate: date }, orderBy: { generatedAt: "desc" } }).catch(() => null);
    return row ? { generatedAt: row.generatedAt.toISOString(), model: row.model, ...parseJson<Record<string, unknown>>(row.content, {}) } : null;
  };
  const station = (t: Territory) => ({
    branch: t.label, forecastAvailable: !!t.updatedAt, risk: t.risk, stale: t.stale, updatedAt: t.updatedAt,
    current: t.current, flags: t.flags.filter((f) => f.code !== "FERT_BLACKOUT").map((f) => ({ code: f.code, level: f.level, label: f.label, hours: f.hours?.slice(0, 6) })),
    fertBlackoutActive: t.flags.some((f) => f.code === "FERT_BLACKOUT"),
    alerts: t.alerts.slice(0, 4).map((a) => ({ event: a.event, severity: a.severity, headline: trunc(a.headline, 160), ends: a.ends })),
  });
  const detail = async (b: string) => {
    const t = await getTerritory(b, { withBriefing: false });
    const strip = fiveDay(t.daily);
    const timeline = t.hourly.filter((h) => h.time.slice(0, 10) === date && Number(h.time.slice(11, 13)) >= 6 && Number(h.time.slice(11, 13)) <= 20);
    const month = Number(date.slice(5, 7));
    const todayHi = Math.max(t.current?.tempF ?? -999, ...timeline.map((h) => h.tempF ?? -999));
    const pTemp = todayHi > -900 ? todayHi : t.current?.tempF ?? null;
    const pops = strip.map((d) => d.pop);
    const rainFlag = t.flags.some((f) => f.code === "RAIN_WINDOW" || f.code === "HEAVY_RAIN");
    const rainActive = rainFlag || (t.current?.pop ?? 0) >= 50 || pops.slice(0, 3).some((p) => p >= 50);
    const dry = !rainActive && (t.current?.pop ?? 100) < 25 && pops.slice(0, 2).every((p) => p < 30);
    const heavyRain = t.flags.some((f) => f.code === "HEAVY_RAIN");
    const pests = pestPressure({ month, tempF: pTemp, humidity: t.current?.humidity ?? null, rainActive, dry, heavyRain });
    return {
      ...station(t),
      todayByPart: dayParts(timeline),
      fiveDay: strip.map((d) => ({ day: d.label, hi: d.hi, lo: d.lo, rainPct: d.pop, sky: d.short })),
      opsBriefing: await briefingFor(b),
      pestPressure: pests.slice(0, 6).map((p) => ({ domain: pressureDomainLabel(p.domain), title: p.title, level: p.level, driver: p.driver, recommendation: p.rec })),
    };
  };

  const notes = "National Weather Service forecast graded by the Weather Ops rules (rain window, wind no-spray, thunder, heat, NWS warnings, tropical). Pest pressure is a season + weather likelihood guide, not a diagnosis, and never prescribes a product or rate. The ops brief is the last one the Weather page generated today (null if none yet). forecastAvailable=false means no NWS snapshot could be fetched — say the forecast is unavailable rather than guessing.";
  if (!canSeeAll) return { view: "forecast", scope: branchLabel(ctx.user.branch!), lockedToOwnBranch: true, date, station: await detail(ctx.user.branch!), notes };
  if (reqBranch) return { view: "forecast", scope: branchLabel(reqBranch), lockedToOwnBranch: false, date, station: await detail(reqBranch), notes };
  const all = await Promise.all(BRANCH_KEYS_LIST.map((b) => getTerritory(b, { withBriefing: false })));
  const rank = (r: string) => (r === "red" ? 2 : r === "yellow" ? 1 : 0);
  return {
    view: "forecast",
    scope: "All stations",
    date,
    worstRisk: all.reduce((a, t) => (rank(t.risk) > rank(a) ? t.risk : a), "green" as string),
    stations: all.map(station),
    notes: `${notes} Pass a branch for that station's 5-day outlook, day parts, ops brief and pest pressure.`,
  };
}

async function weatherSettings(ctx: ToolContext) {
  // /weather/settings self-guards with requireAdmin (login role admin).
  if (ctx.user.role !== "admin") return { error: "Weather Ops settings are admin-only." };
  const { getThresholds, getBlackouts } = await import("@/lib/weather/service");
  const [thresholds, blackouts, locations] = await Promise.all([
    getThresholds(),
    getBlackouts(),
    prisma.weatherLocation.findMany({ select: { branch: true, name: true, lat: true, lon: true, active: true, radarStation: true } }).catch(() => []),
  ]);
  return {
    view: "settings",
    thresholds,
    fertilizerBlackouts: blackouts.map((b) => ({ branch: lbl(b.branch), from: b.startMonthDay, to: b.endMonthDay, note: b.note ?? null })),
    forecastLocations: locations.map((l) => ({ branch: lbl(l.branch), name: l.name, lat: round(l.lat, 3), lon: round(l.lon, 3), active: l.active, radarStation: l.radarStation })),
  };
}

const getWeather: CopilotTool = {
  schema: {
    name: "get_weather",
    description:
      "Weather Ops. view 'forecast' (default): today's ops risk (green/yellow/red) per station, active flags (rain window, no-spray wind, thunder, heat, NWS warnings, tropical, fertilizer blackout), current conditions, NWS alerts; for one branch also the day parts, 5-day outlook, today's AI ops brief (best work window, lawn/pest/termite guidance, crew safety) and season+weather pest pressure. " +
      "view 'settings' (admins): rule thresholds, fertilizer blackout windows, forecast locations. " +
      "Examples: 'can we spray in Naples today?', 'is rain going to hit Stuart routes this afternoon?', 'what's the 5-day for Orlando?', 'what pests should we expect this week?', 'when is the fertilizer blackout?'. Managers see their own territory.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["forecast", "settings"], description: "forecast (default) | settings" },
        branch: BRANCH_PARAM,
      },
    },
  },
  handler: async (input, ctx) => {
    const view = viewOf(input.view, ["forecast", "settings"], "forecast");
    const denied = view === "settings" ? gate(ctx, "weather-settings") : gate(ctx, "weather");
    if (denied) return denied;
    return view === "settings" ? weatherSettings(ctx) : weatherForecast(ctx, input);
  },
};

// ===========================================================================
// 5. get_branch_operations — Branch Dashboard / Field Ops Center / checklists
// ===========================================================================

async function branchDuties(b: string, year: number, month: number, now: Date) {
  const { getRoutingSummary, routingDueDate, routingSignoffPeriod } = await import("@/lib/routing");
  const { etPeriodKey } = await import("@/lib/date");
  const quarter = quarterOf(month);
  const qcKey = ym(year, month);
  const routingKey = routingSignoffPeriod(etPeriodKey(now));
  const [insp, wh, weekly, qc, followUps, checklists, misses, sops, vehicles, needs, routing, trainingOpen, trainingTotal, qInsp, qWh, qQc] = await Promise.all([
    inspectionStatus(year, month, b), warehouseStatus(year, month, b), weeklyCheckStatus(b), monthlyQcProgress(b, qcKey), openFollowUps(b),
    checklistStatusForBranch(b, now), openMisses(b), openAssignments(b, now), listVehicles(b, "active"), openWarehouseNeeds(b),
    getRoutingSummary(b, routingKey).catch(() => null),
    prisma.trainingAssignment.count({ where: { status: { not: "completed" }, branch: b } }),
    prisma.trainingAssignment.count({ where: { branch: b } }),
    quarterInspectionCompliance(year, quarter, b), quarterWarehouseCompliance(year, quarter, b), quarterQcCompliance(year, quarter, b),
  ]);
  const qcWaived = isQcWaivedMonth(qcKey);
  const routingSigned = !!routing && (routing.signed || (routing.loaded && routing.techs > 0 && routing.approved >= routing.techs));
  const duties = [
    ...(insp.total > 0 ? [insp.pending === 0] : []),
    wh.done,
    ...(trainingTotal > 0 ? [trainingOpen === 0] : []),
  ];
  return {
    branch: branchLabel(b),
    monthlyDuties: {
      vehicleInspections: { completed: insp.completed, required: insp.total, missing: insp.rows.filter((r) => !r.inspection).slice(0, 8).map((r) => ({ vehicle: unitLabel(r), driver: r.assignedTo })) },
      warehouseInspection: { done: wh.done, scorePct: wh.inspection?.scorePct ?? null, grade: wh.inspection?.grade ?? null },
      weeklyEquipmentCheck: weekly.done,
      qcRideBehinds: qcWaived ? { waived: true, startsIn: QC_STARTS_LABEL, loggedAnyway: qc.total } : { ghp: qc.ghp, lo: qc.lo, goalPerType: qc.goalPerType, complete: qc.complete },
      training: trainingTotal ? { done: trainingTotal - trainingOpen, total: trainingTotal } : null,
      routingSignoff: routing?.exists ? { month: routingKey, loaded: routing.loaded, approvedRoutes: routing.approved, routes: routing.techs, signed: routingSigned, credited: routing.credited, overdue: routing.loaded && !routingSigned && now.getTime() > routingDueDate(routingKey).getTime() } : null,
      dutiesDone: `${duties.filter(Boolean).length}/${duties.length}`,
    },
    checklists: checklists.map((c) => ({ title: c.template.title, cadence: c.template.cadence, period: c.periodLabel, completed: c.completed, signedBy: c.completion?.signedName ?? null, overdue: c.overdue })),
    openChecklistMisses: misses.map((m) => ({ period: m.periodLabel, cadence: m.cadence, since: day(m.createdAt) })),
    openAuditFollowUps: { total: followUps.length, overdue: followUps.filter((f) => f.dueDate && f.dueDate.getTime() < now.getTime()).length },
    openSops: { total: sops.length, overdue: sops.filter((s) => s.overdue).length },
    vehiclesDueForService: vehicles.filter((v) => isDueSoon(v)).length,
    openWarehouseNeeds: needs.length,
    quarterToDate: { quarter: `Q${quarter} ${year}`, vehicleInspectionPct: qInsp.pct, warehousePct: qWh.pct, qcPct: qQc.pct, qcCreditedForWaivedMonths: qQc.credited > 0 },
  };
}

const getBranchOperations: CopilotTool = {
  schema: {
    name: "get_branch_operations",
    description:
      "A branch's operating-duty snapshot — what the Branch Dashboard (My Branch), Field Ops Center and Checklist Oversight show: this month's vehicle inspections (done/required + who's missing), warehouse inspection, weekly equipment check, QC ride-behinds vs goal (or waived), training, routing sign-off, weekly/monthly checklist sign-offs, open missed-checklist strikes, open audit follow-ups, open SOPs, vehicles due for service, quarter-to-date compliance %. " +
      "With no branch, all-branch callers (admins, senior leadership, Director of Field Ops) get every branch side by side, ranked, plus the quarter's audit status and the missed-checklist record. " +
      "Examples: 'how is my branch doing on its monthly duties?', 'which branch is behind on inspections?', 'who hasn't signed their weekly checklist?', 'give me the field ops picture'. For a prioritized to-do queue use get_needs_attention; for KPIs vs budget use get_branch_kpis.",
    input_schema: { type: "object", properties: { branch: BRANCH_PARAM } },
  },
  handler: async (input, ctx) => {
    const denied = gate(ctx, "my-branch", "field-ops", "checklists", "checklist-oversight");
    if (denied) return denied;
    const { branch, locked } = pageScope(ctx, str(input.branch));
    const now = new Date();
    const todo = managerTodoPeriod(now);
    const period = ym(todo.year, todo.month);
    const notes = "Monthly duties follow the manager to-do month. Missed-checklist strikes reflect the last sweep the portal ran (opening My Branch or Checklist Oversight re-sweeps). Branch Command holds the weekly sign-off.";
    if (branch) return { ...scopeOut(branch, locked), period, ...(await branchDuties(branch, todo.year, todo.month, now)), notes };

    // Company view — the Field Ops / Checklist Oversight lens (leadership).
    const u = ctx.user;
    const { isFieldOpsDirector } = await import("@/lib/auth");
    const leadership = ctx.superadmin || u.role === "admin" || u.seniorLeadership || isFieldOpsDirector(u);
    if (!leadership && !ctx.allBranches) return { error: "Tell me which branch." };
    const [rows, audits, missCounts] = await Promise.all([
      Promise.all(BRANCH_KEYS_LIST.map((b) => branchDuties(b, todo.year, todo.month, now))),
      listAudits(),
      missCountsByBranch(),
    ]);
    const q = quarterOf(todo.month);
    const scoreOf = (r: (typeof rows)[number]) => {
      const d = r.monthlyDuties;
      const parts = [d.vehicleInspections.required ? d.vehicleInspections.completed / d.vehicleInspections.required : null, d.warehouseInspection.done ? 1 : 0, d.training ? d.training.done / d.training.total : null].filter((x): x is number => x != null);
      return parts.length ? Math.round((parts.reduce((s, x) => s + x, 0) / parts.length) * 100) : null;
    };
    return {
      scope: "All branches",
      period,
      ranking: rows.map((r) => ({ branch: r.branch, dutyCompletionPct: scoreOf(r) })).sort((a, b) => (b.dutyCompletionPct ?? -1) - (a.dutyCompletionPct ?? -1)),
      quarterAudits: BRANCH_KEYS_LIST.map((b) => { const a = audits.find((x) => x.branch === b && x.year === todo.year && x.quarter === q); return { branch: branchLabel(b), status: a ? auditStatusLabel(a.status) : "Not started" }; }),
      missedChecklistRecord: BRANCH_KEYS_LIST.map((b) => ({ branch: branchLabel(b), open: missCounts[b]?.open ?? 0, total: missCounts[b]?.total ?? 0 })),
      branches: rows.map((r) => ({ ...r, monthlyDuties: { ...r.monthlyDuties, vehicleInspections: { completed: r.monthlyDuties.vehicleInspections.completed, required: r.monthlyDuties.vehicleInspections.required } } })),
      notes: `${notes} dutyCompletionPct averages vehicle-inspection completion, the warehouse inspection and training (same duties as the My Branch momentum bar). Ask with a branch for who is missing.`,
    };
  },
};

// ===========================================================================
// 6. get_sops — SOP runner (branch) + SOP library (leadership)
// ===========================================================================

const getSops: CopilotTool = {
  schema: {
    name: "get_sops",
    description:
      "Standard Operating Procedures beyond the open-item list: view 'branch' (default) — a branch's open SOP assignments (due/overdue), the on-demand SOPs it can run, and its recent signed completions; " +
      "view 'library' (CEO/COO, senior leadership, Director of Field Ops) — every SOP template (category, version, steps, active), open assignments per template and per branch, overdue counts, and recent completions per branch. " +
      "Examples: 'what SOPs has Stuart completed lately?', 'which SOPs are overdue across branches?', 'what SOPs do we have for fleet?'. For just the caller's open SOP to-dos, get_sop_status is enough.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["branch", "library"], description: "branch (default) | library" },
        branch: BRANCH_PARAM,
      },
    },
  },
  handler: async (input, ctx) => {
    const view = viewOf(input.view, ["branch", "library"], "branch");
    const denied = view === "library" ? gate(ctx, "sop-library") : gate(ctx, "sops", "sop-library");
    if (denied) return denied;
    const now = new Date();
    if (view === "library") {
      if (!canManageSops(ctx.user)) return { error: "The SOP Library is for the CEO/COO, senior leadership and the Director of Field Ops." };
      const [templates, counts, open, recent] = await Promise.all([listSopTemplates({ includeInactive: true }), openAssignmentCountByTemplate(), openAssignments(null, now), recentSopCompletions(null, 60)]);
      return {
        view: "library",
        templates: templates.map((t) => ({ title: t.title, category: t.category, version: t.version, active: t.active, dueRule: t.dueRule, steps: t.steps.length, openAssignments: counts[t.id] ?? 0 })),
        byBranch: BRANCH_KEYS_LIST.map((b) => {
          const o = open.filter((a) => a.branch === b);
          const c = recent.filter((r) => r.branch === b);
          return { branch: branchLabel(b), open: o.length, overdue: o.filter((a) => a.overdue).length, recentCompletions: c.length, lastCompleted: day(c[0]?.createdAt) };
        }),
        overdue: open.filter((a) => a.overdue).slice(0, 10).map((a) => ({ sop: a.title || a.templateTitle, branch: a.branchLabel, due: day(a.dueDate), assignedBy: a.assignedByName })),
        recentCompletions: recent.slice(0, 10).map((r) => ({ sop: r.templateTitle, version: r.templateVersion, branch: r.branchLabel, signedBy: r.signedName, date: day(r.createdAt) })),
      };
    }
    const locked = branchLocked(ctx.user);
    const req = str(input.branch)?.toLowerCase();
    const branch = locked ? ctx.user.branch : req && BRANCH_KEYS_LIST.includes(req) ? req : BRANCH_KEYS_LIST[0];
    if (!branch) return { error: "Your account isn't tied to a branch." };
    const [open, templates, recent] = await Promise.all([openAssignments(branch, now), listSopTemplates(), recentSopCompletions(branch, 20)]);
    return {
      view: "branch",
      ...scopeOut(branch, locked),
      dueNow: open.map((a) => ({ sop: a.title || a.templateTitle, category: a.category, due: day(a.dueDate), overdue: a.overdue, assignedBy: a.assignedByName, note: trunc(a.note, 120) })),
      runOnDemand: templates.filter((t) => t.dueRule === "adhoc").map((t) => ({ title: t.title, category: t.category, steps: t.steps.length })),
      recentCompletions: recent.slice(0, 10).map((r) => ({ sop: r.templateTitle, version: r.templateVersion, signedBy: r.signedName, date: day(r.createdAt) })),
      completionsLast90Days: recent.filter((r) => r.createdAt.getTime() >= now.getTime() - 90 * DAY).length,
    };
  },
};

// ===========================================================================
// 7. get_my_work — the caller's own Groundwork (to-dos, projects, huddles)
// ===========================================================================

const workOut = (w: WorkItemDTO) => ({ title: w.title, priority: w.priority, status: w.status, due: w.dueDate?.slice(0, 10) ?? null, assignedTo: w.assigneeType === "branch" ? `${w.branchLabel ?? "branch"} (branch)` : w.assigneeName, from: w.creatorName, fromHuddle: !!w.meetingId, project: !!w.projectId });

const getMyWork: CopilotTool = {
  schema: {
    name: "get_my_work",
    description:
      "The caller's OWN Groundwork: open To-Dos and huddle follow-ups grouped overdue / today / this week / upcoming / someday (The Greenhouse), their projects with progress, and their upcoming / recent huddles. " +
      "Examples: 'what's on my plate today?', 'what am I overdue on?', 'how are my projects going?', 'when's my next huddle?'. Only the caller's own items (plus those assigned to their branch); never anyone else's.",
    input_schema: { type: "object", properties: {} },
  },
  handler: async (_input, ctx) => {
    const denied = gate(ctx, "groundwork");
    if (denied) return denied;
    const { listMyHuddles } = await import("@/lib/huddles");
    const [work, projects, huddles] = await Promise.all([listMyWork(ctx.user), listProjects(ctx.user), listMyHuddles(ctx.user)]);
    const now = Date.now();
    const upcoming = huddles.filter((h) => h.scheduledStart && Date.parse(h.scheduledStart) >= now - 2 * 3600e3 && h.status !== "completed" && h.status !== "cancelled").sort((a, b) => Date.parse(a.scheduledStart!) - Date.parse(b.scheduledStart!));
    const past = huddles.filter((h) => h.status === "completed").slice(0, 3);
    return {
      counts: work.counts,
      total: work.total,
      overdue: work.overdue.slice(0, 8).map(workOut),
      today: work.today.slice(0, 8).map(workOut),
      thisWeek: work.week.slice(0, 8).map(workOut),
      upcoming: work.upcoming.slice(0, 5).map(workOut),
      greenhouse: work.someday.slice(0, 5).map((w) => w.title),
      projects: projects.filter((p) => p.status !== "done" && p.status !== "cancelled").slice(0, 8).map((p) => ({ name: p.name, status: p.status, due: p.dueDate?.slice(0, 10) ?? null, branch: p.branchLabel, owner: p.ownerName, progress: p.progress ?? null })),
      huddles: {
        upcoming: upcoming.slice(0, 5).map((h) => ({ title: h.title, start: h.scheduledStart, branch: h.branchLabel, organizer: h.organizerName, status: h.status })),
        recentCompleted: past.map((h) => ({ title: h.title, completedAt: h.completedAt?.slice(0, 10) ?? null })),
      },
      notes: "Sorted by priority then soonest due. Leadership see all active projects; everyone else sees projects they own or belong to.",
    };
  },
};

// ===========================================================================
// 8. get_company_board — bulletin posts · company calendar · uniform standard
// ===========================================================================

const getCompanyBoard: CopilotTool = {
  schema: {
    name: "get_company_board",
    description:
      "Company-wide boards. view 'bulletin' (default) — the active Company Bulletin posts (announcements, stories, shoutouts, events; pinned first; removed posts never appear) and which posts the caller still needs to acknowledge; for bulletin authors also the drafts/scheduled queue and acknowledgment progress on ack-required posts; " +
      "'calendar' — upcoming holidays, office closures, early releases, events, birthdays and work anniversaries (next `days`, default 45); " +
      "'uniforms' — the approved customer-facing uniform standard per field role, with the caller's own called out. " +
      "Examples: 'any announcements I need to read?', 'are we closed for the holidays?', 'whose birthday is coming up?', 'what's the technician uniform?'.",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["bulletin", "calendar", "uniforms"], description: "bulletin (default) | calendar | uniforms" },
        days: { type: "number", description: "Calendar look-ahead in days (7–90, default 45)." },
      },
    },
  },
  handler: async (input, ctx) => {
    const view = viewOf(input.view, ["bulletin", "calendar", "uniforms"], "bulletin");
    const denied = view === "uniforms" ? gate(ctx, "uniforms") : gate(ctx, "bulletin");
    if (denied) return denied;

    if (view === "uniforms") {
      const mine = uniformKeyForLevel(ctx.user.accessLevel);
      return {
        view: "uniforms",
        yourUniform: mine ? { role: UNIFORM_BY_KEY[mine].label, items: UNIFORM_BY_KEY[mine].items, footwear: UNIFORM_BY_KEY[mine].footwear } : null,
        standards: UNIFORMS.map((u) => ({ role: u.label, items: u.items, footwear: u.footwear })),
        notes: "CEO-approved standard for every customer-facing visit. Office/leadership roles have no field uniform.",
      };
    }

    if (view === "calendar") {
      const days = Math.min(90, Math.max(7, Math.round(numIn(input.days) ?? 45)));
      const items = await calendarFeed(days);
      return {
        view: "calendar",
        window: `${days} days`,
        items: items.slice(0, 30).map((i) => ({ date: day(i.date), endDate: day(i.endDate), kind: i.source === "birthday" || i.source === "anniversary" ? i.kind : calendarKindLabel(i.kind), title: i.title, branch: lbl(i.branch) ?? "Company-wide", time: i.timeLabel })),
        truncated: items.length > 30,
      };
    }

    // Bulletin — the board feed rule (pinned, last ACTIVE_DAYS days, upcoming events).
    // Read without promoting scheduled posts (that write happens when the page loads);
    // a scheduled post whose time has passed is treated as published.
    const now = new Date();
    const [posts, acked, author] = await Promise.all([
      prisma.bulletinPost.findMany({
        where: { removedAt: null, OR: [{ published: true }, { publishAt: { lte: now } }] },
        orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
        select: { id: true, type: true, title: true, excerpt: true, eventDate: true, location: true, honoreeName: true, branch: true, pinned: true, requireAck: true, authorName: true, createdAt: true },
      }),
      myAckedPostIds(ctx.user.id),
      canAuthorBulletin(ctx.user),
    ]);
    // Authors (same rule as the page's New post / Drafts & scheduled card) also get
    // their unpublished queue and how far each ack-required post has got vs staff.
    let forAuthors: Record<string, unknown> | undefined;
    if (author) {
      const ackIds = posts.filter((p) => p.requireAck).slice(0, 8).map((p) => p.id);
      const [queue, staff, ackCounts] = await Promise.all([
        prisma.bulletinPost.findMany({ where: { removedAt: null, published: false, OR: [{ publishAt: null }, { publishAt: { gt: now } }] }, orderBy: [{ publishAt: "asc" }, { createdAt: "desc" }], take: 10, select: { title: true, type: true, publishAt: true } }),
        prisma.user.count({ where: { active: true } }),
        ackIds.length ? prisma.bulletinAck.groupBy({ by: ["postId"], where: { postId: { in: ackIds } }, _count: { _all: true } }) : Promise.resolve([] as { postId: string; _count: { _all: number } }[]),
      ]);
      const ackBy = new Map(ackCounts.map((a) => [a.postId, a._count._all]));
      forAuthors = {
        draftsAndScheduled: queue.map((q) => ({ title: q.title, type: postTypeLabel(q.type), status: q.publishAt ? `scheduled ${day(q.publishAt)}` : "draft" })),
        acknowledgmentProgress: posts.filter((p) => ackIds.includes(p.id)).map((p) => {
          const n = ackBy.get(p.id) ?? 0;
          return { title: p.title, acknowledged: n, activeStaff: staff, pct: staff ? Math.round((n / staff) * 100) : null };
        }),
      };
    }
    const active = posts.filter((p) => p.pinned || p.createdAt.getTime() >= now.getTime() - ACTIVE_DAYS * DAY || (p.eventDate && p.eventDate.getTime() >= now.getTime()));
    const needAck = posts.filter((p) => p.requireAck && !acked.has(p.id));
    return {
      view: "bulletin",
      activePosts: active.length,
      pastPosts: posts.length - active.length,
      needsYourAcknowledgment: needAck.map((p) => ({ title: p.title, type: postTypeLabel(p.type), posted: day(p.createdAt) })),
      posts: active.slice(0, 12).map((p) => ({ type: postTypeLabel(p.type), title: p.title, excerpt: trunc(p.excerpt, 200), posted: day(p.createdAt), eventDate: day(p.eventDate), location: p.location, honoree: p.honoreeName, branch: lbl(p.branch) ?? "Company-wide", pinned: p.pinned, requiresAck: p.requireAck, acknowledged: acked.has(p.id), author: p.authorName })),
      ...(forAuthors ? { forAuthors } : {}),
      notes: "Posts stay on the active board for 60 days (pinned posts and upcoming events stay longer); older ones move to Past bulletin. Removed posts are hidden everywhere (kept only for the audit trail).",
    };
  },
};

// ---- registry ---------------------------------------------------------------

export const FIELD_TOOLS: CopilotTool[] = [
  getFleet,
  getInspections,
  getAuditsCompliance,
  getWeather,
  getBranchOperations,
  getSops,
  getMyWork,
  getCompanyBoard,
];
