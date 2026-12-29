import { prisma } from "@/lib/prisma";
import { requireAdmin, canResetPasswords, type SessionUser } from "@/lib/auth";
import { isDemoMode, isDemoModeEnv } from "@/lib/demo";
import { LEVELS } from "@/lib/access-catalog";
import { deriveLevelKey } from "@/lib/access";
import { ADVISOR_ROLLOUT_KEY, type AdvisorResult } from "@/lib/service-advisor-logins";
import { SEND_ONCE_KEY, SEND_FOLLOWUP_KEY } from "@/lib/signin-send-once";
import { suggestedCompanyEmail, isFormerEmployee } from "@/lib/employee-logins";
import type { SalesSend } from "./SignInPanel";
import DemoModeToggle from "@/components/DemoModeToggle";
import ManageManagers from "./ManageManagers";
import SignInPanel, { type SignInRow } from "./SignInPanel";

export const dynamic = "force-dynamic";

export default async function ManageManagersPage() {
  const me = await requireAdmin();
  const superAdmin = canResetPasswords(me);
  const now = new Date();
  const [users, warehouses, demoOn, links, events, rollout, sendOnce, sendFollow, noLogin] = await Promise.all([
    prisma.user.findMany({
      orderBy: { name: "asc" },
      include: { warehouse: { select: { name: true } } },
    }),
    prisma.warehouse.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    isDemoMode().catch(() => false),
    superAdmin ? prisma.passwordToken.findMany({ where: { usedAt: null, expiresAt: { gt: now } }, select: { userId: true, expiresAt: true } }).catch(() => []) : Promise.resolve([]),
    superAdmin ? prisma.loginEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }).catch(() => []) : Promise.resolve([]),
    superAdmin ? prisma.setting.findUnique({ where: { key: ADVISOR_ROLLOUT_KEY } }).catch(() => null) : Promise.resolve(null),
    superAdmin ? prisma.setting.findUnique({ where: { key: SEND_ONCE_KEY } }).catch(() => null) : Promise.resolve(null),
    superAdmin ? prisma.setting.findUnique({ where: { key: SEND_FOLLOWUP_KEY } }).catch(() => null) : Promise.resolve(null),
    superAdmin
      ? prisma.employee.findMany({ where: { user: null, NOT: { status: "inactive" } }, select: { id: true, name: true, email: true, branch: true, role: true, title: true, status: true, terminatedAt: true, separation: { select: { lastDay: true } } }, orderBy: { name: "asc" } }).catch(() => [])
      : Promise.resolve([]),
  ]);
  const deactivatedEmails = new Set(users.filter((u) => !u.active).map((u) => u.email.toLowerCase()));
  const salesSends: SalesSend[] = [];
  for (const row of [sendOnce, sendFollow]) {
    try { if (row) salesSends.push(JSON.parse(row.value) as SalesSend); } catch { /* skip */ }
  }
  let advisors: AdvisorResult[] = [];
  try { advisors = rollout ? (JSON.parse(rollout.value).results as AdvisorResult[]) : []; } catch { advisors = []; }
  const linkBy = new Map(links.map((l) => [l.userId, l.expiresAt]));
  // Password status without reading any password: the shared flag (set at sign-in and
  // by the deploy check), must-change (a temporary password or none chosen yet), else own.
  const rows: SignInRow[] = superAdmin
    ? users.map((u) => ({
        id: u.id, name: u.name, email: u.email,
        level: LEVELS.find((l) => l.key === deriveLevelKey(u as unknown as SessionUser))?.name ?? "—",
        branch: u.branch, active: u.active, hasProfile: !!u.employeeId,
        status: !u.active ? "inactive" : u.sharedPassword ? "shared" : u.mustChangePassword ? "not_set" : "own",
        locked: !!u.lockedUntil && u.lockedUntil > now,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        linkExpiresAt: linkBy.get(u.id)?.toISOString() ?? null,
      }))
    : [];
  return (
    <>
      {/* Env-forced demo mode can't be toggled here; only the Setting-based one. */}
      {isDemoModeEnv() ? null : <DemoModeToggle initialOn={demoOn} />}
      {superAdmin ? (
        <SignInPanel
          rows={rows}
          advisors={advisors}
          salesSends={salesSends}
          noLogin={noLogin.filter((e) => !isFormerEmployee(e, deactivatedEmails)).map((e) => ({ id: e.id, name: e.name, email: e.email, suggested: e.email ? null : suggestedCompanyEmail(e.name), branch: e.branch, title: e.title || e.role, status: e.status }))}
          events={events.map((e) => ({ at: e.createdAt.toISOString(), who: e.userName, by: e.actorName, action: e.action, detail: e.detail }))}
        />
      ) : null}
    <ManageManagers
      currentUserId={me.id}
      canSetPasswords={superAdmin}
      warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
      managers={users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        warehouseName: u.warehouse?.name ?? null,
        branch: u.branch,
        accessLevel: u.accessLevel,
        active: u.active,
        boardObserver: u.boardObserver,
      }))}
    />
    </>
  );
}
