import { notFound, redirect } from "next/navigation";
import { requireUser, canManageSales, homePath, isSuperAdmin } from "@/lib/auth";
import { loadAgenda, listAgendas, generateAgenda } from "@/lib/sales-agenda";
import { currentWeekKey } from "@/lib/sales-agenda-calc";
import AgendaClient from "../AgendaClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Weekly Sales Agenda — CanopyOS" };

export default async function SalesAgendaWeek({ params, searchParams }: { params: Promise<{ week: string }>; searchParams: Promise<{ print?: string }> }) {
  const user = await requireUser();
  if (!canManageSales(user)) redirect(homePath(user));
  const { week } = await params;
  const sp = await searchParams;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) notFound();
  let a = await loadAgenda(week);
  // This week's agenda is created on first open if the cron hasn't run yet.
  if (!a && week === currentWeekKey()) { await generateAgenda(week); a = await loadAgenda(week); }
  if (!a) notFound();
  const weeks = await listAgendas();
  const perms = {
    canEdit: user.accessLevel === "sales_director" || user.role === "admin",
    canReview: isSuperAdmin(user),
    canReopen: user.accessLevel === "sales_director" || isSuperAdmin(user),
  };
  return <AgendaClient a={a} weeks={weeks.map((w) => ({ weekKey: w.weekKey, status: w.status }))} perms={perms} printMode={sp.print === "1"} viewerName={user.name ?? ""} />;
}
