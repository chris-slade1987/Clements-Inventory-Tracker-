"use client";

import { useMemo, useState } from "react";
import { Card, BackLink, btn } from "@/components/ui";
import type { CountPreview, Issue, PreviewCell } from "@/lib/count-sheet-preview-core";
import type { ResetState } from "@/lib/inventory-reset";

const WAREHOUSES = ["Vero Beach (HQ)", "Stuart", "Orlando", "Naples"];
const n = (x: number) => (Number.isInteger(x) ? x.toLocaleString() : x.toFixed(2));
const signed = (x: number) => (x > 0 ? `+${n(x)}` : n(x));
const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const ISSUE_LISTS: { key: keyof CountPreview["issues"]; title: string }[] = [
  { key: "other", title: "Count date and sign-off" },
  { key: "unmatchedProducts", title: "Products that could not be matched" },
  { key: "unmatchedWarehouses", title: "Warehouse names that could not be matched" },
  { key: "duplicates", title: "Duplicate or conflicting sheet entries" },
  { key: "unclearQuantities", title: "Missing or unclear quantities" },
  { key: "unitDiscrepancies", title: "Unit-of-measure discrepancies and notes" },
  { key: "offListItems", title: "Items written in the Notes column (not on the list)" },
  { key: "blankWithStock", title: "Blank on the sheet, but Canopy shows stock" },
  { key: "notOnSheetWithStock", title: "In stock in Canopy, but not on the sheet" },
];

