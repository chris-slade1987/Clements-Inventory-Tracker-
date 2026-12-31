import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader, EmptyState, btn } from "@/components/ui";
import { requireUser, canManageSales } from "@/lib/auth";
import { branchLabel } from "@/lib/management";
import { dateShort } from "@/lib/format";
import { salesMyTeam } from "@/lib/sales-my-team";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { writeup: "Write-up", note: "Note / coaching", recognition: "Recognition", accident: "Accident report" };

// Sales Director → My Team (COO 2026-12-31). The service advisors only, across every
// branch — the sales-side twin of a branch manager's My Branch → My Team. Each card
// opens the advisor's profile, where the director logs coaching, write-ups, recognition,
// accidents, call-outs / tardies, notes and reminders (lib/supervision.ts).
export default async function SalesMyTeamPage() {
  const user = await requireUser();
  if (!canManageSales(user)) redirect("/sales");
  const team = await salesMyTeam();

  return (
    <>
      <PageHeader
        title="My Team"
        subtitle="Your service advisors, every branch. Open a profile to log coaching, warnings and write-ups, call-outs and notes."
        actions={<Link href="/sales" className="text-sm font-medium text-brand-700 hover:underline">Sales Team dashboard →</Link>}
      />
      {team.length === 0 ? (
        <EmptyState title="No service advisors yet" hint="People show here when their profile title is Service Advisor or their sign-in is set to the Sales access level." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {team.map((a) => {
            const profile = `/management/people/${a.id}`;
            const l = a.last90;
            const stats: [string, number][] = [
              ["Write-ups", l.writeups], ["Coaching notes", l.coaching], ["Call-outs", l.callOuts], ["Late / left early / half day", l.partialDays], ["Recognition", l.recognition], ["Open reminders", a.openReminders],
            ];
            return (
              <Card key={a.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={profile} className="text-base font-medium text-ink hover:underline">{a.name}</Link>
                    <div className="text-xs text-muted">
                      {[a.title, a.branch ? branchLabel(a.branch) : "No branch set", a.hireDate ? `since ${dateShort(a.hireDate)}` : null].filter(Boolean).join(" · ")}
                    </div>
                    {a.phone || a.email ? (
                      <div className="mt-0.5 text-xs text-muted">
                        {a.phone ? <a href={`tel:${a.phone}`} className="hover:underline">{a.phone}</a> : null}
                        {a.phone && a.email ? " · " : null}
                        {a.email ? <a href={`mailto:${a.email}`} className="hover:underline">{a.email}</a> : null}
                      </div>
                    ) : null}
                  </div>
                  <Link href={`/sales/${a.id}`} className="shrink-0 text-xs font-medium text-brand-700 hover:underline">Goal sheet →</Link>
                </div>

                <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-muted">Last 90 days</div>
                <dl className="mt-1 grid grid-cols-3 gap-2">
                  {stats.map(([label, n]) => (
                    <div key={label} className="rounded-lg bg-black/[0.03] px-2 py-1.5">
                      <dt className="text-[11px] leading-tight text-muted">{label}</dt>
                      <dd className="text-lg font-light text-ink">{n}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-muted">
                  {a.lastEntry
                    ? <>Last entry: {TYPE_LABEL[a.lastEntry.type] ?? a.lastEntry.type}{a.lastEntry.title ? ` — ${a.lastEntry.title}` : ""} · {dateShort(a.lastEntry.at)}{a.lastEntry.by ? ` · ${a.lastEntry.by}` : ""}</>
                    : "Nothing documented yet."}
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={profile} className={btn.primary}>Open profile</Link>
                  <Link href={`${profile}#file-record`} className={btn.secondary}>Coaching or write-up</Link>
                  <Link href={`${profile}#attendance`} className={btn.secondary}>Log a call-out</Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
