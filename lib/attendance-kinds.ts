// Attendance record kinds (pure, client-safe). "absence" is a call-out (whole
// day(s) missed); the PARTIAL-day kinds are single-day occurrences that don't
// count as absent days, need no medical note and send no notification
// (COO 2026-12-17: add "left work early" and "half day" beside tardies).
export const PARTIAL_KINDS = [
  { code: "tardy", label: "Tardy", action: "Log a tardy", minutesLabel: "Minutes late (optional)", unit: "min late", badge: "bg-violet-100 text-violet-700" },
  { code: "left_early", label: "Left early", action: "Log left early", minutesLabel: "Minutes before the end of the shift (optional)", unit: "min early", badge: "bg-sky-100 text-sky-800" },
  { code: "half_day", label: "Half day", action: "Log a half day", minutesLabel: null, unit: null, badge: "bg-amber-100 text-amber-800" },
] as const;
export type PartialKind = (typeof PARTIAL_KINDS)[number]["code"];
export type AttendanceKind = "absence" | PartialKind;
export const isPartialKind = (k: unknown): k is PartialKind => PARTIAL_KINDS.some((p) => p.code === k);
export const partialKind = (k: string) => PARTIAL_KINDS.find((p) => p.code === k) ?? null;
/** The kinds that record minutes (late / early); a half day doesn't. */
export const kindTakesMinutes = (k: string) => !!partialKind(k)?.minutesLabel;
