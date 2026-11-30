import Link from "next/link";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";

// To-dos ⇄ KPIs ⇄ Routes ⇄ Command toggle for the branch-manager home. The
// manager's own branch performance (the branch scorecard), the monthly routing
// sign-off, and the weekly Branch Command cockpit (route completion, pacing, jobs
// left behind) all hang off one toggle so a manager never has to hunt for where
// their branch data lives. Server component — links that preserve the active branch
// query.
//
// IMPORTANT: every destination stays INSIDE the Company center (`/my-branch`,
// `/my-branch/kpis`, `/routing-approval`, `/branch-command`). KPIs used to jump to
// `/executive` — a different nav section — which bounced the user out of Company; it
// now points at the in-Company KPI board (`/my-branch/kpis`, company-wide with a
// branch toggle, the same budget-vs-actual KPIs managers check daily). The quarterly
// scorecard is reached from its own tile, not this toggle.
// Super admins also get an "Expenses" tab (COO 2026-11-30): QuickBooks + Paychex
// month-to-date expenses benchmarked against Command Center production.
export default async function MyBranchViewToggle({
  view,
  branchQuery = "",
}: {
  view: "todos" | "kpis" | "routes" | "command" | "expenses";
  branchQuery?: string;
}) {
  const user = await getSessionUser();
  const showExpenses = !!user && isSuperAdmin(user);
  const cell = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm transition ${
      active ? "bg-surface text-ink font-medium shadow-sm" : "text-muted hover:text-ink"
    }`;
  return (
    <div className="mb-4 mt-2 flex w-fit gap-1 rounded-xl bg-black/[0.06] p-1">
      <Link href={`/my-branch${branchQuery}`} className={cell(view === "todos")}>
        To-dos
      </Link>
      <Link href={`/my-branch/kpis${branchQuery}`} className={cell(view === "kpis")}>
        KPIs
      </Link>
      <Link href={`/routing-approval${branchQuery}`} className={cell(view === "routes")}>
        Routes
      </Link>
      <Link href={`/branch-command${branchQuery}`} className={cell(view === "command")}>
        Command
      </Link>
      {showExpenses ? (
        <Link href="/branch-command/expenses" className={cell(view === "expenses")}>
          Expenses
        </Link>
      ) : null}
    </div>
  );
}
