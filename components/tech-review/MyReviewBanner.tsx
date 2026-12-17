import Link from "next/link";
import type { SessionUser } from "@/lib/auth";
import { reviewForEmployee, REVIEW_YEAR } from "@/lib/tech-review";
import { techSignoffRequired } from "@/lib/tech-review-score";

// A technician's own annual review, once their manager has approved it.
export default async function MyReviewBanner({ user }: { user: SessionUser }) {
  if (!user.employeeId) return null;
  const r = await reviewForEmployee(user.employeeId, REVIEW_YEAR);
  if (!r || (r.status !== "approved" && r.status !== "acknowledged")) return null;
  const needsSign = r.status === "approved" && techSignoffRequired(r.year); // 2026: no technician sign-off
  return (
    <Link href={`/reviews/technician/${r.id}`} className="block overflow-hidden rounded-2xl bg-forest-grad p-5 text-[#eef4f0] shadow-lg ring-1 ring-white/10 transition hover:brightness-110">
      <div className="text-[11px] uppercase tracking-[0.18em] text-[#a7bdb0]">Your {REVIEW_YEAR} annual review</div>
      <div className="mt-1 text-xl font-light">{needsSign ? "Your review is ready — take a look and sign it" : r.status === "acknowledged" ? "Your signed review" : "Your review is ready"}</div>
      <div className="mt-1 text-sm text-[#cfe0d6]">Your route results, safety, your compensation estimate and next year&rsquo;s goals →</div>
    </Link>
  );
}
