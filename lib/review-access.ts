import "server-only";
import { prisma } from "@/lib/prisma";
import { isSuperAdmin, type SessionUser } from "@/lib/auth";
import { matchBranchManagerEmployee } from "@/lib/scorecard";

// Who may see a review — ANY kind (30/60-day new-hire, branch manager quarterly
// scorecard, Sales Director quarterly, annual technician) — COO 2026-12-08:
//   "it should only be viewable by the supervisor providing the review, the person
//    being reviewed, and super admins. Nobody else should be able to see reviews
//    unless that person is a direct report of theirs."
//
// So a review is visible to exactly:
//   • super admins;
//   • the person being reviewed;
//   • the reviewer who is providing it (when the review records one);
//   • the reviewed person's direct supervisor on the org chart (Employee.reportsTo).
// HR flags, senior leadership, team-scoped admins and other managers in the branch
// do NOT get access by role alone.

import type { ReviewAudience } from "@/lib/review-rules";
export { REVIEW_RECORD_CATEGORIES, canSeeReview, canConductReview, visibleRecords, type ReviewAudience } from "@/lib/review-rules";

export async function reviewAudience(user: Pick<SessionUser, "id" | "role" | "accessLevel" | "employeeId">): Promise<ReviewAudience> {
  const reports = user.employeeId
    ? await prisma.employee.findMany({ where: { reportsToId: user.employeeId }, select: { id: true } }).catch(() => [])
    : [];
  return { superAdmin: isSuperAdmin(user), userId: user.id, employeeId: user.employeeId ?? null, directReports: new Set(reports.map((r) => r.id)) };
}

/** Super admins as notice recipients — the only people besides the reviewer, the
 *  person reviewed and their supervisor who may read a review's result. */
export async function superAdminRecipients(excludeUserId?: string) {
  const users = await prisma.user.findMany({
    where: { active: true, role: "admin", OR: [{ accessLevel: null }, { accessLevel: { not: "admin" } }] },
    select: { id: true, name: true, email: true, employeeId: true },
  });
  return users.filter((u) => u.id !== excludeUserId).map((u) => ({ userId: u.id, employeeId: u.employeeId, name: u.name, email: u.email }));
}

// ── Branch-manager quarterly scorecard review ─────────────────────────────────
// The person reviewed is the branch's manager (the review's named manager, else the
// branch's Manager on file). Their direct supervisor conducts it with super admins;
// the manager sees and signs their own.
export type ScorecardAccess = { see: boolean; conduct: boolean; isReviewee: boolean };

export async function scorecardAccess(
  user: Pick<SessionUser, "id" | "role" | "accessLevel" | "employeeId" | "name" | "branch">,
  branch: string,
  managerName?: string | null,
  audience?: ReviewAudience,
): Promise<ScorecardAccess> {
  const a = audience ?? (await reviewAudience(user));
  if (a.superAdmin) return { see: true, conduct: true, isReviewee: false };
  const mgr = await matchBranchManagerEmployee(branch, managerName ?? null);
  if (!mgr) return { see: false, conduct: false, isReviewee: false };
  // A filed review names its manager; when that's no longer the branch's manager
  // (they left or moved), the current manager is not the person reviewed.
  const last = (n: string) => n.trim().toLowerCase().split(/\s+/).pop() ?? "";
  if (managerName && managerName.trim() && last(managerName) !== last(mgr.name)) return { see: false, conduct: false, isReviewee: false };
  // The manager's own login may not be linked to their Employee record yet — fall
  // back to the same name on a manager login for that branch.
  const isReviewee =
    (!!a.employeeId && a.employeeId === mgr.id) ||
    (!a.employeeId && user.role === "manager" && user.branch === branch && user.name.trim().toLowerCase() === mgr.name.trim().toLowerCase());
  const conduct = a.directReports.has(mgr.id);
  return { see: isReviewee || conduct, conduct, isReviewee };
}

/** Branches (of those given) whose manager review this user may see. */
export async function visibleScorecardBranches(
  user: Pick<SessionUser, "id" | "role" | "accessLevel" | "employeeId" | "name" | "branch">,
  branches: string[],
): Promise<Map<string, ScorecardAccess>> {
  const a = await reviewAudience(user);
  const out = new Map<string, ScorecardAccess>();
  for (const b of branches) {
    const acc = await scorecardAccess(user, b, null, a);
    if (acc.see) out.set(b, acc);
  }
  return out;
}
