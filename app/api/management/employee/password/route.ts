import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, canResetPasswords } from "@/lib/auth";
import { passwordProblem } from "@/lib/password-rules";
import { setTemporaryPassword } from "@/lib/passwords";
import { fail, HttpError } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 20;

// Admin password reset from an employee profile. Super admins only — Chris, Julie,
// April (COO 2026-12-28). Sets a TEMPORARY password on the employee's linked
// login account. The new password is chosen by the admin and returned so they
// can hand it off; it is never stored in plaintext.
export async function POST(req: Request) {
  try {
    const actor = await requireUser();
    if (!canResetPasswords(actor)) {
      throw new HttpError("Only a super admin (Chris, Julie or April) may reset a password.", 403);
    }

    const body = await req.json().catch(() => null);
    const employeeId = typeof body?.employeeId === "string" ? body.employeeId : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    if (!employeeId) throw new HttpError("Missing employee id.");
    const login = await prisma.user.findFirst({ where: { employeeId }, select: { id: true, email: true } });
    if (!login) throw new HttpError("This employee has no login account to reset.", 404);

    const problem = passwordProblem(newPassword, login.email);
    if (problem) throw new HttpError(problem);
    // A temporary password: they must choose their own at next sign-in; signs them out everywhere.
    await setTemporaryPassword(login.id, newPassword, { id: actor.id, name: actor.name });
    return NextResponse.json({ ok: true, email: login.email });
  } catch (e) {
    return fail(e);
  }
}
