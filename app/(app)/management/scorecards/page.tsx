import { PageHeader, EmptyState } from "@/components/ui";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { requireUser, isBoardObserver, scopedBranch, branchLocked, isSuperAdmin } from "@/lib/auth";
import ScorecardTabs from "./ScorecardTabs";
import { BRANCHES, branchLabel } from "@/lib/management";
import { buildScorecardRows, getScorecardReview, listArchivedReviews, matchBranchManagerEmployee, branchManagerEmail, lastSignEmail, serializeScorecardReview } from "@/lib/scorecard";
import { listScorecardComments } from "@/lib/scorecard-coaching";
import { listPeriods } from "@/lib/management";
import { visibleScorecardBranches } from "@/lib/review-access";
import ScorecardClient, { type ArchivedLite } from "./ScorecardClient";

export const dynamic = "force-dynamic";

export default async function ScorecardsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  if (isBoardObserver(user)) redirect("/management/board");
  const sp = await searchParams;
  // Super admins land on the Scorecards Overview (every quarterly review at a
  // glance); the branch-manager scorecards are one tab over (?view=branch).
  if (isSuperAdmin(user) && !sp.view && !sp.branch && !sp.year && !sp.quarter) redirect("/management/scorecards/overview");

  const periods = await listPeriods();
  const years = Array.from(new Set(periods.map((p) => p.year))).sort((a, b) => b - a);
  if (years.length === 0) {
    return (
      <>
        <PageHeader title="Manager Scorecards" subtitle="Quarterly branch-manager review" />
        <EmptyState title="No report data yet" hint="Upload a Monthly Board Report so scorecard metrics can be scored." />
      </>
    );
  }

  const year = Number(sp.year) || years[0];
  const quarter = [1, 2, 3, 4].includes(Number(sp.quarter)) ? Number(sp.quarter) : 2;
  const requested = BRANCHES.find((b) => b.key === sp.branch)?.key ?? null;
  const locked = branchLocked(user);
  // A manager review is visible only to the manager reviewed, their direct
  // supervisor and super admins (COO 2026-12-08) — so the branch selector lists
  // only the branches whose review this user may open.
  const scoped = scopedBranch(user, requested);
  const access = await visibleScorecardBranches(user, (locked && scoped ? BRANCHES.filter((b) => b.key === scoped) : BRANCHES).map((b) => b.key));
  const visibleBranches = BRANCHES.filter((b) => access.has(b.key));
  if (visibleBranches.length === 0) {
    return (
      <>
        <PageHeader title="Manager Scorecards" subtitle="Quarterly branch-manager review" />
        <EmptyState title="Manager reviews are private" hint="A quarterly manager review is visible only to the branch manager being reviewed, their direct supervisor, and super admins." />
      </>
    );
  }
  const branch = visibleBranches.find((b) => b.key === (requested ?? scoped))?.key ?? visibleBranches[0].key;
  const acc = access.get(branch)!;

  const [rows, review, archivedRows, mgr, comments] = await Promise.all([
    buildScorecardRows(year, quarter, branch),
    getScorecardReview(year, quarter, branch),
    listArchivedReviews(visibleBranches.map((b) => b.key)),
    matchBranchManagerEmployee(branch),
    listScorecardComments(year, quarter, branch),
  ]);

  const archived: ArchivedLite[] = archivedRows.map((a) => ({
    year: a.year, quarter: a.quarter, branch: a.branch, branchLabel: branchLabel(a.branch),
    score: a.score, archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
  }));

  // For admins, resolve the delivery state of a PUBLISHED (awaiting-signature)
  // review: the manager's resolved email, the last sign-email outcome, and the
  // copyable secure link — so a silent email failure is always visible/recoverable.
  let signInfo: {
    signUrl: string | null;
    managerEmail: string | null;
    lastEmail: { status: string; at: string; error: string | null } | null;
  } | null = null;
  if (acc.conduct && review && review.status === "final") {
    const envBase = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
    const h = await headers();
    const host = h.get("host");
    const proto = h.get("x-forwarded-proto") || "https";
    const appBase = (envBase || (host ? `${proto}://${host}` : "")).replace(/\/$/, "");
    const [mgrEmail, last] = await Promise.all([
      branchManagerEmail(branch, review.managerName),
      lastSignEmail(review.id),
    ]);
    signInfo = {
      signUrl: review.signToken ? `${appBase}/scorecard-sign/${review.signToken}` : null,
      managerEmail: mgrEmail.email,
      lastEmail: last ? { status: last.status, at: last.at.toISOString(), error: last.error } : null,
    };
  }

  return (
    <>
      <PageHeader
        title="Manager Scorecards"
        subtitle="Quarterly branch-manager review · fill-out → triple sign-off → file to personnel record → archive"
      />
      <ScorecardTabs active="branch" isSuper={isSuperAdmin(user)} year={year} quarter={quarter} />
      <ScorecardClient
        key={`${year}-${quarter}-${branch}`}
        year={year}
        quarter={quarter}
        branch={branch}
        branchLabel={branchLabel(branch)}
        years={years}
        branches={visibleBranches.map((b) => ({ key: b.key, label: b.label }))}
        rows={rows}
        canEdit={acc.conduct}
        canSign={acc.conduct || acc.isReviewee}
        canFinalize={acc.conduct}
        review={serializeScorecardReview(review)}
        archived={archived}
        suggestedManagerName={mgr?.name ?? ""}
        signInfo={signInfo}
        comments={comments}
        canCoach={acc.see}
        coachViewerName={user.name}
      />
    </>
  );
}
