import { randomBytes } from "node:crypto";
import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { branchLabel } from "@/lib/management";
import { REVIEW_LABEL, type SignRole } from "@/lib/review-forms";
import { postSystemThread, employeeRecipient, hrRecipients, type SystemRecipient } from "@/lib/threads";
import { inboxNotified, emailNotified, mergeNotified, type NotifiedPerson } from "@/lib/submit-receipt";

// New-hire 30 / 60-day reviews — server side. The role-specific FORMS and the
// pure helpers that both server and client share live in `lib/review-forms.ts`
// (client-safe: no server imports). This module re-exports them so existing
// `@/lib/review` imports keep working, and adds the Prisma queries + email.

export * from "@/lib/review-forms";

/**
 * Send the "review assigned" notifications — the reviewer (in-app link) and the
 * employee (scheduled notice). Shared by the HR `send` action and the
 * auto-assign path in `scheduleNewHireReviews`.
 */
export async function notifyReviewAssigned(params: {
  reviewId: string;
  employeeName: string;
  employeeEmail: string | null;
  reviewerName: string;
  reviewerEmail: string;
  type: string;
  branch: string | null;
  dueDate: Date;
}): Promise<NotifiedPerson[]> {
  const label = REVIEW_LABEL[params.type] ?? "review";
  const b = params.branch ? ` (${branchLabel(params.branch)})` : "";
  const link = `${appUrl()}/reviews/${params.reviewId}`;
  // Who this reached — returned for the submit confirmation (lib/submit-receipt.ts).
  const notified: NotifiedPerson[][] = [emailNotified(params.reviewerName, params.reviewerEmail, "Reviewer")];

  await sendEmail({
    to: params.reviewerEmail,
    subject: `Action needed: conduct ${params.employeeName}'s ${label}`,
    kind: "review_assigned",
    relatedType: "newhire_review",
    relatedId: params.reviewId,
    text: `You've been asked to conduct ${params.employeeName}'s ${label}${b}, due ${params.dueDate.toLocaleDateString()}.\n\nOpen the review, complete it with the employee, and both of you sign:\n${link}\n\n— CanopyOS`,
    html: `<p>You've been asked to conduct <strong>${params.employeeName}</strong>'s <strong>${label}</strong>${b}, due ${params.dueDate.toLocaleDateString()}.</p><p><a href="${link}">Open the review →</a></p><p>Complete it with the employee, then both of you sign. It then returns to HR for final approval.</p><p>— CanopyOS</p>`,
  });

  if (params.employeeEmail) {
    notified.push(emailNotified(params.employeeName, params.employeeEmail, "Employee reviewed"));
    await sendEmail({
      to: params.employeeEmail,
      subject: `Your ${label} is scheduled`,
      kind: "review_employee_notice",
      relatedType: "newhire_review",
      relatedId: params.reviewId,
      text: `Hi ${params.employeeName.split(" ")[0]},\n\nYour ${label} with ${params.reviewerName} is scheduled (target ${params.dueDate.toLocaleDateString()}). You'll complete it together and sign it in the portal.\n\n— CanopyOS`,
      html: `<p>Hi ${params.employeeName.split(" ")[0]},</p><p>Your <strong>${label}</strong> with ${params.reviewerName} is scheduled (target ${params.dueDate.toLocaleDateString()}). You'll complete it together and sign it in the portal.</p><p>— CanopyOS</p>`,
    });
  }

  // In-app Inbox notices (the reliable channel). Resolve the reviewer login + the
  // subject employee from the review itself so BOTH the HR "send" path and the
  // auto-assign cron get Inbox delivery without changing their call sites. Best-
  // effort — a failed notice never blocks assignment.
  try {
    const review = await prisma.newHireReview.findUnique({
      where: { id: params.reviewId },
      select: { reviewerUserId: true, employeeId: true },
    });
    const href = `/reviews/${params.reviewId}`;
    if (review?.reviewerUserId) {
      const reviewerRecip = { userId: review.reviewerUserId, name: params.reviewerName, email: params.reviewerEmail };
      await postSystemThread({
        subject: `Action needed: ${params.employeeName}'s ${label}`,
        body: `You've been asked to conduct ${params.employeeName}'s ${label}${b}, due ${params.dueDate.toLocaleDateString()}. Open it, complete it with the employee, and both of you sign.`,
        recipients: [reviewerRecip],
        contextType: "reminder",
        contextLabel: `${label} — ${params.employeeName}`,
        contextHref: href,
        branch: params.branch,
      });
      notified.push(inboxNotified([reviewerRecip], { role: "Reviewer" }));
    }
    if (review?.employeeId) {
      const recip = await employeeRecipient(review.employeeId);
      if (recip) {
        await postSystemThread({
          subject: `Your ${label} is scheduled`,
          body: `Your ${label} with ${params.reviewerName} is scheduled (target ${params.dueDate.toLocaleDateString()}). You'll complete it together and sign it in the portal.`,
          recipients: [recip],
          contextType: "reminder",
          contextLabel: `Your ${label}`,
          contextHref: href,
          branch: params.branch,
        });
        notified.push(inboxNotified([recip], { role: "Employee reviewed" }));
      }
    }
  } catch {
    /* non-fatal */
  }
  return mergeNotified(...notified);
}

