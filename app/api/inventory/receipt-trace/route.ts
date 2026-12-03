import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageAccessRights } from "@/lib/access";
import { normalizeProductName } from "@/lib/product-aliases";

export const runtime = "nodejs";
export const maxDuration = 60;

// GET /api/inventory/receipt-trace?invoice=173414965-001[&q=8-0-10,sedgehammer]
//
// "I checked this invoice in and on-hand says none" (COO 2026-12-03, Julie:
// invoice 173414965-001 — 40 FB LESCO Palm 8-0-10 + 2 Sedgehammer to Vero).
// Read-only, super admins. For the invoice it shows every line, the product
// each posted to (and that product's catalog state), the movement it wrote, and
// that product's on-hand now at the warehouse; how far the invoice subtotal is
// from the lines that were posted (a gap = lines that were skipped); and, for
// each search term, every product whose name matches with its on-hand at every
// warehouse. `audit=1` (default on) also sweeps every invoice since go-live for
// the same failure shapes, so the fix covers all products and warehouses.

const GO_LIVE = new Date("2026-10-30T00:00:00-04:00");

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageAccessRights(user)) return NextResponse.json({ error: "Super admins only." }, { status: 403 });
  const url = new URL(req.url);
  const number = (url.searchParams.get("invoice") ?? "").trim();
  const terms = (url.searchParams.get("q") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const audit = url.searchParams.get("audit") !== "0";

  const warehouses = await prisma.warehouse.findMany({ select: { id: true, name: true, active: true } });
  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  const productState = (p: { active: boolean; approved: boolean; confirmed: boolean | null; notes: string | null } | null) =>
    !p ? "missing" : !p.active ? "inactive (off catalog)" : !p.approved ? "unapproved (needs catalog approval)" : p.confirmed === false ? "unconfirmed (Confirm Queue)" : "ok";

  const onHandAt = async (productId: string, warehouseId: string) =>
    (await prisma.stockMovement.aggregate({ _sum: { quantity: true }, where: { productId, warehouseId } }))._sum.quantity ?? 0;

  // ── 1. The invoice ──
  let invoices: unknown[] = [];
  if (number) {
    const found = await prisma.invoice.findMany({
      where: { invoiceNumber: { contains: number.replace(/-0+1$/, "") } },
      orderBy: { createdAt: "asc" },
      include: { lines: { include: { product: true } } },
    });
    invoices = await Promise.all(found.map(async (inv) => {
      const moves = await prisma.stockMovement.findMany({ where: { sourceInvoiceId: inv.id }, include: { product: true } });
      const reversals = moves.length ? await prisma.stockMovement.findMany({ where: { reversalOfId: { in: moves.map((m) => m.id) } } }) : [];
      const postedTotal = inv.lines.reduce((s, l) => s + (l.lineTotal ?? (l.unitPrice ?? 0) * l.quantity), 0);
      return {
        id: inv.id, invoiceNumber: inv.invoiceNumber, distributor: inv.distributor, status: inv.status,
        warehouse: whName.get(inv.warehouseId) ?? inv.warehouseId, createdAt: inv.createdAt, invoiceDate: inv.invoiceDate,
        subtotal: inv.subtotal, total: inv.total, postedLinesTotal: Math.round(postedTotal * 100) / 100,
        gapVsSubtotal: inv.subtotal != null ? Math.round((inv.subtotal - postedTotal) * 100) / 100 : null,
        lines: await Promise.all(inv.lines.map(async (l) => ({
          description: l.descriptionRaw, qty: l.quantity, unit: l.unit, unitsPosted: l.invoiceUnits, lineTotal: l.lineTotal,
          product: l.product ? { id: l.product.id, name: l.product.name, state: productState(l.product), notes: l.product.notes } : null,
          onHandNowAtWarehouse: l.productId ? await onHandAt(l.productId, inv.warehouseId) : null,
        }))),
        movements: moves.map((m) => ({
          id: m.id, product: m.product?.name, productState: productState(m.product), warehouse: whName.get(m.warehouseId), quantity: m.quantity, at: m.createdAt,
          reversedBy: reversals.filter((r) => r.reversalOfId === m.id).map((r) => ({ quantity: r.quantity, reason: r.reason, at: r.createdAt })),
        })),
      };
    }));
  }

  // ── 2. Products matching each search term, on-hand everywhere ──
  const searches: Record<string, unknown> = {};
  if (terms.length) {
    const all = await prisma.product.findMany({ select: { id: true, name: true, active: true, approved: true, confirmed: true, notes: true } });
    for (const t of terms) {
      const k = normalizeProductName(t);
      const hits = all.filter((p) => normalizeProductName(p.name).includes(k));
      searches[t] = await Promise.all(hits.map(async (p) => {
        const agg = await prisma.stockMovement.groupBy({ by: ["warehouseId", "type"], where: { productId: p.id }, _sum: { quantity: true } });
        const byWh: Record<string, Record<string, number>> = {};
        for (const a of agg) { const w = whName.get(a.warehouseId) ?? a.warehouseId; (byWh[w] ??= {})[a.type] = a._sum.quantity ?? 0; }
        for (const w of Object.values(byWh)) w.onHand = Object.entries(w).filter(([k2]) => k2 !== "onHand").reduce((s, [, v]) => s + v, 0);
        return { id: p.id, name: p.name, state: productState(p), byWarehouse: byWh };
      }));
    }
  }

  // ── 3. Sweep: every invoice since go-live ──
  let sweep: unknown = null;
  if (audit) {
    const invs = await prisma.invoice.findMany({
      where: { status: "confirmed", createdAt: { gte: GO_LIVE }, NOT: { invoiceNumber: { startsWith: "HIST-" } } },
      include: { lines: { include: { product: true } } },
    });
    const ids = invs.map((i) => i.id);
    const moves = await prisma.stockMovement.findMany({ where: { sourceInvoiceId: { in: ids } }, include: { product: true } });
    const reversed = new Set((await prisma.stockMovement.findMany({ where: { reversalOfId: { in: moves.map((m) => m.id) } }, select: { reversalOfId: true } })).map((r) => r.reversalOfId));
    const movesByInv = new Map<string, typeof moves>();
    for (const m of moves) { const a = movesByInv.get(m.sourceInvoiceId!) ?? []; a.push(m); movesByInv.set(m.sourceInvoiceId!, a); }
    const linesWithoutMovement: unknown[] = [];
    const postedToHiddenProduct: unknown[] = [];
    const reversedReceipts: unknown[] = [];
    const subtotalGaps: unknown[] = [];
    for (const inv of invs) {
      const mv = movesByInv.get(inv.id) ?? [];
      const posted = inv.lines.reduce((s, l) => s + (l.lineTotal ?? (l.unitPrice ?? 0) * l.quantity), 0);
      if (inv.subtotal != null && inv.subtotal - posted > 1) subtotalGaps.push({ invoice: inv.invoiceNumber, warehouse: whName.get(inv.warehouseId), subtotal: inv.subtotal, postedLines: Math.round(posted * 100) / 100, missing: Math.round((inv.subtotal - posted) * 100) / 100, at: inv.createdAt });
      for (const l of inv.lines) {
        if (l.productId && !mv.some((m) => m.productId === l.productId)) linesWithoutMovement.push({ invoice: inv.invoiceNumber, warehouse: whName.get(inv.warehouseId), line: l.descriptionRaw, product: l.product?.name });
      }
      for (const m of mv) {
        const st = productState(m.product);
        if (st !== "ok") postedToHiddenProduct.push({ invoice: inv.invoiceNumber, warehouse: whName.get(m.warehouseId), product: m.product?.name, productId: m.productId, state: st, quantity: m.quantity });
        if (reversed.has(m.id)) reversedReceipts.push({ invoice: inv.invoiceNumber, warehouse: whName.get(m.warehouseId), product: m.product?.name, quantity: m.quantity });
      }
    }
    // Products whose on-hand at a warehouse is BELOW what was received there since
    // go-live minus what was checked out (something else took stock away).
    const since = await prisma.stockMovement.groupBy({ by: ["productId", "warehouseId", "type"], where: { createdAt: { gte: GO_LIVE } }, _sum: { quantity: true } });
    const flow = new Map<string, { in: number; out: number; adj: number }>();
    for (const s of since) {
      const k = `${s.productId}|${s.warehouseId}`; const f = flow.get(k) ?? { in: 0, out: 0, adj: 0 };
      if (s.type === "check_in") f.in += s._sum.quantity ?? 0; else if (s.type === "check_out") f.out += s._sum.quantity ?? 0; else f.adj += s._sum.quantity ?? 0;
      flow.set(k, f);
    }
    const names = new Map((await prisma.product.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const takenAway = [...flow.entries()].filter(([, f]) => f.in > 0 && f.adj < 0)
      .map(([k, f]) => { const [pid, wid] = k.split("|"); return { product: names.get(pid), warehouse: whName.get(wid), receivedSinceGoLive: f.in, checkedOut: f.out, adjustments: f.adj }; });
    sweep = {
      invoicesChecked: invs.length,
      subtotalGaps, linesWithoutMovement, postedToHiddenProduct, reversedReceipts,
      receiptsReducedByAdjustments: takenAway,
    };
  }

  return NextResponse.json({ invoices, searches, sweep, warehouses: warehouses.map((w) => `${w.name}${w.active ? "" : " (inactive)"}`) });
}
