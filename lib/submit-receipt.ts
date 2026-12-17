// Submission receipts — the server half of the global "submitted" confirmation
// (components/SubmitConfirmation.tsx). When a manager submits, signs, approves or
// publishes something that goes to another person, the API handler returns a
// receipt saying WHO was notified (name + channel) and WHERE the record now lives.
//
// The lists are built from the exact recipient arrays the handler hands to
// postSystemThread / sendEmail — never guessed — so the dialog can't promise a
// notice that wasn't sent. Names, roles and channels only: never a pay figure,
// a score or review content (a bare mailbox with no owner on file shows as its
// address).

import type { SystemRecipient } from "@/lib/threads";
import { emailConfigured } from "@/lib/email";
import { prisma } from "@/lib/prisma";

export type NotifyChannel = "inbox" | "email";

/** One person (or mailbox) a submission notified. */
export type NotifiedPerson = {
  name: string;
  /** Why they were told, in a few words: "Super admin", "Technician", "Reviewer". */
  role?: string;
  channels: NotifyChannel[];
};

/** Where the submitted record is filed, optionally with an in-app link. */
export type SavedLocation = { label: string; href?: string };

export type SubmitReceipt = { notified?: NotifiedPerson[]; savedTo?: SavedLocation[] };

/**
 * The people a `postSystemThread` call reaches, mirroring its delivery rules: a
 * recipient with neither a login nor an email is dropped, duplicates collapse,
 * a login gets the Inbox notice, and an address also gets the participant email
 * when an email provider is configured (and the call didn't set
 * `emailParticipants: false`).
 */
export function inboxNotified(
  recipients: (SystemRecipient | null | undefined)[],
  opts: { role?: string; emailed?: boolean } = {},
): NotifiedPerson[] {
  const mail = opts.emailed !== false && emailConfigured();
  const seen = new Set<string>();
  const out: NotifiedPerson[] = [];
  for (const r of recipients) {
    if (!r || (!r.userId && !r.email)) continue;
    const key = r.userId ? `u:${r.userId}` : r.employeeId ? `e:${r.employeeId}` : `m:${(r.email as string).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const channels: NotifyChannel[] = [];
    if (r.userId) channels.push("inbox");
    if (r.email && mail) channels.push("email");
    if (channels.length) out.push({ name: r.name, role: opts.role, channels });
  }
  return out;
}

/** A direct `sendEmail` to one person. Empty when there's no address or no
 *  provider is configured (the send is only logged then, never delivered). */
export function emailNotified(name: string, address: string | null | undefined, role?: string): NotifiedPerson[] {
  if (!address || !address.trim() || !emailConfigured()) return [];
  return [{ name, role, channels: ["email"] }];
}

/**
 * A `sendEmail` to a list of bare addresses (HR mailbox, notify lists). Each
 * address is shown by the name of the login or employee who owns it, falling
 * back to the address itself. Empty when no provider is configured.
 */
export async function emailListNotified(addresses: (string | null | undefined)[], role?: string): Promise<NotifiedPerson[]> {
  if (!emailConfigured()) return [];
  const list = [...new Set(addresses.map((a) => (a ?? "").trim().toLowerCase()).filter(Boolean))];
  if (!list.length) return [];
  const [users, emps] = await Promise.all([
    prisma.user.findMany({ where: { email: { in: list } }, select: { email: true, name: true } }).catch(() => []),
    prisma.employee.findMany({ where: { email: { in: list } }, select: { email: true, name: true } }).catch(() => []),
  ]);
  const nameOf = new Map<string, string>();
  for (const e of emps) if (e.email) nameOf.set(e.email.toLowerCase(), e.name);
  for (const u of users) if (u.email) nameOf.set(u.email.toLowerCase(), u.name);
  return list.map((a) => ({ name: nameOf.get(a) ?? a, role, channels: ["email"] as NotifyChannel[] }));
}

/** Combine lists, merging channels for the same name (first role wins). */
export function mergeNotified(...lists: (NotifiedPerson[] | null | undefined)[]): NotifiedPerson[] {
  const byName = new Map<string, NotifiedPerson>();
  for (const list of lists) {
    for (const p of list ?? []) {
      const key = p.name.trim().toLowerCase();
      const prev = byName.get(key);
      if (!prev) {
        byName.set(key, { ...p, channels: [...p.channels] });
        continue;
      }
      for (const c of p.channels) if (!prev.channels.includes(c)) prev.channels.push(c);
      if (!prev.role && p.role) prev.role = p.role;
    }
  }
  for (const p of byName.values()) p.channels.sort((a, b) => (a === b ? 0 : a === "inbox" ? -1 : 1));
  return [...byName.values()];
}
