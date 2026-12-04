import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { money } from "@/lib/format";
import { branchLabel } from "@/lib/management";
import type { AgreementsData, AgreementRow } from "@/lib/sales-agreements";

// SmarterLaunch agreements: signed this month (first-year + annual revenue) and
// outstanding (sent, not yet signed). `data` must already be scoped to what the
// viewer may see — advisor-facing callers load advisors only (lib/sales-agreements).

function Label({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{children}</h2>;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-0.5 text-xl font-light tabular-nums text-ink">{value}</div>
      {sub ? <div className="text-[11px] text-muted">{sub}</div> : null}
    </div>
  );
}

function Table({ rows, showKind, past }: { rows: AgreementRow[]; showKind?: boolean; past?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table style={{ minWidth: "760px" }} className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-4 py-2 font-medium">Seller</th>
            <th className="px-3 py-2 font-medium">Branch</th>
            <th className="px-3 py-2 text-right font-medium">Signed</th>
            <th className="px-3 py-2 text-right font-medium">First-year $</th>
            <th className="px-3 py-2 text-right font-medium">Annual $</th>
            {!past ? <th className="px-3 py-2 text-right font-medium">Outstanding</th> : null}
            {!past ? <th className="px-3 py-2 text-right font-medium">Outstanding $</th> : null}
            {!past ? <th className="px-4 py-2 text-right font-medium">Oldest open</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line last:border-0">
              <td className="px-4 py-2 font-medium">
                {r.name}
                {r.salesCenter ? <span className="ml-2 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-800" title="Sold in WorkWave Sales Center before the switch to SmarterLaunch">{r.salesCenter === r.signed ? "WorkWave Sales Center" : `${r.salesCenter} from WorkWave Sales Center`}</span> : null}
                {showKind && r.kind === "unmatched" ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">No profile match</span> : null}
              </td>
              <td className="px-3 py-2 text-muted">{r.branch ? branchLabel(r.branch) : "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{r.signed || "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums font-medium">{r.firstYear ? money(r.firstYear) : "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{r.annual ? money(r.annual) : "—"}</td>
              {!past ? <td className="px-3 py-2 text-right tabular-nums">
                {r.open || "—"}
                {r.expiringSoon ? <span className="ml-1 text-[11px] text-amber-700">({r.expiringSoon} expiring)</span> : null}
              </td> : null}
              {!past ? <td className="px-3 py-2 text-right tabular-nums">{r.openValue ? money(r.openValue) : "—"}</td> : null}
              {!past ? <td className="px-4 py-2 text-right tabular-nums text-muted">{r.oldestOpenDays != null ? `${r.oldestOpenDays} d` : "—"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SalesAgreementsPanel({
  data: raw, periodLabel, title = "Agreements", showOther = false, showDetail = false, freshness, footnote, personal = false, past = false,
}: {
  data: AgreementsData;
  /** One person's own page: show their rows whatever kind of seller they are. */
  personal?: boolean;
  /** A past month: outstanding agreements are a live list, so only signed is shown. */
  past?: boolean;
  periodLabel: string;
  title?: string;
  showOther?: boolean; // managers / admins / Sales Director only — never advisors
  showDetail?: boolean;
  freshness?: string | null;
  footnote?: ReactNode;
}) {
  const data: AgreementsData = personal
    ? {
        ...raw,
        team: [...raw.team, ...raw.other],
        other: [],
        teamTotals: {
          signed: raw.teamTotals.signed + raw.otherTotals.signed,
          salesCenter: raw.teamTotals.salesCenter + raw.otherTotals.salesCenter, salesCenterFirstYear: raw.teamTotals.salesCenterFirstYear + raw.otherTotals.salesCenterFirstYear,
          firstYear: raw.teamTotals.firstYear + raw.otherTotals.firstYear,
          annual: raw.teamTotals.annual + raw.otherTotals.annual, open: raw.teamTotals.open + raw.otherTotals.open,
          openValue: raw.teamTotals.openValue + raw.otherTotals.openValue, expiringSoon: raw.teamTotals.expiringSoon + raw.otherTotals.expiringSoon,
        },
      }
    : raw;
  const t = data.teamTotals;
  const o = data.otherTotals;
  const hasTeam = data.team.length > 0;
  const hasOther = showOther && data.other.length > 0;
  return (
    <div className="mb-6">
      <Label>{title} · {periodLabel}</Label>
      <Card className="p-4">
        <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
          <Stat label="Signed this month" value={String(t.signed)} sub="agreements" />
          <Stat label="First-year revenue" value={money(t.firstYear)} sub="one-time + first year" />
          <Stat label="Annual revenue" value={money(t.annual)} sub="recurring, per year" />
          {!past ? <Stat label="Outstanding" value={String(t.open)} sub={t.expiringSoon ? `${t.expiringSoon} expiring within 14 days` : "sent, not signed"} /> : null}
          {!past ? <Stat label="Outstanding value" value={money(t.openValue)} sub="quoted" /> : null}
        </div>
        {hasTeam ? <Table rows={past ? data.team.filter((r) => r.signed > 0) : data.team} past={past} /> : <p className="text-sm text-muted">{personal ? "No agreements from SmarterLaunch for you yet this month." : "No service-advisor agreements from SmarterLaunch yet this month."}</p>}
        <p className="mt-2 text-[11px] text-muted">
          {t.salesCenter || (showOther && o.salesCenter) ? <>Includes {t.salesCenter + (showOther ? o.salesCenter : 0)} sale{t.salesCenter + (showOther ? o.salesCenter : 0) === 1 ? "" : "s"} ({money(t.salesCenterFirstYear + (showOther ? o.salesCenterFirstYear : 0))}) sold in <span className="font-medium text-ink">WorkWave Sales Center</span> before the switch to SmarterLaunch, loaded from the Sales Center export (no close dates in it, so dated the 1st of the month). </> : null}
          From SmarterLaunch, synced hourly{freshness ? ` · last update ${new Date(freshness).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}. A sale counts in the month it was signed. Outstanding = sent and not yet signed or expired; its value is the quoted amount.
        </p>
      </Card>

      {hasOther ? (
        <div className="mt-4">
          <Label>Other sales · technicians, managers &amp; leadership · {periodLabel}</Label>
          <Card className="p-4">
            <p className="mb-3 text-xs text-muted">Visible to managers, admins and the Sales Director only — service advisors don&rsquo;t see this section.</p>
            <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Stat label="Signed" value={String(o.signed)} />
              <Stat label="First-year revenue" value={money(o.firstYear)} />
              <Stat label="Annual revenue" value={money(o.annual)} />
              {!past ? <Stat label="Outstanding" value={`${o.open} · ${money(o.openValue)}`} /> : null}
            </div>
            <Table rows={past ? data.other.filter((r) => r.signed > 0) : data.other} showKind past={past} />
          </Card>
        </div>
      ) : null}

      {showDetail && data.detail.length > 0 ? (
        <div className="mt-4">
          <Label>Outstanding agreements to follow up</Label>
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table style={{ minWidth: "680px" }} className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="px-4 py-2 font-medium">Customer</th>
                    <th className="px-3 py-2 font-medium">Seller</th>
                    <th className="px-3 py-2 font-medium">Branch</th>
                    <th className="px-3 py-2 text-right font-medium">Sent</th>
                    <th className="px-3 py-2 text-right font-medium">Quoted</th>
                    <th className="px-4 py-2 text-right font-medium">Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {data.detail.map((d) => (
                    <tr key={d.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2 font-medium">{d.customer ?? "—"}</td>
                      <td className="px-3 py-2 text-muted">{d.seller ?? "—"}</td>
                      <td className="px-3 py-2 text-muted">{d.branch ? branchLabel(d.branch) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted">{d.ageDays != null ? `${d.ageDays} d ago` : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{d.value ? money(d.value) : "—"}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${d.expiringSoon ? "font-medium text-amber-700" : "text-muted"}`}>
                        {d.expiresAt ? new Date(d.expiresAt).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}
      {footnote}
    </div>
  );
}
