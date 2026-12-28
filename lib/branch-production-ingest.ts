import "server-only";
import { snapshotAddressed, applyAddressed } from "@/lib/left-behind-carry";
import { prisma } from "@/lib/prisma";
import { parseRoutingReport, branchFromTechNumber } from "@/lib/routing-parse";
import {
  detectReportType, parseProductionReport, parseAppointmentList, parseUnservicedReport,
  parseGainLossReport, parseCallbackReport, uncommittedIncludesUnposted, type ReportType,
} from "@/lib/branch-production-parse";
import { computeRouteProduction, type SchedStop, type ProductionInput } from "@/lib/branch-production";
import { computeRouteProductionFromOrders, techRouteResolver, fillGainLossRoutes, type OrderStop, type OpenJob } from "@/lib/branch-production-orders";

const openOf = (r: object): OpenJob[] | null => ("openPastDue" in r ? (r as { openPastDue: OpenJob[] }).openPastDue : null);
import techData from "@/prisma/data/tech-numbers.json";

// Branch Command — monthly production ingest. Takes the multi-file drop (6 PestPac
// reports), auto-detects + parses each, runs the pacing/completion engine against the
// schedule baseline, and persists the durable per-route warehouse (RouteMonth) + the
// left-behind jobs (for drill-down + the forced weekly gameplan). Re-upload replaces the
// period. All matching is by PestPac account #. See docs/BRANCH-COMMAND-REPORTS.md.

export type UploadFile = { fileName: string; text: string };
const isoDate = (s: string) => (s || "").trim().slice(0, 10).replace(/\//g, "-");
function etToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}

/** Parse-only preview: what each file is, the period, and the counts — for confirm-before-apply. */
export function previewProductionReports(files: UploadFile[]): {
  ok: boolean; error?: string; periodKey?: string; detected?: { fileName: string; type: ReportType; rows: number }[]; missing?: ReportType[]; warnings?: string[];
} {
  const detected: { fileName: string; type: ReportType; rows: number }[] = [];
  let periodKey: string | undefined;
  for (const f of files) {
    const type = detectReportType(f.text);
    let rows = 0;
    if (type === "schedule") { const p = parseRoutingReport(f.text); rows = p.totalStops; if (p.periodStart) { const [y, m] = p.periodStart.split("/"); periodKey = `${y}-${m}`; } }
    else if (type === "production") rows = parseProductionReport(f.text).length;
    else if (type === "appointments") rows = parseAppointmentList(f.text).length;
    else if (type === "unserviced") rows = parseUnservicedReport(f.text).length;
    else if (type === "gainloss") rows = parseGainLossReport(f.text).length;
    else if (type === "callback") rows = parseCallbackReport(f.text).length;
    detected.push({ fileName: f.fileName, type, rows });
  }
  if (!detected.some((d) => d.type === "schedule")) return { ok: false, error: "The monthly Technician Schedule Report is required — it's the baseline plan.", detected };
  const have = new Set(detected.map((d) => d.type));
  const missing = (["production", "appointments", "unserviced", "gainloss", "callback"] as ReportType[]).filter((t) => !have.has(t));
  const warnings: string[] = [];
  const uns = files.find((f) => detectReportType(f.text) === "unserviced");
  if (uns && !uncommittedIncludesUnposted(uns.text)) warnings.push("The Uncommitted Orders report was run without “Include Unposted”, so it lists only serviced-but-uncommitted orders. Re-run it with Include Unposted to count open orders.");
  const gl = files.find((f) => detectReportType(f.text) === "gainloss");
  if (gl && parseGainLossReport(gl.text).every((g) => !g.route)) warnings.push("This Gain & Loss has no Tech 1 headings; routes will come from the schedule (and any Gain & Loss run sorted by Branch, Tech 1 in the same upload). Lines that can't be placed are left out of route net.");
  return { ok: true, periodKey, detected, missing, warnings };
}

