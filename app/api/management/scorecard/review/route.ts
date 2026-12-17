import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getSessionUser, branchLocked, isSuperAdmin } from "@/lib/auth";
import { scorecardAccess } from "@/lib/review-access";
import {
  hasRequiredSignatures,
  finalizeScorecard,
  sendManagerSignEmail,
} from "@/lib/scorecard";
import { branchLabel } from "@/lib/management";
import type { NotifiedPerson, SavedLocation } from "@/lib/submit-receipt";

// Submit receipt for the confirmation dialog: the sign-request email reached the
// manager only when the send actually went out.
function managerNotified(sent: { status: string; managerName: string | null }): NotifiedPerson[] {
  return sent.status === "sent" ? [{ name: sent.managerName ?? "Branch manager", role: "Branch manager — to sign", channels: ["email"] }] : [];
}

export const runtime = "nodejs";
export const maxDuration = 20;

const str = (v: unknown) => { const s = typeof v === "string" ? v.trim() : ""; return s === "" ? null : s; };

// Absolute origin for building the sign link. Prefers APP_URL; otherwise falls
// back to the live request host so the emailed link is never a broken relative
// path when the env var hasn't been set yet.
function reqBase(req: Request): string {
  const env = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const host = req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : "";
}

// Completion-lifecycle actions for a quarterly manager-scorecard review:
//  - save     : upsert header + four narrative fields (DRAFT only, admin)
//  - publish  : draft → "final". The supervisor signs, editing locks, a manager
//               sign-token is minted and emailed. (admin)
//  - resend   : re-email the manager the sign link for a FINAL (awaiting-signature)
//               review — reuses the live token, mints one if cleared. (admin)
//  - unpublish: FINAL → draft so an unsigned, mistaken, or un-received scorecard
//               can be corrected and re-published; clears the supervisor
//               signature + token (nothing was filed yet). (admin)
//  - sign     : append a typed signature (reviewer=supervisor | manager). When
//               BOTH are present the review auto-archives (score, file to the
//               manager's profile + branch hub, notify HR to pay the bonus).
//  - reopen   : admin-only un-archive of a completed review, behind an explicit
//               confirm on the client; flags it so the next archive notifies all
//               stakeholders that the published version changed.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const action = str(body?.action);
  const year = Number(body?.year);
  const quarter = Number(body?.quarter);
  const branch = String(body?.branch ?? "");

  // ---- prepareQuarter (admin) — bulk-draft EVERY branch for the quarter -------
  // No single branch; seeds each branch's draft Met/Not from the computed numbers.
  if (action === "prepareQuarter") {
    if (!isSuperAdmin(user)) return NextResponse.json({ error: "Admin only." }, { status: 403 });
    if (!year || !quarter) return NextResponse.json({ error: "Missing year or quarter." }, { status: 400 });
    const { prepareQuarter } = await import("@/lib/scorecard-prepare");
    const results = await prepareQuarter(year, quarter);
    return NextResponse.json({ ok: true, results });
  }

  if (!action || !year || !quarter || !branch)
    return NextResponse.json({ error: "Missing action or period." }, { status: 400 });

  // Branch managers may only touch their own branch's review.
  if (branchLocked(user) && user.branch !== branch)
    return NextResponse.json({ error: "Not your branch." }, { status: 403 });

  const existing = await prisma.scorecardReview.findUnique({
    where: { year_quarter_branch: { year, quarter, branch } },
    include: { signatures: true },
  });
  const isArchived = existing?.status === "archived";
  // Manager reviews are seen only by the manager reviewed, their direct supervisor
  // and super admins (COO 2026-12-08). The supervisor or a super admin conducts it;
  // the manager signs their own line.
  const acc = await scorecardAccess(user, branch, existing?.managerName ?? null);
  const scorecardHref = `/management/scorecards?year=${year}&quarter=${quarter}&branch=${branch}`;
  const savedTo: SavedLocation[] = [{ label: `Manager scorecards · Q${quarter} ${year} · ${branchLabel(branch)}`, href: scorecardHref }];
  if (!acc.see) return NextResponse.json({ error: "Only the manager reviewed, their supervisor, or a super admin can open this review." }, { status: 403 });

  // ---- reopen (admin only) — un-archive a completed review to edit it --------
  if (action === "reopen") {
    if (!acc.conduct) return NextResponse.json({ error: "Only the manager's supervisor or a super admin can do that." }, { status: 403 });
    if (!existing || existing.status !== "archived")
      return NextResponse.json({ error: "Only an archived review can be reopened." }, { status: 400 });
    // Clear signatures + token: an edit invalidates the prior sign-off, so both
    // parties must re-sign. Flag editedAfterArchive so re-archiving notifies all.
    await prisma.scorecardSignature.deleteMany({ where: { reviewId: existing.id } });
    await prisma.scorecardReview.update({
      where: { id: existing.id },
      data: {
        status: "draft",
        signToken: null,
        publishedAt: null,
        archivedAt: null,
        finalizedAt: null,
        editedAfterArchive: true,
        reopenedAt: new Date(),
        reopenedBy: user.name,
        reopenNote: str(body?.note),
      },
    });
    return NextResponse.json({ ok: true });
  }

  // Every other action is blocked once archived (immutable until reopened).
  if (isArchived)
    return NextResponse.json({ error: "This review is archived and locked. An admin must reopen it to make changes." }, { status: 409 });

  // ---- save (header + narrative) — DRAFT only --------------------------------
  if (action === "save") {
    if (!acc.conduct) return NextResponse.json({ error: "Only the manager's supervisor or a super admin can do that." }, { status: 403 });
    if (existing && existing.status !== "draft")
      return NextResponse.json({ error: "Published — reopen to a draft before editing." }, { status: 409 });
    const data: Record<string, unknown> = {};
    if ("managerName" in body) data.managerName = str(body.managerName);
    if ("reviewerName" in body) data.reviewerName = str(body.reviewerName);
    if ("reviewDate" in body) { const d = str(body.reviewDate); const dt = d ? new Date(d) : null; data.reviewDate = dt && !isNaN(dt.getTime()) ? dt : null; }
    if ("overallNotes" in body) data.overallNotes = str(body.overallNotes);
    if ("strengths" in body) data.strengths = str(body.strengths);
    if ("areas" in body) data.areas = str(body.areas);
    if ("goals" in body) data.goals = str(body.goals);
    await prisma.scorecardReview.upsert({
      where: { year_quarter_branch: { year, quarter, branch } },
      create: { year, quarter, branch, ...data },
      update: data,
    });
    return NextResponse.json({ ok: true });
  }

  // ---- publish (draft → final) — supervisor signs, manager is emailed --------
  if (action === "publish") {
    if (!acc.conduct) return NextResponse.json({ error: "Only the manager's supervisor or a super admin can do that." }, { status: 403 });
    const supervisorName = str(body?.supervisorName) ?? user.name;
    const supervisorTitle = str(body?.supervisorTitle) ?? "Supervisor";
    if (existing && existing.status === "final")
      return NextResponse.json({ error: "Already published — awaiting the manager's signature." }, { status: 409 });

    const review = existing ?? await prisma.scorecardReview.create({ data: { year, quarter, branch } });
    const token = randomBytes(24).toString("base64url");

    // Record the supervisor's signature and lock the review.
    await prisma.scorecardSignature.create({ data: { reviewId: review.id, role: "reviewer", typedName: supervisorName, title: supervisorTitle } });
    await prisma.scorecardReview.update({
      where: { id: review.id },
      data: { status: "final", signToken: token, publishedAt: new Date(), reviewerName: review.reviewerName ?? supervisorName },
    });

    // Email the manager a secure link to add their signature. Surface the real
    // send outcome (sent / no-provider / no-address / error) + a copyable link so
    // a silent email failure can never strand the review again.
    const sent = await sendManagerSignEmail({ reviewId: review.id, year, quarter, branch, token, managerName: existing?.managerName ?? null, baseUrl: reqBase(req) });
    return NextResponse.json({ ok: true, emailed: sent.status === "sent", emailStatus: sent.status, managerEmail: sent.managerEmail, signUrl: sent.signUrl, notified: managerNotified(sent), savedTo });
  }

  // ---- resend (admin) — re-email the manager the sign link for a FINAL review -
  if (action === "resend") {
    if (!acc.conduct) return NextResponse.json({ error: "Only the manager's supervisor or a super admin can do that." }, { status: 403 });
    if (!existing || existing.status !== "final")
      return NextResponse.json({ error: "Only a published scorecard that is awaiting the manager's signature can be resent." }, { status: 400 });
    // Reuse the live token; mint a fresh one only if it was consumed/cleared.
    let token = existing.signToken;
    if (!token) {
      token = randomBytes(24).toString("base64url");
      await prisma.scorecardReview.update({ where: { id: existing.id }, data: { signToken: token } });
    }
    const sent = await sendManagerSignEmail({ reviewId: existing.id, year, quarter, branch, token, managerName: existing.managerName, baseUrl: reqBase(req) });
    return NextResponse.json({ ok: true, emailed: sent.status === "sent", emailStatus: sent.status, managerEmail: sent.managerEmail, signUrl: sent.signUrl, notified: managerNotified(sent), savedTo });
  }

  // ---- unpublish (admin) — FINAL → draft to correct an unsigned scorecard -----
  if (action === "unpublish") {
    if (!acc.conduct) return NextResponse.json({ error: "Only the manager's supervisor or a super admin can do that." }, { status: 403 });
    if (!existing || existing.status !== "final")
      return NextResponse.json({ error: "Only a published scorecard that is awaiting the manager's signature can be un-published." }, { status: 400 });
    // The manager hasn't signed (a signed pair auto-archives), so nothing was
    // filed. Clear the supervisor signature + token and return to an editable draft.
    await prisma.scorecardSignature.deleteMany({ where: { reviewId: existing.id } });
    await prisma.scorecardReview.update({
      where: { id: existing.id },
      data: { status: "draft", signToken: null, publishedAt: null },
    });
    return NextResponse.json({ ok: true });
  }

  // ---- sign (in-app) — supervisor(reviewer) or manager -----------------------
  if (action === "sign") {
    const role = str(body?.role);
    const typedName = str(body?.typedName);
    const title = str(body?.title);
    if (role !== "reviewer" && role !== "manager")
      return NextResponse.json({ error: "Signature role must be reviewer or manager." }, { status: 400 });
    // The supervisor (reviewer) line must be signed by the reviewer HR assigned —
    // an admin/exec — never by the branch manager themselves. This stops a manager
    // self-signing both lines, which would finalize the review and trigger the
    // bonus-payout notice. A branch-locked manager may only sign the manager line.
    if (role === "reviewer" && (!acc.conduct || branchLocked(user)))
      return NextResponse.json({ error: "The supervisor signature must come from the reviewer assigned by HR, not the branch manager." }, { status: 403 });
    if (role === "manager" && !acc.conduct && !acc.isReviewee)
      return NextResponse.json({ error: "Only the manager reviewed (or their supervisor) can sign the manager line." }, { status: 403 });
    if (!typedName) return NextResponse.json({ error: "Type the signer's full name." }, { status: 400 });

    const review = existing ?? await prisma.scorecardReview.create({ data: { year, quarter, branch } });
    const sigs = existing?.signatures ?? [];
    if (role === "reviewer" && sigs.filter((s) => s.role === "reviewer").length >= 1)
      return NextResponse.json({ error: "The supervisor signature is already captured." }, { status: 400 });
    if (role === "manager" && sigs.filter((s) => s.role === "manager").length >= 1)
      return NextResponse.json({ error: "The manager signature is already captured." }, { status: 400 });

    await prisma.scorecardSignature.create({ data: { reviewId: review.id, role, typedName, title } });

    // Both signatures present → auto-complete (score, file, notify HR).
    const after = await prisma.scorecardSignature.findMany({ where: { reviewId: review.id } });
    if (hasRequiredSignatures(after)) {
      const r = await finalizeScorecard(review.id, user.name).catch((e) => ({ error: String(e) }));
      const filedTo: SavedLocation[] =
        "employeeId" in r && r.employeeId
          ? [{ label: `${r.employeeName}'s personnel record`, href: `/management/people/${r.employeeId}` }]
          : [];
      return NextResponse.json({ ok: true, completed: true, ...r, savedTo: [...savedTo, ...filedTo] });
    }
    return NextResponse.json({ ok: true, completed: false, notified: [], savedTo });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
