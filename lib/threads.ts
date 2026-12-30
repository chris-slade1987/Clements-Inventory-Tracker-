import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { branchLabel } from "@/lib/management";
import type { SessionUser } from "@/lib/auth";

// Internal discussions ("Messages"). A thread groups a subject + its
// participants + messages. Each participant has a private read state so opening
// the thread clears their own unread alert. Notifications also go out by email.

const base = () => appUrl();

export type RecipientOption = {
  key: string; // "user:<id>" or "emp:<id>"
  name: string;
  email: string | null;
  branch: string | null;
  group: "Leadership & HR" | "Managers" | "Employees";
  userId: string | null;
  employeeId: string | null;
};

/**
 * People a user may start a discussion with: everyone with a login (managers,
 * admins, HR/leadership) plus every active employee (so a manager can message,
 * say, a tech about a due course). Employees with a linked login see it in-app;
 * those without still receive the email. De-duplicated by person.
 */
export async function recipientOptions(me: SessionUser): Promise<RecipientOption[]> {
  const [users, employees] = await Promise.all([
    prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, email: true, role: true, branch: true, employeeId: true },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    }),
    prisma.employee.findMany({
      where: { status: "active" },
      select: { id: true, name: true, email: true, branch: true },
      orderBy: [{ name: "asc" }],
    }),
  ]);

  const byEmployeeId = new Map(users.filter((u) => u.employeeId).map((u) => [u.employeeId as string, u]));
  const opts: RecipientOption[] = [];
  const seenUser = new Set<string>();

  for (const u of users) {
    if (u.id === me.id) continue; // don't offer yourself
    seenUser.add(u.id);
    const group: RecipientOption["group"] =
      u.role === "admin" || u.branch === null ? "Leadership & HR" : "Managers";
    opts.push({
      key: `user:${u.id}`,
      name: u.name,
      email: u.email,
      branch: u.branch,
      group,
      userId: u.id,
      employeeId: u.employeeId ?? null,
    });
  }
  for (const e of employees) {
    const linked = byEmployeeId.get(e.id);
    if (linked) continue; // already offered as a login above
    opts.push({
      key: `emp:${e.id}`,
      name: e.name,
      email: e.email,
      branch: e.branch,
      group: "Employees",
      userId: null,
      employeeId: e.id,
    });
  }
  return opts;
}

/**
 * Senior management who must be alerted when a manager hits an insufficient-stock
 * hard stop on Check-Out and asks for help reconciling on-hand. Keep this list
 * here so it's a single place to change who gets pulled into the escalation.
 *   - Julie Glanville — Chief of Staff
 *   - Graham Foster — Director of Field Operations
 *   - Chris Slade
 */
export const INVENTORY_ESCALATION_EMAILS = [
  "jglanville@clementspestcontrol.com",
  "gfoster@clementspestcontrol.com",
  "c.slade@clementspestcontrol.com",
] as const;

/** Setting key holding an admin-editable, comma-separated escalation list. */
export const INVENTORY_ESCALATION_SETTING = "inventory_escalation_emails";

/**
 * The escalation stakeholder emails — from the `inventory_escalation_emails`
 * Setting when an admin has set one, otherwise the built-in default. Reading it
 * from a Setting means a director change (someone leaving) no longer requires a
 * code deploy. Falls back safely on any DB error.
 */
