import Link from "next/link";
import { Card } from "@/components/ui";
import type { SessionUser } from "@/lib/auth";
import { reviewForEmployee, canViewReview, REVIEW_YEAR } from "@/lib/tech-review";
import { TIERS, techSignoffRequired } from "@/lib/tech-review-score";

// Employee profile → the annual technician review (managers, super admins and HR;
// the technician themself once it's approved). Renders nothing for non-technicians.
export default async function ProfileReviewCard({ employeeId, user }: { employeeId: string; user: SessionUser }) {
  const r = await reviewForEmployee(employeeId, REVIEW_YEAR);
  if (!r || !(await canViewReview(user, r))) return null;
  const label = r.status === "acknowledged" ? "Signed by manager and technician" : r.status === "approved" ? (techSignoffRequired(r.year) ? "Approved · waiting for the technician to sign" : "Approved · final (no technician sign-off this year)") : r.status === "in_progress" ? "Draft · not yet approved" : "Not started";
  const tier = r.tier ? TIERS[r.tier as keyof typeof TIERS] : null;
  return (
    <Card className="mb-4 overflow-hidden p-0">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="text-sm font-medium text-ink">{REVIEW_YEAR} annual technician review</div>
        <Link href={`/reviews/technician/${r.id}`} className="text-xs font-medium text-brand-700 hover:underline">{r.status === "approved" || r.status === "acknowledged" ? "View the review →" : "Open the review →"}</Link>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${r.status === "acknowledged" ? "bg-emerald-100 text-emerald-800" : r.status === "approved" ? "bg-brand-100 text-brand-800" : r.status === "in_progress" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{label}</span>
        <span className="text-muted">Route {r.route}</span>
        {tier && r.score != null ? <span className="text-ink">{tier.label} · {r.score.toFixed(2)} of 3{tier.increase ? " · eligible for an increase (see the review)" : ""}</span> : null}
        {r.approvedAt ? <span className="text-xs text-muted">Approved by {r.approvedByName} on {r.approvedAt.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" })}</span> : null}
      </div>
    </Card>
  );
}
