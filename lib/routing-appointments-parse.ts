// PURE parser for the PestPac "Appointment List" export (no DB / no server-only
// imports, so it can be unit-tested and reused by the server ingest). Each 4-line
// record carries the scheduled TIME; records with a blank Time Range are "floated".

export type ParsedAppt = {
  route: string;
  techLabel: string; // raw "01 JOSH  Josh Main"
  date: string; // YYYY/MM/DD
  time: string | null; // "06:50 AM-06:55 AM" or null (floated)
  account: string | null;
  customer: string | null;
  service: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  amount: number;
};

const money = (s: string | undefined): number => {
  const n = parseFloat((s ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Short display label from a PestPac tech label: "26 ROB  Rob Segroves" -> "ROB". */
export function shortTechLabel(label: string): string {
  return label.replace(/^\d+\s*/, "").split(/\s{2,}/)[0].trim() || label.trim();
}

/** Split "Vero Beach, FL 32968-1039" -> {city, state, zip}. */
export function splitCityStateZip(v: string | undefined): { city: string | null; state: string | null; zip: string | null } {
  const s = (v ?? "").trim();
  if (!s) return { city: null, state: null, zip: null };
  const comma = s.lastIndexOf(",");
  const city = comma >= 0 ? s.slice(0, comma).trim() : s;
  const rest = comma >= 0 ? s.slice(comma + 1).trim() : "";
  const m = rest.match(/^([A-Za-z]{2})(?:\s+(\S+))?$/);
  return { city: city || null, state: m?.[1] ?? null, zip: m?.[2] ?? null };
}

/** Parse the Appointment List (4-line records) preserving file order. */
export function parseAppointmentSchedule(text: string): ParsedAppt[] {
  const rows = text.split(/\r?\n/).map((l) => l.split("\t"));
  const out: ParsedAppt[] = [];
  for (let i = 0; i < rows.length; i++) {
    const cur = rows[i];
    // The service-date line anchors a record: col0 = "YYYY/MM/DD  Weekday".
    if (!/^\d{4}\/\d{2}\/\d{2}\s/.test(cur[0] ?? "")) continue;
    const prev = rows[i - 1] ?? [];
    const next = rows[i + 1] ?? [];
    const route = (next[5] ?? "").trim();
    const account = (cur[2] ?? "").trim();
    if (!route || !/^\d/.test(account)) continue; // not a real appointment row
    const csz = splitCityStateZip(next[3]);
    const timeRaw = (next[0] ?? "").trim();
    out.push({
      route,
      techLabel: (prev[0] ?? "").trim(),
      date: (cur[0] ?? "").trim().split(/\s+/)[0],
      time: timeRaw || null,
      account,
      customer: (prev[3] ?? "").trim() || null,
      service: (cur[6] ?? "").trim().toUpperCase() || null,
      address: (cur[3] ?? "").trim() || null,
      city: csz.city,
      state: csz.state,
      zip: csz.zip,
      amount: money(prev[1]),
    });
  }
  return out;
}

export function periodLabelOf(periodKey: string): string {
  const [y, m] = periodKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function previewAppointmentSchedule(text: string): {
  ok: boolean; error?: string; periodKey?: string; periodLabel?: string; appts?: number; timed?: number; floated?: number;
} {
  const appts = parseAppointmentSchedule(text);
  if (appts.length === 0) return { ok: false, error: "No appointments found — is this the PestPac Appointment List export?" };
  const dates = appts.map((a) => a.date).filter(Boolean).sort();
  const [y, m] = dates[0].split("/").map(Number);
  const periodKey = `${y}-${String(m).padStart(2, "0")}`;
  return {
    ok: true,
    periodKey,
    periodLabel: periodLabelOf(periodKey),
    appts: appts.length,
    timed: appts.filter((a) => a.time).length,
    floated: appts.filter((a) => !a.time).length,
  };
}

/**
 * The same Appointment List printed to PDF (COO 2026-12-28, January 2027 routing) and read
 * with `pdftotext -layout`. Each record is three printed lines — tech/price/order/customer,
 * date/balance/account/address/service, time/hours/last-serv/city/route — sometimes with a
 * "Location Instructions" block or a page header in between. Converted to the tab layout the
 * export uses, so parseAppointmentSchedule and the ingest stay the single path. PDF dates are
 * MM/DD/YY and times "8:00A-8:45A"; both are normalised to the export's forms.
 */
export function appointmentPdfTextToTsv(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  const csz = /([A-Za-z][A-Za-z .'-]*,\s*[A-Za-z]{2}(?:\s+\d{5}(?:-\d{4})?)?)(?=\s)/;
  const t12 = (t: string) => {
    const m = t.match(/^(\d{1,2}):(\d{2})([AP])?$/);
    if (!m) return t;
    // No A/P ("8:00-10:00"): office hours, so 6–11 are morning and 12–5 afternoon.
    const ap = m[3] ?? (Number(m[1]) >= 6 && Number(m[1]) <= 11 ? "A" : "P");
    return `${m[1].padStart(2, "0")}:${m[2]} ${ap}M`;
  };
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i].match(/^(\d+\s*[A-Z].*?)\s+\$(-?[\d,]+\.\d{2})\s+(\d+)\s+(.*)$/);
    if (!a) continue;
    const b = (lines[i + 1] ?? "").match(/^(\d{2})\/(\d{2})\/(\d{2})\s+([A-Za-z]+day)\s+\$?(-?[\d,]+\.\d{2})\s+(\d+)\s*(.*)$/);
    if (!b) continue;
    let c: RegExpMatchArray | null = null;
    let cLine = "";
    for (let j = i + 2; j < Math.min(lines.length, i + 40); j++) {
      if (/^\d+\s*[A-Z].*?\s+\$-?[\d,]+\.\d{2}\s+\d+\s/.test(lines[j])) break; // next record
      if (/^\s*Location Instructions:/.test(lines[j])) continue;
      const m = lines[j].match(csz);
      if (m && /^\s*(\S+(?: [AP]M)?)?\s+\d{2}:\d{2}\s/.test(lines[j])) { c = m; cLine = lines[j]; break; }
    }
    if (!c) continue;
    const customer = a[4].trim().split(/\s{2,}/)[0] ?? "";
    const rest = b[7].trim().split(/\s{2,}/);
    const address = rest.length > 1 ? rest[0] : rest[0] ?? "";
    const service = rest.length > 1 ? rest[rest.length - 1] : "";
    const time = cLine.match(/^\s*(\d{1,2}:\d{2}[AP]?)-(\d{1,2}:\d{2}[AP]?)\s/);
    const timeText = time ? "" : (cLine.match(/^(\S+(?: [AP]M)?)\s+\d{2}:\d{2}\s/)?.[1] ?? ""); // free text, e.g. "10-11:00 AM"

    const hours = cLine.match(/\s(\d{2}:\d{2})\s/)?.[1] ?? "";
    const last = cLine.match(/\s(\d{2}\/\d{2}\/\d{2})\s/)?.[1] ?? "";
    const after = cLine.slice((c.index ?? 0) + c[0].length);
    const route = after.match(/^\s+(\d+)\b/)?.[1] ?? "";
    out.push([a[1].trim(), a[2], a[3], customer].join("\t"));
    out.push([`20${b[3]}/${b[1]}/${b[2]} ${b[4]}`, b[5], b[6], address, "", "", service].join("\t"));
    out.push([time ? `${t12(time[1])}-${t12(time[2])}` : timeText, hours, last, c[1].trim(), "", route].join("\t"));
  }
  return out.join("\n");
}