/**
 * In-app Inbox notice that a review now needs someone's signature — the employee
 * (after the reviewer signs) or HR (once both have signed). Email for these
 * already goes out from the reviews API; this adds the reliable Inbox channel.
 */
export async function notifyReviewSignNeeded(params: {
  reviewId: string;
  role: "employee" | "hr";
  employeeName: string;
  employeeId: string;
  label: string;
  branch: string | null;
}): Promise<NotifiedPerson[]> {
  const href = `/reviews/${params.reviewId}`;
  let recipients: SystemRecipient[] = [];
  let subject = "";
  let body = "";
  if (params.role === "employee") {
    const recip = await employeeRecipient(params.employeeId);
    if (!recip) return [];
    recipients = [recip];
    subject = `Your signature is needed: ${params.label}`;
    body = `Your reviewer has signed your ${params.label}. Please review it and add your signature.`;
  } else {
    recipients = await hrRecipients();
    subject = `Ready for approval: ${params.employeeName}'s ${params.label}`;
    body = `${params.employeeName} and their reviewer have both signed the ${params.label}. Please review and give final approval.`;
  }
  const id = await postSystemThread({
    subject,
    body,
    recipients,
    contextType: "reminder",
    contextLabel: params.role === "employee" ? `Your ${params.label}` : `${params.label} — ${params.employeeName}`,
    contextHref: href,
    branch: params.branch,
  }).catch(() => null);
  return id ? inboxNotified(recipients, { role: params.role === "employee" ? "Employee reviewed — to sign" : "HR — final approval" }) : [];
}

/**
 * Re-invite the people whose signatures were just cleared on a reopen/reset, each
 * through the channel they actually use. This is the fix for a reopened review
 * stranding the reviewee: the reopen branch previously cleared signatures and
 * recomputed status but notified NO ONE.
 *
 *  - **Reviewee (employee)**: the reliable channel is the EMAILED one-time token
 *    link (`/review-sign/<token>`), because the reviewee may have no linked login
 *    (e.g. a field advisor). We reuse the existing `employeeToken`, minting one if
 *    missing (exactly like the assign path), email it to their work email (falling
 *    back to personal email), and ALSO post an Inbox nudge for a reviewee who does
 *    have a login.
 *  - **Reviewer**: notified in-app (Inbox) and by email to their user address,
 *    linking back to the in-app review at `/reviews/<id>`.
 *
 * Every send is best-effort (wrapped in `.catch`) so a notification failure can
 * never break the reopen itself.
 */
