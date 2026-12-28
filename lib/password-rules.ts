// Password rules shared by every place a password is chosen (self-service, set-password
// link, super-admin temporary password). PURE — unit-tested in password-rules.test.ts.

export const PASSWORD_MIN = 10;
/** The retired shared starter password. Never accepted as a new password. */
export const SHARED_STARTER_PASSWORD = "clements123";
export const LOCK_AFTER_FAILS = 5;
export const LOCK_MINUTES = 15;
export const LINK_HOURS = 72;

/** Why a proposed password is not acceptable, or null when it is. */
export function passwordProblem(pw: string, email?: string | null): string | null {
  if (pw.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (pw.length > 200) return "That password is too long.";
  const lower = pw.toLowerCase();
  if (lower.includes(SHARED_STARTER_PASSWORD)) return "Choose a password other than the old shared one.";
  const local = (email ?? "").split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 4 && lower.includes(local)) return "Don't use your email name in your password.";
  if (/^(.)\1+$/.test(pw)) return "Don't repeat a single character.";
  if (["password12", "password123", "1234567890", "qwertyuiop", "clementspc"].includes(lower)) return "That password is too common.";
  return null;
}

/** After a wrong password: the new failure count and, at the limit, when the lock ends. */
export function afterFailedLogin(failed: number, now: Date): { failedLogins: number; lockedUntil: Date | null } {
  const n = failed + 1;
  if (n >= LOCK_AFTER_FAILS) return { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) };
  return { failedLogins: n, lockedUntil: null };
}

/** Minutes left on a lock (rounded up), or 0 when not locked. */
export function lockMinutesLeft(lockedUntil: Date | null | undefined, now: Date): number {
  if (!lockedUntil || lockedUntil.getTime() <= now.getTime()) return 0;
  return Math.ceil((lockedUntil.getTime() - now.getTime()) / 60_000);
}
