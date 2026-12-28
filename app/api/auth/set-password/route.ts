import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession, homePath } from "@/lib/auth";
import { passwordProblem } from "@/lib/password-rules";
import { completePasswordLink, findValidLink } from "@/lib/passwords";

export const runtime = "nodejs";
export const maxDuration = 20;

// Finish a one-time set/reset link: the person chooses their own password and is signed in.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const t = await findValidLink(token);
  if (!t) return NextResponse.json({ error: "This link has expired or was already used. Ask for a new one from the sign-in page (Forgot password?)." }, { status: 400 });
  const problem = passwordProblem(password, t.user.email);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const u = await completePasswordLink(token, password);
  if (!u) return NextResponse.json({ error: "This link has expired or was already used." }, { status: 400 });
  await createSession(u.id);
  await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } }).catch(() => {});
  const full = await prisma.user.findUnique({ where: { id: u.id }, include: { employee: { select: { role: true } } } });
  const redirect = full ? homePath({
    id: full.id, name: full.name, email: full.email, role: full.role, warehouseId: full.warehouseId, warehouseName: null,
    branch: full.branch, employeeId: full.employeeId, employeeRole: full.employee?.role ?? null, accessLevel: full.accessLevel,
    canPostBulletin: full.canPostBulletin, seniorLeadership: full.seniorLeadership, hrAccess: full.hrAccess,
    boardObserver: full.boardObserver, mustChangePassword: false, firstLoginAt: full.firstLoginAt,
  }) : "/";
  return NextResponse.json({ ok: true, redirect });
}
