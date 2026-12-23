// Client-safe formatting for the Inventory Data Review (no database imports):
// the CSV download and the "Copy summary" text.
import type { RvCell, RvReport } from "@/lib/inventory-data-review-core";

/** All rows of every list as one CSV (section, list, then the list's own columns). */
export function reportToCsv(rep: RvReport): string {
  const esc = (v: RvCell) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const out: string[] = [];
  for (const s of rep.sections) {
    for (const l of s.lists) {
      out.push([esc(s.title), esc(l.title)].join(","));
      out.push(["", "", ...l.columns.map((c) => esc(c.label))].join(","));
      for (const r of l.rows) out.push(["", "", ...l.columns.map((c) => esc(r[c.key] ?? null))].join(","));
      out.push("");
    }
  }
  return out.join("\n");
}

/** A short plain-text summary (counts per list) for pasting into a message. */
export function reportSummaryText(rep: RvReport): string {
  const lines = [`Inventory Data Review (read-only), ${rep.generatedAt.slice(0, 16).replace("T", " ")} UTC`, `${rep.totals.movements} stock movements · ${rep.totals.products} products · ${rep.totals.invoices} invoices · ${rep.totals.checkouts} check-outs`, ""];
  for (const s of rep.sections) {
    lines.push(s.title);
    for (const l of s.lists) lines.push(`  - ${l.title}: ${l.rows.length}`);
  }
  return lines.join("\n");
}
