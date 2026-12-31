import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { isHrDirector } from "@/lib/personnel";
import { descendantIds } from "@/lib/org";
import { isFormerEmployee, deactivatedLoginEmails } from "@/lib/employee-logins";

// Who may log coaching, write-ups, recognition, accidents, call-outs / tardies and
// reminders on an employee's profile (COO 2026-12-31: "team leaders / supervisors
// should be able to go into their team members' profiles and add disciplinary
// actions, warnings, call outs" — Howard couldn't for his service advisors).
//
// One rule, used by the profile pages and every save route:
//   - admins, HR → anyone;
//   - a manager with no home branch → anyone (unchanged);
//   - a branch manager → their own branch's people (unchanged);
//   - the Sales Director → every service advisor, any branch;
//   - ANY supervisor → everyone under them in the org chart (reports-to, any depth).
// Nobody files on themselves.

/** Current service advisors: login level "sales", or an advisor title on the profile.
 *  Former employees never count — inactive profile, termination or separation date
 *  passed, or a deactivated sign-in (same test as Sign-ins & passwords). */
export async function serviceAdvisorEmployeeIds(): Promise<Set<string>> {
  const [rows, deactivated] = await Promise.all([
    prisma.employee.findMany({
      where: {
        status: "active",
        OR: [{ user: { is: { accessLevel: "sales" } } }, { role: { contains: "advisor" } }, { role: { contains: "Advisor" } }, { title: { contains: "Advisor" } }],
      },
      select: { id: true, status: true, terminatedAt: true, email: true, separation: { select: { lastDay: true } }, user: { select: { active: true } } },
    }),
    deactivatedLoginEmails(prisma),
  ]);
  return new Set(rows.filter((r) => r.user?.active !== false && !isFormerEmployee(r, deactivated)).map((r) => r.id));
}

type Who = Pick<SessionUser, "role" | "accessLevel" | "branch" | "employeeId" | "hrAccess" | "email">;

export async function canSuperviseEmployee(user: Who, employee: { id: string; branch: string | null }): Promise<boolean> {
  if (user.employeeId && user.employeeId === employee.id) return false;
  if (user.role === "admin" || user.hrAccess || isHrDirector(user)) return true;
  if (user.role === "manager" && !user.branch) return true;
  if (user.role === "manager" && user.branch && user.branch === employee.branch) return true;
  if (user.accessLevel === "sales_director" && (await serviceAdvisorEmployeeIds()).has(employee.id)) return true;
  if (user.employeeId) {
    const all = await prisma.employee.findMany({ select: { id: true, reportsToId: true } });
    if (descendantIds(user.employeeId, all).has(employee.id)) return true;
  }
  return false;
}

/** Same rule, by employee id (loads the branch). */
export async function canSuperviseEmployeeId(user: Who, employeeId: string): Promise<boolean> {
  const e = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, branch: true } });
  return e ? canSuperviseEmployee(user, e) : false;
}
