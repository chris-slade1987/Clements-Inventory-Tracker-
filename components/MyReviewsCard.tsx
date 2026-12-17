import Link from "next/link";
import { Card } from "@/components/ui";
import { reviewsForReviewer, REVIEW_LABEL } from "@/lib/review";
import { computeUrgency, compareUrgency } from "@/lib/urgency";
import { UrgencyIcon, UrgencyLine, urgencyRowClass, urgencyWellClass } from "@/components/UrgencyBadge";

type ReviewerReview = Awaited<ReturnType<typeof reviewsForReviewer>>[number];

// "New-hire reviews to complete" — the reviews THIS user was assigned to conduct.
// Rendered on every landing page so whoever is named reviewer sees it, regardless
// of where their role sends them home (admins land on /dashboard, the field-ops
// and sales directors on their own hubs — none of which showed this before, so an
// assigned reviewer there got no on-screen notice). Returns null when there's
// nothing to do, so it only appears when it matters.
//
// Each row carries the shared deadline-urgency treatment (lib/urgency.ts): calm
// while there's runway, amber when due soon, red only on/after the due day. A
// review that's waiting on someone else (you've signed; awaiting the employee or
// HR) is shown neutral — your step is done. Pages that already loaded the list
// pass `reviews` to skip the re-query.
export default async function MyReviewsCard({
  userId, reviews, title = "New-hire reviews to complete",
}: {
  userId: string;
  reviews?: ReviewerReview[];
  title?: string;
}) {
  const myReviews = reviews ?? (await reviewsForReviewer(userId));
  if (myReviews.length === 0) return null;
  const now = new Date();

  const rows = myReviews
    .map((r) => {
      const waiting = r.status === "pending_approval" || !!r.reviewerSignedAt;
      return { r, waiting, u: computeUrgency({ due: waiting ? null : r.dueDate, start: r.startDate, now, priority: "required" }) };
    })
    .sort((a, b) => compareUrgency(a.u, b.u));

  return (
    <Card className="p-0 overflow-hidden mb-5">
      <div className="px-4 py-3 border-b border-line text-sm font-medium text-ink">
        {title} · {myReviews.length}
      </div>
      <ul className="divide-y divide-line">
        {rows.map(({ r, waiting, u }) => (
          <li key={r.id}>
            <Link href={`/reviews/${r.id}`} className={`flex items-start gap-3 py-3 pl-[13px] pr-4 ${urgencyRowClass(u.level)}`}>
              <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${urgencyWellClass(u.level)}`}>
                <UrgencyIcon level={u.level} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{r.employee.name} — {REVIEW_LABEL[r.type]}</span>
                <span className="block text-xs text-muted">
                  {r.status === "pending_approval" ? "Signed — awaiting HR approval" : r.reviewerSignedAt ? "You signed — awaiting employee" : "Complete & sign with the employee"}
                  {waiting ? ` · due ${r.dueDate.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : ""}
                </span>
                {waiting ? null : <UrgencyLine u={u} />}
              </span>
              <span className="text-xs font-medium text-brand-700 mt-1">Open →</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