export async function ingestProductionReports(opts: { files: UploadFile[]; uploadedById?: string | null; uploadedByName?: string | null; asOfDate?: string }): Promise<{ ok: boolean; error?: string; periodKey?: string; routes?: number; leftBehind?: number; method?: "orders" | "schedule"; warnings?: string[] }> {
  const byType = new Map<ReportType, UploadFile>();
  const glFiles: UploadFile[] = [];
  for (const f of opts.files) { const t = detectReportType(f.text); if (t !== "unknown") byType.set(t, f); if (t === "gainloss") glFiles.push(f); }

  const schedFile = byType.get("schedule");
  if (!schedFile) return { ok: false, error: "The monthly Technician Schedule Report is required (the baseline)." };
  const sched = parseRoutingReport(schedFile.text);
  if (!sched.periodStart) return { ok: false, error: "Could not read the schedule's period." };
  const [py, pm] = sched.periodStart.split("/").map(Number);
  const periodKey = `${py}-${String(pm).padStart(2, "0")}`;
  const monthEnd = new Date(Date.UTC(py, pm, 0)).toISOString().slice(0, 10);
  const today = etToday();
  const asOf = opts.asOfDate ?? (today < monthEnd ? today : monthEnd);

  // Baseline schedule + account→customer lookup.
  const scheduled: SchedStop[] = [];
  const customerByAccount = new Map<string, string>();
  const serviceByAccount = new Map<string, string>();
  for (const t of sched.techs) for (const s of t.stops) if (s.account) {
    scheduled.push({ account: s.account, route: t.techNumber, techName: t.techName, date: isoDate(s.date), dollars: s.amount || 0 });
    if (s.customer) customerByAccount.set(s.account, s.customer);
    if (s.service) serviceByAccount.set(s.account, s.service);
  }

  const completed = byType.has("production") ? parseProductionReport(byType.get("production")!.text).map((r) => ({ account: r.account, date: r.date, dollars: r.dollars })) : [];
  const appts = byType.has("appointments") ? parseAppointmentList(byType.get("appointments")!.text) : [];
  const rescheduledAccounts = [...new Set(appts.map((a) => a.account))];

  const unsRows = byType.has("unserviced") ? parseUnservicedReport(byType.get("unserviced")!.text) : [];
  const unsByAccount = new Map<string, { service: string; dollars: number; name: string }>();
  for (const u of unsRows) { unsByAccount.set(u.account, { service: u.service, dollars: u.dollars, name: u.name }); if (u.name && !customerByAccount.has(u.account)) customerByAccount.set(u.account, u.name); }
  const underservicedPastDue = unsRows.filter((u) => u.date < asOf).map((u) => ({ account: u.account, route: u.route, date: u.date, dollars: u.dollars }));

  // Gain & Loss: the run with gains is the source (an extra run with Tech 1 headings only
  // lends its routes); rows without a route are filled from facts or left out and reported.
  const glParsed = glFiles.map((f) => parseGainLossReport(f.text));
  const glMain = glParsed.reduce<typeof glParsed[number] | null>((best, rows) => {
    const g = rows.filter((r) => r.gainsCount > 0).length;
    return !best || g > best.filter((r) => r.gainsCount > 0).length ? rows : best;
  }, null) ?? [];
  const schedSvc = sched.techs.flatMap((t) => t.stops.filter((s) => s.account).map((s) => ({ account: s.account, service: (s.service || "").toUpperCase(), route: t.techNumber })));
  const glFill = fillGainLossRoutes(glMain.filter((g) => g.gainsCount > 0 || g.lossCount > 0), glParsed.flat().filter((g) => g.route), schedSvc);
  const gl = glFill.rows;
  const newStarts = gl.filter((g) => g.gainsCount > 0).map((g) => ({ account: g.account, route: g.route, dollars: g.gainsValue }));
  const cancellations = gl.filter((g) => g.lossCount > 0).map((g) => ({ account: g.account, route: g.route, dollars: g.lossValue }));

  const cb = byType.has("callback") ? parseCallbackReport(byType.get("callback")!.text) : [];
  const callbacksByRoute = new Map<string, number>();
  for (const c of cb) callbacksByRoute.set(c.route, (callbacksByRoute.get(c.route) || 0) + 1);

  // Service-order method (COO 2026-12-28) — what PestPac's dashboard counts — whenever the
  // Production report and a full Uncommitted Orders run (Include Unposted) are both here.
  // Otherwise the older schedule-based method (scheduled stops matched by account).
  const warnings: string[] = [];
  if (glFill.unrouted.length) {
    const gU = glFill.unrouted.filter((g) => g.gainsCount > 0), lU = glFill.unrouted.filter((g) => g.lossCount > 0);
    warnings.push(`Gain & Loss lines with no route (left out of route net): ${gU.length} gains ($${gU.reduce((a, g) => a + g.gainsValue, 0).toFixed(2)}), ${lU.length} losses ($${lU.reduce((a, g) => a + g.lossValue, 0).toFixed(2)}).`);
  }
  const prodFile = byType.get("production"), unsFile = byType.get("unserviced");
  const orderMode = !!prodFile && !!unsFile && uncommittedIncludesUnposted(unsFile.text);
  if (unsFile && !uncommittedIncludesUnposted(unsFile.text)) warnings.push("Uncommitted Orders was run without Include Unposted — open orders aren't counted; completion uses the schedule.");
  let orderRoutes: ReturnType<typeof computeRouteProductionFromOrders> | null = null;
  if (orderMode) {
    const codes = [...unsRows.map((u) => u.techName), ...sched.techs.map((t) => `${t.techNumber} ${t.techName}`), ...cb.map((c) => c.route)];
    const resolve = techRouteResolver(codes, (techData as { people: { name: string; techNumber: string | null }[] }).people);
    const techNameByRoute = new Map<string, string>();
    for (const t of sched.techs) techNameByRoute.set(t.techNumber, t.techName);
    for (const u of unsRows) { const m = u.techName.match(/^(\d+)\s*(.*)$/); if (m && m[2] && !techNameByRoute.has(m[1])) techNameByRoute.set(m[1], m[2].trim()); }
    const stops: OrderStop[] = [];
    const unmatched = new Map<string, number>();
    for (const p of parseProductionReport(prodFile!.text)) {
      if (p.invType === "CB") continue; // callbacks are counted from the Call Back Report
      const route = resolve(p.techName);
      if (!route) { unmatched.set(p.techName, (unmatched.get(p.techName) ?? 0) + 1); continue; }
      stops.push({ order: p.order ?? "", account: p.account, route, techName: techNameByRoute.get(route) ?? p.techName, date: p.date, dollars: p.dollars, done: true, service: p.service });
    }
    for (const u of unsRows) {
      if (/call-?\s*back/i.test(u.orderType ?? "")) continue;
      stops.push({ order: u.order ?? "", account: u.account, route: u.route, techName: techNameByRoute.get(u.route) ?? u.techName, date: u.date, dollars: u.dollars, done: !!u.posted, customer: u.name || null, service: u.service || null });
    }
    if (unmatched.size) warnings.push(`Production lines with no route for the technician name (not counted): ${[...unmatched].map(([n, c]) => `${n} (${c})`).join(", ")}.`);
    orderRoutes = computeRouteProductionFromOrders({ today: asOf, stops, techNameByRoute, cancellations, newStarts });
  }
  const input: ProductionInput = { today: asOf, scheduled, completed, cancellations, newStarts, underservicedPastDue, rescheduledAccounts };
  const routes = orderRoutes ?? computeRouteProduction(input);
  const schedDollarsByAccount = new Map<string, number>();
  for (const s of scheduled) schedDollarsByAccount.set(`${s.route}|${s.account}|${s.date}`, s.dollars);

  // Persist — replace the whole period (re-upload replaces), keeping any job a
  // manager already marked addressed (status + plan note) — lib/left-behind-carry.ts.
  const carry = await snapshotAddressed(periodKey);
  await prisma.$transaction([
    prisma.routeMonth.deleteMany({ where: { periodKey } }),
    prisma.leftBehindJob.deleteMany({ where: { periodKey } }),
    prisma.productionReportUpload.deleteMany({ where: { periodKey } }),
  ]);

  const routeRows: import("@prisma/client").Prisma.RouteMonthCreateManyInput[] = [];
  const lbRows: import("@prisma/client").Prisma.LeftBehindJobCreateManyInput[] = [];
  for (const r of routes) {
    const branch = branchFromTechNumber(r.route);
    routeRows.push({
      branch, periodKey, route: r.route, techName: r.techName,
      scheduledCount: r.scheduledCount, scheduledDollars: r.scheduledDollars,
      completedCount: r.completedCount, completedDollars: r.completedDollars,
      completionPct: r.completionPct, expectedPct: r.expectedPct, paceDeltaPct: r.paceDeltaPct, status: r.status,
      remainingCount: r.remainingCount, leftBehindCount: r.leftBehindCount,
      leftBehindDollars: openOf(r)
        ? Math.round(openOf(r)!.reduce((a, x) => a + (x.dollars || 0), 0) * 100) / 100
        : Math.round(r.leftBehind.reduce((a, x) => a + (unsByAccount.get(x.account)?.dollars ?? schedDollarsByAccount.get(`${r.route}|${x.account}|${x.date}`) ?? 0), 0) * 100) / 100,
      rescheduledCount: orderMode ? 0 : scheduled.filter((s) => s.route === r.route && s.date < asOf && rescheduledAccounts.includes(s.account)).length,
      projectedPct: r.projectedCompletionPct,
      callbacks: callbacksByRoute.get(r.route) || 0,
      cancellations: r.cancellations, cancellationDollars: r.cancellationDollars,
      newStarts: r.newStarts, newStartDollars: r.newStartDollars,
      netRouteChange: r.netRouteChange, netRouteChangeDollars: r.netRouteChangeDollars,
    });
    const openJobs = openOf(r);
    if (openJobs) {
      for (const j of openJobs) lbRows.push({
        branch, periodKey, route: r.route, account: j.account, customer: j.customer ?? customerByAccount.get(j.account) ?? null,
        service: j.service ?? serviceByAccount.get(j.account) ?? null, scheduledDate: j.date ? new Date(j.date + "T00:00:00Z") : null,
        dollars: j.dollars || 0, source: "unserviced",
      });
      continue;
    }
    for (const lb of r.leftBehind) {
      const info = unsByAccount.get(lb.account);
      lbRows.push({
        branch, periodKey, route: r.route, account: lb.account,
        customer: customerByAccount.get(lb.account) ?? null,
        service: info?.service ?? serviceByAccount.get(lb.account) ?? null,
        scheduledDate: lb.date ? new Date(lb.date + "T00:00:00Z") : null,
        dollars: info?.dollars ?? schedDollarsByAccount.get(`${r.route}|${lb.account}|${lb.date}`) ?? 0,
        source: info ? "unserviced" : "schedule_diff",
      });
    }
  }
  for (let i = 0; i < routeRows.length; i += 500) await prisma.routeMonth.createMany({ data: routeRows.slice(i, i + 500) });
  applyAddressed(lbRows as (typeof lbRows[number] & { account: string })[], carry);
  for (let i = 0; i < lbRows.length; i += 500) await prisma.leftBehindJob.createMany({ data: lbRows.slice(i, i + 500) });

  for (const [type, f] of byType) {
    await prisma.productionReportUpload.create({
      data: { periodKey, reportType: type, fileName: f.fileName, rowCount: byTypeRowCount(type, f), uploadedById: opts.uploadedById ?? null, uploadedByName: opts.uploadedByName ?? null },
    }).catch(() => {});
  }

  return { ok: true, periodKey, routes: routeRows.length, leftBehind: lbRows.length, method: orderMode ? "orders" : "schedule", warnings };
}

