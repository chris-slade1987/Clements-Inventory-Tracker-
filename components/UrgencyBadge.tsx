import type { ReactNode } from "react";
import { PRIORITY_LABEL, type Urgency, type UrgencyLevel, type UrgencyPriority } from "@/lib/urgency";

// Deadline urgency — the ONE visual treatment for every dashboard to-do / alert
// that has a due date (COO 2026-12-17). Urgency is encoded with more than color:
// a distinct thin-line icon, a text label ("Due in 28 days", "2 days overdue"),
// and a thin time-elapsed bar. Calm brand green when far off, amber when due soon,
// red ONLY when due today or overdue. Items with no due date stay neutral.
// Brand kit: line icons 24×24 / stroke 1.6 / round caps, semantic colors for
// status only, pills at 999px, no emoji. Pure + server-renderable; also safe to
// import from client components. Grade with `computeUrgency` (lib/urgency.ts).

/** Plain-language level name (for screen readers and the full-label tooltip). */
export const LEVEL_NAME: Record<UrgencyLevel, string> = {
  overdue: "Overdue",
  due_today: "Due today",
  due_soon: "Due soon",
  upcoming: "Coming up",
  on_track: "On track",
  none: "No due date",
  done: "Done",
};

const PILL: Record<UrgencyLevel, string> = {
  overdue: "bg-red-600 text-white",
  due_today: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
  due_soon: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200",
  upcoming: "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200",
  on_track: "bg-brand-50 text-brand-700",
  none: "bg-black/[0.04] text-muted",
  done: "bg-brand-100 text-brand-800",
};

const BAR: Record<UrgencyLevel, string> = {
  overdue: "bg-red-600",
  due_today: "bg-red-600",
  due_soon: "bg-[#E3B23C]", // brand-kit warning
  upcoming: "bg-brand-600",
  on_track: "bg-brand-400",
  none: "bg-transparent",
  done: "bg-brand-500",
};

/** Row accent: a 3px left rule + a faint wash for the pressing levels only. */
const ROW: Record<UrgencyLevel, string> = {
  overdue: "border-l-[3px] border-l-red-600 bg-red-50/70 hover:bg-red-50",
  due_today: "border-l-[3px] border-l-red-500 bg-red-50/40 hover:bg-red-50/70",
  due_soon: "border-l-[3px] border-l-[#E3B23C] bg-amber-50/40 hover:bg-amber-50/70",
  upcoming: "border-l-[3px] border-l-brand-300 hover:bg-black/[0.02]",
  on_track: "border-l-[3px] border-l-transparent hover:bg-black/[0.02]",
  none: "border-l-[3px] border-l-transparent hover:bg-black/[0.02]",
  done: "border-l-[3px] border-l-transparent hover:bg-black/[0.02]",
};

/** Round icon well beside a row's label. */
const WELL: Record<UrgencyLevel, string> = {
  overdue: "bg-red-600 text-white",
  due_today: "bg-red-100 text-red-700",
  due_soon: "bg-amber-100 text-amber-800",
  upcoming: "bg-brand-100 text-brand-700",
  on_track: "bg-brand-50 text-brand-600",
  none: "bg-black/[0.05] text-muted",
  done: "bg-brand-100 text-brand-700",
};

/** Classes for a list row (link) carrying this urgency. */
export function urgencyRowClass(level: UrgencyLevel): string {
  return ROW[level];
}

/** Classes for the round icon well at the start of a row. */
export function urgencyWellClass(level: UrgencyLevel): string {
  return WELL[level];
}

