import { redirect } from "next/navigation";
import { requireUser, isSuperAdmin, homePath } from "@/lib/auth";
import { listExpensePeriods, buildExpenseView } from "@/lib/expenses/store";
import { ensureExpensesSeed, EXPENSES_SEED_ERROR_KEY } from "@/lib/expenses-seed-ensure";
import { prisma } from "@/lib/prisma";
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
  // The layout's healers render alongside this page, so load any committed month
  // here first — otherwise the first visit races the load and reads empty.
  await ensureExpensesSeed();
  const seedError = (await prisma.setting.findUnique({ where: { key: EXPENSES_SEED_ERROR_KEY } }).catch(() => null))?.value ?? null;
  const periods = await listExpensePeriods();
  const period = sp.period && periods.includes(sp.period) ? sp.period : periods[0] ?? null;
  const view = period ? await buildExpenseView(period) : null;
  return (
    <div className="space-y-4">
      <MyBranchViewToggle view="expenses" />
      {seedError && !view && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The November data couldn&apos;t be loaded automatically: {seedError}
        </div>
      )}
      <ExpensesClient view={view} periods={periods} />
    </div>
  );
}