function byTypeRowCount(type: ReportType, f: UploadFile): number {
  try {
    if (type === "schedule") return parseRoutingReport(f.text).totalStops;
    if (type === "production") return parseProductionReport(f.text).length;
    if (type === "appointments") return parseAppointmentList(f.text).length;
    if (type === "unserviced") return parseUnservicedReport(f.text).length;
    if (type === "gainloss") return parseGainLossReport(f.text).length;
    if (type === "callback") return parseCallbackReport(f.text).length;
  } catch { /* ignore */ }
  return 0;
}

export type RouteMonthView = Awaited<ReturnType<typeof getBranchProductionMonth>>;

/** Read a branch's computed production month + totals + left-behind for the UI. */
export async function getBranchProductionMonth(branch: string, periodKey: string) {
  const [routes, uploads] = await Promise.all([
    prisma.routeMonth.findMany({ where: { branch, periodKey }, orderBy: [{ techMatched: "desc" }, { leftBehindCount: "desc" }, { route: "asc" }] }).catch(() => []),
    prisma.productionReportUpload.findMany({ where: { periodKey }, orderBy: { uploadedAt: "desc" } }).catch(() => []),
  ]);
  const totals = routes.reduce(
    (a, r) => ({
      scheduled: a.scheduled + r.scheduledCount, completed: a.completed + r.completedCount,
      leftBehind: a.leftBehind + r.leftBehindCount, leftBehindDollars: a.leftBehindDollars + r.leftBehindDollars,
      remaining: a.remaining + r.remainingCount, callbacks: a.callbacks + r.callbacks,
      netChange: a.netChange + r.netRouteChange, netChangeDollars: a.netChangeDollars + r.netRouteChangeDollars,
    }),
    { scheduled: 0, completed: 0, leftBehind: 0, leftBehindDollars: 0, remaining: 0, callbacks: 0, netChange: 0, netChangeDollars: 0 }
  );
  return {
    periodKey,
    routes,
    uploads: uploads.map((u) => ({ type: u.reportType, fileName: u.fileName, rows: u.rowCount, uploadedAt: u.uploadedAt.toISOString(), uploadedBy: u.uploadedByName })),
    totals: { ...totals, completionPct: totals.scheduled ? Math.round((1000 * totals.completed) / totals.scheduled) / 10 : 0 },
  };
}

