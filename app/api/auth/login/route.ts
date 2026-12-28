import { fail } from "@/lib/http";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession, verifyPassword, homePath } from "@/lib/auth";
import { afterFailedLogin, lockMinutesLeft, SHARED_STARTER_PASSWORD } from "@/lib/password-rules";
import { logLoginEvent } from "@/lib/passwords";

export const maxDuration = 20;

// Sign-in. Hardened (COO 2026-12-28): 5 wrong passwords lock the account for 15
// minutes; the old shared starter password still opens the door once but the person
// is sent straight to choose their own (sharedPassword → forced change in the layout).
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  try {
    const now = new Date();
    const user = await prisma.user.findUnique({ where: { email }, include: { employee: { select: { role: true } } } });
    const locked = user ? lockMinutesLeft(user.lockedUntil, now) : 0;
    if (user && user.active && locked > 0) {
      return NextResponse.json(
        { error: `Too many wrong passwords. Try again in ${locked} minute${locked === 1 ? "" : "s"}, or use “Forgot password?” to reset it.` },
        { status: 429 },
      );
    }
    // Same message whether the email is unknown or the password is wrong.
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      if (user && user.active) {
        const next = afterFailedLogin(user.failedLogins, now);
        await prisma.user.update({ where: { id: user.id }, data: next }).catch(() => {});
        if (next.lockedUntil) await logLoginEvent({ userId: user.id, userName: user.name, action: "locked", detail: "5 wrong passwords" });
      }
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    const onShared = password === SHARED_STARTER_PASSWORD;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: 0, lockedUntil: null, lastLoginAt: now,
        ...(user.firstLoginAt ? {} : { firstLoginAt: now }),
        ...(onShared ? { sharedPassword: true, mustChangePassword: true } : {}),
      },
    });

    await createSession(user.id);
    if (onShared || user.mustChangePassword) return NextResponse.json({ ok: true, redirect: "/account?required=1" });
    // Land everyone via the single source of truth (homePath).
    const redirect = homePath({
      id: user.id, name: user.name, email: user.email, role: user.role,
      warehouseId: user.warehouseId, warehouseName: null, branch: user.branch,
      employeeId: user.employeeId, employeeRole: user.employee?.role ?? null,
      accessLevel: user.accessLevel, canPostBulletin: user.canPostBulletin,
      seniorLeadership: user.seniorLeadership, hrAccess: user.hrAccess,
      boardObserver: user.boardObserver, mustChangePassword: user.mustChangePassword,
      firstLoginAt: user.firstLoginAt,
    });
    return NextResponse.json({ ok: true, redirect });
  } catch (e) {
    return fail(e, 500);
  }
}