const PATHS: Record<UrgencyLevel, string[]> = {
  // Overdue: warning triangle.
  overdue: ["M12 3.5L21.5 20h-19z", "M12 10v4.5", "M12 17.5v.01"],
  // Due today: alert circle.
  due_today: ["M12 3a9 9 0 100 18 9 9 0 000-18z", "M12 7.5v5.5", "M12 16.5v.01"],
  // Due soon: hourglass.
  due_soon: ["M6.5 3h11M6.5 21h11", "M7.5 3v2.5a4.5 4.5 0 004.5 4.5 4.5 4.5 0 004.5-4.5V3", "M7.5 21v-2.5a4.5 4.5 0 014.5-4.5 4.5 4.5 0 014.5 4.5V21"],
  // Coming up: clock.
  upcoming: ["M12 3a9 9 0 100 18 9 9 0 000-18z", "M12 7.5V12l3 2"],
  // On track: calendar.
  on_track: ["M7 3v3M17 3v3M4 9h16", "M5 5.5h14a1 1 0 011 1V19a1 1 0 01-1 1H5a1 1 0 01-1-1V6.5a1 1 0 011-1z"],
  // No due date: open circle.
  none: ["M12 5a7 7 0 100 14 7 7 0 000-14z"],
  // Done: check.
  done: ["M5 13l4 4L19 7"],
};

export function UrgencyIcon({ level, className = "h-4 w-4" }: { level: UrgencyLevel; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[level].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Icon + short label pill, e.g. [clock] "6 days left", [triangle] "2 days overdue". */
export function UrgencyPill({ u, full = false, className = "" }: { u: Urgency; full?: boolean; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${PILL[u.level]} ${className}`}
      title={`${LEVEL_NAME[u.level]} — ${u.label}`}
    >
      <UrgencyIcon level={u.level} className="h-3.5 w-3.5 shrink-0" />
      <span className="sr-only">{LEVEL_NAME[u.level]}: </span>
      {full ? u.label : u.shortLabel}
    </span>
  );
}

/** Small importance tag ("Required", "High priority"); renders nothing for normal. */
export function PriorityTag({ priority, className = "" }: { priority: UrgencyPriority; className?: string }) {
  const label = PRIORITY_LABEL[priority];
  if (!label) return null;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-brand-200 bg-white px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-brand-800 ${className}`}>
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
      </svg>
      {label}
    </span>
  );
}

/** Thin time-elapsed bar: how much of the window to the deadline has passed. */
export function DueBar({ u, className = "" }: { u: Urgency; className?: string }) {
  if (u.elapsed == null || u.level === "none") return null;
  const pct = Math.round((u.level === "done" ? 1 : u.elapsed) * 100);
  return (
    <span
      role="progressbar"
      aria-label="Time elapsed toward the due date"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={u.label}
      className={`block h-1 w-full overflow-hidden rounded-full bg-black/[0.07] ${className}`}
    >
      <span
        className={`block h-full rounded-full transition-[width] duration-200 ease-in-out motion-reduce:transition-none ${BAR[u.level]}`}
        style={{ width: `${Math.max(pct, 3)}%` }}
      />
    </span>
  );
}

/**
 * The standard deadline line under a to-do's label: pill + priority tag + the
 * due date (or a custom due note) + any extra chips, then the time bar.
 */
export function UrgencyLine({
  u, dueNote, extra, showBar = true, tight = false, className = "",
}: {
  u: Urgency;
  /** Overrides the "by Dec 30" text (e.g. "Director of Field Ops visit"). */
  dueNote?: string | null;
  extra?: ReactNode;
  showBar?: boolean;
  /** Smaller top gap (directly under a single-line title). */
  tight?: boolean;
  className?: string;
}) {
  const auto = !u.dueText || u.level === "due_today" ? null : u.level === "overdue" || u.level === "done" ? `was due ${u.dueText}` : `by ${u.dueText}`;
  const note = dueNote !== undefined ? dueNote : auto;
  return (
    <span className={`${tight ? "mt-1" : "mt-1.5"} block ${className}`}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <UrgencyPill u={u} />
        <PriorityTag priority={u.priority} />
        {note ? <span className="text-[11px] text-muted">{note}</span> : null}
        {extra}
      </span>
      {showBar ? <DueBar u={u} className="mt-1.5 max-w-xs" /> : null}
    </span>
  );
}