export async function inventoryEscalationEmails(): Promise<string[]> {
  try {
    const s = await prisma.setting.findUnique({ where: { key: INVENTORY_ESCALATION_SETTING } });
    const list = (s?.value ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (list.length) return list;
  } catch {
    /* fall through to the default */
  }
  return [...INVENTORY_ESCALATION_EMAILS];
}

/**
 * Resolve the inventory-escalation stakeholders (by email) to `user:<id>`
 * recipient keys, keeping only ACTIVE users that actually exist. Missing people
 * are simply skipped so an escalation never fails because someone left. The
 * reporting manager is filtered out (they're added to the thread as owner).
 */
export async function inventoryEscalationRecipientKeys(excludeUserId?: string): Promise<string[]> {
  const emails = await inventoryEscalationEmails();
  const users = await prisma.user.findMany({
    where: {
      active: true,
      email: { in: emails },
    },
    select: { id: true },
  });
  return users
    .filter((u) => u.id !== excludeUserId)
    .map((u) => `user:${u.id}`);
}

/** Resolve selected recipient keys to participant rows (userId/employeeId/name/email). */
export async function resolveRecipients(me: SessionUser, keys: string[]) {
  const opts = await recipientOptions(me);
  const byKey = new Map(opts.map((o) => [o.key, o]));
  const out: { userId: string | null; employeeId: string | null; name: string; email: string | null }[] = [];
  for (const k of keys) {
    const o = byKey.get(k);
    if (o) out.push({ userId: o.userId, employeeId: o.employeeId, name: o.name, email: o.email });
  }
  return out;
}

/** How many threads have unread activity for this user (drives the bell badge). */
export async function unreadCount(userId: string): Promise<number> {
  const parts = await prisma.threadParticipant.findMany({
    where: { userId },
    select: { lastReadAt: true, archivedAt: true, thread: { select: { updatedAt: true } } },
  });
  return parts.filter((p) => !isArchived(p.archivedAt, p.thread.updatedAt) && (!p.lastReadAt || p.thread.updatedAt > p.lastReadAt)).length;
}

/** Cleared by this person and nothing new since (a new message brings it back). */
export function isArchived(archivedAt: Date | null | undefined, updatedAt: Date): boolean {
  return !!archivedAt && updatedAt <= archivedAt;
}

export type ThreadListItem = {
  id: string;
  subject: string;
  status: string;
  contextType: string;
  contextLabel: string | null;
  contextHref: string | null;
  branch: string | null;
  updatedAt: Date;
  lastMessage: string;
  lastAuthor: string;
  unread: boolean;
  archived: boolean;
  participantNames: string[];
};

/** Threads this user is part of, newest activity first, with their unread flag. */
export async function listThreadsForUser(userId: string): Promise<ThreadListItem[]> {
  const parts = await prisma.threadParticipant.findMany({
    where: { userId },
    include: {
      thread: {
        include: {
          participants: { select: { name: true } },
          messages: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  return parts
    .map((p) => {
      const t = p.thread;
      const last = t.messages[0];
      return {
        id: t.id,
        subject: t.subject,
        status: t.status,
        contextType: t.contextType,
        contextLabel: t.contextLabel,
        contextHref: t.contextHref,
        branch: t.branch,
        updatedAt: t.updatedAt,
        lastMessage: last?.body ?? "",
        lastAuthor: last?.authorName ?? t.createdByName ?? "",
        unread: !p.lastReadAt || t.updatedAt > p.lastReadAt,
        archived: isArchived(p.archivedAt, t.updatedAt),
        participantNames: t.participants.map((x) => x.name),
      };
    })
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
}

/** Full thread for the detail view; returns null if the user isn't a participant. */
export async function threadDetail(id: string, userId: string) {
  const thread = await prisma.thread.findUnique({
    where: { id },
    include: {
      participants: { orderBy: { createdAt: "asc" } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!thread) return null;
  const me = thread.participants.find((p) => p.userId === userId);
  if (!me) return null;
  return { thread, me };
}

/** Mark a thread read for one user (clears their unread alert). */
export async function markRead(threadId: string, userId: string) {
  await prisma.threadParticipant.updateMany({
    where: { threadId, userId },
    data: { lastReadAt: new Date() },
  });
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Email everyone on the thread except the author, with a link back into the app. */
export async function notifyThread(opts: {
  threadId: string;
  subject: string;
  contextLabel: string | null;
  authorName: string;
  authorUserId: string | null;
  body: string;
  isNew: boolean;
}) {
  const parts = await prisma.threadParticipant.findMany({
    where: { threadId: opts.threadId, notifyEmail: true },
    select: { userId: true, email: true },
  });
  const recipients = parts
    .filter((p) => p.userId !== opts.authorUserId && p.email)
    .map((p) => p.email as string);
  if (recipients.length === 0) return;

  const link = `${base()}/inbox/${opts.threadId}`;
  const verb = opts.isNew ? "started a discussion" : "replied";
  const ctx = opts.contextLabel ? ` about ${escapeHtml(opts.contextLabel)}` : "";
  const html = `
    <div style="font-family:system-ui,Arial,sans-serif;max-width:520px">
      <p style="margin:0 0 4px"><strong>${escapeHtml(opts.authorName)}</strong> ${verb}${ctx} on CanopyOS.</p>
      <p style="margin:12px 0 4px;font-size:15px;font-weight:600">${escapeHtml(opts.subject)}</p>
      <blockquote style="margin:0;padding:10px 14px;border-left:3px solid #146A3A;background:#f4f7f2;color:#334">${escapeHtml(opts.body)}</blockquote>
      ${base() ? `<p style="margin:16px 0"><a href="${link}" style="background:#146A3A;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;font-weight:600">Open the discussion</a></p>` : ""}
      <p style="margin:12px 0 0;font-size:12px;color:#889">Reply inside the portal to keep the conversation in one place.</p>
    </div>`;
  const text = `${opts.authorName} ${verb}${opts.contextLabel ? ` about ${opts.contextLabel}` : ""}.\n\n${opts.subject}\n\n${opts.body}\n\n${link}`;

  await sendEmail({
    to: recipients,
    subject: `${opts.isNew ? "New discussion" : "New reply"}: ${opts.subject}`,
    html,
    text,
    kind: "thread_message",
    relatedType: "thread",
    relatedId: opts.threadId,
  });
}

// ---------------------------------------------------------------------------
// System (lifecycle) notifications → the in-app Inbox.
//
// Every People/HR lifecycle event (PTO decision, review assignment / signature-
// needed, training assignment, onboarding submit) opens — or appends to — an
// Inbox thread for the affected person, IN ADDITION to the existing email. The
// Inbox is the reliable channel: it survives email being unconfigured (a state
// the app admits to), so nothing silently fails. Author is "CanopyOS" (no login),
// recipients keep their unread flag until they open it, and `notifyThread` still
// fans out email to anyone who has an address.
// ---------------------------------------------------------------------------

/** The system author name shown on lifecycle Inbox notices. */
export const SYSTEM_AUTHOR = "CanopyOS";

export type SystemRecipient = {
  userId?: string | null;
  employeeId?: string | null;
  name: string;
  email?: string | null;
};

const SYSTEM_CONTEXT = new Set(["reminder", "alert", "employee", "vehicle", "general"]);

/** Resolve an employee to a notifiable recipient — their linked login (so it
 *  lands in their in-app Inbox) plus the best email we have for them. Returns
 *  null when the employee doesn't exist. */
export async function employeeRecipient(employeeId: string): Promise<SystemRecipient | null> {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      name: true,
      email: true,
      personalEmail: true,
      user: { select: { id: true, email: true } },
    },
  });
  if (!emp) return null;
  return {
    userId: emp.user?.id ?? null,
    employeeId: emp.id,
    name: emp.name,
    email: emp.user?.email ?? emp.email ?? emp.personalEmail ?? null,
  };
}

/** The People-team recipients for an HR-facing lifecycle notice: active logins
 *  carrying the HR flag, falling back to admins so an alert is never dropped. */
export async function hrRecipients(excludeUserId?: string): Promise<SystemRecipient[]> {
  let users = await prisma.user.findMany({
    where: { active: true, hrAccess: true },
    select: { id: true, name: true, email: true, employeeId: true },
  });
  if (users.length === 0) {
    users = await prisma.user.findMany({
      where: { active: true, role: "admin" },
      select: { id: true, name: true, email: true, employeeId: true },
    });
  }
  return users
    .filter((u) => u.id !== excludeUserId)
    .map((u) => ({ userId: u.id, employeeId: u.employeeId, name: u.name, email: u.email }));
}

/** The branch-supervisor recipients for a branch: active manager logins whose
 *  home branch matches. Empty when the branch has no manager on file (callers
 *  fall back to HR so a request is never orphaned). */
export async function branchSupervisorRecipients(branch: string | null, excludeUserId?: string): Promise<SystemRecipient[]> {
  if (!branch) return [];
  const mgrs = await prisma.user.findMany({
    where: { active: true, role: "manager", branch },
    select: { id: true, name: true, email: true, employeeId: true },
  });
  return mgrs
    .filter((u) => u.id !== excludeUserId)
    .map((u) => ({ userId: u.id, employeeId: u.employeeId, name: u.name, email: u.email }));
}

/**
 * Open a system Inbox thread addressed to one or more people for a lifecycle
 * event, and fan out the email too. Recipients are de-duped (by login, then
 * employee, then email) and anyone with neither a login nor an email is dropped.
 * Returns the thread id, or null when there's no one to notify. Always safe to
 * call best-effort (callers wrap in catch) — a notification must never block the
 * underlying action.
 */
export async function postSystemThread(opts: {
  subject: string;
  body: string;
  recipients: SystemRecipient[];
  contextType?: string;
  contextLabel?: string | null;
  contextHref?: string | null;
  branch?: string | null;
  authorName?: string;
  /** When false, the in-app Inbox thread is still created but NO "New discussion"
   *  email is sent (use when a dedicated, purpose-built email is sent separately). */
  emailParticipants?: boolean;
}): Promise<string | null> {
  const seen = new Set<string>();
  const parts: { userId: string | null; employeeId: string | null; name: string; email: string | null }[] = [];
  for (const r of opts.recipients) {
    if (!r) continue;
    // Must be reachable somewhere — a login (Inbox) or an email.
    if (!r.userId && !r.email) continue;
    const key = r.userId ? `u:${r.userId}` : r.employeeId ? `e:${r.employeeId}` : `m:${(r.email as string).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push({ userId: r.userId ?? null, employeeId: r.employeeId ?? null, name: r.name, email: r.email ?? null });
  }
  if (parts.length === 0) return null;

  const author = opts.authorName ?? SYSTEM_AUTHOR;
  const now = new Date();
  const contextType = SYSTEM_CONTEXT.has(opts.contextType ?? "") ? (opts.contextType as string) : "general";

  const thread = await prisma.thread.create({
    data: {
      subject: opts.subject,
      branch: opts.branch ?? null,
      contextType,
      contextLabel: opts.contextLabel ?? null,
      contextHref: opts.contextHref ?? null,
      createdByName: author,
      updatedAt: now,
      messages: { create: { authorName: author, body: opts.body } },
      // Recipients keep lastReadAt null → the notice shows unread until opened.
      participants: { create: parts },
    },
  });

  if (opts.emailParticipants !== false) {
    await notifyThread({
      threadId: thread.id,
      subject: opts.subject,
      contextLabel: opts.contextLabel ?? null,
      authorName: author,
      authorUserId: null,
      body: opts.body,
      isNew: true,
    }).catch(() => {});
  }

  return thread.id;
}

export function contextLabelFor(type: string, label: string | null) {
  if (label) return label;
  return type === "general" ? "" : type;
}

/** Small human summary of who's on a thread, for list rows. */
export function participantSummary(names: string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} +${names.length - max}`;
}

export { branchLabel };
