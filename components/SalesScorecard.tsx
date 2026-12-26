import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { money } from "@/lib/format";
import { branchLabel } from "@/lib/management";
import { SERVICE_LINE_LABEL, type ScReport, type ScRow, type BranchCompare } from "@/lib/sales-scorecard-core";

// Sales scorecard (COO 2026-12-26, Howard's requests): this year vs last year by
// branch with goal, closing % and average sale by salesperson / branch / company,
// services sold and who bundles, and referral sources with the leads that have none.
// Server-rendered; the data is already scoped to what the viewer may see.

const pctTxt = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);
const m0 = (v: number | null) => (v == null ? "—" : money(v));
const STAGE: Record<string, string> = { lead: "Draft", proposal: "Sent", closed: "Signed", lost: "Lost" };
const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthName = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};

function Label({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{children}</h2>;
}
function Th({ children, left }: { children: ReactNode; left?: boolean }) {
  return <th className={`px-3 py-2 font-medium ${left ? "text-left first:pl-4" : "text-right"}`}>{children}</th>;
}
function Td({ children, left, strong, muted }: { children: ReactNode; left?: boolean; strong?: boolean; muted?: boolean }) {
  return <td className={`px-3 py-2 tabular-nums ${left ? "text-left first:pl-4" : "text-right"} ${strong ? "font-medium text-ink" : ""} ${muted ? "text-muted" : ""}`}>{children}</td>;
}
function PctChip({ v, good = 100 }: { v: number | null; good?: number }) {
  if (v == null) return <span className="text-muted">—</span>;
  const cls = v >= good ? "bg-emerald-100 text-emerald-800" : v >= good * 0.8 ? "bg-amber-50 text-amber-800" : "bg-amber-100 text-amber-800";
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{Math.round(v)}%</span>;
}

function CompareTable({ rep }: { rep: ScReport }) {
  const lyLabel = monthName(rep.lyMonth);
  const window = rep.isCurrent ? `1–${rep.throughDay}` : "full month";
  const row = (c: BranchCompare, total = false) => (
    <tr key={c.branch} className={total ? "border-t border-line bg-black/[0.02]" : "border-b border-line last:border-0"}>
      <Td left strong>{total ? "Company" : branchLabel(c.branch)}</Td>
      <Td>{c.goal > 0 ? money(c.goal) : <span className="text-muted">No goals set</span>}</Td>
      <Td strong>{money(c.tyMtd)}<div className="text-[11px] font-normal text-muted">{c.tySigned} signed</div></Td>
      <Td><PctChip v={c.pctOfGoal} /></Td>
      <Td>{c.lyMtd == null ? <span className="text-muted">No data</span> : <>{money(c.lyMtd)}{c.lySource === "mbr_prorated" ? <div className="text-[11px] text-muted">MBR, prorated</div> : null}</>}</Td>
      <Td><PctChip v={c.pctOfLy} /></Td>
      <Td muted>{m0(c.budget)}</Td>
    </tr>
  );
  return (
    <Card className="mb-4 overflow-hidden p-0">
      <div className="border-b border-line px-4 py-2.5 text-sm font-medium text-ink">This year vs. last year by branch · {monthName(rep.month)} {window}</div>
      <div className="overflow-x-auto">
        <table style={{ minWidth: "760px" }} className="w-full text-sm">
          <thead><tr className="border-b border-line text-xs text-muted">
            <Th left>Branch</Th><Th>Sales goal</Th><Th>This year</Th><Th>% of goal</Th><Th>Last year ({lyLabel})</Th><Th>% of last year</Th><Th>MBR budget</Th>
          </tr></thead>
          <tbody>{rep.compare.map((c) => row(c))}</tbody>
          {rep.compare.length > 1 ? <tfoot>{row(rep.compareTotal, true)}</tfoot> : null}
        </table>
      </div>
      <div className="border-t border-line px-4 py-2 text-[11px] leading-relaxed text-muted">
        This year = first-year $ of agreements signed {rep.isCurrent ? `from the 1st through day ${rep.throughDay}` : "in the month"} (SmarterLaunch, plus November&rsquo;s WorkWave Sales Center deals). Sales goal = the sum of the branch&rsquo;s service advisors&rsquo; goal sheets for the month; % of goal is how much of the month&rsquo;s goal is signed so far. Last year = the same days a year earlier from SmarterLaunch when it has them; before SmarterLaunch (live November 2026) it is the MBR&rsquo;s new-sales figure for that month, prorated to the same day, and &ldquo;No data&rdquo; when no MBR is loaded for that month. MBR budget is the branch&rsquo;s new-sales budget, shown for reference.
      </div>
    </Card>
  );
}

function PerfTable({ title, rows, total, nameFor }: { title: string; rows: ScRow[]; total?: ScRow; nameFor: (r: ScRow) => ReactNode }) {
  const line = (r: ScRow, isTotal = false) => (
    <tr key={r.key} className={isTotal ? "border-t border-line bg-black/[0.02]" : "border-b border-line last:border-0"}>
      <Td left strong>{nameFor(r)}</Td>
      <Td muted>{r.sent || "—"}</Td>
      <Td>{r.sent ? `${r.sentSigned} of ${r.sent}` : "—"}</Td>
      <Td strong>{pctTxt(r.closingPct)}</Td>
      <Td>{r.signed || "—"}</Td>
      <Td strong>{r.firstYear ? money(r.firstYear) : "—"}</Td>
      <Td>{m0(r.avgSale)}</Td>
      <Td>{r.withServices ? <>{r.bundled} of {r.withServices} <span className="text-muted">({pctTxt(r.bundlePct)})</span></> : <span className="text-muted">—</span>}</Td>
      <Td>{r.referralMissing ? <span className="font-medium text-amber-700">{r.referralMissing}</span> : r.referralEntered ? <span className="text-emerald-700">0</span> : "—"}</Td>
    </tr>
  );
  return (
    <Card className="mb-4 overflow-hidden p-0">
      <div className="border-b border-line px-4 py-2.5 text-sm font-medium text-ink">{title}</div>
      <div className="overflow-x-auto">
        <table style={{ minWidth: "860px" }} className="w-full text-sm">
          <thead><tr className="border-b border-line text-xs text-muted">
            <Th left>{title.startsWith("By salesperson") ? "Salesperson" : "Branch"}</Th><Th>Proposals sent</Th><Th>Signed of sent</Th><Th>Closing %</Th><Th>Agreements signed</Th><Th>First-year $</Th><Th>Average sale</Th><Th>Bundled</Th><Th>No referral source</Th>
          </tr></thead>
          <tbody>{rows.length ? rows.map((r) => line(r)) : <tr><td colSpan={9} className="px-4 py-6 text-center text-xs text-muted">No proposals or agreements yet this month.</td></tr>}</tbody>
          {total ? <tfoot>{line(total, true)}</tfoot> : null}
        </table>
      </div>
    </Card>
  );
}

export default function SalesScorecard({ rep, showCustomers, nameFor }: { rep: ScReport; showCustomers: boolean; nameFor?: (r: ScRow) => ReactNode }) {
  const name = (r: ScRow) => (nameFor ? nameFor(r) : r.name);
  const bundlers = rep.sellers.filter((s) => s.bundled > 0).sort((a, b) => b.bundled - a.bundled || (b.bundlePct ?? 0) - (a.bundlePct ?? 0)).slice(0, 5);
  const totalLines = rep.lines.reduce((s, l) => s + l.deals, 0);
  return (
    <div className="mb-6" id="sales-scorecard">
      <Label>Sales scorecard · {monthName(rep.month)}{rep.isCurrent ? " · month to date" : " · final"}</Label>

      <CompareTable rep={rep} />

      <PerfTable
        title="By branch and company"
        rows={rep.branches.filter((b) => b.sent || b.signed || b.referralEntered || b.referralMissing || rep.branches.length === 1)}
        total={rep.branches.length > 1 ? rep.company : undefined}
        nameFor={(r) => (r.key === "company" ? "Company" : branchLabel(r.key))}
      />
      <PerfTable title="By salesperson" rows={rep.sellers} nameFor={name} />
      <p className="-mt-2 mb-4 px-1 text-[11px] leading-relaxed text-muted">
        Closing % = of the proposals sent this month, the share signed so far (it rises as late signatures come in). Average sale = first-year $ ÷ agreements signed this month. Bundled = signed agreements with two or more lines of service (for example pest + lawn) out of those whose services are known. No referral source = this month&rsquo;s SmarterLaunch leads with the referral source left blank.
      </p>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {/* Services sold + who bundles */}
        <Card className="p-4">
          <div className="mb-2 text-sm font-medium text-ink">Services sold</div>
          {rep.servicesCaptured === 0 ? (
            <p className="text-xs text-muted">No service detail on this month&rsquo;s signed agreements yet. Canopy now pulls each proposal&rsquo;s service plans from SmarterLaunch; they fill in as the hourly sync re-reads proposals.</p>
          ) : (
            <>
              <div className="mb-3 space-y-1.5">
                {rep.lines.map((l) => {
                  const share = totalLines ? (l.deals / totalLines) * 100 : 0;
                  return (
                    <div key={l.line} className="text-xs">
                      <div className="flex items-center justify-between"><span className="text-ink">{SERVICE_LINE_LABEL[l.line]}</span><span className="tabular-nums text-muted">{l.deals} agreements · {money(l.firstYear)}</span></div>
                      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-black/[0.06]"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(3, share)}%` }} /></div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {rep.services.slice(0, 18).map((s) => (
                  <span key={s.name} className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] text-ink">{s.name} <span className="text-muted">· {s.deals}</span></span>
                ))}
              </div>
              {rep.servicesMissing > 0 ? <p className="mt-2 text-[11px] text-muted">{rep.servicesMissing} signed agreement{rep.servicesMissing === 1 ? "" : "s"} without service detail yet.</p> : null}
              <div className="mt-3 border-t border-line pt-3">
                <div className="mb-1 text-xs font-medium text-ink">Who is bundling</div>
                {bundlers.length === 0 ? <p className="text-xs text-muted">No bundled agreements this month yet.</p> : (
                  <ul className="space-y-1 text-xs">
                    {bundlers.map((b) => <li key={b.key} className="flex justify-between"><span>{name(b)}</span><span className="tabular-nums text-muted">{b.bundled} of {b.withServices} bundled ({pctTxt(b.bundlePct)})</span></li>)}
                  </ul>
                )}
              </div>
            </>
          )}
        </Card>

        {/* Referral sources */}
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">Referral source (as entered in SmarterLaunch)</span>
            {rep.referralLeads ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${rep.referralMissingCount ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{rep.referralMissingCount ? `${rep.referralMissingCount} of ${rep.referralLeads} not entered` : "All entered"}</span> : null}
          </div>
          {rep.referralLeads === 0 ? <p className="text-xs text-muted">No SmarterLaunch leads created this month yet.</p> : (
            <table className="w-full text-xs">
              <thead><tr className="border-b border-line text-muted"><th className="py-1 text-left font-medium">Source</th><th className="py-1 text-right font-medium">Leads</th><th className="py-1 text-right font-medium">Signed</th></tr></thead>
              <tbody>
                {rep.referral.map((r) => (
                  <tr key={r.source} className={`border-b border-line last:border-0 ${r.source === "Not entered" ? "text-amber-800" : ""}`}>
                    <td className="py-1">{r.source}</td><td className="py-1 text-right tabular-nums">{r.leads}</td><td className="py-1 text-right tabular-nums">{r.signed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {showCustomers && rep.referralMissing.length > 0 ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-amber-800">Leads with no referral source ({rep.referralMissingCount})</summary>
              <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-[11px]">
                {rep.referralMissing.map((x) => (
                  <li key={x.id} className="flex justify-between gap-2 border-b border-line pb-1 last:border-0">
                    <span className="truncate"><span className="text-ink">{x.customer ?? "Customer not named"}</span> <span className="text-muted">· {x.seller}{x.branch ? ` · ${branchLabel(x.branch)}` : ""}</span></span>
                    <span className="shrink-0 text-muted">{STAGE[x.stage] ?? x.stage} · {fmtDay(x.created)}</span>
                  </li>
                ))}
              </ul>
              {rep.referralMissingCount > rep.referralMissing.length ? <p className="mt-1 text-[11px] text-muted">Showing the newest {rep.referralMissing.length}.</p> : null}
            </details>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