/** Periods (newest first) that have production loaded for a branch. */
export async function listProductionPeriods(branch: string): Promise<string[]> {
  const rows = await prisma.routeMonth.findMany({ where: { branch }, distinct: ["periodKey"], select: { periodKey: true }, orderBy: { periodKey: "desc" } }).catch(() => []);
  return rows.map((r) => r.periodKey);
}

/** Cross-branch production rollup (latest loaded month per branch) — for leadership. */
export async function getProductionRollup(branches: string[]): Promise<{ branch: string; periodKey: string | null; completionPct: number; leftBehind: number; leftBehindDollars: number; remaining: number; callbacks: number; netChangeDollars: number; routes: number }[]> {
  const out = [];
  for (const branch of branches) {
    const periods = await listProductionPeriods(branch);
    const pk = periods[0] ?? null;
    if (!pk) { out.push({ branch, periodKey: null, completionPct: 0, leftBehind: 0, leftBehindDollars: 0, remaining: 0, callbacks: 0, netChangeDollars: 0, routes: 0 }); continue; }
    const m = await getBranchProductionMonth(branch, pk);
    out.push({ branch, periodKey: pk, completionPct: m.totals.completionPct, leftBehind: m.totals.leftBehind, leftBehindDollars: m.totals.leftBehindDollars, remaining: m.totals.remaining, callbacks: m.totals.callbacks, netChangeDollars: m.totals.netChangeDollars, routes: m.routes.length });
  }
  return out;
}

