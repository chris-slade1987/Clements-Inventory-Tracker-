import { redirect } from "next/navigation";
import { requireUser, isSuperAdmin, homePath } from "@/lib/auth";
import { listExpensePeriods, buildExpenseView } from "@/lib/expenses/store";
import MyBranchViewToggle from "../../my-branch/MyBranchViewToggle";
import ExpensesClient from "./ExpensesClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Expenses — CanopyOS" };

// Command Center → Expenses (super admins only). Month-to-date QuickBooks
// expenses by branch and category, with payroll split by branch from the Paychex
// journals, benchmarked against Command Center production and MBR budget ratios.
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireUser();
  if (!isSuperAdmin(user)) redirect(homePath(user));
  const sp = await searchParams;
  const periods = await listExpensePeriods();
  const period = sp.period && periods.includes(sp.period) ? sp.period : periods[0] ?? null;
  const view = period ? await buildExpenseView(period) : null;
  return (
    <div className="space-y-4">
      <MyBranchViewToggle view="expenses" />
      <ExpensesClient view={view} periods={periods} />
    </div>
  );
}
