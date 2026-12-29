"use client";

import { useMemo, useState } from "react";
import { Card, btn } from "@/components/ui";
import type { RvReport, RvList } from "@/lib/inventory-data-review-core";
import { reportToCsv, reportSummaryText } from "@/lib/inventory-data-review-format";

const SHOW = 200;

function ListTable({ list }: { list: RvList }) {
  const [all, setAll] = useState(false);
  const rows = all ? list.rows : list.rows.slice(0, SHOW);
  return (
    <details className="group rounded-xl border border-line bg-white/60" open={list.rows.length > 0 && list.rows.length <= 25}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 min-h-[44px]">
        <span className="text-sm text-ink">{list.title}</span>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${list.rows.length ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
          {list.rows.length ? `${list.rows.length} to review` : "None found"}
        </span>
      </summary>
      <div className="border-t border-line px-4 py-3">
        <p className="mb-3 max-w-3xl text-sm text-muted">{list.why}</p>
        {list.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  {list.columns.map((c) => (
                    <th key={c.key} className={`whitespace-nowrap px-2 py-1.5 font-medium ${c.num ? "text-right" : ""}`}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-line/60 align-top">
                    {list.columns.map((c) => (
                      <td key={c.key} className={`px-2 py-1.5 ${c.num ? "text-right tabular-nums" : ""}`}>{r[c.key] ?? "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {list.rows.length > SHOW && !all && (
              <button type="button" className={`${btn.secondary} mt-3`} onClick={() => setAll(true)}>
                Show all {list.rows.length}
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

export default function DataReviewClient({ report }: { report: RvReport }) {
  const [copied, setCopied] = useState(false);
  const total = useMemo(() => report.sections.reduce((s, x) => s + x.lists.reduce((t, l) => t + l.rows.length, 0), 0), [report]);
  const stamp = report.generatedAt.slice(0, 10);

  const download = () => {
    const blob = new Blob([reportToCsv(report)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `inventory-data-review-${stamp}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reportSummaryText(report));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-xl font-light text-ink">Inventory Data Review</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          A read-only check of the live inventory records. Nothing on this screen changes stock, products, invoices or history. Each list is a set of
          records for Julie to review; any clean-up she approves is made later as a reversal or adjustment, never by editing or deleting history.
        </p>
        <p className="mt-2 text-xs text-muted">
          Checked {report.totals.movements.toLocaleString()} stock movements, {report.totals.products.toLocaleString()} products,{" "}
          {report.totals.invoices.toLocaleString()} invoices and {report.totals.checkouts.toLocaleString()} check-outs · {total.toLocaleString()} records to review · as of{" "}
          {new Date(report.generatedAt).toLocaleString("en-US", { timeZone: "America/New_York" })} ET
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btn.primary} onClick={download}>Download all records (CSV)</button>
          <button type="button" className={btn.secondary} onClick={copy}>{copied ? "Summary copied" : "Copy summary"}</button>
          <a className={btn.secondary} href="/manage/data-review/count-12-23">12/23 manager count — preview</a>
        </div>
      </Card>

      {report.sections.map((s) => (
        <Card key={s.key} className="p-5">
          <h3 className="text-lg font-light text-ink">{s.title}</h3>
          <p className="mt-1 text-sm text-muted">{s.summary}</p>
          <div className="mt-3 space-y-2">
            {s.lists.map((l) => (
              <ListTable key={l.key} list={l} />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