export async function notifyReviewReopened(params: {
  reviewId: string;
  roles: SignRole[];
}): Promise<NotifiedPerson[]> {
  const review = await prisma.newHireReview.findUnique({
    where: { id: params.reviewId },
    include: { employee: { select: { id: true, name: true, email: true, personalEmail: true, branch: true } } },
  });
  if (!review) return [];
  const notified: NotifiedPerson[][] = [];
  const label = REVIEW_LABEL[review.type] ?? "review";
  const b = review.branch ? ` (${branchLabel(review.branch)})` : "";
  const reviewLink = `${appUrl()}/reviews/${review.id}`;

  // ---- Reviewee: emailed token link (works with NO login) + Inbox nudge -------
  if (params.roles.includes("employee")) {
    let token = review.employeeToken;
    if (!token) {
      token = randomBytes(24).toString("hex");
      await prisma.newHireReview
        .update({ where: { id: review.id }, data: { employeeToken: token } })
        .catch(() => {});
    }
    const signLink = `${appUrl()}/review-sign/${token}`;
    const first = review.employee.name.split(" ")[0];
    const to = review.employee.email ?? review.employee.personalEmail ?? null;
    await sendEmail({
      to,
      subject: `Action needed: your ${label} was reopened`,
      kind: "review_reopened_employee",
      relatedType: "newhire_review",
      relatedId: review.id,
      text: `Hi ${first},\n\nYour ${label}${b} was reopened and needs your answers and signature again. Open your secure link to finish your questions and e-sign:\n${signLink}\n\n— CanopyOS`,
      html: `<p>Hi ${first},</p><p>Your <strong>${label}</strong>${b} was reopened and needs your answers and signature again.</p><p><a href="${signLink}">Finish your questions &amp; e-sign →</a></p><p>— CanopyOS</p>`,
    }).catch(() => {});
    notified.push(emailNotified(review.employee.name, to, "Employee reviewed — to re-sign"));
    try {
      const recip = await employeeRecipient(review.employee.id);
      if (recip) {
        notified.push(inboxNotified([recip], { role: "Employee reviewed — to re-sign" }));
        await postSystemThread({
          subject: `Your ${label} was reopened`,
          body: `Your ${label} was reopened and needs your answers and signature again. Open it to finish your questions and e-sign.`,
          recipients: [recip],
          contextType: "reminder",
          contextLabel: `Your ${label}`,
          contextHref: `/review-sign/${token}`,
          branch: review.branch,
        }).catch(() => {});
      }
    } catch {
      /* non-fatal */
    }
  }

  // ---- Reviewer: in-app Inbox + email to their user address --------------------
  if (params.roles.includes("reviewer") && review.reviewerUserId) {
    const reviewer = await prisma.user
      .findUnique({ where: { id: review.reviewerUserId }, select: { id: true, name: true, email: true } })
      .catch(() => null);
    if (reviewer) {
      await sendEmail({
        to: reviewer.email,
        subject: `Action needed: ${review.employee.name}'s ${label} was reopened`,
        kind: "review_reopened_reviewer",
        relatedType: "newhire_review",
        relatedId: review.id,
        text: `${review.employee.name}'s ${label}${b} was reopened and needs your review and signature again:\n${reviewLink}\n\n— CanopyOS`,
        html: `<p><strong>${review.employee.name}</strong>'s <strong>${label}</strong>${b} was reopened and needs your review and signature again.</p><p><a href="${reviewLink}">Open the review →</a></p><p>— CanopyOS</p>`,
      }).catch(() => {});
      const reviewerRecip = { userId: reviewer.id, name: reviewer.name, email: reviewer.email };
      notified.push(emailNotified(reviewer.name, reviewer.email, "Reviewer — to re-sign"), inboxNotified([reviewerRecip], { role: "Reviewer — to re-sign" }));
      await postSystemThread({
        subject: `${review.employee.name}'s ${label} was reopened`,
        body: `${review.employee.name}'s ${label} was reopened and needs your review and signature again.`,
        recipients: [{ userId: reviewer.id, name: reviewer.name, email: reviewer.email }],
        contextType: "reminder",
        contextLabel: `${label} — ${review.employee.name}`,
        contextHref: `/reviews/${review.id}`,
        branch: review.branch,
      }).catch(() => {});
    }
  }
  return mergeNotified(...notified);
}

/**
 * Re-send the employee their one-time sign link WITHOUT touching any signatures or
 * status — the new-hire equivalent of the quarterly scorecard "resend." For when
 * the employee never received their copy to sign (reuses the live token, mints one
 * if missing). Emails the token link (work email, then personal) + an Inbox nudge.
 */
export async function notifyReviewResent(reviewId: string): Promise<{ to: string | null; notified: NotifiedPerson[] }> {
  const review = await prisma.newHireReview.findUnique({
    where: { id: reviewId },
    include: { employee: { select: { id: true, name: true, email: true, personalEmail: true, branch: true } } },
  });
  if (!review) return { to: null, notified: [] };
  const label = REVIEW_LABEL[review.type] ?? "review";
  const b = review.branch ? ` (${branchLabel(review.branch)})` : "";
  let token = review.employeeToken;
  if (!token) {
    token = randomBytes(24).toString("hex");
    await prisma.newHireReview.update({ where: { id: review.id }, data: { employeeToken: token } }).catch(() => {});
  }
  const signLink = `${appUrl()}/review-sign/${token}`;
  const first = review.employee.name.split(" ")[0];
  const to = review.employee.email ?? review.employee.personalEmail ?? null;
  await sendEmail({
    to,
    subject: `Action needed: sign your ${label}`,
    kind: "review_resend_employee",
    relatedType: "newhire_review",
    relatedId: review.id,
    text: `Hi ${first},\n\nHere is your ${label}${b} to review and e-sign. Open your secure link to finish your questions and sign:\n${signLink}\n\n— CanopyOS`,
    html: `<p>Hi ${first},</p><p>Here is your <strong>${label}</strong>${b} to review and e-sign.</p><p><a href="${signLink}">Open &amp; e-sign →</a></p><p>— CanopyOS</p>`,
  }).catch(() => {});
  const notified: NotifiedPerson[][] = [emailNotified(review.employee.name, to, "Employee reviewed — to sign")];
  try {
    const recip = await employeeRecipient(review.employee.id);
    if (recip) {
      notified.push(inboxNotified([recip], { role: "Employee reviewed — to sign" }));
      await postSystemThread({
        subject: `Sign your ${label}`,
        body: `Please review and e-sign your ${label}.`,
        recipients: [recip],
        contextType: "reminder",
        contextLabel: `Your ${label}`,
        contextHref: `/review-sign/${token}`,
        branch: review.branch,
      }).catch(() => {});
    }
  } catch {
    /* non-fatal */
  }
  return { to, notified: mergeNotified(...notified) };
}