export default function CountPreviewClient({ preview, reset }: { preview: CountPreview & { postedAlready: number }; reset: ResetState | null }) {
  const [wh, setWh] = useState<string>("all");
  const [onlyChanges, setOnlyChanges] = useState(false);
  const cells = useMemo(
    () => preview.cells.filter((c) => (wh === "all" || c.warehouse === wh) && (!onlyChanges || c.adjustment !== 0)),
    [preview.cells, wh, onlyChanges],
  );
  const totals = useMemo(() => {
    const changes = preview.cells.filter((c) => c.adjustment !== 0);
    return {
      changes: changes.length,
      up: changes.filter((c) => c.adjustment > 0).length,
      down: changes.filter((c) => c.adjustment < 0).length,
      products: new Set(preview.cells.map((c) => c.productId)).size,
      warehouses: new Set(preview.cells.map((c) => c.warehouseId)).size,
    };
  }, [preview.cells]);
  const issueCount = ISSUE_LISTS.reduce((s, l) => s + preview.issues[l.key].length, 0);
  const cutoff = new Date(preview.countCutoff).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

  const download = () => {
    const head = ["Warehouse", "Sheet row", "Product", "Unit", "Canopy balance at count", "Activity since count", "Canopy balance now", "Spreadsheet count", "Proposed adjustment", "On-hand after posting", "Status", "Why held"];
    const lines = [head.join(",")];
    for (const c of preview.cells) lines.push([c.warehouse, c.sheetRow, c.product, c.unit, c.balanceAtCount, c.sinceCount, c.current, c.count, c.adjustment, c.afterPosting, c.status, c.holds.join("; ")].map(csvCell).join(","));
    lines.push("");
    lines.push("Issue list,Warehouse,Sheet row,Detail");
    for (const l of ISSUE_LISTS) for (const i of preview.issues[l.key]) lines.push([l.title, i.warehouse ?? "", i.sheetRow ?? "", i.text].map(csvCell).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "count-12-23-preview.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="space-y-4">
      <BackLink href="/manage/data-review">Inventory Data Review</BackLink>
      <ResetCard reset={reset} />
      <Card className="p-5">
        <h2 className="text-xl font-light text-ink">12/23 manager physical count — preview</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Preview only. Nothing on this screen changes stock. Each spreadsheet count would <strong>replace</strong> the Canopy balance as of the count
          (adjustment = count − balance), posted as a physical-count adjustment so purchases, invoices, check-outs and history stay untouched. Stock checked
          in or out after the count keeps flowing through. Blank cells are not treated as zero. Nothing is posted until Julie approves.
        </p>
        <p className="mt-2 text-xs text-muted">
          Source: {preview.source} · balance measured as of {cutoff} ET · {preview.cells.length} counted cells across {totals.warehouses} warehouses and {totals.products} products ·{" "}
          {totals.changes} would change ({totals.up} up, {totals.down} down) · {preview.held} held for a question · {issueCount} items to review
        </p>
        {preview.postedAlready > 0 && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{preview.postedAlready} adjustments from this sheet are already posted — do not post again.</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={btn.primary} onClick={download}>Download preview (CSV)</button>
          <select className="min-h-[44px] rounded-xl border border-line bg-white px-3 text-sm" value={wh} onChange={(e) => setWh(e.target.value)} aria-label="Warehouse">
            <option value="all">All warehouses</option>
            {WAREHOUSES.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
          <label className="inline-flex min-h-[44px] items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} /> Only rows that would change
          </label>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="text-lg font-light text-ink">Proposed updates</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="px-2 py-1.5 font-medium">Warehouse</th>
                <th className="px-2 py-1.5 font-medium">Product</th>
                <th className="px-2 py-1.5 text-right font-medium">Canopy at count</th>
                <th className="px-2 py-1.5 text-right font-medium">Sheet count</th>
                <th className="px-2 py-1.5 text-right font-medium">Proposed adjustment</th>
                <th className="px-2 py-1.5 text-right font-medium">Since count</th>
                <th className="px-2 py-1.5 text-right font-medium">On-hand after</th>
                <th className="px-2 py-1.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {cells.map((c: PreviewCell) => (
                <tr key={`${c.warehouseId}:${c.sheetRow}`} className="border-b border-line/60 align-top">
                  <td className="whitespace-nowrap px-2 py-1.5">{c.warehouse}</td>
                  <td className="px-2 py-1.5">{c.product} <span className="text-muted">({c.unit})</span></td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{n(c.balanceAtCount)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{n(c.count)}</td>
                  <td className={`px-2 py-1.5 text-right tabular-nums ${c.adjustment === 0 ? "text-muted" : "font-medium"}`}>{c.adjustment === 0 ? "no change" : signed(c.adjustment)}{c.large ? <span className="ml-1 text-amber-700" title="Large change — double-check">*</span> : null}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-muted">{c.sinceCount === 0 ? "—" : signed(c.sinceCount)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{n(c.afterPosting)}</td>
                  <td className="px-2 py-1.5">
                    {c.status === "ready" ? <span className="text-emerald-700">Ready</span> : <span className="text-amber-800">Held — {c.holds.join("; ")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">* Large change (10+ units and at least half the balance) — worth a second look before approving.</p>
        </div>
      </Card>

      {ISSUE_LISTS.map((l) => <IssueList key={l.key} title={l.title} items={preview.issues[l.key]} />)}
    </div>
  );
}

function IssueList({ title, items }: { title: string; items: Issue[] }) {
  return (
    <details className="rounded-xl border border-line bg-white/60" open={items.length > 0 && items.length <= 30}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
        <span className="text-sm text-ink">{title}</span>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${items.length ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
          {items.length ? `${items.length} to review` : "None"}
        </span>
      </summary>
      {items.length > 0 && (
        <ul className="space-y-1 border-t border-line px-4 py-3 text-[13px] text-ink">
          {items.map((i, k) => (
            <li key={k}>{i.warehouse ? <span className="text-muted">{i.warehouse}{i.sheetRow ? ` · row ${i.sheetRow}` : ""} — </span> : null}{i.text}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

function List({ title, items, good }: { title: string; items: string[]; good: string }) {
  return (
    <details className="mt-2 rounded-lg border border-line bg-white/60" open={items.length > 0 && items.length <= 15}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm">
        <span>{title}</span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${items.length ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>{items.length ? items.length : good}</span>
      </summary>
      {items.length > 0 && <ul className="space-y-1 border-t border-line px-3 py-2 text-[13px]">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </details>
  );
}

function ResetCard({ reset }: { reset: ResetState | null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const act = async (action: "run" | "reverse") => {
    let confirm = "";
    if (action === "reverse") {
      confirm = window.prompt("This posts an equal-and-opposite entry for every reset line, restoring the balances from before the reset. Type REVERSE to continue.") ?? "";
      if (confirm !== "REVERSE") return;
    }
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/manage/inventory-reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, confirm }) }).then((x) => x.json()).catch(() => ({ error: "Network error" }));
    setBusy(false);
    if (r.error) setMsg(r.error);
    else window.location.reload();
  };
  const v = reset?.verify;
  return (
    <Card className="p-5">
      <h2 className="text-xl font-light text-ink">12/23/2026 inventory reset</h2>
      {!reset && (
        <p className="mt-1 text-sm text-muted">Approved 12/30/2026. Not posted yet — it runs on the next hourly job (or now), checks everything first, and posts nothing if any check fails.</p>
      )}
      {reset?.status === "failed" && (
        <div className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-medium">Not posted — nothing in stock changed ({new Date(reset.at).toLocaleString("en-US", { timeZone: "America/New_York" })} ET).</p>
          <ul className="mt-1 list-disc pl-5">{(reset.problems ?? []).map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
      {reset?.status === "reversed" && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Reversed by {reset.reversedBy} on {new Date(reset.reversedAt!).toLocaleString("en-US", { timeZone: "America/New_York" })} ET — {reset.reversal?.movements} entries offset; balances restored: {reset.reversal?.restored ? "yes" : "check"}.</p>
      )}
      {reset?.status === "posted" && v && (
        <div className="mt-2 text-sm">
          <p className="text-emerald-800">Posted {new Date(reset.at).toLocaleString("en-US", { timeZone: "America/New_York" })} ET as physical-count adjustments labelled &ldquo;12/23/2026 inventory reset&rdquo;, dated the end of 12/23 — {reset.posted?.movements} entries ({reset.posted?.changed} changes, {reset.posted?.countedNoChange} counted with no change).</p>
          <div className="mt-2 overflow-x-auto">
            <table className="text-[13px]"><thead><tr className="text-left text-muted"><th className="pr-4 font-medium">Warehouse</th><th className="pr-4 text-right font-medium">Units at count</th><th className="pr-4 text-right font-medium">Changed</th><th className="text-right font-medium">Activity since</th></tr></thead>
              <tbody>{Object.entries(v.totalsAtCount).map(([w, t]) => (
                <tr key={w}><td className="pr-4">{w}</td><td className="pr-4 text-right tabular-nums">{t}</td><td className="pr-4 text-right tabular-nums">{reset.posted?.byWarehouse[w]?.changed ?? 0}</td><td className="text-right tabular-nums">{v.activitySinceCount[w]}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-2">Totals match the approved counts (Vero 369 · Naples 38 · Stuart 266 · Orlando 490): <strong>{v.totalsOk ? "yes" : "NO"}</strong> · Purchases, invoices, check-ins, check-outs and history unchanged: <strong>{v.historyUnchanged ? "yes" : "NO"}</strong></p>
          <List title="Products that don't match the sheet at the count" items={v.mismatches} good="none" />
          <List title="Negative balances at the count" items={v.negativesAtCount} good="none" />
          <List title="Inactive or merged products not at 0" items={v.inactiveNotZero} good="none" />
          <List title="Counted products not available for check-out" items={v.notAvailable} good="all available" />
          <List title="Negative now (activity after the count)" items={v.negativesNow} good="none" />
          <List title="Invoices dated on/before 12/23 but entered after (counted on top of the count)" items={v.lateInvoices} good="none" />
          <List title="Catalog products like Stuart's six write-ins (held for your details)" items={v.stuartWriteIns} good="none found" />
        </div>
      )}
      {reset?.catalog?.length ? <List title="Catalog changes made with the reset" items={reset.catalog} good="none" /> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {reset && <a className={btn.secondary} href="/api/manage/inventory-reset">Balances before the reset (CSV)</a>}
        {!reset && <button type="button" className={btn.primary} disabled={busy} onClick={() => act("run")}>{busy ? "Running…" : "Run the reset now"}</button>}
        {reset?.status === "posted" && <button type="button" className={btn.secondary} disabled={busy} onClick={() => act("reverse")}>Reverse the reset</button>}
      </div>
      {msg && <p className="mt-2 text-sm text-red-700">{msg}</p>}
    </Card>
  );
}
