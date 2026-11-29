// ---------------------------------------------------------------------------
// Weekly Sales Director agenda — PURE calculations (no Prisma, no server-only),
// unit-tested in lib/sales-agenda-calc.test.ts. lib/sales-agenda.ts feeds these
// with SalesLead (SmarterLaunch) rows, the advisors' goal sheets / Focus Plans and
// the goal-sheet funnel, then freezes the results as JSON on the agenda.
// Metric sources + definitions: docs/SALES-AGENDA.md.
// ---------------------------------------------------------------------------

const TZ = "America/New_York";
const DAY = 864e5;

// ---- Time (America/New_York) ------------------------------------------------

type EtParts = { y: number; m: number; d: number; h: number; mi: number; wd: number };

/** Wall-clock parts of an instant in Eastern Time. wd: 0 = Sunday … 4 = Thursday. */
export function etParts(at: Date): EtParts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(at)) p[x.type] = x.value;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, wd };
}

/** The UTC instant of an Eastern wall-clock time (DST-correct). */
export function etWallToUtc(y: number, m: number, d: number, h = 0, mi = 0): Date {
  let guess = Date.UTC(y, m - 1, d, h + 5, mi); // EST first guess
  for (let i = 0; i < 3; i++) {
    const p = etParts(new Date(guess));
    const diff = Date.UTC(y, m - 1, d, h, mi) - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

const keyOf = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Snapshot hour (ET). No established Thursday reporting time exists → 7:00 AM. */
export const CUTOFF_HOUR_ET = 7;

/** Cutoff instant for a week key ("YYYY-MM-DD", a Thursday). */
export function cutoffForWeek(weekKey: string): Date {
  const [y, m, d] = weekKey.split("-").map(Number);
  return etWallToUtc(y, m, d, CUTOFF_HOUR_ET, 0);
}

/** Week key of the most recent Thursday cutoff at or before `now`. */
export function currentWeekKey(now: Date = new Date()): string {
  const p = etParts(now);
  let back = (p.wd - 4 + 7) % 7; // days since Thursday
  if (back === 0 && (p.h < CUTOFF_HOUR_ET)) back = 7; // Thursday before 7 AM → last week's
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d - back));
  return keyOf(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate());
}

