import { PageHeader, EmptyState } from "@/components/ui";
import AskCanopy from "@/components/AskCanopy";
import PrintButton from "@/components/PrintButton";
import { requireUser, scopedBranch, branchLocked } from "@/lib/auth";
import { BRANCHES, branchLabel, listPeriods } from "@/lib/management";
import { buildScorecardRows, getScorecardReview, matchBranchManagerEmployee, serializeScorecardReview } from "@/lib/scorecard";
import { listScorecardComments } from "@/lib/scorecard-coaching";
import ScorecardClient from "@/app/(app)/management/scorecards/ScorecardClient";
import { visibleScorecardBranches } from "@/lib/review-access";

export const dynamic = "force-dynamic";

// A branch manager's own quarterly scorecard — read-only, pinned to their
// branch. Reuses the same row-builder + client as the admin scorecard.
export default async function MyScorecardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;

  const periods = await listPeriods();
  const years = Array.from(new Set(periods.map((p) => p.year))).sort((a, b) => b - a);
  const now = new Date();
  const year = Number(sp.year) || years[0] || now.getFullYear();
  const quarter = [1, 2, 3, 4].includes(Number(sp.quarter)) ? Number(sp.quarter) : Math.floor(now.getMonth() / 3) + 1;
  const requested = BRANCHES.find((b) => b.key === sp.branch)?.key ?? null;
  const scoped = scopedBranch(user, requested);
  // The scorecard is the branch manager's quarterly review: visible only to that
  // manager, their direct supervisor and super admins (COO 2026-12-08). Branch-locked
  // logins are still pinned to their own branch.
  const access = await visibleScorecardBranches(user, (branchLocked(user) && scoped ? BRANCHES.filter((b) => b.key === scoped) : BRANCHES).map((b) => b.key));
  const branchOptions = BRANCHES.filter((b) => access.has(b.key)).map((b) => ({ key: b.key, label: b.label }));
  if (branchOptions.length === 0) {
    return (
      <>
        <PageHeader title="My Scorecard" subtitle="Quarterly manager review" />
        <EmptyState title="Manager reviews are private" hint="A quarterly manager review is visible only to the branch manager being reviewed, their direct supervisor, and super admins." />
      </>
    );
  }
  const branch = branchOptions.find((b) => b.key === (requested ?? scoped))?.key ?? branchOptions[0].key;
  const acc = access.get(branch)!;

  if (years.length === 0) {
    return (
      <>
        <PageHeader title="My Scorecard" subtitle={`${branchLabel(branch)} · quarterly review`} />
        <EmptyState title="No report data yet" hint="Scorecard metrics populate once Monthly Board Reports are uploaded." />
      </>
    );
  }

  const [rows, review, mgr, comments] = await Promise.all([
    buildScorecardRows(year, quarter, branch),
    getScorecardReview(year, quarter, branch),
    matchBranchManagerEmployee(branch),
    listScorecardComments(year, quarter, branch),
  ]);

  return (
    <>
      <PageHeader
        title="My Scorecard"
        subtitle={`${branchLabel(branch)} · Q${quarter} ${year} — binary Met / Not-Met, weighted to 100%`}
        actions={
          <div className="flex items-center gap-2">
            <AskCanopy
              task="How is my scorecard tracking this quarter?"
              label="Ask Canopy"
              variant="button"
              context={`${branchLabel(branch)} · Q${quarter} ${year} scorecard`}
            />
            <PrintButton />
          </div>
        }
      />
      <ScorecardClient
        key={`${year}-${quarter}-${branch}`}
        year={year}
        quarter={quarter}
        branch={branch}
        branchLabel={branchLabel(branch)}
        years={years.length ? years : [year]}
        branches={branchOptions}
        rows={rows}
        canEdit={acc.conduct}
        canSign={acc.conduct || acc.isReviewee}
        canFinalize={acc.conduct}
        review={serializeScorecardReview(review)}
        suggestedManagerName={mgr?.name ?? ""}
        basePath="/my-branch/scorecard"
        comments={comments}
        canCoach={acc.see}
        coachViewerName={user.name}
      />
    </>
  );
}
