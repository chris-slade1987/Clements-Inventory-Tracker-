import { NextResponse } from "next/server";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { fail } from "@/lib/http";
import { releaseSalesReview, reopenSalesReview, saveSalesReviewDraft, type ReleaseDraft } from "@/lib/sales-review-store";

export const runtime = "nodejs";
export const maxDuration = 20;

// Quarterly Sales Director Review — reviewer actions. SUPER ADMINS ONLY (Chris,
// Julie, April): release (persist the snapshot + email the Director a sign link)
// and reopen (back to draft to revise; re-release re-sends a fresh link).
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !isSuperAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const action = body?.action;
  const year = Number(body?.year);
  const quarter = Number(body?.quarter);
  if (!Number.isInteger(year) || ![1, 2, 3, 4].includes(quarter))
    return NextResponse.json({ error: "Missing year/quarter." }, { status: 400 });

  try {
    if (action === "saveDraft") {
      const draft = body?.draft;
      if (!draft || typeof draft !== "object") return NextResponse.json({ error: "Missing draft." }, { status: 400 });
      const r = await saveSalesReviewDraft(year, quarter, draft as ReleaseDraft);
      if (!r.ok) return NextResponse.json({ error: "This review is released — reopen it to edit.", locked: true }, { status: 409 });
      return NextResponse.json(r);
    }
    if (action === "release") {
      const draft = (body?.draft ?? {}) as ReleaseDraft;
      const reviewerName = String(draft.reviewerName ?? "").trim();
      if (!reviewerName) return NextResponse.json({ error: "Type your name in the Reviewer / COO signature to release." }, { status: 400 });
      if (!draft.rating) return NextResponse.json({ error: "Choose an overall rating before releasing." }, { status: 400 });
      let origin = "";
      try { origin = new URL(req.url).origin; } catch { /* ignore */ }
      const r = await releaseSalesReview({ year, quarter, draft, reviewerName, baseUrl: origin || undefined });
      // Submit receipt for the confirmation dialog: the sign-request email is the
      // only notice; it reached the Director only when it actually sent.
      return NextResponse.json({
        ...r,
        notified: r.emailStatus === "sent" ? [{ name: r.directorName, role: "Sales Director — to sign", channels: ["email"] }] : [],
        savedTo: [{ label: `Manager scorecards → Sales Director · Q${quarter} ${year}`, href: `/management/scorecards/sales-director?year=${year}&quarter=${quarter}` }],
      });
    }
    if (action === "reopen") {
      const r = await reopenSalesReview(year, quarter);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 404 });
      return NextResponse.json(r);
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