/**
 * Tell HR a previously-signed review was reopened and revised — so the updated
 * version is on their radar for re-approval. Paired with the reopen's employee
 * re-invite, this is "a revised review automatically goes to the employee AND HR."
 */
export async function notifyReviewRevisedHr(reviewId: string): Promise<NotifiedPerson[]> {
  const review = await prisma.newHireReview.findUnique({
    where: { id: reviewId },
    include: { employee: { select: { name: true, branch: true } } },
  });
  if (!review) return [];
  const label = REVIEW_LABEL[review.type] ?? "review";
  const recipients = await hrRecipients();
  if (recipients.length === 0) return [];
  const id = await postSystemThread({
    subject: `Revised: ${review.employee.name}'s ${label}`,
    body: `${review.employee.name}'s ${label} was reopened and revised after being signed. The employee has been asked to re-sign; it will return to HR for final approval.`,
    recipients,
    contextType: "reminder",
    contextLabel: `${label} — ${review.employee.name}`,
    contextHref: `/reviews/${review.id}`,
    branch: review.branch,
  }).catch(() => null);
  return id ? inboxNotified(recipients, { role: "HR — revised review" }) : [];
}

export async function reviewsForEmployee(employeeId: string) {
  return prisma.newHireReview.findMany({ where: { employeeId }, orderBy: { dueDate: "asc" } });
}

/** HR view — every review, newest-due first, with employee context. */
export async function allReviews(status?: string) {
  return prisma.newHireReview.findMany({
    where: status ? { status } : undefined,
    orderBy: [{ dueDate: "asc" }],
    include: { employee: { select: { name: true, branch: true, role: true, title: true, user: { select: { accessLevel: true } } } } },
  });
}

export function reviewFullySigned(r: { reviewerSignedAt: Date | null; employeeSignedAt: Date | null }): boolean {
  return !!r.reviewerSignedAt && !!r.employeeSignedAt;
}

/** A reviewer/coordinator's active reviews (dashboard). Includes "due" — a review
 * can be assigned to a reviewer (reviewerUserId set) while still "due" (scheduled
 * but not yet formally "sent" by HR), and the assigned reviewer should still be
 * alerted and able to start it. Only completed reviews drop off. (reviewerUserId
 * filtering means an unassigned "due" review never shows here.) */
export async function reviewsForReviewer(userId: string) {
  return prisma.newHireReview.findMany({
    where: { reviewerUserId: userId, status: { in: ["due", "sent", "in_progress", "pending_approval"] } },
    include: { employee: { select: { name: true } } },
    orderBy: { dueDate: "asc" },
  });
}

/** An employee's own reviews (their dashboard) — actionable + recently completed. */
export async function openReviewsForEmployee(employeeId: string) {
  return prisma.newHireReview.findMany({
    where: { employeeId, status: { in: ["sent", "in_progress", "pending_approval"] } },
    orderBy: { dueDate: "asc" },
  });
}

/** A single review with the employee it belongs to. */
export async function reviewById(id: string) {
  return prisma.newHireReview.findUnique({
    where: { id },
    include: { employee: { select: { id: true, name: true, email: true, branch: true, role: true, title: true, user: { select: { accessLevel: true } } } } },
  });
}

/**
 * Everyone HR can assign to conduct a review. A reviewer signs in to fill and
 * sign, so candidates are people with a login: every active employee account
 * plus any manager/admin. Not role-restricted — HR can pick any employee.
 */
export async function reviewerCandidates(_branch?: string | null) {
  const users = await prisma.user.findMany({
    where: { active: true, OR: [{ employeeId: { not: null } }, { role: { in: ["manager", "admin"] } }] },
    select: { id: true, name: true, email: true, role: true, branch: true },
    orderBy: [{ name: "asc" }],
  });
  // De-dupe by name (a person shouldn't appear twice) and drop the generic
  // shared admin login from the picker.
  const seen = new Set<string>();
  return users.filter((u) => {
    const key = u.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Completed reviews for a profile (with signatures) — shown on the personnel folder. */
export async function completedReviewsForEmployee(employeeId: string) {
  return prisma.newHireReview.findMany({
    where: { employeeId, status: "completed" },
    orderBy: { completedAt: "desc" },
  });
}
