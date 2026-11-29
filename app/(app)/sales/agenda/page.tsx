import { redirect } from "next/navigation";
import { requireUser, canManageSales, homePath } from "@/lib/auth";
import { ensureCurrentAgenda, listAgendas } from "@/lib/sales-agenda";
import { PageHeader, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";

// Weekly Sales Director agenda — entry point. Makes sure this week's agenda exists
// once Thursday 7:00 AM ET has passed (a safety net for a missed cron run), then
// opens the newest one.
export default async function SalesAgendaIndex() {
  const user = await requireUser();
  if (!canManageSales(user)) redirect(homePath(user));
  await ensureCurrentAgenda();
  const weeks = await listAgendas(1);
  if (weeks[0]) redirect(`/sales/agenda/${weeks[0].weekKey}`);
  return (
    <>
      <PageHeader title="Weekly sales agenda" subtitle="Generated every Thursday at 7:00 AM Eastern" />
      <EmptyState title="No agenda yet" hint="The first agenda is generated on Thursday at 7:00 AM Eastern." />
    </>
  );
}
