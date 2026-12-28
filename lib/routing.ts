import "server-only";
import { prisma } from "@/lib/prisma";
import { BRANCHES } from "@/lib/management";

// Routing Approval go-live: never raise a miss for a month before this (the first
// month loaded). Routing for month M is due by the FIRST FRIDAY of M.
const ROUTING_GO_LIVE = new Date("2026-11-01T00:00:00-04:00");

function periodLabelOf(pk: string): string {
  const [y, m] = pk.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
// Months whose sign-off is due on a set day instead of the first Friday. January 2027:
// its first Friday is New Year's Day, so every manager signs January routing off by
// Thursday 12/31/2026 (COO 2026-12-28).
const ROUTING_DUE_OVERRIDES: Record<string, string> = { "2027-01": "2026-12-31" };

/** End of the sign-off day for the given month (UTC) — the first Friday unless overridden. */
export function routingDueDate(pk: string): Date {
  const o = ROUTING_DUE_OVERRIDES[pk];
  if (o) { const [oy, om, od] = o.split("-").map(Number); return new Date(Date.UTC(oy, om - 1, od, 23, 59, 59)); }
  const [y, m] = pk.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const add = (5 - first.getUTCDay() + 7) % 7; // 5 = Friday
  return new Date(Date.UTC(y, m - 1, 1 + add, 23, 59, 59));
}

// Data access for the Routing Approval dashboard. Reads the Route* tables the
// ingest layer populated and assembles the branch view + the sign-off gate. Heavy
// per-stop data (for the map + stop list) is fetched per technician on demand via
// getTechDays(), so the page payload stays light. See docs/ROUTING-APPROVAL.md.

/** The month managers are signing off now: the live month (pass its ET key), or next
 *  month once next month's sign-off falls due inside the live month (January 2027 → 12/31). */
export function routingSignoffPeriod(livePk: string): string {
  const [y, m] = livePk.split("-").map(Number);
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;
  return routingDueDate(next).getTime() < Date.UTC(y, m, 1) ? next : livePk;
}

export function currentRoutingPeriod(date: Date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthBounds(periodKey: string): { start: Date; end: Date } {
  const [y, m] = periodKey.split("-").map(Number);
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 0)) };
}

/** Find-or-create the open RoutingMonth for a branch + period (no children — the
 *  data arrives via upload). Lets the page render an "awaiting upload" state. */
export async function ensureRoutingMonth(branch: string, periodKey = currentRoutingPeriod()) {
  let rm = await prisma.routingMonth.findUnique({ where: { branch_periodKey: { branch, periodKey } } });
  if (!rm) {
    const { start, end } = monthBounds(periodKey);
    rm = await prisma.routingMonth
      .create({ data: { branch, periodKey, monthStart: start, monthEnd: end, status: "open" } })
      .catch(async () => prisma.routingMonth.findUnique({ where: { branch_periodKey: { branch, periodKey } } }));
  }
  return rm!;
}

export type RoutingOverview = Awaited<ReturnType<typeof getRoutingOverview>>;

export async function getRoutingOverview(branch: string, periodKey = currentRoutingPeriod()) {
  const month = await ensureRoutingMonth(branch, periodKey);
  const [techRows, findingRows, upload, dayRows] = await Promise.all([
    prisma.routeTechMonth.findMany({ where: { routingMonthId: month.id } }),
    prisma.routingFinding.findMany({ where: { routingMonthId: month.id }, orderBy: { createdAt: "asc" } }),
    prisma.routingUpload.findFirst({ where: { routingMonthId: month.id }, orderBy: { uploadedAt: "desc" } }),
    prisma.routeDay.findMany({ where: { routingMonthId: month.id }, orderBy: { date: "asc" }, select: { techName: true, stopCount: true } }),
  ]);

  const loadsByTech = new Map<string, number[]>();
  for (const d of dayRows) {
    if (!loadsByTech.has(d.techName)) loadsByTech.set(d.techName, []);
    loadsByTech.get(d.techName)!.push(d.stopCount);
  }

  const findingsByTech = new Map<string, typeof findingRows>();
  for (const f of findingRows) {
    if (!findingsByTech.has(f.techName ?? "")) findingsByTech.set(f.techName ?? "", []);
    findingsByTech.get(f.techName ?? "")!.push(f);
  }

  const techs = techRows
    .map((t) => ({
      id: t.id,
      routeNo: t.routeNo,
      name: t.techName,
      kind: t.kind,
      partnerRouteNo: t.partnerRouteNo,
      totalDays: t.totalDays,
      totalStops: t.totalStops,
      totalDollars: t.totalDollars,
      avgStopsPerDay: t.avgStopsPerDay,
      estMiles: t.estMiles,
      estDriveMinutes: t.estDriveMinutes,
      status: t.status,
      approved: t.approved,
      approvedNote: t.approvedNote,
      perStop: t.totalStops ? t.totalDollars / t.totalStops : 0,
      loads: loadsByTech.get(t.techName) ?? [],
      findings: (findingsByTech.get(t.techName) ?? []).map((f) => ({
        id: f.id,
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        question: f.question,
        requiresResponse: f.requiresResponse,
        managerResponse: f.managerResponse,
        status: f.status,
      })),
    }))
    .sort((a, b) => b.totalDollars - a.totalDollars);

  const openRequired = findingRows.filter((f) => f.requiresResponse && f.status !== "answered").length;
  const unapproved = techs.filter((t) => !t.approved).length;
  const gate = {
    techs: techs.length,
    unapproved,
    openFindings: openRequired,
    canSign: month.status !== "signed" && techs.length > 0 && unapproved === 0 && openRequired === 0,
  };

  return {
    month: {
      id: month.id,
      branch,
      periodKey,
      status: month.status,
      signedName: month.signedName,
      signedAt: month.signedAt ? month.signedAt.toISOString() : null,
      creditedAt: month.creditedAt ? month.creditedAt.toISOString() : null,
      creditedByName: month.creditedByName,
      creditNote: month.creditNote,
      loaded: techs.length > 0,
      uploadedAt: upload?.uploadedAt ? upload.uploadedAt.toISOString() : null,
      uploadedBy: upload?.uploadedByName ?? null,
    },
    techs,
    gate,
    totals: {
      stops: techs.reduce((s, t) => s + t.totalStops, 0),
      dollars: techs.reduce((s, t) => s + t.totalDollars, 0),
      miles: techs.reduce((s, t) => s + (t.estMiles ?? 0), 0),
    },
  };
}

