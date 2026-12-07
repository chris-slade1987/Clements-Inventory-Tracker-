import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { requireUser, homePath, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { branchLabel, BRANCHES } from "@/lib/management";
import { reviewsForUser, loadReviewData, inputsFor, REVIEW_YEAR } from "@/lib/tech-review";
import { scoreReview, TIERS, SPEED_LABEL, speedStatusFromData, daysUntilDue, normRouteType } from "@/lib/tech-review-score";

const ROUTE_TYPE_SHORT = { pest: "Pest / GHP", lawn: "Lawn", service: "Service" } as const;
import CompUploadCard from "@/components/tech-review/CompUploadCard";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  not_started: { label: "Not started", cls: "bg-slate-100 text-slate-600" },
  in_progress: { label: "Draft", cls: "bg-amber-100 text-amber-800" },
  approved: { label: "Approved", cls: "bg-brand-100 text-brand-800" },
  acknowledged: { label: "Signed by both", cls: "bg-emerald-100 text-emerald-800" },
};

// Annual technician reviews — the manager's queue (their branch / the techs they
// supervise) and, for super admins / HR, every branch's progress.
export default async function TechReviewsPage() {
  const user = await requireUser();
  const rows = await reviewsForUser(user);
  const overseer = user.role === "admin" || user.hrAccess || user.seniorLeadership;
  if (!rows.length && !overseer) redirect(homePath(user));
  const data = await loadReviewData(REVIEW_YEAR);
  const byName = new Map(data?.technicians.map((t) => [t.technician, t]) ?? []);
  const compNames = new Set((await prisma.techCompensation.findMany({ where: { year: REVIEW_YEAR }, select: { technicianName: true } })).map((c) => c.technicianName));
  const daysLeft = daysUntilDue(data?.dueDate ?? "2026-12-20");
  const done = rows.filter((r) => r.status === "approved" || r.status === "acknowledged").length;
  const items = rows.map((r) => {
    const t = byName.get(r.technicianName);
    const res = t ? scoreReview(inputsFor(t, r)) : null;
    return { r, t, res, speed: t ? speedStatusFromData(t.speeding) : "none" as const };
  });
  const branches = BRANCHES.filter((b) => items.some((i) => i.r.branch === b.key));
  return (
    <>
      <PageHeader title={`${REVIEW_YEAR} technician reviews`} subtitle={`${done} of ${rows.length} approved · due Sunday, Dec 20${daysLeft >= 0 ? ` · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : ""}`} />
      {overseer ? (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {branches.map((b) => {
            const list = items.filter((i) => i.r.branch === b.key);
            const n = (s: string[]) => list.filter((i) => s.includes(i.r.status)).length;
            const pct = list.length ? Math.round((n(["approved", "acknowledged"]) / list.length) * 100) : 0;
            return (
              <Card key={b.key} className="p-4">
                <div className="flex items-center justify-between"><div className="text-sm font-medium text-ink">{b.label}</div><div className="text-xs tabular-nums text-muted">{pct}%</div></div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-[#eef1ef]">
                  <div className="bg-emerald-600" style={{ width: `${(n(["acknowledged"]) / list.length) * 100}%` }} />
                  <div className="bg-brand-400" style={{ width: `${(n(["approved"]) / list.length) * 100}%` }} />
                  <div className="bg-amber-300" style={{ width: `${(n(["in_progress"]) / list.length) * 100}%` }} />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-2 text-[11px] text-muted">
                  <span>Not started {n(["not_started"])}</span><span>Draft {n(["in_progress"])}</span><span>Approved {n(["approved"])}</span><span>Signed {n(["acknowledged"])}</span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Technician</th><th className="px-3 py-2.5 font-medium">Route</th><th className="px-3 py-2.5 font-medium">Branch</th>
                <th className="px-3 py-2.5 font-medium">Safety</th><th className="px-3 py-2.5 text-right font-medium">Score</th><th className="px-3 py-2.5 font-medium">Result</th>
                <th className="px-3 py-2.5 font-medium">Status</th>{overseer ? <th className="px-4 py-2.5 font-medium">Pay loaded</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map(({ r, t, res, speed }) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-brand-50/50">
                  <td className="px-4 py-2.5"><Link href={`/reviews/technician/${r.id}`} className="font-medium text-ink hover:underline">{r.technicianName}</Link>{!r.employeeId ? <span className="ml-2 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800" title="Not linked to an employee profile yet, so it won't show on a profile or to the technician">No profile link</span> : null}</td>
                  <td className="px-3 py-2.5 tabular-nums text-muted">{r.route}{t ? <div className="text-[10.5px]">{ROUTE_TYPE_SHORT[normRouteType(t.routeType)]}</div> : null}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted">{r.branch ? branchLabel(r.branch) : "—"}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 ${speed === "fail" ? "text-red-700" : speed === "caution" ? "text-amber-700" : "text-muted"}`}>{SPEED_LABEL[speed]}{(speed === "fail" || speed === "caution") && !r.speedingDecision ? " · to check" : ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink">{r.score != null ? r.score.toFixed(2) : res?.ratingsComplete && res.score != null ? res.score.toFixed(2) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink">{(() => { const t = (r.tier as keyof typeof TIERS | null) ?? (res?.ratingsComplete ? res.tier : null); return t ? TIERS[t].label + (r.tier ? "" : " (so far)") : "—"; })()}</td>
                  <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[r.status]?.cls ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span></td>
                  {overseer ? <td className="px-4 py-2.5 text-xs text-muted">{compNames.has(r.technicianName) ? "Yes" : "Not yet"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-muted">Scores update as managers fill in ratings and confirm targets; the result is final once the manager approves. Callbacks never count against a technician.</p>
      {isSuperAdmin(user) || user.hrAccess ? <div className="mt-6"><CompUploadCard loaded={compNames.size} total={rows.length} /></div> : null}
    </>
  );
}
