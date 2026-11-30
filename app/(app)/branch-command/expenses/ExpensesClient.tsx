"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Card, btn } from "@/components/ui";
import type { ExpenseView } from "@/lib/expenses/store";

const money = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`);
const monthLabel = (k: string) => new Date(`${k}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const fmtD = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: iso.length === 10 ? "UTC" : "America/New_York" }) : "—");
const BRANCH_KEYS = ["vero", "stuart", "orlando", "naples"] as const;

type Preview = { ok: boolean; error?: string; files: { fileName: string; kind: string; periodKey: string; detail: string }[]; reconciliation: { checked: boolean; ok: boolean; diffs: { location: string; pnl: number; detail: number }[] } | null };

function Uploader({ open }: { open: boolean }) {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [prev, setPrev] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async (mode: "preview" | "apply") => {
    setBusy(true); setMsg(null);
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    fd.append("mode", mode);
    const r = await fetch("/api/expenses", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Network error — try again.", files: [], reconciliation: null }));
    setBusy(false);
    if (mode === "preview") setPrev(r);
    else if (r.ok) { setMsg("Loaded."); setPrev(null); setFiles([]); router.refresh(); }
    else setMsg(r.error ?? "Couldn't load the files.");
  };
  return (
    <details open={open} className="rounded-xl border border-line bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">Weekly upload — QuickBooks + payroll</summary>
      <div className="space-y-3 border-t border-line px-4 py-3 text-sm">
        <p className="text-muted">Every Monday, upload this month to date: QuickBooks <b>Transaction Detail by Account</b> (with the Location column) and <b>Profit and Loss by Location</b> (Excel, accrual), plus the <b>Paychex payroll PDF</b> for each payday. Re-uploading a month (or a payday) replaces it.</p>
        <input type="file" multiple accept=".xlsx,.pdf" onChange={(e) => { setFiles(Array.from(e.target.files ?? [])); setPrev(null); setMsg(null); }} className="block text-sm" />
        <div className="flex gap-2">
          <button type="button" className={btn.secondary} disabled={!files.length || busy} onClick={() => send("preview")}>{busy && !prev ? "Reading…" : "Preview"}</button>
          {prev?.ok ? <button type="button" className={btn.primary} disabled={busy} onClick={() => send("apply")}>{busy ? "Loading…" : "Confirm and load"}</button> : null}
        </div>
        {prev ? (
          <div className="space-y-1">
            {prev.files.map((f) => <div key={f.fileName} className="rounded-lg bg-[#F7F9F8] px-3 py-2"><b>{f.kind}</b> · {monthLabel(f.periodKey)} · <span className="text-muted">{f.detail}</span></div>)}
            {prev.reconciliation ? (
              <div className={`rounded-lg px-3 py-2 ${prev.reconciliation.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-800"}`}>
                {!prev.reconciliation.checked ? "Upload the P&L by Location with it to reconcile." : prev.reconciliation.ok ? "Reconciled: the transactions match the P&L by Location for every branch." : `Doesn't reconcile: ${prev.reconciliation.diffs.map((d) => `${d.location} P&L ${money(d.pnl)} vs detail ${money(d.detail)}`).join("; ")}`}
              </div>
            ) : null}
            {prev.error ? <p className="text-red-700">{prev.error}</p> : null}
          </div>
        ) : null}
        {msg ? <p role="status" className="text-brand-700">{msg}</p> : null}
      </div>
    </details>
  );
}

export default function ExpensesClient({ view, periods }: { view: ExpenseView | null; periods: string[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<{ branch: string | null; category: string | null }>({ branch: null, category: null });
  const [q, setQ] = useState("");

  const derived = useMemo(() => {
    if (!view) return null;
    const cats = view.categories.filter((c) => view.branches.some((b) => (view.grid[b.key]?.[c.key]?.amount ?? 0) !== 0));
    const total = (b: string, opOnly = false) => view.categories.filter((c) => !opOnly || c.operating).reduce((s, c) => s + (view.grid[b]?.[c.key]?.amount ?? 0), 0);
    const catTotal = (c: string) => view.branches.reduce((s, b) => s + (view.grid[b.key]?.[c]?.amount ?? 0), 0);
    const prodTotal = BRANCH_KEYS.reduce((s, b) => s + (view.production[b]?.dollars ?? 0), 0);
    return { cats, total, catTotal, prodTotal };
  }, [view]);

  if (!view || !derived) {
    return (
      <>
        <div><div className="text-[11px] uppercase tracking-[0.18em] text-muted">Command Center · Super admin</div><h1 className="text-3xl font-light text-ink">Expenses</h1></div>
        <Card className="p-4 text-sm text-muted">No expenses loaded yet. Upload this month&apos;s QuickBooks exports and Paychex payroll below.</Card>
        <Uploader open />
      </>
    );
  }
  const { cats, total, catTotal, prodTotal } = derived;
  const grand = view.branches.reduce((s, b) => s + total(b.key), 0);
  const rows = view.txns
    .filter((t) => (!sel.branch || t.branch === sel.branch) && (!sel.category || t.category === sel.category))
    .filter((t) => !q || `${t.name ?? ""} ${t.description ?? ""} ${t.account}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const ratioRow = (key: string, label: string) => (
    <tr className="border-t border-[#EEF1EF]">
      <td className="py-1.5">{label}</td>
      {BRANCH_KEYS.map((b) => {
        const prod = view.production[b]?.dollars ?? 0;
        const act = view.grid[b]?.[key]?.amount ?? 0;
        const bud = view.ratios[b]?.[key] ?? null;
        const r = prod > 0 ? act / prod : null;
        const over = r != null && bud != null && r > bud * 1.05;
        return <td key={b} className="text-right tabular-nums"><span className={over ? "text-red-700" : "text-ink"}>{pct(r)}</span><div className="text-[11px] text-muted">budget {pct(bud)}</div></td>;
      })}
    </tr>
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted">Command Center · Super admin</div>
          <h1 className="text-3xl font-light tracking-[-0.01em] text-ink">Expenses · {monthLabel(view.periodKey)} to date</h1>
          <p className="text-sm text-muted">
            QuickBooks run {fmtD(view.asOf.qboRunDate)} ({view.asOf.basis ?? "?"} basis{view.asOf.reconciled ? ", reconciled to the P&L by Location" : ", not reconciled"}) · Payroll: {view.paydays.length ? view.paydays.map((p) => fmtD(p.checkDate)).join(", ") + ` (through pay period ending ${fmtD(view.paydays[view.paydays.length - 1].periodEnd)})` : "none uploaded"} · Production through {fmtD(view.asOf.productionAsOf)}
          </p>
        </div>
        {periods.length > 1 ? (
          <select aria-label="Month" value={view.periodKey} onChange={(e) => router.push(`/branch-command/expenses?period=${e.target.value}`)} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm">
            {periods.map((p) => <option key={p} value={p}>{monthLabel(p)}</option>)}
          </select>
        ) : null}
      </div>

      {view.missingPaydays.length ? <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Payroll for {view.missingPaydays.map(fmtD).join(", ")} is in QuickBooks but its Paychex journal isn&apos;t uploaded — those wages can&apos;t be split by branch yet.</div> : null}
      {view.unmatched.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{view.unmatched.length} technician{view.unmatched.length === 1 ? "" : "s"}/salespeople couldn&apos;t be matched to a branch — their share shows as “Not tagged”. <a href="#unmatched" className="underline">Assign them</a>.</div> : null}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {view.branches.map((b) => {
          const prod = view.production[b.key]?.dollars ?? null;
          const t = total(b.key, true);
          return (
            <button key={b.key} type="button" onClick={() => setSel((s) => ({ ...s, branch: s.branch === b.key ? null : b.key }))} className={`rounded-xl border bg-white p-3 text-left shadow-[0_1px_2px_rgba(8,37,24,.04)] ${sel.branch === b.key ? "border-brand-500 ring-1 ring-brand-500" : "border-line"}`}>
              <div className="text-[11px] uppercase tracking-[0.14em] text-muted">{b.name}</div>
              <div className="mt-1 text-2xl font-light tabular-nums text-ink">{money(total(b.key))}</div>
              <div className="text-xs text-muted">
                {prod != null && prod > 0 ? <>Production {money(prod)} · operating {pct(t / prod)}</> : b.key === "corporate" ? "Shared overhead" : b.key === "unassigned" ? "No branch in QuickBooks" : "No production loaded"}
              </div>
            </button>
          );
        })}
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-[#F7F9F8] text-[11px] uppercase tracking-[0.12em] text-muted">
            <tr><th className="px-3 py-2 text-left font-normal">Category</th>{view.branches.map((b) => <th key={b.key} className="px-3 py-2 text-right font-normal">{b.name}</th>)}<th className="px-3 py-2 text-right font-normal">Total</th></tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.key} className={`border-t border-[#EEF1EF] ${sel.category === c.key ? "bg-brand-50" : ""}`}>
                <td className="px-3 py-1.5"><button type="button" className="text-left hover:underline" onClick={() => setSel((s) => ({ ...s, category: s.category === c.key ? null : c.key }))}>{c.label}</button></td>
                {view.branches.map((b) => {
                  const cell = view.grid[b.key]?.[c.key];
                  return <td key={b.key} className="px-3 py-1.5 text-right tabular-nums"><button type="button" className="hover:underline" onClick={() => setSel({ branch: b.key, category: c.key })}>{cell ? money(cell.amount) : "—"}</button>{cell && cell.allocated !== 0 ? <span className="text-muted" title="Includes payroll split from the Paychex journal"> *</span> : null}</td>;
                })}
                <td className="px-3 py-1.5 text-right tabular-nums">{money(catTotal(c.key))}</td>
              </tr>
            ))}
            <tr className="border-t border-line font-medium"><td className="px-3 py-2">Total expenses</td>{view.branches.map((b) => <td key={b.key} className="px-3 py-2 text-right tabular-nums">{money(total(b.key))}</td>)}<td className="px-3 py-2 text-right tabular-nums">{money(grand)}</td></tr>
          </tbody>
        </table>
        <p className="px-3 py-2 text-[11px] text-muted">* includes payroll split by branch from the Paychex payroll journal. Click any amount to see its transactions.</p>
      </Card>

      <Card className="overflow-x-auto p-3">
        <div className="mb-1 text-sm font-medium text-ink">Payroll by branch <span className="font-normal text-muted">(gross pay, {view.paydays.length} payday{view.paydays.length === 1 ? "" : "s"} this month)</span></div>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-[11px] uppercase tracking-[0.12em] text-muted"><tr><th className="py-1 text-left font-normal">Branch</th><th className="text-right font-normal">Technicians</th><th className="text-right font-normal">Sales</th><th className="text-right font-normal">Corporate &amp; operations</th><th className="text-right font-normal">Total</th></tr></thead>
          <tbody>
            {view.branches.filter((b) => view.payrollByBranch[b.key]).map((b) => {
              const r = view.payrollByBranch[b.key];
              return <tr key={b.key} className="border-t border-[#EEF1EF]"><td className="py-1.5">{b.name}</td><td className="text-right tabular-nums">{r.technicians ? money(r.technicians) : "—"}</td><td className="text-right tabular-nums">{r.sales ? money(r.sales) : "—"}</td><td className="text-right tabular-nums">{r.corporate ? money(r.corporate) : "—"}</td><td className="text-right tabular-nums">{money(r.total)}</td></tr>;
            })}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-muted">Pay is shown by branch only. Office staff, owners and anyone in Canopy without a branch (leadership/operations) are grouped under Corporate.</p>
      </Card>

      <Card className="overflow-x-auto p-3">
        <div className="mb-1 text-sm font-medium text-ink">Against production (month to date)</div>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-[11px] uppercase tracking-[0.12em] text-muted"><tr><th className="py-1 text-left font-normal">Measure</th>{BRANCH_KEYS.map((b) => <th key={b} className="text-right font-normal">{view.branches.find((x) => x.key === b)?.name}</th>)}</tr></thead>
          <tbody>
            <tr className="border-t border-[#EEF1EF]"><td className="py-1.5">Production MTD</td>{BRANCH_KEYS.map((b) => <td key={b} className="text-right tabular-nums">{money(view.production[b]?.dollars ?? null)}<div className="text-[11px] text-muted">month target {money(view.prodTarget[b] ?? null)}</div></td>)}</tr>
            {ratioRow("tech_labor", "Technician labor % of production")}
            {ratioRow("chemical", "Chemical % of production")}
            {ratioRow("fuel", "Fuel % of production")}
            {ratioRow("vehicle", "Vehicle repair % of production")}
            <tr className="border-t border-[#EEF1EF]"><td className="py-1.5">Operating cost per stop</td>{BRANCH_KEYS.map((b) => { const st = view.production[b]?.stops ?? 0; return <td key={b} className="text-right tabular-nums">{st > 0 ? money(total(b, true) / st) : "—"}<div className="text-[11px] text-muted">{st ? `${st.toLocaleString()} stops` : ""}</div></td>; })}</tr>
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-muted">Budget % = the MBR budget for that line ÷ budgeted production ({view.asOf.mbrBudgetPeriod ?? "no MBR budget loaded"}). Company production MTD {money(prodTotal)}. Fuel is the Coast fuel-card spend (month to date, {money(view.fuel.coastTotal)}); QuickBooks fuel lines ({money(view.fuel.qboExcluded)}) are always excluded so nothing is double-counted. Payroll lands on paydays, so labor % moves in steps.</p>
      </Card>

      <Card className="p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-ink">Transactions</span>
          <span className="text-muted">{sel.branch ? view.branches.find((b) => b.key === sel.branch)?.name : "All branches"} · {sel.category ? view.categories.find((c) => c.key === sel.category)?.label : "All categories"}</span>
          {(sel.branch || sel.category) ? <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setSel({ branch: null, category: null })}>Clear</button> : null}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search vendor, memo, account" className="ml-auto rounded-lg border border-line px-3 py-1.5 text-sm" />
        </div>
        <div className="max-h-[28rem] overflow-y-auto">
          <table className="w-full text-sm">
            <tbody>
              {rows.slice(0, 300).map((t) => (
                <tr key={t.id} className="border-t border-[#EEF1EF]">
                  <td className="py-1 pr-2 text-xs text-muted whitespace-nowrap">{fmtD(t.date)}</td>
                  <td className="py-1 pr-2">{t.name ?? t.type}<div className="text-[11px] text-muted">{t.description ?? ""}{t.note ? ` · ${t.note}` : ""}</div></td>
                  <td className="py-1 pr-2 text-xs text-muted">{t.account}</td>
                  <td className="py-1 pr-2 text-xs text-muted">{view.branches.find((b) => b.key === t.branch)?.name}</td>
                  <td className="py-1 text-right tabular-nums">{money(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 300 ? <p className="py-1 text-xs text-muted">Showing the largest 300 of {rows.length}.</p> : null}
        </div>
      </Card>

      {view.unmatched.length ? (
        <Card className="p-3" id="unmatched">
          <div className="text-sm font-medium text-ink">Technicians and salespeople without a branch</div>
          <p className="mb-2 text-xs text-muted">Not found in Canopy, so their pay is in “Not tagged”. Pick a branch once; it&apos;s remembered for future paydays. Office staff and owners are always grouped under Corporate.</p>
          <ul className="text-sm">
            {view.unmatched.map((u) => (
              <li key={u.name} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF1EF] py-1.5">
                <span>{u.name} <span className="text-xs text-muted">· {u.dept}</span></span>
                <select defaultValue="" aria-label={`Branch for ${u.name}`} className="rounded-lg border border-line bg-white px-2 py-1 text-sm"
                  onChange={async (e) => { await fetch("/api/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "override", name: u.name, branch: e.target.value }) }); router.refresh(); }}>
                  <option value="" disabled>Assign branch…</option>
                  {["vero", "stuart", "orlando", "naples", "corporate"].map((b) => <option key={b} value={b}>{view.branches.find((x) => x.key === b)?.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Uploader open={false} />
    </>
  );
}