/** Per-technician day + stop detail for the map and stop list (fetched on demand). */
export async function getTechDays(routingMonthId: string, techName: string) {
  const stops = await prisma.routeStop.findMany({
    where: { routingMonthId, techName },
    orderBy: [{ date: "asc" }, { seq: "asc" }],
    select: { date: true, seq: true, time: true, floated: true, account: true, service: true, customer: true, address: true, city: true, zip: true, lat: true, lng: true, dollars: true },
  });
  const byDate = new Map<string, typeof stops>();
  for (const s of stops) {
    const key = s.date.toISOString().slice(0, 10);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key)!.push(s);
  }
  return [...byDate.entries()].map(([date, ss]) => ({
    date,
    stops: ss.map((s) => ({
      seq: s.seq,
      time: s.time,
      floated: s.floated,
      account: s.account ?? "",
      svc: s.service ?? "",
      customer: s.customer ?? "",
      addr: s.address ?? "",
      city: s.city ?? "",
      zip: s.zip ?? "",
      lat: s.lat,
      lng: s.lng,
      amt: s.dollars ?? 0,
    })),
  }));
}

/** Lazy, idempotent miss sweep: a branch that has routing LOADED but NOT SIGNED by
 *  the first Friday of the month is recorded as a missed routing approval (keyed to
 *  the inactive "routing-approval" template so it surfaces in the branch banner +
 *  the leadership miss console). Only CEO/HR clear it — same as checklist misses.
 *  Anchored to go-live so no month before the first loaded one is ever missed. */
