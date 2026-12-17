// Deadline urgency for dashboard to-dos and alerts (COO 2026-12-17).
//
// "The alert/notification users see on their dashboard is a bit generic … if it's
// the 2nd day of the month and inspections are due on the 30th, the interface
// should reflect the urgency or non-urgency of the task. Use this globally."
//
// This module is PURE (no Prisma, no React) so every surface — the manager
// worklist, the Employee Hub, the role command centers and Canopy — computes the
// same level from the same inputs. It never decides WHAT is due (that stays with
// each workflow's own business logic); it only grades HOW urgent a known due date
// is today, for display and sorting.
//
// Day boundaries are America/New_York (all four branches are in Florida), the same
// zone `lib/date.ts` uses. Two kinds of due values exist in the codebase and both
// are read correctly:
//   · date-only values stored at UTC midnight (`endOfMonth()`, most `@db` due
//     dates, "YYYY-MM-DD" strings) — the UTC calendar date IS the due day, which
//     is how those pages already print them (`timeZone: "UTC"`);
//   · real instants (e.g. "Sun Dec 20 11:59 PM ET" = 04:59:59Z on the 21st,
//     `routingDueDate()`'s 23:59:59Z) — read on the Eastern-Time calendar.
// Run the tests: npx tsx --test lib/urgency.test.ts

const ET_ZONE = "America/New_York";
const DAY_MS = 86_400_000;

/** Most → least urgent. `none` = open with no deadline (neutral, never red). */
export type UrgencyLevel = "overdue" | "due_today" | "due_soon" | "upcoming" | "on_track" | "none" | "done";

/** Optional importance tag shown beside the deadline. "normal" shows no tag. */
export type UrgencyPriority = "required" | "high" | "normal";

export const PRIORITY_LABEL: Record<UrgencyPriority, string | null> = {
  required: "Required",
  high: "High priority",
  normal: null,
};

export type Urgency = {
  level: UrgencyLevel;
  /** Whole ET calendar days from today to the due day (today 0, tomorrow 1,
   *  yesterday -1). null when there's no due date. */
  daysLeft: number | null;
  /** Full human label, e.g. "Due in 28 days · Dec 30", "Due tomorrow · Fri, Dec 18",
   *  "2 days overdue · Dec 15", "No due date", "Done". */
  label: string;
  /** Compact form for a pill, e.g. "28 days left", "Due tomorrow", "2 days overdue". */
  shortLabel: string;
  /** The due day as text ("Dec 30", "Fri, Dec 18"), or null. */
  dueText: string | null;
  /** Fraction (0–1) of the window already elapsed — drives the thin time bar.
   *  Overdue → 1. null when there's no due date. */
  elapsed: number | null;
  /** True when no window start was given, so `elapsed` uses the default horizon. */
  windowInferred: boolean;
  priority: UrgencyPriority;
  /** Sort key — lower is more urgent. Use `compareUrgency` for lists. */
  rank: number;
};

export type UrgencyInput = {
  /** The deadline. Date, ISO string, "YYYY-MM-DD", or null/undefined for none. */
  due: Date | string | null | undefined;
  /** "Today". Defaults to the current instant. */
  now?: Date;
  /** Start of the window (e.g. the 1st of the month for a monthly duty). Used for
   *  the elapsed fraction and the "last 20% of the window" rule. */
  start?: Date | string | null;
  priority?: UrgencyPriority;
  /** Completed items grade as `done` regardless of date. */
  done?: boolean;
  /** Days-left at or below which an item is "due soon" (default 3; +2 for high/required). */
  soonDays?: number;
  /** Days-left at or below which an item is "upcoming" (default 7). */
  upcomingDays?: number;
  /** Horizon (days) for the elapsed bar when no `start` is given (default 30). */
  defaultWindowDays?: number;
};

const LEVEL_ORDER: Record<UrgencyLevel, number> = {
  overdue: 0,
  due_today: 1,
  due_soon: 2,
  upcoming: 3,
  on_track: 4,
  none: 5,
  done: 6,
};
const PRIORITY_ORDER: Record<UrgencyPriority, number> = { required: 0, high: 1, normal: 2 };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A calendar day as a UTC-midnight epoch (ms) — arithmetic-safe, zone-free. */
type DayStamp = number;

