// Branch Command — parsers for the weekly PestPac production reports, pinned to the
// real export formats (tab-separated .xls). PURE + unit-tested. Each returns normalized
// rows that feed lib/branch-production.ts. Join key everywhere is the PestPac account #.
// See docs/BRANCH-COMMAND-REPORTS.md.

export type ReportType = "schedule" | "production" | "appointments" | "unserviced" | "gainloss" | "callback" | "unknown";

/** Auto-detect which PestPac report a file is, from its header title (for multi-file drop). */
export function detectReportType(text: string): ReportType {
  const head = text.slice(0, 600).toLowerCase();
  if (head.includes("technician schedule report")) return "schedule";
  if (head.includes("technician production report")) return "production";
  if (head.includes("appointment list")) return "appointments";
  // A Service Order List run by WORK date (12/01–12/31) is the same set of open service
  // orders as the Appointment List — accepted in its place (COO 2026-12-28). One run by
  // ORDER date lists orders created in the month instead, so it is not accepted.
  if (head.includes("service order list") && isWorkDateRun(text)) return "appointments";
  if (head.includes("uncommitted orders report")) return "unserviced";
  if (head.includes("gain & loss report") || head.includes("gain and loss report")) return "gainloss";
  if (head.includes("call back report") || head.includes("callback report")) return "callback";
  return "unknown";
}

const isoDate = (s: string): string => (s || "").trim().slice(0, 10).replace(/\//g, "-");
const money = (v: string): number => Number(String(v ?? "").replace(/[^0-9.\-]/g, "")) || 0;
const int = (v: string): number => { const n = parseInt(String(v ?? "").replace(/[^0-9\-]/g, ""), 10); return Number.isFinite(n) ? n : 0; };
const routeOf = (tech: string): string => tech.match(/^(\d+)/)?.[1] ?? tech.trim();

export type CompletedService = { account: string; date: string; service: string; dollars: number; techName: string; order?: string; invType?: string };
export type OpenAppt = { account: string; date: string; service: string; route: string; techName: string; dollars: number };
// posted = serviced in the field (has an invoice date) but not yet committed; otherwise still open.
export type UnservicedOrder = { account: string; date: string; service: string; route: string; techName: string; dollars: number; name: string; order?: string; orderType?: string; posted?: boolean };
export type RouteGainLoss = { account: string; service: string; route: string; techName: string; gainsCount: number; gainsValue: number; lossCount: number; lossValue: number; net: number };
export type CallbackRow = { account: string; name: string; city: string; route: string; date: string; serviceCode: string; description: string };

/**
 * Technician Production Report → completed services. Columns (0-indexed after the
 * "Invoice Date" header row): 5 Work Date · 6 Location(account) · 8 Service · 11 Amount · 2 Tech.
 */
export function parseProductionReport(text: string): CompletedService[] {
  const lines = text.split(/\r?\n/);
  const hi = lines.findIndex((l) => l.startsWith("Invoice Date"));
  if (hi === -1) return [];
  const out: CompletedService[] = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const c = lines[i].split("\t");
    if (c.length < 12) continue;
    const account = (c[6] || "").trim();
    if (!/^\d/.test(account)) continue;
    out.push({ account, date: isoDate(c[5]), service: (c[8] || "").trim().toUpperCase(), dollars: money(c[11]), techName: (c[2] || "").trim(), order: (c[4] || "").trim(), invType: (c[3] || "").trim().toUpperCase() });
  }
  return out;
}

/**
 * Appointment List (open appointments ahead) → 4-line records. The service-date line
 * (col0 = "YYYY/MM/DD Weekday") carries 2 Location(account) · 6 Service Type; the tech +
 * price are the line ABOVE (col0 tech, col1 price); the route is the line BELOW (col5).
 */
export function parseAppointmentList(text: string): OpenAppt[] {
  if (/service order list/i.test(text.slice(0, 600))) return parseServiceOrderList(text);
  const lines = text.split(/\r?\n/);
  const out: OpenAppt[] = [];
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i].split("\t");
    if (!/^\d{4}\/\d{2}\/\d{2}\s/.test(c[0] || "")) continue;
    const account = (c[2] || "").trim();
    if (!/^\d/.test(account)) continue;
    const prev = (lines[i - 1] || "").split("\t");
    const next = (lines[i + 1] || "").split("\t");
    out.push({
      account, date: isoDate(c[0]), service: (c[6] || "").trim().toUpperCase(),
      route: (next[5] || "").trim(), techName: (prev[0] || "").trim(), dollars: money(prev[1]),
    });
  }
  return out;
}

/** True when a Service Order List was run with a Start Work Date (not "[All]"). */
function isWorkDateRun(text: string): boolean {
  const m = text.slice(0, 1500).match(/Start Work Date:\s*\t?\s*([^\t\r\n]*)/i);
  return !!m && /\d{4}\/\d{2}\/\d{2}/.test(m[1]);
}

