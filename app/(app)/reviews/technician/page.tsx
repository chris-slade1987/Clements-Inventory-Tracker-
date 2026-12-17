import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { requireUser, homePath, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { branchLabel, BRANCHES } from "@/lib/management";
import { reviewsForUser, loadReviewData, inputsFor, reviewConductors, REVIEW_YEAR } from "@/lib/tech-review";
import { scoreReview, TIERS, SPEED_LABEL, speedStatusFromData, daysUntilDue, normRouteType } from "@/lib/tech-review-score";

const ROUTE_TYPE_SHORT = { pest: "Pest / GHP", lawn: "Lawn", service: "Service" } as const;
import CompUploadCard from "@/components/tech-review/CompUploadCard";
import { estimateComp, type CompYtd } from "@/lib/tech-review-comp";
import { recommendationCost, ratePct, raiseEligibility, payTypeFromComp, hasIncrease, type Recommendation } from "@/lib/tech-review-raise";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  not_started: { label: "Not started", cls: "bg-slate-100 text-slate-600" },
  in_progress: { label: "Draft", cls: "bg-amber-100 text-amber-800" },
  approved: { label: "Approved", cls: "bg-brand-100 text-brand-800" },
  acknowledged: { label: "Signed by both", cls: "bg-emerald-100 text-emerald-800" },
};

