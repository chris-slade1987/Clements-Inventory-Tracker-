"use client";

import { useMemo, useState } from "react";
import { Card, btn } from "@/components/ui";
import { uomLabel } from "@/lib/uom";

// Julie 2026-12-09: "After completing the invoice check-in, I would like to add an
// option to check out from that screen. There are times where a technician picks
// their product up directly so we log it to the warehouse to account for the
// purchase, but then it is immediately disbursed to the technician."
//
// The receipt is already on hand in the warehouse it was checked into, so this posts
// an ordinary check-out (POST /api/inventory/checkout, identifiedBy INVOICE) from that
// warehouse to the technician: the same catalog + on-hand guards and the same
// 15-minute undo as the Check-Out screen.

export type ReceivedItem = { productId: string; name: string; units: number; unit: string | null; dispensable: boolean };
export type TechOption = { id: string; name: string; homeWarehouseId: string };

type Done = { checkoutId: string; technician: string; totalItems: number; lines: { name: string; quantity: number; unit: string }[] };

export default function ReceiptCheckout({
  invoiceId,
  warehouseId,
  warehouseName,
  received,
  technicians,
}: {
  /** The invoice just checked in: the check-out draws on what it brought in. */
  invoiceId: string | null;
  warehouseId: string;
  warehouseName: string;
  received: ReceivedItem[];
  technicians: TechOption[];
}) {
  const [open, setOpen] = useState(false);
  const [techId, setTechId] = useState("");
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(received.filter((r) => r.dispensable).map((r) => [r.productId, String(Math.floor(r.units))])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [undone, setUndone] = useState(false);

  const local = useMemo(() => technicians.filter((t) => t.homeWarehouseId === warehouseId), [technicians, warehouseId]);
  const others = useMemo(() => technicians.filter((t) => t.homeWarehouseId !== warehouseId), [technicians, warehouseId]);
  const blocked = received.filter((r) => !r.dispensable);
  const picks = received
    .filter((r) => r.dispensable)
    .map((r) => ({ ...r, q: Math.trunc(Number(qty[r.productId] ?? 0)) }))
    .filter((r) => Number.isFinite(r.q) && r.q > 0);
  const over = picks.find((p) => p.q > p.units);

  if (received.length === 0) return null;

  async function submit() {
    if (!techId) { setError("Pick the technician."); return; }
    if (!picks.length) { setError("Enter a quantity for at least one product."); return; }
    if (over) { setError(`${over.name}: only ${over.units} came in on this invoice.`); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/inventory/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ warehouseId, technicianId: techId, sourceInvoiceId: invoiceId, lines: picks.map((p) => ({ productId: p.productId, quantity: p.q, identifiedBy: "INVOICE" })) }),
      });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) {
        if (data.error === "negative_stock") setError(`More than this invoice brought in: ${(data.offending ?? []).map((o: { name: string; requested: number }) => `${o.name} (${o.requested})`).join(", ")}. Lower the quantity to what was received, or use Check-Out.`);
        else if (data.error === "uncataloged_product") setError(`Not on the approved catalog yet: ${(data.offending ?? []).map((o: { name: string }) => o.name).join(", ")}.`);
        else setError(data.error ?? "Check-out failed.");
        return;
      }
      setDone(data.receipt as Done);
    } catch {
      setBusy(false); setError("Network error. Try again.");
    }
  }

  async function undo() {
    if (!done) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/inventory/checkout/${done.checkoutId}/void`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) { setError(data.error ?? "Could not undo."); return; }
    setUndone(true);
  }

  if (done) {
    return (
      <Card className="mt-4 p-4 border border-brand-200">
        <div className="text-sm font-semibold text-ink">{undone ? "Check-out undone" : `Checked out to ${done.technician}`}</div>
        {undone ? (
          <p className="mt-1 text-sm text-muted">The items are back on hand at {warehouseName}.</p>
        ) : (
          <>
            <ul className="mt-2 text-sm text-ink">
              {done.lines.map((l, i) => <li key={i}>{l.quantity} {uomLabel(l.unit) || ""} · {l.name}</li>)}
            </ul>
            <p className="mt-2 text-xs text-muted">Received into {warehouseName} and dispersed to {done.technician}, so on hand nets to what stayed on the shelf.</p>
            {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
            <button onClick={undo} disabled={busy} className={`${btn.secondary} w-full mt-3`}>{busy ? "Undoing…" : "Undo this check-out (15 min)"}</button>
          </>
        )}
      </Card>
    );
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={`${btn.secondary} w-full mt-4`}>
        Check out to a technician now
      </button>
    );
  }

  return (
    <Card className="mt-4 p-4 border border-brand-200">
      <div className="text-sm font-semibold text-ink">Check out to a technician</div>
      <p className="mt-1 text-xs text-muted">For a technician who picked this order up directly. It comes off {warehouseName}&apos;s on hand right away.</p>

      <label className="mt-3 block text-sm font-medium">
        Technician
        <select value={techId} onChange={(e) => setTechId(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-3 py-2.5 text-sm bg-surface">
          <option value="">Select a technician…</option>
          {local.length ? <optgroup label={warehouseName}>{local.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup> : null}
          {others.length ? <optgroup label="Other branches">{others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup> : null}
        </select>
      </label>

      <div className="mt-3 divide-y divide-line rounded-lg border border-line">
        {received.map((r) => (
          <div key={r.productId} className="flex items-center gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm text-ink">{r.name}</div>
              <div className="text-xs text-muted">
                {r.dispensable ? `${r.units} ${uomLabel(r.unit) || ""} received` : "Needs catalog approval before it can be checked out"}
              </div>
            </div>
            {r.dispensable ? (
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={r.units}
                step={1}
                value={qty[r.productId] ?? ""}
                onChange={(e) => setQty((q) => ({ ...q, [r.productId]: e.target.value }))}
                aria-label={`Quantity of ${r.name} to check out`}
                className="w-20 rounded-lg border border-line px-2 py-2 text-right text-sm tabular-nums"
              />
            ) : null}
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted">Set a quantity to 0 to leave that product in the warehouse.</p>
      {blocked.length ? <p className="mt-1 text-[11px] text-amber-700">{blocked.length} product{blocked.length === 1 ? "" : "s"} can be checked out once approved on the catalog.</p> : null}

      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <button onClick={submit} disabled={busy || !techId || !picks.length} className={`${btn.primary} flex-1`}>
          {busy ? "Checking out…" : `Check out ${picks.reduce((s, p) => s + p.q, 0)} item${picks.reduce((s, p) => s + p.q, 0) === 1 ? "" : "s"}`}
        </button>
        <button onClick={() => setOpen(false)} disabled={busy} className={btn.secondary}>Cancel</button>
      </div>
    </Card>
  );
}