/**
 * Service Order List (by work date) → open service orders. Data rows start with the
 * Location (account): 0 Location · 2 Name · 4 Order · 5 Service · 6 Tech 1 ("07 STEVE")
 * · 7 Order Date · 8 Work Date · 9 Total. Rows without a work date are skipped.
 */
export function parseServiceOrderList(text: string): OpenAppt[] {
  const out: OpenAppt[] = [];
  for (const line of text.split(/\r?\n/)) {
    const c = line.split("\t");
    const account = (c[0] || "").trim();
    if (!/^\d+$/.test(account) || !/^\d{4}\/\d{2}\/\d{2}/.test((c[8] || "").trim())) continue;
    const tech = (c[6] || "").trim();
    out.push({ account, date: isoDate(c[8]), service: (c[5] || "").trim().toUpperCase(), route: tech ? routeOf(tech) : "", techName: tech, dollars: money(c[9]) });
  }
  return out;
}

/**
 * Unserviced / Uncommitted Orders Report → outstanding orders. Data rows start with a
 * numeric Order #: 0 Order · 1 Location(account) · 2 Name · 3 Work Date · 7 Technician ·
 * 9 Service Total · 10 Service. "Totals ..." lines are skipped (non-numeric col0).
 */
/**
 * True when the Uncommitted Orders Report was run with "Include Unposted" — every December
 * order still open, not only the serviced-but-uncommitted ones (COO 2026-12-28: a run
 * without it listed 59 orders against PestPac's 280 unserviced).
 */
export function uncommittedIncludesUnposted(text: string): boolean {
  return /include unposted/i.test(text.slice(0, 2500));
}

export function parseUnservicedReport(text: string): UnservicedOrder[] {
  const lines = text.split(/\r?\n/);
  const out: UnservicedOrder[] = [];
  for (const line of lines) {
    const c = line.split("\t");
    if (!/^\d+$/.test((c[0] || "").trim())) continue; // order #
    const account = (c[1] || "").trim();
    if (!/^\d/.test(account)) continue;
    const date = isoDate(c[3] || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const tech = (c[7] || "").trim();
    out.push({
      account, date, service: (c[10] || "").trim().toUpperCase(), route: routeOf(tech), techName: tech, dollars: money(c[9]), name: (c[2] || "").trim(),
      order: (c[0] || "").trim(), orderType: (c[8] || "").trim(), posted: /\d{4}\/\d{2}\/\d{2}/.test(c[6] || ""),
    });
  }
  return out;
}

/**
 * Gain & Loss Report → per-account route changes (gains = new starts, losses =
 * cancellations) with net value. Grouped by "Tech 1: .." then "Route: ..". Account
 * data rows: 0 Location · 1 Service · 2 Gains Count · 3 Gains Value · 4 Loss Count ·
 * 5 Loss Value · 8 Net. "Totals .." lines skipped. These are route-size moves, NOT sales.
 */
export function parseGainLossReport(text: string): RouteGainLoss[] {
  const lines = text.split(/\r?\n/);
  // Two PestPac layouts: sorted by Route ("Route: 26" headings) or sorted by Tech 1
  // ("Tech 1: 26 ROB" headings only, COO 11/23 export). With no Route heading the
  // route is the tech number — in PestPac the tech # IS the route # (same as the
  // schedule's "01 JOSH" → route "01"), so cancellations still join to the route.
  let route = "";
  let tech = "";
  const out: RouteGainLoss[] = [];
  for (const line of lines) {
    const c = line.split("\t");
    const col0 = (c[0] || "").trim();
    if (/^Tech 1:/i.test(col0)) { tech = col0.replace(/^Tech 1:\s*/i, "").trim(); continue; }
    if (/^Route:/i.test(col0)) { route = col0.replace(/^Route:\s*/i, "").trim(); continue; }
    if (/^Totals/i.test(col0)) continue;
    if (!/^\d/.test(col0)) continue; // account rows start with a digit
    out.push({
      account: col0, service: (c[1] || "").trim().toUpperCase(), route: route || (tech ? routeOf(tech) : ""), techName: tech,
      gainsCount: int(c[2]), gainsValue: money(c[3]), lossCount: int(c[4]), lossValue: money(c[5]), net: money(c[8]),
    });
  }
  return out;
}

/**
 * Call Back Report → re-service / callback events (quality + at-risk accounts). Data
 * rows: 0 Location(account) · 1 Name · 2 City · 3 Route · 4 Work Date · 5 Service Code ·
 * 6 Description. Group/"Totals ..."/header lines are skipped (no account+date).
 */
export function parseCallbackReport(text: string): CallbackRow[] {
  const lines = text.split(/\r?\n/);
  const out: CallbackRow[] = [];
  for (const line of lines) {
    const c = line.split("\t");
    const account = (c[0] || "").trim();
    if (!/^\d/.test(account)) continue;
    const date = isoDate(c[4] || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    out.push({ account, name: (c[1] || "").trim(), city: (c[2] || "").trim(), route: (c[3] || "").trim(), date, serviceCode: (c[5] || "").trim().toUpperCase(), description: (c[6] || "").trim() });
  }
  return out;
}