/** "YYYY-MM-DD" shifted by whole days (calendar arithmetic). */
export function shiftWeekKey(weekKey: string, days: number): string {
  const [y, m, d] = weekKey.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export type AgendaWindows = {
  weekKey: string;
  cutoffAt: Date;
  monthStartAt: Date; // midnight ET on the 1st of the cutoff's month
  monthEndAt: Date; // midnight ET on the 1st of the next month (exclusive)
  periodKey: string; // "YYYY-MM"
  priorCutoffAt: Date; // the previous Thursday's cutoff
  weekCrossesMonth: boolean; // the since-last-snapshot window spans two months
  daysInMonth: number;
};

export function agendaWindows(weekKey: string, priorCutoffOverride?: Date | null): AgendaWindows {
  const cutoffAt = cutoffForWeek(weekKey);
  const p = etParts(cutoffAt);
  const monthStartAt = etWallToUtc(p.y, p.m, 1, 0, 0);
  const nm = p.m === 12 ? { y: p.y + 1, m: 1 } : { y: p.y, m: p.m + 1 };
  const monthEndAt = etWallToUtc(nm.y, nm.m, 1, 0, 0);
  const priorCutoffAt = priorCutoffOverride ?? cutoffForWeek(shiftWeekKey(weekKey, -7));
  const pp = etParts(priorCutoffAt);
  return {
    weekKey, cutoffAt, monthStartAt, monthEndAt,
    periodKey: `${p.y}-${String(p.m).padStart(2, "0")}`,
    priorCutoffAt,
    weekCrossesMonth: pp.y !== p.y || pp.m !== p.m,
    daysInMonth: new Date(Date.UTC(p.y, p.m, 0)).getUTCDate(),
  };
}

// ---- Measured values: a real 0 is never confused with "not tracked" ---------

/** ok = measured (0 is a real zero) · untracked = no data source / not captured ·
 *  notarget = the game plan didn't set this target. */
export type MV = { v: number | null; s: "ok" | "untracked" | "notarget"; note?: string };
export const ok = (v: number): MV => ({ v, s: "ok" });
export const untracked = (note?: string): MV => ({ v: null, s: "untracked", ...(note ? { note } : {}) });
export const noTarget = (): MV => ({ v: null, s: "notarget" });

// ---- Deals ------------------------------------------------------------------

export type DealIn = {
  id: string;
  externalId: string | null;
  advisorEmployeeId: string | null;
  advisorName: string | null;
  stage: string; // lead | proposal | closed | lost
  value: number; // Canopy's official proposal value (SalesLead.value)
  oneTimeValue: number | null;
  recurringAnnualValue: number | null;
  createdAt: Date;
  wonAt: Date | null;
  sourceUpdatedAt: Date | null;
  expiresAt: Date | null;
  channel: string;
  provided: boolean;
  customer: string | null;
};

/** One row per SmarterLaunch proposal: drops repeats of the same externalId
 *  (keeps the most recently updated), so a deal synced twice counts once. */
export function dedupeDeals(rows: DealIn[]): DealIn[] {
  const by = new Map<string, DealIn>();
  for (const r of rows) {
    const k = r.externalId ?? `row:${r.id}`;
    const prev = by.get(k);
    const t = (x: DealIn) => (x.sourceUpdatedAt ?? x.createdAt).getTime();
    if (!prev || t(r) >= t(prev)) by.set(k, r);
  }
  return [...by.values()];
}

export type WonDateBasis = "won_at" | "updated_at" | "created_at";

/** When a won deal was won: signed date, else the last status change, else created. */
export function wonDate(d: DealIn): { at: Date; basis: WonDateBasis } | null {
  if (d.stage !== "closed") return null;
  if (d.wonAt) return { at: d.wonAt, basis: "won_at" };
  if (d.sourceUpdatedAt) return { at: d.sourceUpdatedAt, basis: "updated_at" };
  return { at: d.createdAt, basis: "created_at" };
}
function lostDate(d: DealIn): Date | null {
  return d.stage === "lost" ? d.sourceUpdatedAt ?? d.createdAt : null;
}
const inWin = (t: Date | null, start: Date, end: Date) => !!t && t.getTime() >= start.getTime() && t.getTime() <= end.getTime();
const inWinExclStart = (t: Date | null, start: Date, end: Date) => !!t && t.getTime() > start.getTime() && t.getTime() <= end.getTime();

// ---- Deal-value statistics (same eligible set for every figure) -------------

export type DealStats = {
  n: number;
  total: number;
  mean: number | null;
  median: number | null;
  largest: { id: string; value: number; customer: string | null } | null;
  largestShare: number | null; // largest ÷ total
  meanExLargest: number | null; // only when n ≥ 2 (diagnostic; never replaces the mean)
};

export function dealStats(deals: { id: string; value: number; customer?: string | null }[]): DealStats {
  const n = deals.length;
  const total = round2(deals.reduce((s, d) => s + d.value, 0));
  if (n === 0) return { n: 0, total: 0, mean: null, median: null, largest: null, largestShare: null, meanExLargest: null };
  const sorted = [...deals].sort((a, b) => a.value - b.value);
  const mid = Math.floor(n / 2);
  const median = n % 2 ? sorted[mid].value : (sorted[mid - 1].value + sorted[mid].value) / 2;
  const big = sorted[n - 1];
  return {
    n,
    total,
    mean: round2(total / n),
    median: round2(median),
    largest: { id: big.id, value: big.value, customer: big.customer ?? null },
    largestShare: total > 0 ? big.value / total : null,
    meanExLargest: n >= 2 ? round2((total - big.value) / (n - 1)) : null,
  };
}

function round2(n: number) { return Math.round(n * 100) / 100; }

// ---- Per-rep deal metrics ---------------------------------------------------

export type ChannelRow = { channel: string; leads: number; wins: number; booked: number };

export type RepDealMetrics = {
  leadsRun: number; // proposals created in the month window
  cohortWins: number; // of those leads, how many are won (lead-board close-rate numerator)
  closeRate: number | null; // cohortWins ÷ leadsRun (Canopy lead-source definition)
  wins: number; // deals won in the month window (by won date)
  losses: number; // deals lost in the month window
  booked: DealStats; // won deals, official value
  recurringAnnual: MV; // Σ annualized recurring $ of won deals (untracked when not captured)
  oneTime: MV; // Σ one-time $ of won deals
  wonDateFallbacks: number; // won deals dated by a fallback (no signed date captured)
  byChannel: ChannelRow[];
  selfGenerated: { leads: number; wins: number; booked: number };
  week: { leads: number; wins: number; booked: number; losses: number };
  pipeline: { count: number; value: number; medianAgeDays: number | null; oldestAgeDays: number | null; expired: number; expiryTracked: number };
  wonDeals: { id: string; externalId: string | null; customer: string | null; value: number; recurringAnnualValue: number | null; oneTimeValue: number | null; wonAt: string; basis: WonDateBasis; channel: string }[];
};

export function repDealMetrics(deals: DealIn[], w: AgendaWindows): RepDealMetrics {
  const start = w.monthStartAt, end = w.cutoffAt;
  const leads = deals.filter((d) => inWin(d.createdAt, start, end));
  const cohortWins = leads.filter((d) => d.stage === "closed").length;

  const won = deals
    .map((d) => ({ d, wd: wonDate(d) }))
    .filter((x) => x.wd && inWin(x.wd.at, start, end)) as { d: DealIn; wd: { at: Date; basis: WonDateBasis } }[];
  const lost = deals.filter((d) => inWin(lostDate(d), start, end));

  const recurringCaptured = won.filter((x) => x.d.recurringAnnualValue != null);
  const oneTimeCaptured = won.filter((x) => x.d.oneTimeValue != null);
  const partial = (captured: number) => (captured < won.length ? `${captured} of ${won.length} won deals have this amount captured` : undefined);
  const recurringAnnual: MV = won.length === 0
    ? ok(0)
    : recurringCaptured.length === 0
      ? untracked("SmarterLaunch hasn't sent annual recurring revenue for these deals")
      : { ...ok(round2(recurringCaptured.reduce((s, x) => s + (x.d.recurringAnnualValue ?? 0), 0))), ...(partial(recurringCaptured.length) ? { note: partial(recurringCaptured.length) } : {}) };
  const oneTime: MV = won.length === 0
    ? ok(0)
    : oneTimeCaptured.length === 0
      ? untracked("SmarterLaunch hasn't sent the one-time (initial) amount for these deals")
      : { ...ok(round2(oneTimeCaptured.reduce((s, x) => s + (x.d.oneTimeValue ?? 0), 0))), ...(partial(oneTimeCaptured.length) ? { note: partial(oneTimeCaptured.length) } : {}) };

  const ch = new Map<string, ChannelRow>();
  const row = (c: string) => { if (!ch.has(c)) ch.set(c, { channel: c, leads: 0, wins: 0, booked: 0 }); return ch.get(c)!; };
  for (const d of leads) row(d.channel).leads++;
  for (const x of won) { const r = row(x.d.channel); r.wins++; r.booked = round2(r.booked + x.d.value); }

  const self = { leads: leads.filter((d) => !d.provided).length, wins: won.filter((x) => !x.d.provided).length, booked: round2(won.filter((x) => !x.d.provided).reduce((s, x) => s + x.d.value, 0)) };

  const ws = w.priorCutoffAt;
  const weekWon = deals.filter((d) => { const x = wonDate(d); return !!x && inWinExclStart(x.at, ws, end); });
  const week = {
    leads: deals.filter((d) => inWinExclStart(d.createdAt, ws, end)).length,
    wins: weekWon.length,
    booked: round2(weekWon.reduce((s, d) => s + d.value, 0)),
    losses: deals.filter((d) => inWinExclStart(lostDate(d), ws, end)).length,
  };

  const open = deals.filter((d) => (d.stage === "lead" || d.stage === "proposal") && d.createdAt.getTime() <= end.getTime());
  const ages = open.map((d) => Math.max(0, Math.floor((end.getTime() - d.createdAt.getTime()) / DAY))).sort((a, b) => a - b);
  const pipeline = {
    count: open.length,
    value: round2(open.reduce((s, d) => s + d.value, 0)),
    medianAgeDays: ages.length ? (ages.length % 2 ? ages[(ages.length - 1) / 2] : Math.round((ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2)) : null,
    oldestAgeDays: ages.length ? ages[ages.length - 1] : null,
    expired: open.filter((d) => d.expiresAt && d.expiresAt.getTime() < end.getTime()).length,
    expiryTracked: open.filter((d) => d.expiresAt).length,
  };

  return {
    leadsRun: leads.length,
    cohortWins,
    closeRate: leads.length > 0 ? cohortWins / leads.length : null,
    wins: won.length,
    losses: lost.length,
    booked: dealStats(won.map((x) => ({ id: x.d.id, value: x.d.value, customer: x.d.customer }))),
    recurringAnnual,
    oneTime,
    wonDateFallbacks: won.filter((x) => x.wd.basis !== "won_at").length,
    byChannel: [...ch.values()].sort((a, b) => b.booked - a.booked || b.leads - a.leads),
    selfGenerated: self,
    week,
    pipeline,
    wonDeals: won
      .sort((a, b) => b.d.value - a.d.value)
      .map((x) => ({ id: x.d.id, externalId: x.d.externalId, customer: x.d.customer, value: x.d.value, recurringAnnualValue: x.d.recurringAnnualValue, oneTimeValue: x.d.oneTimeValue, wonAt: x.wd.at.toISOString(), basis: x.wd.basis, channel: x.d.channel })),
  };
}

/** Team totals from the underlying counts/values — rates and averages are
 *  recomputed from pooled sums, never averaged across reps. */
export function teamRollup(reps: RepDealMetrics[]) {
  const sum = (f: (r: RepDealMetrics) => number) => reps.reduce((s, r) => s + f(r), 0);
  const allWon = reps.flatMap((r) => r.wonDeals.map((d) => ({ id: d.id, value: d.value, customer: d.customer })));
  const leadsRun = sum((r) => r.leadsRun), cohortWins = sum((r) => r.cohortWins);
  return {
    leadsRun, cohortWins,
    closeRate: leadsRun > 0 ? cohortWins / leadsRun : null,
    wins: sum((r) => r.wins), losses: sum((r) => r.losses),
    booked: dealStats(allWon),
    week: { leads: sum((r) => r.week.leads), wins: sum((r) => r.week.wins), booked: round2(sum((r) => r.week.booked)), losses: sum((r) => r.week.losses) },
    pipeline: { count: sum((r) => r.pipeline.count), value: round2(sum((r) => r.pipeline.value)) },
  };
}

/** Won deals in the prior snapshot that are no longer won now (reversals). */
export function reversedSince(priorWonIds: string[], currentDeals: DealIn[]): string[] {
  const byId = new Map(currentDeals.map((d) => [d.id, d]));
  return priorWonIds.filter((id) => { const d = byId.get(id); return !d || d.stage !== "closed"; });
}

/** Target vs month-to-date actual vs remaining gap. */
export function goalLine(target: number | null, actual: MV): { target: MV; actual: MV; gap: MV; pct: number | null } {
  if (target == null || target <= 0) return { target: noTarget(), actual, gap: noTarget(), pct: null };
  if (actual.s !== "ok" || actual.v == null) return { target: ok(target), actual, gap: untracked(), pct: null };
  return { target: ok(target), actual, gap: ok(Math.max(0, round2(target - actual.v))), pct: actual.v / target };
}
