import type { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";

// Every current employee profile has a sign-in (COO 2026-12-29). A profile without a
// login can't be managed on Users & Access → Sign-ins (no setup/reset link can be sent),
// which is how Michael Hanna went missing. This runs:
//   - on every deploy (scripts/deploy-db.ts via prisma/seed-pw-policy.ts),
//   - every day (app/api/cron/daily) as a safety net for imports/syncs,
//   - right after a profile is created or its email changes (People / HR, pre-hire
//     approval, the profile editor).
// It only ever ADDS: creates a login (no usable password — the person sets their own from
// a link) or links an unlinked login at the same email. It never changes an existing
// login's level, password or active flag, never invents an email, and never emails anyone.
// Profiles it can't handle (no email; email owned by someone else's login) are reported
// and listed on the Sign-ins panel under "People without a sign-in".
export const EMPLOYEE_LOGINS_KEY = "employee_logins_check";

const INACTIVE = /inactive|terminated|former|separated/i;
const ADVISOR = /service advisor|sales advisor/i;

function unusableHash(): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(randomBytes(32).toString("hex"), salt, 64).toString("hex")}`;
}

/** Company-style address (first initial + last name) — only ever SHOWN as a suggestion. */
export function suggestedCompanyEmail(name: string): string | null {
  const parts = name.toLowerCase().replace(/[^a-z\s-]/g, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts[0][0]}${parts[parts.length - 1].replace(/-/g, "")}@clementspestcontrol.com`;
}

export type EmployeeLoginsResult = {
  at: string;
  checked: number;
  created: string[];
  linked: string[];
  noEmail: string[];
  conflicts: { name: string; email: string; owner: string }[];
};

export async function ensureEmployeeLogins(prisma: PrismaClient, opts: { employeeIds?: string[]; record?: boolean } = {}): Promise<EmployeeLoginsResult> {
  const emps = await prisma.employee.findMany({
    where: { user: null, ...(opts.employeeIds ? { id: { in: opts.employeeIds } } : {}) },
    select: { id: true, name: true, email: true, branch: true, role: true, title: true, status: true },
  });
  const out: EmployeeLoginsResult = { at: new Date().toISOString(), checked: 0, created: [], linked: [], noEmail: [], conflicts: [] };
  for (const e of emps) {
    if (INACTIVE.test(e.status ?? "")) continue;
    out.checked++;
    const email = (e.email ?? "").toLowerCase().trim();
    if (!email || !email.includes("@")) { out.noEmail.push(e.name); continue; }
    try {
      const existing = await prisma.user.findUnique({ where: { email }, include: { employee: { select: { name: true } } } });
      if (existing) {
        if (existing.employeeId && existing.employeeId !== e.id) {
          out.conflicts.push({ name: e.name, email, owner: existing.employee?.name ?? existing.name });
          continue;
        }
        await prisma.user.update({ where: { id: existing.id }, data: { employeeId: e.id } });
        out.linked.push(e.name);
        continue;
      }
      const advisor = ADVISOR.test(`${e.title ?? ""} ${e.role ?? ""}`);
      await prisma.user.create({
        data: {
          name: e.name,
          email,
          passwordHash: unusableHash(),
          role: "employee", // least privilege; the org chart / access level sets the real level
          ...(advisor ? { accessLevel: "sales" } : {}),
          branch: e.branch,
          employeeId: e.id,
          mustChangePassword: true,
        },
      });
      out.created.push(e.name);
    } catch (err) {
      out.conflicts.push({ name: e.name, email, owner: `error: ${(err as Error).message.slice(0, 80)}` });
    }
  }
  if (opts.record !== false && !opts.employeeIds) {
    const value = JSON.stringify(out);
    await prisma.setting.upsert({ where: { key: EMPLOYEE_LOGINS_KEY }, update: { value }, create: { key: EMPLOYEE_LOGINS_KEY, value } }).catch(() => {});
  }
  return out;
}
