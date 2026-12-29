import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canResetPasswords } from "@/lib/auth";
import { appUrl } from "@/lib/app-url";
import { sendPasswordLink, issuePasswordLink, logLoginEvent, unusablePasswordHash } from "@/lib/passwords";
import { grantLogin } from "@/lib/provision";
import { LEVEL_ROLE } from "@/lib/access-levels";

export const runtime = "nodejs";
export const maxDuration = 60;

// Settings & Admin → Users & Access: sign-in controls (COO 2026-12-28). SUPER ADMINS
// ONLY — Chris, Julie, April. Nothing here reveals a password; links are one-time.
export async function POST(req: Request) {
  const me = await getSessionUser();
  if (!me || !canResetPasswords(me)) return NextResponse.json({ error: "Only a super admin can manage sign-ins." }, { status: 403 });
  const actor = { id: me.id, name: me.name };
  const origin = appUrl() || new URL(req.url).origin;
  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? "");
  const id = String(body?.id ?? "");

  try {
    if (action === "sendLink") {
      const purpose = body?.purpose === "setup" ? "setup" : "reset";
      const r = await sendPasswordLink(id, purpose, actor, origin);
      return NextResponse.json({ ok: true, email: r.email, emailStatus: r.status });
    }
    if (action === "copyLink") {
      // For texting the link when email isn't an option. Shown once to the super admin.
      const u = await prisma.user.findUnique({ where: { id }, select: { name: true, active: true } });
      if (!u?.active) return NextResponse.json({ error: "Reactivate this login first." }, { status: 400 });
      const purpose = body?.purpose === "setup" ? "setup" : "reset";
      const { url, expiresAt } = await issuePasswordLink(id, purpose, actor, origin);
      await logLoginEvent({ userId: id, userName: u.name, actor, action: "link_copied", detail: purpose });
      return NextResponse.json({ ok: true, url, expiresAt });
    }
    if (action === "unlock") {
      const u = await prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
      await logLoginEvent({ userId: id, userName: u.name, actor, action: "unlocked" });
      return NextResponse.json({ ok: true });
    }
    if (action === "signOut") {
      const n = await prisma.session.deleteMany({ where: { userId: id } });
      const u = await prisma.user.findUnique({ where: { id }, select: { name: true } });
      await logLoginEvent({ userId: id, userName: u?.name, actor, action: "signed_out_everywhere", detail: `${n.count} session(s)` });
      return NextResponse.json({ ok: true, sessions: n.count });
    }
    if (action === "setEmail") {
      const email = String(body?.email ?? "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
      const before = await prisma.user.findUnique({ where: { id }, select: { email: true, name: true } });
      await prisma.user.update({ where: { id }, data: { email } });
      await prisma.passwordToken.deleteMany({ where: { userId: id, usedAt: null } }); // old links went to the old address
      await logLoginEvent({ userId: id, userName: before?.name, actor, action: "email_changed", detail: `${before?.email} → ${email}` });
      return NextResponse.json({ ok: true });
    }
    if (action === "createForEmployee") {
      // A person with an employee profile but no sign-in: put their company email on the
      // profile (if given), create the login at the chosen level, email the setup link.
      const employeeId = String(body?.employeeId ?? "");
      const level = String(body?.level ?? "");
      const email = String(body?.email ?? "").trim().toLowerCase();
      if (!(level in LEVEL_ROLE)) return NextResponse.json({ error: "Pick an access level." }, { status: 400 });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter their company email." }, { status: 400 });
      const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { user: true } });
      if (!emp) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
      if (emp.user) return NextResponse.json({ error: `${emp.name} already has a login (${emp.user.email}).` }, { status: 400 });
      const clash = await prisma.employee.findFirst({ where: { email, NOT: { id: emp.id } }, select: { name: true } });
      if (clash) return NextResponse.json({ error: `That email is on ${clash.name}'s profile.` }, { status: 400 });
      if ((emp.email ?? "").toLowerCase() !== email) await prisma.employee.update({ where: { id: emp.id }, data: { email } });
      const g = await grantLogin(prisma, emp.id, level);
      await logLoginEvent({ userId: g.userId, userName: emp.name, actor, action: "login_created", detail: `${level} · ${g.email}` });
      const r = await sendPasswordLink(g.userId, "setup", actor, origin);
      return NextResponse.json({ ok: true, email: r.email, emailStatus: r.status });
    }
    if (action === "sendSetupToShared") {
      // Everyone still on the old shared password gets their own setup link.
      const users = await prisma.user.findMany({ where: { active: true, sharedPassword: true }, select: { id: true } });
      const out: Record<string, number> = {};
      for (const u of users) {
        const r = await sendPasswordLink(u.id, "setup", actor, origin).catch(() => ({ status: "error" as const }));
        out[r.status] = (out[r.status] ?? 0) + 1;
      }
      return NextResponse.json({ ok: true, total: users.length, results: out });
    }
    if (action === "retireShared") {
      // Turn the old shared password off for everyone still on it. They then sign in by
      // setting their own password from a link (super admin) or "Forgot password?".
      const users = await prisma.user.findMany({ where: { sharedPassword: true }, select: { id: true } });
      for (const u of users) {
        await prisma.user.update({ where: { id: u.id }, data: { passwordHash: unusablePasswordHash(), sharedPassword: false, mustChangePassword: true } });
        await prisma.session.deleteMany({ where: { userId: u.id } });
      }
      await logLoginEvent({ actor, action: "shared_password_retired", detail: `${users.length} login(s)` });
      return NextResponse.json({ ok: true, total: users.length });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    const msg = (e as { code?: string }).code === "P2002" ? "That email is already in use." : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
