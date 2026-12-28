import "server-only";
import { prisma } from "@/lib/prisma";
import { ingestAppointmentSchedule } from "@/lib/routing-appointments";

// Runtime loader for the committed PestPac Appointment List (the per-day timed route
// schedule). The build-time deploy seed doesn't reliably reach the live DB, so this
// heals the month in on first authenticated load, reusing the SAME ingest the upload
// endpoint uses. Revisioned (Setting `routing_appts_rev:<period>`): a bumped revision
// re-ingests (replace); an unchanged one is a no-op fast-path. Heavy but once; non-fatal.

let _ran = false;

// Months carried (oldest first). January 2027 (COO 2026-12-28): the four branch Appointment
// Lists printed to PDF, converted by appointmentPdfTextToTsv and committed as one file so the
// ingest sees every branch at once (Vero's list carries 7 Stuart route-211 stops).
const MONTHS = [
  () => import("@/prisma/data/appointments-2026-11.json"),
  () => import("@/prisma/data/appointments-2027-01.json"),
];

export async function ensureRoutingAppointments(): Promise<void> {
  if (_ran) return;
  let allOk = true;
  for (const load of MONTHS) {
    try {
      const data = (await load()).default as { revision?: number; periodKey: string; source?: string; text: string };
      const rev = String(data.revision ?? 1);
      const markerKey = `routing_appts_rev:${data.periodKey}`;
      const marker = await prisma.setting.findUnique({ where: { key: markerKey } });
      if (marker?.value === rev) continue;

      const res = await ingestAppointmentSchedule({
        text: data.text,
        fileName: data.source ?? `Appointment List (${data.periodKey})`,
        uploadedByName: "Chris Slade",
      });
      if (res.ok) {
        await prisma.setting.upsert({ where: { key: markerKey }, update: { value: rev }, create: { key: markerKey, value: rev } });
        console.log(`ensureRoutingAppointments: loaded ${data.periodKey} —`, JSON.stringify(res.months));
      } else allOk = false; // leave the marker so a later load retries
    } catch (e) {
      allOk = false;
      console.error("ensureRoutingAppointments failed (non-fatal):", e);
    }
  }
  if (allOk) _ran = true;
}
