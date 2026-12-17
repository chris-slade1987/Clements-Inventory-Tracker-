import { appUrl } from "@/lib/app-url";
import { fail } from "@/lib/http";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { getHrEmail } from "@/lib/personnel";
import {
  REVIEW_LABEL,
  isReviewTemplate,
  notifyReviewAssigned,
  notifyReviewSignNeeded,
  notifyReviewReopened,
  notifyReviewResent,
  notifyReviewRevisedHr,
  getReviewForm,
  templateForEmployee,
  parseResponses,
  incompleteQuestionsForRole,
} from "@/lib/review";
import { branchLabel } from "@/lib/management";
import { sendEmail } from "@/lib/email";
import { emailNotified, mergeNotified, type NotifiedPerson, type SavedLocation } from "@/lib/submit-receipt";

export const runtime = "nodejs";
export const maxDuration = 20;

const str = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};
const base = () => appUrl();

// New-hire 30/60-day review workflow.
//   send  — HR assigns a reviewer, notifies reviewer + employee (HR only)
//   save  — reviewer (or HR) saves the in-progress form
//   sign  — reviewer / employee / HR apply their e-signature (3 total)
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const action = str(body?.action);
  const reviewId = str(body?.reviewId);
  if (!action || !reviewId) return NextResponse.json({ error: "Missing action or review." }, { status: 400 });

  const review = await prisma.newHireReview.findUnique({
    where: { id: reviewId },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          email: true,
          personalEmail: true,
          branch: true,
          role: true,
          title: true,
          user: { select: { accessLevel: true } },
        },
      },
    },
  });
  if (!review) return NextResponse.json({ error: "Review not found." }, { status: 404 });

  // Who may ADMINISTER a review (assign, reschedule, reopen, reset, sign on
  // behalf, final approval): super admins only (Chris, Julie, April). COO
  // 2026-12-08: a review is seen only by its reviewer, the person reviewed, their
  // direct supervisor and super admins — an HR flag or a team-scoped admin role
  // no longer reaches someone else's review (see lib/review-access.ts).
  const hr = isSuperAdmin(user);
  const hrManage = hr;
  const isReviewer = !!review.reviewerUserId && review.reviewerUserId === user.id;
  const isSubjectEmployee = !!user.employeeId && user.employeeId === review.employeeId;
  const label = REVIEW_LABEL[review.type] ?? "review";
  const b = review.branch ? ` (${branchLabel(review.branch)})` : "";
  const link = (id: string) => `${base()}/reviews/${id}`;
  // Where this review lives — returned with each submission for the confirmation
  // dialog (components/SubmitConfirmation.tsx), alongside who was notified.
  const savedTo: SavedLocation[] = [
    { label: `${label[0].toUpperCase()}${label.slice(1)} · ${review.employee.name}`, href: `/reviews/${review.id}` },
    { label: `${review.employee.name}'s personnel file → Reviews` },
  ];

  try {
    // ---- send: HR assigns a reviewer & notifies both parties ----------------
    if (action === "send") {
      if (!hr) return NextResponse.json({ error: "Only HR can assign a reviewer." }, { status: 403 });
      const reviewerUserId = str(body?.reviewerUserId);
      if (!reviewerUserId) return NextResponse.json({ error: "Choose who will conduct the review." }, { status: 400 });
      const reviewer = await prisma.user.findUnique({ where: { id: reviewerUserId }, select: { id: true, name: true, email: true } });
      if (!reviewer) return NextResponse.json({ error: "Reviewer not found." }, { status: 404 });

      // HR may also set/override the form while assigning (off-list roles).
      const sendTemplate = str(body?.template);
      if (sendTemplate && !isReviewTemplate(sendTemplate)) return NextResponse.json({ error: "Unknown review form." }, { status: 400 });

      const token = review.employeeToken ?? randomBytes(24).toString("hex");
      const updated = await prisma.newHireReview.update({
        where: { id: review.id },
        data: {
          reviewerUserId: reviewer.id,
          reviewerName: reviewer.name,
          employeeToken: token,
          template: sendTemplate ?? review.template,
          status: review.status === "due" || review.status === "sent" ? "sent" : review.status,
          sentAt: review.sentAt ?? new Date(),
        },
      });

      // Quiet the "assign a reviewer" alert now that it's assigned.
      await prisma.alert.updateMany({ where: { dedupeKey: `review_due:${review.id}`, status: "open" }, data: { status: "dismissed" } });

      // Notify the reviewer + employee (shared with the auto-assign job).
      const notified = await notifyReviewAssigned({
        reviewId: review.id,
        employeeName: review.employee.name,
        employeeEmail: review.employee.email,
        reviewerName: reviewer.name,
        reviewerEmail: reviewer.email,
        type: review.type,
        branch: review.branch,
        dueDate: review.dueDate,
      });
      return NextResponse.json({ ok: true, status: updated.status, notified, savedTo });
    }

    // ---- resend: re-send the employee their copy to sign (no sig changes) -----
    // The new-hire equivalent of the quarterly scorecard "resend" — for when the
    // employee never received their copy (e.g. Matthew's review). Reviewer, HR, or
    // a super admin may resend; signatures and status are untouched.
    if (action === "resend") {
      if (!hr && !isReviewer) return NextResponse.json({ error: "Only the reviewer, HR, or a super admin can resend a review." }, { status: 403 });
      if (review.status === "completed") return NextResponse.json({ error: "This review is already complete and signed." }, { status: 400 });
      if (review.status === "dismissed") return NextResponse.json({ error: "Restore the review before resending it." }, { status: 400 });
      const { to, notified } = await notifyReviewResent(review.id);
      return NextResponse.json({ ok: true, emailedTo: to, notified, savedTo });
    }

    // ---- reschedule: set a new due date (delay / postpone any review) ---------
    // Super admin / HR director can push a due date out — e.g. the employee is on
    // prescheduled leave — so the review stops reading overdue. Also re-opens a
    // dismissed review back onto the outstanding list at the new date.
    if (action === "reschedule") {
      if (!hr) return NextResponse.json({ error: "Only HR or a super admin can reschedule a review." }, { status: 403 });
      const dueStr = str(body?.dueDate);
      if (!dueStr) return NextResponse.json({ error: "Pick a new due date." }, { status: 400 });
      const due = new Date(dueStr);
      if (isNaN(due.getTime())) return NextResponse.json({ error: "That date isn't valid." }, { status: 400 });
      // Normalize to end-of-day local so "due today" isn't instantly overdue.
      due.setHours(23, 59, 59, 999);
      const data: Record<string, unknown> = { dueDate: due };
      // A dismissed review being rescheduled comes back onto the list.
      if (review.status === "dismissed") {
        const hasResponses = review.responses && review.responses !== "{}";
        data.status = review.hrSignedAt
          ? "completed"
          : review.reviewerSignedAt && review.employeeSignedAt
            ? "pending_approval"
            : review.reviewerSignedAt || review.employeeSignedAt || hasResponses
              ? "in_progress"
              : review.reviewerUserId
                ? "sent"
                : "due";
        data.dismissedByName = null;
        data.dismissedAt = null;
      }
      await prisma.newHireReview.update({ where: { id: review.id }, data });
      return NextResponse.json({ ok: true, dueDate: due.toISOString() });
    }

    // ---- set_template: HR changes which role form the hire is on -------------
    if (action === "set_template") {
      if (!hrManage) return NextResponse.json({ error: "Only HR can change the review form." }, { status: 403 });
      const template = str(body?.template);
      if (!isReviewTemplate(template)) return NextResponse.json({ error: "Unknown review form." }, { status: 400 });
      if (review.status === "completed") return NextResponse.json({ error: "This review is completed — reopen it before changing the form." }, { status: 400 });
      await prisma.newHireReview.update({ where: { id: review.id }, data: { template } });
      return NextResponse.json({ ok: true, template });
    }

    // ---- save: reviewer/HR saves the form -----------------------------------
    if (action === "save") {
      if (!isReviewer && !hr) return NextResponse.json({ error: "Only the assigned reviewer or HR can edit this review." }, { status: 403 });
      const responses = body?.responses && typeof body.responses === "object" ? JSON.stringify(body.responses) : review.responses;
      await prisma.newHireReview.update({
        where: { id: review.id },
        data: {
          responses,
          overallRating: str(body?.overallRating) ?? review.overallRating,
          nextSteps: str(body?.nextSteps) ?? review.nextSteps,
          status: review.status === "sent" || review.status === "due" ? "in_progress" : review.status,
        },
      });
      return NextResponse.json({ ok: true });
    }

    // ---- sign: apply an e-signature -----------------------------------------
    if (action === "sign") {
      const role = str(body?.role);
      const signerName = str(body?.signerName);
      if (!signerName) return NextResponse.json({ error: "Type your full name to sign." }, { status: 400 });
      if (body?.agree !== true) return NextResponse.json({ error: "You must confirm the acknowledgment to sign." }, { status: 400 });
      const now = new Date();
      const notified: NotifiedPerson[][] = [];

      // A role may only sign once it has answered all of its own questions — the
      // authoritative check, mirrored in both signer UIs. (HR final approval is
      // gated separately below on the two prior signatures.)
      const resolvedTemplate = review.template ?? templateForEmployee(review.employee) ?? "technician";
      const form = getReviewForm(resolvedTemplate, review.type);
      const responses = parseResponses(review.responses);

      if (role === "reviewer") {
        if (!isReviewer && !hr) return NextResponse.json({ error: "Only the assigned reviewer can sign here." }, { status: 403 });
        if (incompleteQuestionsForRole(form, responses, "reviewer").length > 0)
          return NextResponse.json({ error: "Answer all of your questions before signing." }, { status: 400 });
        await prisma.newHireReview.update({ where: { id: review.id }, data: { reviewerSignedName: signerName, reviewerSignedAt: now, status: review.status === "sent" || review.status === "due" ? "in_progress" : review.status } });
        // It's now the employee's turn to sign — Inbox nudge (email already on file).
        if (!review.employeeSignedAt) {
          notified.push(await notifyReviewSignNeeded({ reviewId: review.id, role: "employee", employeeName: review.employee.name, employeeId: review.employeeId, label, branch: review.branch }).catch(() => []));
        }
      } else if (role === "employee") {
        if (!isSubjectEmployee && !hr) return NextResponse.json({ error: "Only the employee can sign here." }, { status: 403 });
        if (incompleteQuestionsForRole(form, responses, "employee").length > 0)
          return NextResponse.json({ error: "Answer all of your questions before signing." }, { status: 400 });
        await prisma.newHireReview.update({ where: { id: review.id }, data: { employeeSignedName: signerName, employeeSignedAt: now } });
      } else if (role === "hr") {
        if (!hr) return NextResponse.json({ error: "Only HR can give final approval." }, { status: 403 });
        if (!review.reviewerSignedAt || !review.employeeSignedAt)
          return NextResponse.json({ error: "Both the reviewer and employee must sign before HR approval." }, { status: 400 });
        await prisma.newHireReview.update({ where: { id: review.id }, data: { hrSignedName: signerName, hrSignedAt: now, status: "completed", completedAt: now, hrNotes: str(body?.hrNotes) ?? review.hrNotes } });
        // No standalone "completed & approved" self-receipt to reviewer+employee —
        // the completion already shows on-screen and is filed to the record.
        return NextResponse.json({ ok: true, status: "completed", notified: [], savedTo });
      } else {
        return NextResponse.json({ error: "Unknown signature role." }, { status: 400 });
      }

      // After reviewer/employee signs: if both are signed, hand back to HR.
      const fresh = await prisma.newHireReview.findUnique({ where: { id: review.id } });
      if (fresh && fresh.reviewerSignedAt && fresh.employeeSignedAt && fresh.status !== "pending_approval" && fresh.status !== "completed") {
        await prisma.newHireReview.update({ where: { id: review.id }, data: { status: "pending_approval" } });
        const hrEmail = await getHrEmail();
        notified.push(emailNotified("HR mailbox", hrEmail, "Final approval"));
        await sendEmail({
          to: hrEmail,
          subject: `Ready for approval: ${review.employee.name}'s ${label}`,
          kind: "review_pending_approval",
          relatedType: "newhire_review",
          relatedId: review.id,
          text: `${review.employee.name}${b} and their reviewer have both signed the ${label}. Please review and give final approval:\n${link(review.id)}\n\n— CanopyOS`,
          html: `<p><strong>${review.employee.name}</strong>${b} and their reviewer have both signed the <strong>${label}</strong>.</p><p><a href="${link(review.id)}">Review &amp; give final approval →</a></p><p>— CanopyOS</p>`,
        });
        // Reliable Inbox nudge to the HR team for final approval.
        notified.push(await notifyReviewSignNeeded({ reviewId: review.id, role: "hr", employeeName: review.employee.name, employeeId: review.employeeId, label, branch: review.branch }).catch(() => []));
      }
      return NextResponse.json({ ok: true, notified: mergeNotified(...notified), savedTo });
    }

    // ---- reset / reopen / recreate (HR & admin only) ------------------------
    // Undo signatures or send a review back to editable when a correction is
    // needed (e.g. someone signed by mistake).
    if (action === "reset_signature" || action === "reopen" || action === "recreate") {
      if (!hr) return NextResponse.json({ error: "Only HR or an admin can reset a review." }, { status: 403 });

      const data: Record<string, unknown> = {};
      if (action === "reset_signature") {
        const role = str(body?.role);
        if (role === "reviewer") { data.reviewerSignedName = null; data.reviewerSignedAt = null; }
        else if (role === "employee") { data.employeeSignedName = null; data.employeeSignedAt = null; }
        else if (role === "hr") { data.hrSignedName = null; data.hrSignedAt = null; }
        else return NextResponse.json({ error: "Unknown signature role." }, { status: 400 });
      } else {
        // reopen / recreate clear every signature and completion.
        data.reviewerSignedName = null; data.reviewerSignedAt = null;
        data.employeeSignedName = null; data.employeeSignedAt = null;
        data.hrSignedName = null; data.hrSignedAt = null;
        data.completedAt = null;
        if (action === "recreate") { data.responses = "{}"; data.overallRating = null; data.nextSteps = null; }
      }
      // Clearing the HR signature always drops it out of "completed".
      data.completedAt = null;
      await prisma.newHireReview.update({ where: { id: review.id }, data });

      // Recompute status from what remains.
      const fresh = await prisma.newHireReview.findUnique({ where: { id: review.id } });
      let status = "due";
      if (fresh) {
        const hasResponses = fresh.responses && fresh.responses !== "{}";
        if (fresh.hrSignedAt) status = "completed";
        else if (fresh.reviewerSignedAt && fresh.employeeSignedAt) status = "pending_approval";
        else if (fresh.reviewerSignedAt || fresh.employeeSignedAt || hasResponses) status = "in_progress";
        else status = fresh.reviewerUserId ? "sent" : "due";
      }
      await prisma.newHireReview.update({ where: { id: review.id }, data: { status } });

      // Re-invite everyone whose signature was just cleared, through the channel
      // they actually use: the reviewee gets an EMAILED token link (reliable even
      // with no login) + an Inbox nudge; the reviewer gets Inbox + email. For a
      // single-role reset, only that role; for a full reopen/recreate, both. HR
      // re-signs in-app and is the one performing the reset, so it needs no notice.
      const reinvite: ("reviewer" | "employee")[] =
        action === "reset_signature"
          ? ((r) => (r === "reviewer" || r === "employee" ? [r] : []))(str(body?.role))
          : ["reviewer", "employee"];
      const notified: NotifiedPerson[][] = [];
      if (reinvite.length) {
        notified.push(await notifyReviewReopened({ reviewId: review.id, roles: reinvite }).catch(() => []));
      }
      // Revised-after-signed: if this review carried ANY signature before the
      // reopen/recreate, the updated version now goes to the employee (re-invited
      // above) AND to HR for re-approval awareness.
      const wasSigned = !!(review.reviewerSignedAt || review.employeeSignedAt || review.hrSignedAt);
      if ((action === "reopen" || action === "recreate") && wasSigned) {
        notified.push(await notifyReviewRevisedHr(review.id).catch(() => []));
      }
      return NextResponse.json({ ok: true, status, notified: mergeNotified(...notified), savedTo });
    }

    // ---- dismiss / undismiss (HR & admin only) — bypass a 30/60-day review ----
    // Some new-hire reviews legitimately need to be skipped (e.g. the hire left,
    // or a review isn't warranted). Dismissing drops it off every outstanding list
    // and clears the standing "assign a reviewer" HR alert. Fully reversible.
    if (action === "dismiss") {
      if (!hr) return NextResponse.json({ error: "Only HR or an admin can dismiss a review." }, { status: 403 });
      await prisma.newHireReview.update({
        where: { id: review.id },
        data: { status: "dismissed", dismissedByName: user.name ?? user.email, dismissedAt: new Date() },
      });
      await prisma.alert
        .updateMany({ where: { dedupeKey: `review_due:${review.id}`, status: "open" }, data: { status: "dismissed" } })
        .catch(() => {});
      return NextResponse.json({ ok: true, status: "dismissed" });
    }

    if (action === "undismiss") {
      if (!hr) return NextResponse.json({ error: "Only HR or an admin can restore a review." }, { status: 403 });
      // Recompute the real status from what's on the review (mirrors reopen).
      const hasResponses = review.responses && review.responses !== "{}";
      let status = "due";
      if (review.hrSignedAt) status = "completed";
      else if (review.reviewerSignedAt && review.employeeSignedAt) status = "pending_approval";
      else if (review.reviewerSignedAt || review.employeeSignedAt || hasResponses) status = "in_progress";
      else status = review.reviewerUserId ? "sent" : "due";
      await prisma.newHireReview.update({
        where: { id: review.id },
        data: { status, dismissedByName: null, dismissedAt: null },
      });
      // If it returns to an unassigned "due" state, restore the HR alert.
      if (status === "due" && !review.reviewerUserId) {
        await prisma.alert
          .updateMany({ where: { dedupeKey: `review_due:${review.id}`, status: "dismissed" }, data: { status: "open" } })
          .catch(() => {});
      }
      return NextResponse.json({ ok: true, status });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
