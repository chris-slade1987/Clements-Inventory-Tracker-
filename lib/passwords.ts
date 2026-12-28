import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { sendEmail, type SendResult } from "@/lib/email";
import { BRAND } from "@/lib/app-url";
import { LINK_HOURS } from "@/lib/password-rules";

// Sign-in administration (COO 2026-12-28): one-time set/reset links instead of a shared
// starter password, super-admin temporary passwords, and an audit trail. Passwords are
// never stored or logged in plain text; a link's raw token exists only in the link.

export type Actor = { id: string; name: string } | null;
export type LinkPurpose = "setup" | "reset";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** A hash nobody can sign in with — for a login that hasn't chosen a password yet. */
export function unusablePasswordHash(): string {
  return hashPassword(randomBytes(32).toString("hex"));
}

export async function logLoginEvent(e: { userId?: string | null; userName?: string | null; actor?: Actor; action: string; detail?: string | null }) {
  await prisma.loginEvent.create({
    data: { userId: e.userId ?? null, userName: e.userName ?? null, actorId: e.actor?.id ?? null, actorName: e.actor?.name ?? null, action: e.action, detail: e.detail ?? null },
  }).catch(() => {});
}

/** Create a fresh link (any older unused link for the person stops working). */
export async function issuePasswordLink(userId: string, purpose: LinkPurpose, actor: Actor, origin: string): Promise<{ url: string; expiresAt: Date }> {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_HOURS * 3_600_000);
  await prisma.$transaction([
    prisma.passwordToken.deleteMany({ where: { userId, usedAt: null } }),
    prisma.passwordToken.create({ data: { userId, tokenHash: sha(raw), purpose, expiresAt, createdById: actor?.id ?? null, createdByName: actor?.name ?? null } }),
  ]);
  return { url: `${origin.replace(/\/$/, "")}/set-password?token=${raw}`, expiresAt };
}

/** Email a set/reset link to the person's login email. */
export async function sendPasswordLink(userId: string, purpose: LinkPurpose, actor: Actor, origin: string): Promise<{ email: string; status: SendResult["status"]; url: string }> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, active: true } });
  if (!u) throw new Error("Login not found.");
  if (!u.active) throw new Error("This login is deactivated. Reactivate it first.");
  const { url } = await issuePasswordLink(u.id, purpose, actor, origin);
  const first = u.name.split(/\s+/)[0] || "there";
  const loginUrl = `${origin.replace(/\/$/, "")}/login`;
  const setup = purpose === "setup";
  const subject = setup ? `Set up your ${BRAND} sign-in` : `Reset your ${BRAND} password`;
  const lead = setup
    ? `Your ${BRAND} sign-in is ready. Choose your own password to finish setting it up.`
    : actor ? `${actor.name} sent you a link to reset your ${BRAND} password.` : `We received a request to reset your ${BRAND} password.`;
  const res = await sendEmail({
    to: u.email, subject, kind: setup ? "password_setup" : "password_reset", relatedType: "user", relatedId: u.id,
    text: `Hi ${first},\n\n${lead}\n\n${setup ? "Set your password" : "Reset your password"}: ${url}\n\nThe link works once and expires in ${LINK_HOURS} hours. After that, sign in at ${loginUrl} with ${u.email} and your new password.\n\nIf you didn't expect this, ignore this email; your current password stays the same.\n`,
    html: `<p>Hi ${first},</p><p>${lead}</p><p><a href="${url}" style="display:inline-block;padding:10px 18px;background:#1f4d3a;color:#fff;border-radius:8px;text-decoration:none">${setup ? "Set your password" : "Reset your password"}</a></p><p>The link works once and expires in ${LINK_HOURS} hours. After that, sign in at <a href="${loginUrl}">${loginUrl}</a> with <strong>${u.email}</strong> and your new password.</p><p style="color:#666">If you didn't expect this, ignore this email; your current password stays the same.</p>`,
  });
  await logLoginEvent({ userId: u.id, userName: u.name, actor, action: setup ? "setup_link_sent" : "reset_link_sent", detail: `email ${res.status}` });
  return { email: u.email, status: res.status, url };
}

/** The person + purpose behind a link, if it is still valid. */
export async function findValidLink(raw: string) {
  if (!raw || raw.length < 20) return null;
  const t = await prisma.passwordToken.findUnique({ where: { tokenHash: sha(raw) }, include: { user: { select: { id: true, name: true, email: true, active: true } } } });
  if (!t || t.usedAt || t.expiresAt < new Date() || !t.user.active) return null;
  return t;
}

/** Set the person's own password from a link. Signs them out everywhere else. */
export async function completePasswordLink(raw: string, newPassword: string) {
  const t = await findValidLink(raw);
  if (!t) return null;
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: t.userId }, data: { passwordHash: hashPassword(newPassword), mustChangePassword: false, sharedPassword: false, passwordSetAt: now, failedLogins: 0, lockedUntil: null } }),
    prisma.passwordToken.update({ where: { id: t.id }, data: { usedAt: now } }),
    prisma.passwordToken.deleteMany({ where: { userId: t.userId, usedAt: null } }),
    prisma.session.deleteMany({ where: { userId: t.userId } }),
  ]);
  await logLoginEvent({ userId: t.userId, userName: t.user.name, action: "password_set_by_user", detail: `via ${t.purpose} link` });
  return t.user;
}

/** A super admin hands out a temporary password: the person must choose their own at next sign-in. */
export async function setTemporaryPassword(userId: string, password: string, actor: Actor) {
  const u = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: hashPassword(password), mustChangePassword: true, sharedPassword: false, firstLoginAt: null, failedLogins: 0, lockedUntil: null },
    select: { id: true, name: true, email: true },
  });
  await prisma.session.deleteMany({ where: { userId } });
  await prisma.passwordToken.deleteMany({ where: { userId, usedAt: null } });
  await logLoginEvent({ userId, userName: u.name, actor, action: "temp_password_set" });
  return u;
}