export async function sweepMissedRouting(now: Date = new Date()): Promise<number> {
  const tmpl = await prisma.checklistTemplate.findUnique({ where: { key: "routing-approval" }, select: { id: true } }).catch(() => null);
  if (!tmpl) return 0;
  const months: string[] = [];
  let d = new Date(Date.UTC(ROUTING_GO_LIVE.getUTCFullYear(), ROUTING_GO_LIVE.getUTCMonth(), 1));
  // Through NEXT month too: a month can fall due before it starts (January 2027 → 12/31).
  const cur = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  while (d <= cur) {
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  let created = 0;
  for (const pk of months) {
    if (now.getTime() < routingDueDate(pk).getTime()) continue; // not due yet
    for (const b of BRANCHES) {
      const rm = await prisma.routingMonth.findUnique({ where: { branch_periodKey: { branch: b.key, periodKey: pk } }, select: { id: true, status: true, creditedAt: true } }).catch(() => null);
      if (!rm || rm.status === "signed" || rm.creditedAt) continue; // signed or credited → not missed
      const techs = await prisma.routeTechMonth.count({ where: { routingMonthId: rm.id } }).catch(() => 0);
      if (techs === 0) continue; // nothing loaded → nothing to miss
      try {
        await prisma.checklistMiss.create({ data: { templateId: tmpl.id, cadence: "monthly", branch: b.key, periodKey: pk, periodLabel: periodLabelOf(pk) } });
        created++;
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e; // ignore idempotent race
      }
    }
  }
  return created;
}

/** Periods (months) that actually have routing loaded for a branch, newest first —
 *  drives the page's month selector and its default. */
export async function listRoutingPeriods(branch: string): Promise<string[]> {
  const months = await prisma.routingMonth.findMany({ where: { branch }, orderBy: { periodKey: "desc" }, select: { id: true, periodKey: true } }).catch(() => []);
  const out: string[] = [];
  for (const m of months) {
    const n = await prisma.routeTechMonth.count({ where: { routingMonthId: m.id } }).catch(() => 0);
    if (n > 0) out.push(m.periodKey);
  }
  return out;
}

/** Compact status for the Manager Checklist / rhythm (does not create the month).
 *  Reflects the most recently LOADED month (routing is reviewed ahead of time), so
 *  the My Branch row shows the month that's actually up for review. */
export async function getRoutingSummary(branch: string, periodKey?: string) {
  const pk = periodKey ?? (await listRoutingPeriods(branch))[0] ?? currentRoutingPeriod();
  const month = await prisma.routingMonth.findUnique({ where: { branch_periodKey: { branch, periodKey: pk } }, select: { status: true, id: true, creditedAt: true, creditedByName: true } }).catch(() => null);
  if (!month) return { exists: false, loaded: false, signed: false, credited: false, creditedByName: null as string | null, status: "open" as string, periodKey: pk, techs: 0, approved: 0 };
  const [techs, approved] = await Promise.all([
    prisma.routeTechMonth.count({ where: { routingMonthId: month.id } }).catch(() => 0),
    prisma.routeTechMonth.count({ where: { routingMonthId: month.id, approved: true } }).catch(() => 0),
  ]);
  const credited = !!month.creditedAt;
  // A leadership credit counts as a completed sign-off everywhere it's read.
  return { exists: true, loaded: techs > 0, signed: month.status === "signed" || credited, credited, creditedByName: month.creditedByName, status: month.status, periodKey: pk, techs, approved };
}

const ROUTING_TEMPLATE_KEY = "routing-approval";

/**
 * Leadership credit: count a branch's monthly routing sign-off as COMPLETE for the
 * manager when they did the work but the month can't be signed yet (e.g. their
 * requested route changes are waiting on the routing department). Records who/
 * when/why on the RoutingMonth (fields an upload never resets), clears any
 * missed-duty strike for that month, and notes it on the manager's personnel file.
 */
export async function creditRoutingMonth(opts: { branch: string; periodKey: string; byName: string; note: string }) {
  const month = await ensureRoutingMonth(opts.branch, opts.periodKey);
  await prisma.routingMonth.update({
    where: { id: month.id },
    data: { creditedAt: new Date(), creditedByName: opts.byName, creditNote: opts.note },
  });
  const tmpl = await prisma.checklistTemplate.findUnique({ where: { key: ROUTING_TEMPLATE_KEY }, select: { id: true } }).catch(() => null);
  let strikesCleared = 0;
  if (tmpl) {
    const r = await prisma.checklistMiss.updateMany({
      where: { templateId: tmpl.id, branch: opts.branch, periodKey: opts.periodKey, status: "open" },
      data: { status: "cleared", clearedByName: opts.byName, clearedAt: new Date(), clearNote: `Routing credited: ${opts.note}` },
    });
    strikesCleared = r.count;
  }
  try {
    const mgr = await prisma.employee.findFirst({ where: { status: "active", branch: opts.branch, role: { contains: "Manager" } }, select: { id: true } });
    if (mgr)
      await prisma.personnelRecord.create({
        data: { employeeId: mgr.id, branch: opts.branch, type: "note", category: "routing-approval", title: `Routing credited as complete — ${opts.periodKey}`, body: `Credited by ${opts.byName}. ${opts.note}`, authorName: opts.byName },
      });
  } catch { /* non-fatal */ }
  return { ok: true as const, strikesCleared };
}

/**
 * Undo a leadership credit: the month goes back to needing a real sign-off, and any
 * missed-duty strike that the credit had cleared is restored (only strikes cleared
 * BY a credit — a strike cleared by HR for another reason stays cleared).
 */
export async function uncreditRoutingMonth(branch: string, periodKey: string) {
  await prisma.routingMonth.updateMany({
    where: { branch, periodKey },
    data: { creditedAt: null, creditedByName: null, creditNote: null },
  });
  const tmpl = await prisma.checklistTemplate.findUnique({ where: { key: ROUTING_TEMPLATE_KEY }, select: { id: true } }).catch(() => null);
  let strikesRestored = 0;
  if (tmpl) {
    const r = await prisma.checklistMiss.updateMany({
      where: { templateId: tmpl.id, branch, periodKey, status: "cleared", clearNote: { startsWith: "Routing credited:" } },
      data: { status: "open", clearedById: null, clearedByName: null, clearedAt: null, clearNote: null },
    });
    strikesRestored = r.count;
  }
  return { ok: true as const, strikesRestored };
}