function etDayOf(d: Date): DayStamp {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ET_ZONE, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

/**
 * The calendar day a due value names. Date-only values (UTC midnight, or a bare
 * "YYYY-MM-DD") keep their UTC date; real instants are read in Eastern Time.
 * Returns null for missing/invalid input.
 */
export function dueDayOf(v: Date | string | null | undefined): DayStamp | null {
  if (v == null || v === "") return null;
  if (typeof v === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }
  const d = typeof v === "string" ? new Date(v) : v;
  if (isNaN(d.getTime())) return null;
  const dateOnly = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  return dateOnly ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : etDayOf(d);
}

/** "Dec 30" — with the weekday when it's within a week ("Fri, Dec 18") and the
 *  year when it's far from today. */
function formatDay(day: DayStamp, daysLeft: number, todayYear: number): string {
  const d = new Date(day);
  const base = `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
  const withYear = d.getUTCFullYear() !== todayYear && Math.abs(daysLeft) > 60 ? `${base}, ${d.getUTCFullYear()}` : base;
  return daysLeft >= 0 && daysLeft <= 6 ? `${WD[d.getUTCDay()]}, ${withYear}` : withYear;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Grade a deadline against today. Pure and deterministic given `now`. */
export function computeUrgency(input: UrgencyInput): Urgency {
  const now = input.now ?? new Date();
  const priority = input.priority ?? "normal";
  const today = etDayOf(now);
  const todayYear = new Date(today).getUTCFullYear();
  const dueDay = dueDayOf(input.due);
  const startDay = dueDayOf(input.start ?? null);

  const prioRank = PRIORITY_ORDER[priority];

  if (dueDay == null) {
    const level: UrgencyLevel = input.done ? "done" : "none";
    return {
      level, daysLeft: null,
      label: input.done ? "Done" : "No due date",
      shortLabel: input.done ? "Done" : "Open",
      dueText: null, elapsed: null, windowInferred: true, priority,
      rank: LEVEL_ORDER[level] * 100_000 + prioRank,
    };
  }

  const daysLeft = Math.round((dueDay - today) / DAY_MS);
  const dueText = formatDay(dueDay, daysLeft, todayYear);

  // Elapsed fraction of the window [start, due].
  const windowInferred = startDay == null || startDay >= dueDay;
  const windowDays = windowInferred ? Math.max(1, input.defaultWindowDays ?? 30) : Math.round((dueDay - startDay!) / DAY_MS);
  const elapsed = daysLeft < 0 ? 1 : clamp01(1 - daysLeft / windowDays);

  const bump = priority === "normal" ? 0 : 2;
  const soonDays = (input.soonDays ?? 3) + bump;
  const upcomingDays = Math.max(soonDays, input.upcomingDays ?? 7);

  let level: UrgencyLevel;
  if (input.done) level = "done";
  else if (daysLeft < 0) level = "overdue";
  else if (daysLeft === 0) level = "due_today";
  // "Due soon": a few days out, OR the last ~20% of a real (given) window.
  else if (daysLeft <= soonDays || (!windowInferred && elapsed >= 0.8)) level = "due_soon";
  else if (daysLeft <= upcomingDays || (!windowInferred && elapsed >= 0.5)) level = "upcoming";
  else level = "on_track";

  let label: string;
  let shortLabel: string;
  if (level === "done") {
    label = `Done · was due ${dueText}`;
    shortLabel = "Done";
  } else if (daysLeft < 0) {
    label = `${plural(-daysLeft, "day")} overdue · ${dueText}`;
    shortLabel = `${plural(-daysLeft, "day")} overdue`;
  } else if (daysLeft === 0) {
    label = `Due today · ${dueText}`;
    shortLabel = "Due today";
  } else if (daysLeft === 1) {
    label = `Due tomorrow · ${dueText}`;
    shortLabel = "Due tomorrow";
  } else {
    label = `Due in ${plural(daysLeft, "day")} · ${dueText}`;
    shortLabel = `${plural(daysLeft, "day")} left`;
  }

  // Within a level: sooner due first (overdue: most overdue first), then priority.
  const dayKey = Math.max(-9_999, Math.min(9_999, daysLeft)) + 10_000; // 1..19_999
  return {
    level, daysLeft, label, shortLabel, dueText, elapsed, windowInferred, priority,
    rank: LEVEL_ORDER[level] * 100_000 + dayKey * 4 + prioRank,
  };
}

/** Sort comparator: overdue → due today → due soon → upcoming → on track → no date → done. */
export function compareUrgency(a: Pick<Urgency, "rank">, b: Pick<Urgency, "rank">): number {
  return a.rank - b.rank;
}

/** Is this level one that needs action now (drives row emphasis and counts)? */
export function isPressing(level: UrgencyLevel): boolean {
  return level === "overdue" || level === "due_today" || level === "due_soon";
}

/**
 * Urgency for an alert that carries a workflow SEVERITY and maybe a due date
 * (the unified needs-attention items). With a date, the deadline drives the
 * level and label; the severity can only RAISE it (warning → at least "coming
 * up", critical → at least "due soon") so a workflow's own lead-time rule (e.g. a
 * license inside its renewal window) is never shown calmer than it meant.
 * Without a date the level is "none" (neutral) and the severity only orders the
 * list: critical sits just after due-today, warning just after due-soon.
 */
export function attentionUrgency(
  item: { dueDate?: Date | string | null; severity: "critical" | "warning" | "info" },
  now: Date = new Date(),
): Urgency {
  // Critical items get the wider "due soon" window of a high-priority task, but no
  // visible priority tag — the workflow severity already speaks for itself.
  const graded = computeUrgency({ due: item.dueDate ?? null, now, priority: item.severity === "critical" ? "high" : "normal" });
  const u: Urgency = { ...graded, priority: "normal" };
  if (u.level === "none") {
    const base = item.severity === "critical" ? LEVEL_ORDER.due_today : item.severity === "warning" ? LEVEL_ORDER.due_soon : LEVEL_ORDER.none;
    return { ...u, rank: base * 100_000 + 99_999 - (item.severity === "info" ? 99_999 : 0) };
  }
  const floor: UrgencyLevel | null = item.severity === "critical" ? "due_soon" : item.severity === "warning" ? "upcoming" : null;
  if (floor && LEVEL_ORDER[u.level] > LEVEL_ORDER[floor] && u.level !== "done") {
    const daysKey = (u.daysLeft ?? 0) + 10_000;
    return { ...u, level: floor, rank: LEVEL_ORDER[floor] * 100_000 + daysKey * 4 + PRIORITY_ORDER[u.priority] };
  }
  return u;
}

/** The ET calendar day `now` falls on, as a UTC-midnight Date — handy as a
 *  window start ("1st of this month" = startOfEtMonth(now)). */
export function startOfEtMonth(now: Date = new Date()): Date {
  const t = new Date(etDayOf(now));
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
}
