import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canResetPasswords } from "@/lib/auth";
import { passwordProblem } from "@/lib/password-rules";
import { setTemporaryPassword, sendPasswordLink, unusablePasswordHash, logLoginEvent } from "@/lib/passwords";
import { appUrl } from "@/lib/app-url";

export const maxDuration = 20;

async function guard() {
  const user = await getSessionUser();
  if (!user || user.role !== "admin") return null;
  return user;
}

export async function POST(req: Request) {
  const user = await guard();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const action: string = body?.action ?? "";

  try {
    if (action === "create") {
      const name = String(body?.name ?? "").trim();
      const email = String(body?.email ?? "").trim().toLowerCase();
      const password = String(body?.password ?? "");
      // A board observer is a read-only exec principal: role stays "employee",
      // no home warehouse, and the boardObserver flag drives their stripped
      // shell + server-side write denies.
      const asObserver = body?.boardObserver === true;
      const role = asObserver ? "employee" : body?.role === "admin" ? "admin" : "manager";
      const warehouseId = asObserver ? null : body?.warehouseId ? String(body.warehouseId) : null;

      if (!name || !email) return NextResponse.json({ error: "Name and email are required." }, { status: 400 });
      // No password is chosen for them: the new login gets a one-time setup link by
      // email (COO 2026-12-28). A super admin may still hand out a temporary password.
      if (password && !canResetPasswords(user))
        return NextResponse.json({ error: "Only a super admin can set a password for someone." }, { status: 403 });
      const problem = password ? passwordProblem(password, email) : null;
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });

      const m = await prisma.user.create({
        data: { name, email, passwordHash: unusablePasswordHash(), role, warehouseId, boardObserver: asObserver, mustChangePassword: true },
      });
      await logLoginEvent({ userId: m.id, userName: name, actor: { id: user.id, name: user.name }, action: "login_created" });
      if (password) {
        await setTemporaryPassword(m.id, password, { id: user.id, name: user.name });
        return NextResponse.json({ ok: true, id: m.id });
      }
      const sent = await sendPasswordLink(m.id, "setup", { id: user.id, name: user.name }, appUrl() || new URL(req.url).origin).catch(() => null);
      return NextResponse.json({ ok: true, id: m.id, setupEmail: sent?.status ?? "error" });
    }

    if (action === "setBoardObserver") {
      const id = String(body?.id ?? "");
      const boardObserver = body?.boardObserver === true;
      if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
      await prisma.user.update({ where: { id }, data: { boardObserver } });
      return NextResponse.json({ ok: true });
    }

    if (action === "setActive") {
      const id = String(body?.id ?? "");
      const active = body?.active === true;
      if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
      if (id === user.id && !active) {
        return NextResponse.json(
          { error: "You can't deactivate your own account." },
          { status: 400 }
        );
      }
      const u = await prisma.user.update({ where: { id }, data: { active } });
      if (!active) await prisma.session.deleteMany({ where: { userId: id } });
      await logLoginEvent({ userId: id, userName: u.name, actor: { id: user.id, name: user.name }, action: active ? "reactivated" : "deactivated" });
      return NextResponse.json({ ok: true });
    }

    if (action === "resetPassword") {
      if (!canResetPasswords(user)) return NextResponse.json({ error: "Only a super admin can reset a password." }, { status: 403 });
      const id = String(body?.id ?? "");
      const password = String(body?.password ?? "");
      if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
      const target = await prisma.user.findUnique({ where: { id }, select: { email: true } });
      const problem = passwordProblem(password, target?.email);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      // A temporary password: they choose their own at next sign-in; signed out everywhere.
      await setTemporaryPassword(id, password, { id: user.id, name: user.name });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    const msg = (e as { code?: string }).code === "P2002"
      ? "That email is already in use."
      : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
