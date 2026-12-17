"use client";

// Weekly Sales Director agenda — the meeting view (COO 2026-11-29). Renders the
// FROZEN snapshot from lib/sales-agenda.ts and lets Howard add notes, coaching
// actions and decisions, submit for Chris + Julie, and print. All numbers are
// read-only; only notes/commitments are editable (and only while a draft).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, btn } from "@/components/ui";
import { useSubmitConfirmation, receiptOf } from "@/components/SubmitConfirmation";
import type { LoadedAgenda, RepScorecard, CommitmentDTO, GoalRow } from "@/lib/sales-agenda";
import type { MV, DealStats } from "@/lib/sales-agenda-calc";

const CHANNELS: Record<string, string> = { bni: "BNI / networking", referral: "Referral", google: "Google / paid", web: "Website", other: "Other" };
const money = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
const pct = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n * 100)}%`);
const fmtDT = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "—");
const fmtD = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : "—");

function MVText({ m, unit = "$" }: { m: MV; unit?: "$" | "#" }) {
  if (m.s === "notarget") return <span className="text-muted">No target set</span>;
  if (m.s === "untracked" || m.v == null) return <span className="text-muted" title={m.note}>Not tracked</span>;
  return <span title={m.note}>{unit === "$" ? money(m.v) : m.v.toLocaleString()}{m.note ? <span className="text-muted"> *</span> : null}</span>;
}

async function postWithData(body: Record<string, unknown>): Promise<{ error: string | null; data: unknown }> {
  try {
    const r = await fetch("/api/sales/agenda", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { error: r.ok ? null : j.error ?? "Couldn't save.", data: j };
  } catch { return { error: "Network error — try again.", data: null }; }
}

async function post(body: Record<string, unknown>): Promise<string | null> {
  return (await postWithData(body)).error;
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 break-inside-avoid">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-light text-ink">{title}</h2>
        {sub ? <span className="text-xs text-muted">{sub}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] uppercase tracking-[0.14em] text-muted">{label}</div>
      <div className="mt-1 text-2xl font-light tabular-nums text-ink">{value}</div>
      {sub ? <div className="mt-0.5 text-xs text-muted">{sub}</div> : null}
    </Card>
  );
}

function AutoText({ label, value, placeholder, disabled, onSave, rows = 2 }: { label: string; value: string; placeholder?: string; disabled: boolean; onSave: (v: string) => Promise<string | null>; rows?: number }) {
  const [v, setV] = useState(value);
  const [state, setState] = useState<"" | "saving" | "saved" | string>("");
  return (
    <label className="block text-xs text-muted">
      {label}
      <textarea rows={rows} value={v} disabled={disabled} placeholder={placeholder}
        onChange={(e) => { setV(e.target.value); setState(""); }}
        onBlur={async () => { if (v === value) return; setState("saving"); const e = await onSave(v); setState(e ?? "saved"); }}
        className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink disabled:bg-[#F7F9F8] print:border-0 print:p-0" />
      {state === "saving" ? <span className="text-[11px] text-muted">Saving…</span> : state === "saved" ? <span className="text-[11px] text-brand-700">Saved</span> : state ? <span className="text-[11px] text-red-700">{state}</span> : null}
    </label>
  );
}

function StatsLine({ s }: { s: DealStats }) {
  if (s.n === 0) return <p className="text-sm text-muted">No booked deals this month.</p>;
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
      <div><span className="text-muted">Mean</span> <span className="tabular-nums">{money(s.mean)}</span></div>
      <div><span className="text-muted">Median</span> <span className="tabular-nums">{money(s.median)}</span></div>
      <div><span className="text-muted">Deals</span> <span className="tabular-nums">{s.n}</span></div>
      <div><span className="text-muted">Largest</span> <span className="tabular-nums">{money(s.largest?.value)}</span> <span className="text-muted">({pct(s.largestShare)} of booked)</span></div>
      {s.meanExLargest != null ? <div className="col-span-2 sm:col-span-4 text-xs text-muted">Diagnostic: mean excluding the largest deal = <span className="tabular-nums text-ink">{money(s.meanExLargest)}</span> across {s.n - 1} deal{s.n - 1 === 1 ? "" : "s"}. The largest deal stays in the official totals.</div> : null}
    </div>
  );
}

function GoalTable({ goals }: { goals: GoalRow[] }) {
  if (!goals.length) return null;
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted"><th className="py-1 font-normal">Game plan</th><th className="font-normal">Month target</th><th className="font-normal">MTD actual</th><th className="font-normal">Remaining gap</th><th className="font-normal">% of target</th></tr></thead>
      <tbody>
        {goals.map((g) => (
          <tr key={g.key} className="border-t border-[#EEF1EF]">
            <td className="py-1.5">{g.label}<div className="text-[11px] text-muted">{g.actualSource}{g.targetBasis === "plan-derived" ? " · target derived from the goal sheet plan" : ""}</div></td>
            <td className="tabular-nums"><MVText m={g.target} unit={g.unit} /></td>
            <td className="tabular-nums"><MVText m={g.actual} unit={g.unit} /></td>
            <td className="tabular-nums"><MVText m={g.gap} unit={g.unit} /></td>
            <td className="tabular-nums">{g.pct == null ? "—" : pct(g.pct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Commitment({ c, weekKey, canEdit }: { c: CommitmentDTO; weekKey: string; canEdit: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const set = async (status: string) => { const e = await post({ action: "updateCommitment", weekKey, id: c.id, status }); if (e) setErr(e); else router.refresh(); };
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 border-t border-[#EEF1EF] py-2 text-sm first:border-t-0">
      <div className="min-w-0">
        <div className={c.status === "open" ? "text-ink" : "text-muted line-through"}>{c.action}</div>
        <div className="text-xs text-muted">
          {c.advisorName ? `${c.advisorName} · ` : "Team · "}Owner: {c.owner || "—"} · Due {fmtD(c.dueDate)}
          {c.carried && c.fromWeekKey ? ` · from week of ${c.fromWeekKey}` : ""}
          {c.overdue ? <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-700">Overdue</span> : null}
          {c.status !== "open" ? ` · ${c.status === "done" ? "Done" : "Dropped"} ${fmtD(c.closedAt)}` : ""}
        </div>
        {err ? <div className="text-xs text-red-700">{err}</div> : null}
      </div>
      {canEdit ? (
        <div className="flex gap-1 print:hidden">
          {c.status === "open" ? (
            <>
              <button type="button" className={`${btn.secondary} !px-2.5 !py-1 text-xs`} onClick={() => set("done")}>Done</button>
              <button type="button" className={`${btn.secondary} !px-2.5 !py-1 text-xs`} onClick={() => set("dropped")}>Drop</button>
            </>
          ) : <button type="button" className={`${btn.secondary} !px-2.5 !py-1 text-xs`} onClick={() => set("open")}>Reopen</button>}
        </div>
      ) : null}
    </li>
  );
}

function AddCommitment({ weekKey, advisorEmployeeId, defaultOwner }: { weekKey: string; advisorEmployeeId: string | null; defaultOwner: string }) {
  const router = useRouter();
  const [action, setAction] = useState("");
  const [owner, setOwner] = useState(defaultOwner);
  const [due, setDue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_10rem_9.5rem_auto] print:hidden">
      <input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Coaching action or follow-up" className="rounded-lg border border-line px-3 py-2 text-sm" />
      <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" className="rounded-lg border border-line px-3 py-2 text-sm" />
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-sm" />
      <button type="button" disabled={busy || !action.trim()} className={`${btn.primary} !py-2`} onClick={async () => {
        setBusy(true); setErr(null);
        const e = await post({ action: "addCommitment", weekKey, advisorEmployeeId, text: action, owner, dueDate: due });
        setBusy(false);
        if (e) setErr(e); else { setAction(""); setDue(""); router.refresh(); }
      }}>Add</button>
      {err ? <div className="text-xs text-red-700 sm:col-span-4">{err}</div> : null}
    </div>
  );
}

function RepSection({ rep, weekKey, canEdit, open, commitments, proposalUrl, weekCrossesMonth, defaultOwner }: {
  rep: LoadedAgenda["reps"][number]; weekKey: string; canEdit: boolean; open: boolean; commitments: CommitmentDTO[]; proposalUrl: string | null; weekCrossesMonth: boolean; defaultOwner: string;
}) {
  const c: RepScorecard = rep.card;
  const d = c.deals;
  const booked = c.goals.find((g) => g.key === "booked");
  const dealHref = (id: string, ext: string | null) => (proposalUrl && ext ? proposalUrl.replace("{uuid}", ext) : null);
  return (
    <details id={`rep-${c.advisorEmployeeId}`} open={open} className="mb-3 rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(8,37,24,.04)] break-inside-avoid">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <div className="text-base text-ink">{c.name} <span className="text-sm text-muted">{c.branch ? `· ${c.branch[0].toUpperCase()}${c.branch.slice(1)}` : ""}</span></div>
          <div className="text-xs text-muted tabular-nums">
            Booked {money(d.booked.total)}{booked && booked.target.s === "ok" ? ` of ${money(booked.target.v)} (${pct(booked.pct)})` : " · no goal set"} · {d.wins} win{d.wins === 1 ? "" : "s"} · close rate {pct(d.closeRate)} ({d.cohortWins}/{d.leadsRun})
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {c.attention.map((a) => <span key={a} className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900">{a}</span>)}
        </div>
      </summary>
      <div className="space-y-4 border-t border-line px-4 py-4">
        <GoalTable goals={c.goals} />

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">Lead activity &amp; conversion</h3>
            <table className="w-full text-sm"><tbody>
              <tr><td className="py-0.5 text-muted">Leads run (month to date)</td><td className="text-right tabular-nums">{d.leadsRun}</td></tr>
              <tr><td className="py-0.5 text-muted">Wins · losses</td><td className="text-right tabular-nums">{d.wins} · {d.losses}</td></tr>
              <tr><td className="py-0.5 text-muted">Close rate (won ÷ leads run)</td><td className="text-right tabular-nums">{pct(d.closeRate)} <span className="text-muted">({d.cohortWins} of {d.leadsRun})</span></td></tr>
              {c.funnel ? <tr><td className="py-0.5 text-muted">Goal-sheet funnel: deals ÷ proposals</td><td className="text-right tabular-nums">{pct(c.funnel.proposalCloseRate)} <span className="text-muted">({c.funnel.deals} of {c.funnel.proposals}, {c.funnel.source ?? "manual"})</span></td></tr> : null}
              <tr><td className="py-0.5 text-muted">Self-generated leads · wins · booked</td><td className="text-right tabular-nums">{d.selfGenerated.leads} · {d.selfGenerated.wins} · {money(d.selfGenerated.booked)}</td></tr>
            </tbody></table>
            {d.byChannel.length ? (
              <table className="mt-2 w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted"><th className="font-normal">Lead source</th><th className="text-right font-normal">Leads</th><th className="text-right font-normal">Wins</th><th className="text-right font-normal">Booked</th></tr></thead>
                <tbody>{d.byChannel.map((r) => <tr key={r.channel} className="border-t border-[#EEF1EF]"><td className="py-0.5">{CHANNELS[r.channel] ?? r.channel}</td><td className="text-right tabular-nums">{r.leads}</td><td className="text-right tabular-nums">{r.wins}</td><td className="text-right tabular-nums">{money(r.booked)}</td></tr>)}</tbody>
              </table>
            ) : null}
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">Production &amp; deal value</h3>
            <table className="w-full text-sm"><tbody>
              <tr><td className="py-0.5 text-muted">Total booked (official)</td><td className="text-right tabular-nums">{money(d.booked.total)}</td></tr>
              <tr><td className="py-0.5 text-muted">Recurring (annualized)</td><td className="text-right tabular-nums"><MVText m={d.recurringAnnual} /></td></tr>
              <tr><td className="py-0.5 text-muted">One-time</td><td className="text-right tabular-nums"><MVText m={d.oneTime} /></td></tr>
            </tbody></table>
            <div className="mt-2"><StatsLine s={d.booked} /></div>
            {d.wonDeals.length ? (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-xs text-brand-700">Won deals ({d.wonDeals.length})</summary>
                <ul className="mt-1">{d.wonDeals.map((w) => {
                  const href = dealHref(w.id, w.externalId);
                  return <li key={w.id} className="flex justify-between gap-2 border-t border-[#EEF1EF] py-1"><span className="min-w-0 truncate">{href ? <a href={href} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">{w.customer ?? "Deal"}</a> : (w.customer ?? "Deal")} <span className="text-xs text-muted">· {fmtD(w.wonAt)}{w.basis !== "won_at" ? " (date from last status change)" : ""}</span></span><span className="tabular-nums">{money(w.value)}</span></li>;
                })}</ul>
              </details>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">Since last Thursday{weekCrossesMonth ? " (crosses the month boundary)" : ""}</h3>
            <p className="text-sm tabular-nums">{d.week.leads} new leads · {d.week.wins} wins · {money(d.week.booked)} booked · {d.week.losses} losses</p>
            <h3 className="mb-1 mt-3 text-sm font-medium text-ink">Open pipeline (as of the cutoff)</h3>
            <p className="text-sm tabular-nums">{d.pipeline.count} open quote{d.pipeline.count === 1 ? "" : "s"} · {money(d.pipeline.value)} · median age {d.pipeline.medianAgeDays ?? "—"} days · oldest {d.pipeline.oldestAgeDays ?? "—"} days</p>
            <p className="text-xs text-muted">Past expiry: {d.pipeline.expiryTracked ? d.pipeline.expired : "Not tracked"} · Next action and due date on quotes: Not tracked in SmarterLaunch sync. Open quote value is not booked sales.</p>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">Sales quality</h3>
            {c.reversed.length ? (
              <ul className="text-sm">{c.reversed.map((r) => <li key={r.id}>Reversed since last week: {r.customer ?? "Deal"} · {money(r.value)}</li>)}</ul>
            ) : <p className="text-sm text-muted">No reversals since the last snapshot.</p>}
            <p className="text-xs text-muted">Cancellations of sold accounts: Not tracked by rep (PestPac cancellations aren&apos;t linked to the selling advisor).</p>
          </div>
        </div>

        {c.advisorEmployeeId !== "unattributed" ? (
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">Monthly game plan</h3>
            {c.plan.length === 0 ? <p className="text-sm text-muted">No Focus Plan actions this month.</p> : (
              <ul className="text-sm">
                {c.plan.map((p) => (
                  <li key={p.id} className="border-t border-[#EEF1EF] py-1.5 first:border-t-0">
                    <div><span className="text-[11px] uppercase tracking-[0.12em] text-muted">{p.typeLabel}</span> {p.title ? <span className="text-ink">{p.title}</span> : null}{p.overdue ? <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-700">Follow-up overdue</span> : null}</div>
                    {p.plan ? <div className="text-muted">{p.type === "crosssell" ? "List / plan: " : p.type === "networking" ? "Event / meeting: " : "Plan: "}{p.plan}</div> : null}
                    <div className="text-xs text-muted">
                      Target: {p.goalCount != null ? p.goalCount : p.goalText ? p.goalText : "No target set"}{p.goalCount != null && p.goalText ? ` (${p.goalText})` : ""} · Scheduled: {p.followUpAt ? fmtD(p.followUpAt) : "No date"} · Outcome: {p.outcome ? p.outcome : "Not logged yet"}
                      {p.outcome ? ` · ${p.outcomeLeads ?? 0} leads, ${money(p.outcomeClosed ?? 0)} closed (logged by the rep; not linked to SmarterLaunch deals)` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {c.notesForDirector ? <p className="mt-2 rounded-lg bg-[#F7F9F8] px-3 py-2 text-sm text-ink"><span className="text-muted">Rep&apos;s note to you: </span>{c.notesForDirector}</p> : null}
            {c.links.goalSheet ? <Link href={c.links.goalSheet} className="mt-1 inline-block text-xs text-brand-700 hover:underline print:hidden">Open {c.name.split(" ")[0]}&apos;s goal sheet →</Link> : null}
          </div>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          <AutoText label="What explains the results" value={rep.explanation ?? ""} disabled={!canEdit} placeholder="e.g. one large commercial deal; two weeks out sick"
            onSave={(v) => post({ action: "repNotes", weekKey, repId: rep.id, explanation: v })} />
          <AutoText label="Decision needed from Chris" value={rep.decisionNeeded ?? ""} disabled={!canEdit} placeholder="Optional"
            onSave={(v) => post({ action: "repNotes", weekKey, repId: rep.id, decisionNeeded: v })} />
        </div>
        <div>
          <h3 className="text-sm font-medium text-ink">Coaching actions</h3>
          {commitments.length ? <ul>{commitments.map((x) => <Commitment key={x.id} c={x} weekKey={weekKey} canEdit={canEdit} />)}</ul> : <p className="text-sm text-muted">None yet.</p>}
          {canEdit ? <AddCommitment weekKey={weekKey} advisorEmployeeId={c.advisorEmployeeId === "unattributed" ? null : c.advisorEmployeeId} defaultOwner={defaultOwner} /> : null}
        </div>
      </div>
    </details>
  );
}

export default function AgendaClient({ a, weeks, perms, printMode, viewerName }: {
  a: LoadedAgenda; weeks: { weekKey: string; status: string }[]; viewerName: string;
  perms: { canEdit: boolean; canReview: boolean; canReopen: boolean }; printMode: boolean;
}) {
  const router = useRouter();
  const { agenda, data, reps, commitments } = a;
  const draft = agenda.status === "draft";
  const canEdit = perms.canEdit && draft;
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  useEffect(() => { if (printMode) setTimeout(() => window.print(), 400); }, [printMode]);

  const { confirmSubmitted } = useSubmitConfirmation();
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg(null);
    const { error: e, data } = await postWithData({ ...body, weekKey: agenda.weekKey });
    setBusy(false); setMsg(e ?? done);
    if (!e && body.action === "submit") confirmSubmitted({ title: "Agenda submitted for review", summary: "This week's sales agenda is locked until it's reopened.", ...receiptOf(data) });
    if (!e && body.action === "review") confirmSubmitted({ eyebrow: "Reviewed", title: "Agenda marked reviewed", summary: "Your review is recorded on this week's agenda.", ...receiptOf(data) });
    if (!e) router.refresh();
  };

  const t = data.team;
  const carried = commitments.filter((c) => c.carried);
  const thisWeek = commitments.filter((c) => !c.carried);
  const attention = reps.filter((r) => r.attention);
  const statusChip = agenda.status === "draft" ? "Draft" : agenda.status === "submitted" ? "Submitted for review" : "Reviewed";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted">Sales Team · Weekly agenda</div>
          <h1 className="text-3xl font-light tracking-[-0.01em] text-ink">Week of {new Date(`${agenda.weekKey}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h1>
          <p className="text-sm text-muted">
            Month to date: {fmtD(data.windows.monthStartAt)} – cutoff {fmtDT(data.windows.cutoffAt)} · Latest successful SmarterLaunch sync: {fmtDT(data.sync.lastSyncAt)}
            {agenda.refreshedAt ? ` · numbers refreshed ${fmtDT(agenda.refreshedAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <span className={`rounded-full border px-3 py-1 text-xs ${agenda.status === "draft" ? "border-amber-200 bg-amber-50 text-amber-900" : agenda.status === "submitted" ? "border-blue-200 bg-blue-50 text-blue-800" : "border-brand-200 bg-brand-50 text-brand-800"}`}>{statusChip}</span>
          <select aria-label="Choose a week" value={agenda.weekKey} onChange={(e) => router.push(`/sales/agenda/${e.target.value}`)} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm">
            {weeks.map((w) => <option key={w.weekKey} value={w.weekKey}>Week of {w.weekKey}{w.status !== "draft" ? ` · ${w.status}` : ""}</option>)}
          </select>
          <a href={`/sales/agenda/${agenda.weekKey}?print=1`} target="_blank" rel="noreferrer" className={btn.secondary}>Print</a>
          {canEdit ? <button type="button" disabled={busy} className={btn.secondary} onClick={() => act({ action: "refresh" }, "Numbers refreshed.")}>Refresh numbers</button> : null}
          {canEdit ? <button type="button" disabled={busy} className={btn.primary} onClick={() => { if (confirm("Submit this agenda to Chris and Julie? It locks until reopened.")) void act({ action: "submit" }, "Submitted to Chris and Julie."); }}>Submit for review</button> : null}
          {!draft && perms.canReopen ? <button type="button" disabled={busy} className={btn.secondary} onClick={() => act({ action: "reopen" }, "Reopened as a draft.")}>Reopen</button> : null}
        </div>
      </div>
      {msg ? <p role="status" className="text-sm text-brand-700 print:hidden">{msg}</p> : null}
      {agenda.submittedAt ? <p className="text-xs text-muted">Submitted by {agenda.submittedByName} {fmtDT(agenda.submittedAt)}{agenda.reviewedAt ? ` · Reviewed by ${agenda.reviewedByName} ${fmtDT(agenda.reviewedAt)}` : ""}{agenda.reviewNote ? ` — “${agenda.reviewNote}”` : ""}</p> : null}

      {data.flags.length ? (
        <div className="space-y-1">
          {data.flags.map((f, i) => <div key={i} role={f.level === "warn" ? "alert" : undefined} className={`rounded-lg border px-3 py-2 text-sm ${f.level === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-line bg-[#F7F9F8] text-muted"}`}>{f.text}</div>)}
        </div>
      ) : null}

      <Section title="1 · Open commitments from earlier weeks" sub="Carried forward until closed">
        <Card className="px-4 py-2">{carried.length ? <ul>{carried.map((c) => <Commitment key={c.id} c={c} weekKey={agenda.weekKey} canEdit={canEdit} />)}</ul> : <p className="py-1 text-sm text-muted">Nothing outstanding.</p>}</Card>
      </Section>

      <Section title="2 · Team summary" sub={`${t.reps} service advisors · ${t.repsWithPlan} with a game plan`}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Tile label="Booked MTD" value={money(t.booked.total)} sub={t.goal > 0 ? `${pct(t.booked.total / t.goal)} of ${money(t.goal)} goal (${t.goalReps} reps)` : "No goals set"} />
          <Tile label="Wins · losses" value={`${t.wins} · ${t.losses}`} sub={`Close rate ${pct(t.closeRate)} (${t.cohortWins} won of ${t.leadsRun} leads run)`} />
          <Tile label="Open pipeline" value={money(t.pipeline.value)} sub={`${t.pipeline.count} open quotes (not booked)`} />
          <Tile label="Since last Thursday" value={money(t.week.booked)} sub={`${t.week.wins} wins · ${t.week.leads} new leads${data.windows.weekCrossesMonth ? " · spans two months" : ""}`} />
        </div>
        <Card className="mt-2 p-3">
          <div className="mb-1 flex flex-wrap gap-x-6 text-sm"><span><span className="text-muted">Recurring (annualized)</span> <MVText m={t.recurringAnnual} /></span><span><span className="text-muted">One-time</span> <MVText m={t.oneTime} /></span></div>
          <StatsLine s={t.booked} />
        </Card>
      </Section>

      <Section title="3 · Needs attention" sub="Tap a name to jump to their scorecard">
        <Card className="px-4 py-2">
          {attention.length ? <ul>{attention.map((r) => <li key={r.id} className="border-t border-[#EEF1EF] py-1.5 text-sm first:border-t-0"><a href={`#rep-${r.advisorEmployeeId}`} className="text-brand-700 hover:underline">{r.card.name}</a> <span className="text-muted">— {r.card.attention.join(" · ")}</span></li>)}</ul> : <p className="py-1 text-sm text-muted">Nothing flagged this week.</p>}
        </Card>
      </Section>

      <Section title="4 · Opening note">
        <Card className="p-3"><AutoText label="Team note for Chris and Julie" rows={3} value={agenda.teamNote ?? ""} disabled={!canEdit} placeholder="Headline for this week" onSave={(v) => post({ action: "teamNote", weekKey: agenda.weekKey, note: v })} /></Card>
      </Section>

      <Section title="5 · Rep scorecards" sub="Month to date unless labeled">
        {reps.map((r) => (
          <RepSection key={r.id} rep={r} weekKey={agenda.weekKey} canEdit={canEdit} open={printMode || r.attention} proposalUrl={data.proposalUrlTemplate}
            weekCrossesMonth={data.windows.weekCrossesMonth} defaultOwner={viewerName}
            commitments={thisWeek.filter((c) => c.advisorEmployeeId === r.advisorEmployeeId)} />
        ))}
      </Section>

      <Section title="6 · Team follow-ups">
        <Card className="px-4 py-2">
          {thisWeek.filter((c) => !c.advisorEmployeeId).length ? <ul>{thisWeek.filter((c) => !c.advisorEmployeeId).map((c) => <Commitment key={c.id} c={c} weekKey={agenda.weekKey} canEdit={canEdit} />)}</ul> : <p className="py-1 text-sm text-muted">None.</p>}
          {canEdit ? <AddCommitment weekKey={agenda.weekKey} advisorEmployeeId={null} defaultOwner={viewerName} /> : null}
        </Card>
      </Section>

      {perms.canReview && agenda.status === "submitted" ? (
        <Card className="p-4 print:hidden">
          <div className="text-sm font-medium text-ink">Review</div>
          <textarea rows={2} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Optional note back to Howard" className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          <button type="button" disabled={busy} className={`${btn.primary} mt-2`} onClick={() => act({ action: "review", note: reviewNote }, "Marked reviewed.")}>Mark reviewed</button>
        </Card>
      ) : null}

      <details className="text-xs text-muted print:block" open={printMode}>
        <summary className="cursor-pointer print:hidden">How these numbers are calculated</summary>
        <ul className="mt-1 list-disc pl-5">{Object.entries(data.definitions).map(([k, v]) => <li key={k}>{v}</li>)}</ul>
        <p className="mt-1">Numbers are frozen when the agenda is generated, so past meetings stay reproducible. “Not tracked” means no data source; “No target set” means the game plan didn&apos;t set one; 0 is a measured zero.</p>
      </details>
    </div>
  );
}
