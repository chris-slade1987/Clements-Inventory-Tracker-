import "server-only";
import { prisma } from "@/lib/prisma";
import { canManageAccessRights, effectiveGrantsForUser } from "@/lib/access";
import { deriveLevelKey } from "@/lib/access";
import { getConnectionsHealth, summarizeHealth } from "@/lib/connections-health";
import { getCopilotInsights } from "@/lib/copilot/gaps";
import { LEVELS, MODULES } from "@/lib/access-catalog";
import { isSuperAdmin, type SessionUser } from "@/lib/auth";
import { str, numIn, type CopilotTool } from "./tool-kit";

// Canopy Copilot — Settings & Admin (COO 2026-12-17: Canopy connected to everything).
// One read-only tool for the admin screens, each view guarded exactly like its page:
//   connections / copilot / access → canManageAccessRights (Settings & Admin);
//   email_log / logins / users      → admin role (the pages redirect anyone else).
// Never returns a password, a secret, an env value, or a personnel record.


const getPortalAdmin: CopilotTool = {
  schema: {
    name: "get_portal_admin",
    description:
      "Settings & Admin data for admins: view 'connections' = health of every data connection (SmarterLaunch, WorkWave, Coast fuel, GPS, QuickBooks, email, calendar…): status, last sync, last error — use for 'did the SmarterLaunch sync run?', 'why is fuel stale?'. view 'email_log' = email deliveries and failures over a window — 'which emails failed this week?'. view 'logins' = sign-in readiness (super admins): who has set their own password, who hasn't yet, who is still on the old shared password, who is locked out, open setup/reset links, last sign-in, recent sign-in activity — 'has Josh set up his login?'. Passwords are never shown. view 'users' = logins by access level. view 'access' = one person's access level and which screens they can open ('what can Graham see?'). view 'copilot' = Canopy usage and the questions it couldn't answer (knowledge gaps).",
    input_schema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["connections", "email_log", "logins", "users", "access", "copilot"] },
        days: { type: "number", description: "Window in days for email_log / copilot (default 7 / 30)." },
        person: { type: "string", description: "For view 'access' or 'logins': the person's name or email." },
      },
      required: ["view"],
    },
  },
  handler: async (input, ctx) => {
    const view = str(input.view) ?? "connections";
    const u = ctx.user;
    const settingsOk = canManageAccessRights(u);
    const adminOk = u.role === "admin";
    const deny = { error: "That Settings & Admin screen is limited to administrators. Ask a super admin if you need it." };

    if (view === "connections") {
      if (!settingsOk) return deny;
      const items = await getConnectionsHealth();
      return {
        summary: summarizeHealth(items),
        connections: items.map((c) => ({ name: c.name, category: c.category, status: c.statusLabel, mode: c.mode, live: c.live, lastSync: c.lastSync, lastSyncLabel: c.lastSyncLabel, detail: c.detail })),
        notes: "Status as the Data Connections screen computes it. Env var values are never shown.",
      };
    }
    if (view === "copilot") {
      if (!settingsOk) return deny;
      const ins = await getCopilotInsights({ windowDays: numIn(input.days) ?? 30, maxGaps: 8, examplesPerGap: 2 });
      return ins;
    }
    if (view === "access") {
      if (!settingsOk) return deny;
      const q = (str(input.person) ?? "").toLowerCase();
      if (!q) return { error: "Say whose access to look up (name or email)." };
      const who = await prisma.user.findFirst({ where: { OR: [{ email: { contains: q } }, { name: { contains: str(input.person)! } }] } });
      if (!who) return { error: `No login found for "${input.person}".` };
      const grants = await effectiveGrantsForUser(who as unknown as SessionUser);
      const level = deriveLevelKey(who as unknown as SessionUser);
      const byModule = MODULES.map((m) => ({ module: m.name, screens: m.items.filter((i) => grants[i.id]).map((i) => `${i.name}${grants[i.id] === "view" ? " (view)" : ""}`) })).filter((m) => m.screens.length);
      return { person: who.name, email: who.email, active: who.active, branch: who.branch, level: LEVELS.find((l) => l.key === level)?.name ?? level, access: byModule };
    }
    if (!adminOk) return deny;
    if (view === "email_log") {
      const days = numIn(input.days) ?? 7;
      const since = new Date(Date.now() - days * 864e5);
      const rows = await prisma.emailLog.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { to: true, subject: true, kind: true, status: true, error: true, createdAt: true } });
      const byStatus: Record<string, number> = {}; const byKind: Record<string, { sent: number; failed: number }> = {};
      for (const r of rows) {
        byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
        const k = (byKind[r.kind] ??= { sent: 0, failed: 0 });
        if (r.status === "sent") k.sent++; else k.failed++;
      }
      return {
        window: `last ${days} days`, total: rows.length, byStatus, byKind,
        failures: rows.filter((r) => r.status !== "sent").slice(0, 15).map((r) => ({ at: r.createdAt.toISOString(), to: r.to, subject: r.subject, kind: r.kind, status: r.status, error: r.error })),
      };
    }
    if (view === "logins" || view === "users") {
      const users = await prisma.user.findMany({ select: { id: true, name: true, email: true, role: true, accessLevel: true, active: true, branch: true, seniorLeadership: true, hrAccess: true, boardObserver: true, mustChangePassword: true, sharedPassword: true, lockedUntil: true, lastLoginAt: true } });
      const byLevel: Record<string, { active: number; inactive: number }> = {};
      for (const x of users) {
        const lv = LEVELS.find((l) => l.key === deriveLevelKey(x as unknown as SessionUser))?.name ?? "Other";
        const b = (byLevel[lv] ??= { active: 0, inactive: 0 });
        if (x.active) b.active++; else b.inactive++;
      }
      if (view === "users") return { total: users.length, active: users.filter((x) => x.active).length, byLevel };
      // Sign-in detail is the Users & Access → Sign-ins panel, which is super admins only.
      if (!isSuperAdmin(u)) return { error: "Sign-in status is limited to super admins (Chris, Julie, April)." };
      const now = new Date();
      const links = await prisma.passwordToken.findMany({ where: { usedAt: null, expiresAt: { gt: now } }, select: { userId: true, expiresAt: true, purpose: true } });
      const linkBy = new Map(links.map((l) => [l.userId, l]));
      const active = users.filter((x) => x.active);
      const statusOf = (x: (typeof users)[number]) => (x.sharedPassword ? "old shared password" : x.mustChangePassword ? "hasn't chosen own password yet" : "own password");
      const q = (str(input.person) ?? "").toLowerCase();
      const pick = q ? active.filter((x) => x.name.toLowerCase().includes(q) || x.email.toLowerCase().includes(q)) : active.filter((x) => x.sharedPassword || x.mustChangePassword || (x.lockedUntil && x.lockedUntil > now));
      const events = await prisma.loginEvent.findMany({ where: { createdAt: { gte: new Date(Date.now() - 14 * 864e5) } }, orderBy: { createdAt: "desc" }, take: 25 });
      return {
        total: users.length, active: active.length, inactive: users.length - active.length,
        ownPassword: active.filter((x) => !x.sharedPassword && !x.mustChangePassword).length,
        notYetChosen: active.filter((x) => !x.sharedPassword && x.mustChangePassword).length,
        onOldSharedPassword: active.filter((x) => x.sharedPassword).length,
        lockedNow: active.filter((x) => x.lockedUntil && x.lockedUntil > now).length,
        neverSignedIn: active.filter((x) => !x.lastLoginAt).length,
        people: pick.slice(0, 40).map((x) => ({
          name: x.name, email: x.email, status: statusOf(x), locked: !!(x.lockedUntil && x.lockedUntil > now),
          lastSignIn: x.lastLoginAt?.toISOString() ?? null,
          openLink: linkBy.get(x.id) ? { purpose: linkBy.get(x.id)!.purpose, expires: linkBy.get(x.id)!.expiresAt.toISOString() } : null,
        })),
        recentActivity: events.map((e) => ({ at: e.createdAt.toISOString(), action: e.action, person: e.userName, by: e.actorName, detail: e.detail })),
        notes: "From Users & Access → Sign-ins & passwords. 'people' lists those needing attention (or the person asked about). Fix by sending a setup/reset link there; people can also use 'Forgot password?' on the sign-in page. Last sign-in is tracked from 2026-12-28 on. Passwords are never shown.",
      };
    }
    return { error: `Unknown view "${view}".` };
  },
};

export const ADMIN_TOOLS: CopilotTool[] = [getPortalAdmin];