/** A single technician's route-completion view for the current (or given) month, matched
 *  by name against the loaded production data. Returns null when no route matches — the
 *  page shows a friendly "ask your manager to link your route" empty state. */
export async function getTechRouteView(techName: string, periodKey?: string) {
  const first = (techName || "").trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  if (!first) return null;
  const currentMonthKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const periods = await prisma.routeMonth.findMany({ distinct: ["periodKey"], select: { periodKey: true }, orderBy: { periodKey: "desc" } }).catch(() => []);
  const pk = periodKey ?? (periods.some((p) => p.periodKey === currentMonthKey) ? currentMonthKey : periods[0]?.periodKey);
  if (!pk) return null;
  const rows = await prisma.routeMonth.findMany({ where: { periodKey: pk } }).catch(() => []);
  // PestPac tech labels are short first-name tokens (e.g. "LOGAN", "CHRIS T"), so match on
  // the login's first name. Exact-ish prefix; first match wins.
  const match = rows.find((r) => (r.techName || "").toUpperCase().startsWith(first));
  if (!match) return null;
  const leftBehind = await getLeftBehindJobs(match.branch, pk, match.route);
  return {
    periodKey: pk, branch: match.branch, route: match.route, techName: match.techName,
    completionPct: match.completionPct, status: match.status, projectedPct: match.projectedPct,
    scheduledCount: match.scheduledCount, completedCount: match.completedCount, remainingCount: match.remainingCount,
    scheduledDollars: match.scheduledDollars, completedDollars: match.completedDollars,
    leftBehindCount: match.leftBehindCount, leftBehindDollars: match.leftBehindDollars, callbacks: match.callbacks,
    leftBehind,
  };
}

/** Left-behind jobs for a branch/period (optionally one route) — the drill-down + gameplan list. */
export async function getLeftBehindJobs(branch: string, periodKey: string, route?: string) {
  const rows = await prisma.leftBehindJob.findMany({ where: { branch, periodKey, ...(route ? { route } : {}) }, orderBy: [{ dollars: "desc" }, { scheduledDate: "asc" }] }).catch(() => []);
  return rows.map((r) => ({ id: r.id, route: r.route, account: r.account, customer: r.customer, service: r.service, scheduledDate: r.scheduledDate ? r.scheduledDate.toISOString().slice(0, 10) : null, dollars: r.dollars, status: r.status, managerNote: r.managerNote }));
}
