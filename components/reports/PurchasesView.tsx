import { Card, EmptyState } from "@/components/ui";
import { purchasesReport, type ReportFilters } from "@/lib/reporting";
import { money, qty, dateShort } from "@/lib/format";
import { uomLabel } from "@/lib/uom";
import GroupedBarChart from "@/components/GroupedBarChart";

/**
 * Purchases — the one purchasing report (Spend folded in, COO 2026-12-09).
 * Confirmed distributor receipts (check-in), net of Reconcile reversals: totals,
 * a monthly trend, spend by distributor and by chemical category, branch totals,
 * then every invoice line with its category. "Include tax & freight" adds each
 * invoice's sales tax + freight to the invoice, distributor, month, branch and
 * grand totals.
 */
export default async function PurchasesView({ filters }: { filters: ReportFilters }) {
  const rep = await purchasesReport(filters, !!filters.taxFreight);

  if (rep.invoices.length === 0) {
    return (
      <EmptyState
        title="No purchases match these filters"
        hint="Confirmed distributor receipts in this date range, branch, distributor and category appear here."
      />
    );
  }

  const tf = rep.includeTaxFreight;
  const th = "px-2 py-2 font-medium text-right";
  const td = "px-2 py-2 text-right tabular-nums";
  const totalRow = "bg-brand-50/40";
  const branch = (n: string) => n.replace(" (HQ)", "");

  return (
    <>
      {/* Headline numbers */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Products" value={money(rep.productTotal)} />
        <Tile
          label="Tax & freight"
          value={tf ? money(rep.taxFreightTotal) : "Not included"}
          muted={!tf}
        />
        <Tile label={tf ? "Total with tax & freight" : "Total"} value={money(rep.total)} strong />
        <Tile label="Invoices" value={String(rep.invoices.length)} />
      </div>
      {filters.taxFreight && rep.taxFreightBlocked ? (
        <p className="mb-4 text-xs text-muted">
          Tax and freight are charged per invoice, not per product, so they&apos;re left out while a category or product filter is on.
        </p>
      ) : null}

      {/* Monthly trend */}
      <Card className="p-4 mb-4">
        <h2 className="text-sm font-semibold text-ink mb-2">Monthly purchases</h2>
        <GroupedBarChart
          groups={rep.byMonth.map((m) => ({ label: m.label, values: { total: m.total } }))}
          series={[{ key: "total", label: tf ? "Purchases incl. tax & freight" : "Purchases", color: "#0b6b45" }]}
          formatValue={(n) => money(n)}
        />
      </Card>

      {/* By distributor · by chemical category */}
      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="text-sm font-semibold text-ink">By distributor</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted border-b border-line">
                  <th className="px-4 py-2 font-medium">Distributor</th>
                  <th className={th}>Invoices</th>
                  {tf ? <th className={th}>Products</th> : null}
                  {tf ? <th className={th}>Tax &amp; freight</th> : null}
                  <th className="px-4 py-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {rep.byDistributor.map((d) => (
                  <tr key={d.key} className="border-b border-line last:border-0">
                    <td className="px-4 py-2">{d.label}</td>
                    <td className={td}>{d.invoices}</td>
                    {tf ? <td className={td}>{money(d.products)}</td> : null}
                    {tf ? <td className={td}>{money(d.taxFreight)}</td> : null}
                    <td className="px-4 py-2 text-right tabular-nums">{money(d.total)}</td>
                  </tr>
                ))}
                <tr className={totalRow}>
                  <td className="px-4 py-2 font-medium text-ink">Total</td>
                  <td className={td}>{rep.invoices.length}</td>
                  {tf ? <td className={td}>{money(rep.productTotal)}</td> : null}
                  {tf ? <td className={td}>{money(rep.taxFreightTotal)}</td> : null}
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(rep.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="text-sm font-semibold text-ink">By chemical category</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted border-b border-line">
                  <th className="px-4 py-2 font-medium">Category</th>
                  <th className={th}>Share</th>
                  <th className="px-4 py-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {rep.byCategory.map((c) => (
                  <tr key={c.category} className="border-b border-line last:border-0">
                    <td className={`px-4 py-2 ${c.category === "Tax & freight" || c.category === "Unmatched" ? "text-muted" : ""}`}>{c.category}</td>
                    <td className={td}>{rep.total > 0 ? `${Math.round((c.total / rep.total) * 100)}%` : "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(c.total)}</td>
                  </tr>
                ))}
                <tr className={totalRow}>
                  <td className="px-4 py-2 font-medium text-ink" colSpan={2}>Total</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(rep.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {rep.byCategory.some((c) => c.category === "Unmatched") ? (
            <p className="px-4 py-2 text-[11px] text-muted border-t border-line">Unmatched = invoice lines not yet linked to a catalog product.</p>
          ) : null}
        </Card>
      </div>

      {/* Branch totals */}
      <Card className="p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-line">
          <h2 className="text-sm font-semibold text-ink">By branch</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="px-4 py-2 font-medium">Branch</th>
                {tf ? <th className={th}>Products</th> : null}
                {tf ? <th className={th}>Tax &amp; freight</th> : null}
                <th className="px-4 py-2 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {rep.branchTotals.map((b) => (
                <tr key={b.warehouseId} className="border-b border-line last:border-0">
                  <td className="px-4 py-2">{branch(b.warehouseName)}</td>
                  {tf ? <td className={td}>{money(b.products)}</td> : null}
                  {tf ? <td className={td}>{money(b.taxFreight)}</td> : null}
                  <td className="px-4 py-2 text-right tabular-nums">{money(b.total)}</td>
                </tr>
              ))}
              <tr className={totalRow}>
                <td className="px-4 py-2 font-medium text-ink">Grand total</td>
                {tf ? <td className={td}>{money(rep.productTotal)}</td> : null}
                {tf ? <td className={td}>{money(rep.taxFreightTotal)}</td> : null}
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(rep.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Invoice detail */}
      <h2 className="mb-2 mt-6 text-sm font-semibold text-ink">Invoices</h2>
      {rep.invoices.map((inv) => (
        <Card key={inv.invoiceId} className="p-0 overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-semibold text-ink">{inv.distributor}</span>
              <span className="text-muted"> · Invoice #{inv.invoiceNumber}</span>
            </div>
            <div className="text-xs text-muted">
              {dateShort(inv.date)} · {branch(inv.warehouseName)}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted border-b border-line">
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  <th className={th}>Qty</th>
                  <th className="px-2 py-2 font-medium">Unit</th>
                  <th className={th}>Unit cost</th>
                  <th className="px-4 py-2 font-medium text-right">Line total</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={`${l.invoiceId}:${i}`} className="border-b border-line last:border-0">
                    <td className="px-4 py-2">{l.product}</td>
                    <td className="px-2 py-2 text-muted">{l.category}</td>
                    <td className={td}>{qty(l.qty)}</td>
                    <td className="px-2 py-2 text-muted">{uomLabel(l.unit) || "—"}</td>
                    <td className={td}>{l.unitCost == null ? "—" : money(l.unitCost)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(l.lineTotal)}</td>
                  </tr>
                ))}
                <tr className={tf ? "" : totalRow}>
                  <td className="px-4 py-2 font-medium text-ink" colSpan={5}>Products subtotal</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(inv.subtotal)}</td>
                </tr>
                {tf ? (
                  <>
                    <tr>
                      <td className="px-4 py-2 text-muted" colSpan={5}>Tax &amp; freight</td>
                      <td className="px-4 py-2 text-right tabular-nums">{money(inv.taxFreight)}</td>
                    </tr>
                    <tr className={totalRow}>
                      <td className="px-4 py-2 font-medium text-ink" colSpan={5}>Invoice total</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(inv.subtotal + inv.taxFreight)}</td>
                    </tr>
                  </>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </>
  );
}

function Tile({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-1 tabular-nums ${strong ? "text-xl font-semibold text-ink" : muted ? "text-sm text-muted" : "text-lg text-ink"}`}>{value}</div>
    </Card>
  );
}
