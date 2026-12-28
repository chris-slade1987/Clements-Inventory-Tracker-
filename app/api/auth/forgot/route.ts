import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { sendPasswordLink } from "@/lib/passwords";

export const runtime = "nodejs";
export const maxDuration = 20;

// "Forgot password?" — emails a one-time reset link to the login email. Always answers
// the same way so it never reveals whether an email has an account. At most 3 links per
// person per hour.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const generic = NextResponse.json({ ok: true, message: "If that email has a Canopy sign-in, a reset link is on its way. Check your inbox (and spam) in a few minutes." });
  if (!email) return generic;
  try {
    const u = await prisma.user.findUnique({ where: { email }, select: { id: true, active: true } });
    if (!u?.active) return generic;
    const recent = await prisma.loginEvent.count({ where: { userId: u.id, action: { in: ["reset_link_sent", "setup_link_sent"] }, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= 3) return generic;
    await sendPasswordLink(u.id, "reset", null, appUrl() || new URL(req.url).origin);
  } catch (e) {
    console.error("forgot-password failed:", e);
  }
  return generic;
}
