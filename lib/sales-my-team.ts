import { prisma } from "@/lib/prisma";
import { serviceAdvisorEmployeeIds } from "@/lib/supervision";

// Sales Director → My Team (COO 2026-12-31): Howard's team page, the sales-side twin
// of a branch manager's My Branch → My Team. Lists every active service advisor (login
// level "sales" or an advisor title — lib/supervision.ts) with a 90-day snapshot of
// what's been documented, and links into the profile where he logs coaching,
// write-ups, call-outs and notes. Reviews are not counted here (they stay private).

export type MyTeamAdvisor = {
  id: string;
  name: string;
  title: string | null;
  branch: string | null;
  email: string | null;
  phone: string | null;
  hireDate: Date | null;
  last90: { writeups: number; coaching: number; recognition: number; accidents: number; callOuts: number; callOutDays: number; partialDays: number };
  openReminders: number;
  lastEntry: { type: string; title: string | null; at: Date; by: string | null } | null;
};

const RECORD_TYPES = ["writeup", "note", "recognition", "accident"];

export async function salesMyTeam(now = new Date()): Promise<MyTeamAdvisor[]> {
  const ids = [...(await serviceAdvisorEmployeeIds())];
  if (!ids.length) return [];
  const since = new Date(now.getTime() - 90 * 864e5);
  const [emps, records, absences, reminders, latest] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, title: true, role: true, branch: true, email: true, phone: true, hireDate: true }, orderBy: { name: "asc" } }),
    prisma.personnelRecord.groupBy({ by: ["employeeId", "type"], where: { employeeId: { in: ids }, type: { in: RECORD_TYPES }, createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.absence.findMany({ where: { employeeId: { in: ids }, startDate: { gte: since } }, select: { employeeId: true, kind: true, days: true } }),
    prisma.reminder.groupBy({ by: ["employeeId"], where: { employeeId: { in: ids }, status: "open" }, _count: { _all: true } }),
    prisma.personnelRecord.findMany({ where: { employeeId: { in: ids }, type: { in: RECORD_TYPES } }, orderBy: { createdAt: "desc" }, select: { employeeId: true, type: true, title: true, createdAt: true, authorName: true } }),
  ]);
  return emps.map((e) => {
    const rc = (t: string) => records.find((r) => r.employeeId === e.id && r.type === t)?._count._all ?? 0;
    const abs = absences.filter((a) => a.employeeId === e.id);
    const callOuts = abs.filter((a) => a.kind === "absence");
    const last = latest.find((r) => r.employeeId === e.id);
    return {
      id: e.id, name: e.name, title: e.title ?? e.role, branch: e.branch, email: e.email, phone: e.phone, hireDate: e.hireDate,
      last90: {
        writeups: rc("writeup"), coaching: rc("note"), recognition: rc("recognition"), accidents: rc("accident"),
        callOuts: callOuts.length, callOutDays: callOuts.reduce((s, a) => s + a.days, 0), partialDays: abs.length - callOuts.length,
      },
      openReminders: reminders.find((r) => r.employeeId === e.id)?._count._all ?? 0,
      lastEntry: last ? { type: last.type, title: last.title, at: last.createdAt, by: last.authorName } : null,
    };
  });
}