// Annual technician reviews — the manager's queue (their branch / the techs they
// supervise) and, for super admins, every branch's progress.
export default async function TechReviewsPage() {
  const user = await requireUser();
  const rows = await reviewsForUser(user);
  const overseer = isSuperAdmin(user); // every branch: super admins only (COO 2026-12-08)
  if (!rows.length && !overseer) redirect(homePath(user));
  const data = await loadReviewData(REVIEW_YEAR);
  const byName = new Map(data?.technicians.map((t) => [t.technician, t]) ?? []);
  const compRows = await prisma.techCompensation.findMany({ where: { year: REVIEW_YEAR }, select: { technicianName: true, data: true } });
  const compNames = new Set(compRows.map((c) => c.technicianName));
  // Cost of the recommended increases, by branch — super admins only, and only
  // as branch totals (never an individual's pay on a shared view).
  const seeCost = isSuperAdmin(user);
  const compBy = new Map(compRows.map((c) => { try { return [c.technicianName, JSON.parse(c.data) as CompYtd] as const; } catch { return [c.technicianName, null] as const; } }));
  const cost = seeCost ? (() => {
    const by: Record<string, { n: number; approved: number; commission: number; salary: number; unknown: number }> = {};
    for (const r of rows) {
      let rec: Recommendation = {}; try { rec = JSON.parse(r.recommendation || "{}"); } catch { rec = {}; }
      if (!rec.none && rec.commissionPct == null && !(rec.dollars && rec.dollars > 0)) continue;
      const c = compBy.get(r.technicianName) ?? null;
      const commAnnual = c ? estimateComp(c).earnings.find((x) => x.key === "commissions")?.value ?? null : null;
      const v = recommendationCost(rec, commAnnual, ratePct(c?.commissionRate));
      const b = (by[r.branch ?? "other"] ??= { n: 0, approved: 0, commission: 0, salary: 0, unknown: 0 });
      b.n++; if (r.status === "approved" || r.status === "acknowledged") b.approved++;
      b.commission += v.commission; b.salary += v.salary; if (v.unknown) b.unknown++;
    }
    return by;
  })() : null;
  // Who each review goes to — super admins only, so a review missing from a
  // supervisor's list is visible at a glance (COO 2026-12-17).
  const conductors = overseer ? await reviewConductors(rows) : null;
  const daysLeft = daysUntilDue(data?.dueDate ?? "2026-12-20");
  const done = rows.filter((r) => r.status === "approved" || r.status === "acknowledged").length;
  const items = rows.map((r) => {
    const t = byName.get(r.technicianName);
    const res = t ? scoreReview(inputsFor(t, r)) : null;
    // An increase recommended by override of a not-eligible result (COO 2026-12-16) is flagged in the list.
    let rec: Recommendation = {}; try { rec = JSON.parse(r.recommendation || "{}"); } catch { rec = {}; }
    const c = compBy.get(r.technicianName) ?? null;
    const override = !!res && !!rec.override && hasIncrease(rec) &&
      raiseEligibility({ tier: res.tier, ready: res.ratingsComplete, payType: rec.payType ?? payTypeFromComp(c), currentRatePct: ratePct(c?.commissionRate) }).state === "not_eligible";
    return { r, t, res, speed: t ? speedStatusFromData(t.speeding) : "none" as const, override, overrideReason: rec.overrideReason ?? null };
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
      {cost ? (
        <Card className="mb-6 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm font-medium text-ink">Recommended increases · cost a year</div>
            <div className="text-xs text-muted">Branch totals from the managers&rsquo; recommendations (drafts and approved). Commission steps are valued at annualized commissions ÷ current rate × the step.</div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[...BRANCHES.map((b) => ({ k: b.key, l: b.label, v: cost[b.key] })), { k: "all", l: "Company", v: Object.values(cost).reduce((a, x) => ({ n: a.n + x.n, approved: a.approved + x.approved, commission: a.commission + x.commission, salary: a.salary + x.salary, unknown: a.unknown + x.unknown }), { n: 0, approved: 0, commission: 0, salary: 0, unknown: 0 }) }].map((x) => (
              <div key={x.k} className={`rounded-xl border border-line px-3 py-2.5 ${x.k === "all" ? "bg-brand-50" : "bg-white"}`}>
                <div className="text-[11px] uppercase tracking-wider text-muted">{x.l}</div>
                <div className="mt-0.5 text-xl font-light tabular-nums text-ink">{money((x.v?.commission ?? 0) + (x.v?.salary ?? 0))}</div>
                <div className="text-[11px] text-muted">{x.v?.n ?? 0} recommended · {x.v?.approved ?? 0} approved{x.v && (x.v.commission || x.v.salary) ? ` · commission ${money(x.v.commission)} / salary ${money(x.v.salary)}` : ""}{x.v?.unknown ? ` · ${x.v.unknown} not valued (no rate on file)` : ""}</div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Technician</th><th className="px-3 py-2.5 font-medium">Route</th><th className="px-3 py-2.5 font-medium">Branch</th>
                <th className="px-3 py-2.5 font-medium">Safety</th><th className="px-3 py-2.5 text-right font-medium">Score</th><th className="px-3 py-2.5 font-medium">Result</th>
                <th className="px-3 py-2.5 font-medium">Status</th>{overseer ? <><th className="px-3 py-2.5 font-medium">Conducted by</th><th className="px-4 py-2.5 font-medium">Pay loaded</th></> : null}
              </tr>
            </thead>
            <tbody>
              {items.map(({ r, t, res, speed, override, overrideReason }) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-brand-50/50">
                  <td className="px-4 py-2.5"><Link href={`/reviews/technician/${r.id}`} className="font-medium text-ink hover:underline">{r.technicianName}</Link>{!r.employeeId ? <span className="ml-2 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800" title="Not linked to an employee profile yet, so it won't show on a profile or to the technician">No profile link</span> : null}
                    {(() => { const c = conductors?.get(r.id); return c?.profile && c.profile !== r.technicianName ? <div className="text-[10.5px] text-muted">Profile: {c.profile}</div> : null; })()}</td>
                  <td className="px-3 py-2.5 tabular-nums text-muted">{r.route}{t ? <div className="text-[10.5px]">{ROUTE_TYPE_SHORT[normRouteType(t.routeType)]}</div> : null}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted">{r.branch ? branchLabel(r.branch) : "—"}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 ${speed === "fail" ? "text-red-700" : speed === "caution" ? "text-amber-700" : "text-muted"}`}>{SPEED_LABEL[speed]}{(speed === "fail" || speed === "caution") && !r.speedingDecision ? " · to check" : ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink">{r.score != null ? r.score.toFixed(2) : res?.ratingsComplete && res.score != null ? res.score.toFixed(2) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink">{(() => { const t = (r.tier as keyof typeof TIERS | null) ?? (res?.ratingsComplete ? res.tier : null); return t ? TIERS[t].label + (r.tier ? "" : " (so far)") : "—"; })()}</td>
                  <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[r.status]?.cls ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span>
                    {override ? <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800" title={overrideReason ? `Override reason: ${overrideReason}` : "Increase recommended by override"}>Override</span> : null}
                  </td>
                  {overseer ? <td className="px-3 py-2.5 text-xs">{(() => { const c = conductors?.get(r.id); if (!c) return "—"; return <><div className="text-ink">{c.conductor}{c.via === "branch_manager" ? <span className="text-muted"> (branch manager)</span> : null}</div>{c.warn ? <div className="text-[10.5px] text-amber-700">{c.warn}</div> : null}</>; })()}</td> : null}
                  {overseer ? <td className="px-4 py-2.5 text-xs text-muted">{compNames.has(r.technicianName) ? "Yes" : "Not yet"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-muted">Scores update as managers fill in ratings and confirm targets; the result is final once the manager approves. Callbacks never count against a technician.</p>
      {isSuperAdmin(user) ? <div className="mt-6"><CompUploadCard loaded={compNames.size} total={rows.length} /></div> : null}
    </>
  );
}
