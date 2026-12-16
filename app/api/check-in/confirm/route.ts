import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isBoardObserver } from "@/lib/auth";
import { userCanAccess } from "@/lib/access";
import { runAnomalyChecks } from "@/lib/anomaly";
import { runReorderChecks } from "@/lib/reorder";
import { uomCode } from "@/lib/uom";
import { postSystemThread } from "@/lib/threads";
import { superAdminRecipients } from "@/lib/product-requests";
import { appUrl } from "@/lib/app-url";
import { branchLabel } from "@/lib/management";
import { surfaceReceivedProducts } from "@/lib/received-product";

export const maxDuration = 20;

type NewProduct = {
  name: string;
  unitOfMeasure?: string;
  manufacturer?: string;
  epaRegNumber?: string;
  category?: string;
};

type LineIn = {
  productId?: string | null;
  newProduct?: NewProduct | null;
  descriptionRaw: string;
  quantity: number;
  unit?: string | null;
  unitPrice?: number | null;
  lineTotal?: number | null;
};

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isBoardObserver(user)) return NextResponse.json({ error: "Board observers have read-only access." }, { status: 403 });
  // Check-In is managers/admins only, unless a super admin has granted this person
  // access in Settings & Admin → Access Rights (lets individual techs be piloted).
  if (user.role !== "admin" && user.role !== "manager" && !(await userCanAccess(user, "check-in")))
    return NextResponse.json({ error: "You don't have access to Check-In." }, { status: 403 });

  const body = await req.json().catch(() => null);
  const warehouseId: string = body?.warehouseId ?? "";
  const filePath: string | null = body?.filePath ?? null;
  const distributor: string = (body?.distributor ?? "").trim() || "Unknown";
  const invoiceNumber: string = (body?.invoiceNumber ?? "").trim();
  const invoiceDateRaw: string = body?.invoiceDate ?? "";
  const subtotal = numOrNull(body?.subtotal);
  const total = numOrNull(body?.total);
  const salesTax = numOrNull(body?.salesTax);
  const freight = numOrNull(body?.freight);
  const storeLocation: string | null = typeof body?.storeLocation === "string" && body.storeLocation.trim() ? body.storeLocation.trim().slice(0, 200) : null;
  const rawLines: LineIn[] = Array.isArray(body?.lines) ? body.lines : [];

  if (!warehouseId) {
    return NextResponse.json({ error: "Select a warehouse." }, { status: 400 });
  }
  const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
  if (!warehouse) {
    return NextResponse.json({ error: "Warehouse not found." }, { status: 404 });
  }

  // COO 2026-12-03: "if it is checked in then the product becomes available to
  // disperse and should be counted as on hand." A line with a quantity is NEVER
  // dropped: one with no product picked is received as a new product named from
  // the invoice line (off-catalog, routed to the approval queue below — where a
  // super admin can merge it into the right catalog item; merging moves the stock).
  const lines = rawLines
    .filter((l) => Number(l.quantity) > 0)
    .map((l) =>
      l.productId || (l.newProduct && l.newProduct.name?.trim())
        ? l
        : (l.descriptionRaw ?? "").trim()
          ? { ...l, newProduct: { name: l.descriptionRaw.trim(), unitOfMeasure: l.unit ?? undefined } }
          : l,
    )
    .filter((l) => l.productId || (l.newProduct && l.newProduct.name?.trim()));
  // Only a line with a quantity but no product AND no description can't be received.
  const skippedLines = rawLines.filter((l) => Number(l.quantity) > 0).length - lines.length;
  if (lines.length === 0) {
    return NextResponse.json(
      { error: "Add at least one line with a product and quantity." },
      { status: 400 }
    );
  }

  // Duplicate-invoice guard: a confirmed invoice with the same distributor +
  // invoice # + warehouse almost always means someone re-keyed or re-read the
  // same paper invoice, which would double on-hand. Block unless the manager
  // explicitly confirms it's a genuinely separate receipt (allowDuplicate).
  const trimmedInvoiceNo = invoiceNumber.trim();
  if (trimmedInvoiceNo && body?.allowDuplicate !== true) {
    const dup = await prisma.invoice.findFirst({
      where: {
        warehouseId,
        distributor,
        invoiceNumber: trimmedInvoiceNo,
        status: "confirmed",
      },
      select: { id: true, createdAt: true, total: true },
    });
    if (dup) {
      return NextResponse.json(
        {
          error: "duplicate_invoice",
          duplicate: {
            id: dup.id,
            distributor,
            invoiceNumber: trimmedInvoiceNo,
            warehouse: warehouse.name,
            postedAt: dup.createdAt.toISOString(),
            total: dup.total,
          },
        },
        { status: 409 }
      );
    }
  }

  const invoiceDate = parseDate(invoiceDateRaw);

  // Brand-new products created from this invoice (off-catalog). Collected inside the
  // transaction and routed to the super-admin approval queue AFTER it commits, so an
  // unknown product checked IN prompts Julie (or another super admin) to approve,
  // merge, or decline it — the same approval loop as an unknown at check-out. The
  // received stock is already posted via the check_in movement, so the request
  // carries NO onHandQty (approval must never double-count).
  const createdProducts: { id: string; name: string }[] = [];

  // Case items (product profile → Packaging): the line quantity is CASES; on-hand
  // moves by cases × units-per-case. Nothing is assumed to come in a case.
  const caseInfo = new Map(
    (await prisma.product.findMany({
      where: { id: { in: lines.map((l) => l.productId).filter((x): x is string => !!x) } },
      select: { id: true, unitsPerCase: true, unitOfMeasure: true },
    })).map((p) => [p.id, p]),
  );

  const result = await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.create({
      data: {
        distributor,
        invoiceNumber: invoiceNumber || `NA-${Date.now()}`,
        invoiceDate,
        warehouseId,
        filePath,
        subtotal,
        total,
        salesTax,
        freight,
        storeLocation,
        status: "confirmed",
        uploadedById: user.id,
      },
    });

    let itemCount = 0;
    const posted: { productId: string; units: number; unit: string | null }[] = [];
    for (const l of lines) {
      // Canonical unit code for this line (falls back to Each). Never free text.
      const lineUnit = uomCode(l.unit) ?? uomCode(l.newProduct?.unitOfMeasure) ?? "EA";

      // Resolve product (create if new).
      let productId = l.productId ?? null;
      if (!productId && l.newProduct?.name) {
        const created = await tx.product.create({
          data: {
            name: l.newProduct.name.trim(),
            unitOfMeasure: uomCode(l.newProduct.unitOfMeasure) ?? lineUnit,
            manufacturer: l.newProduct.manufacturer?.trim() || null,
            epaRegNumber: l.newProduct.epaRegNumber?.trim() || null,
            category: l.newProduct.category?.trim() || null,
            // Auto-added from an invoice = brought in OFF-CATALOG. It must be
            // explicitly approved onto the catalog (Catalog Review → Approve/Reject)
            // before it can be dispersed at check-out — check-out blocks both
            // "unapproved" and "unconfirmed" products (data-quality gate).
            approved: false,
            confirmed: false,
            notes: "Added from a check-in invoice — off-catalog. Approve it in Catalog Review before check-out.",
          },
        });
        productId = created.id;
        createdProducts.push({ id: created.id, name: created.name });
      }
      if (!productId) continue;

      const qty = Math.abs(Number(l.quantity));
      const unitPrice = numOrNull(l.unitPrice);
      const prod = caseInfo.get(productId);
      const per = prod?.unitsPerCase && prod.unitsPerCase >= 2 ? prod.unitsPerCase : null;
      // On-hand quantity (single units) and the per-unit cost.
      const units = per ? qty * per : qty;
      const perUnitPrice = per && unitPrice != null ? Math.round((unitPrice / per) * 1000) / 1000 : unitPrice;

      await tx.invoiceLine.create({
        data: {
          invoiceId: invoice.id,
          productId,
          descriptionRaw: l.descriptionRaw ?? "",
          quantity: qty, // as invoiced (cases for a case item)
          unit: per ? "C" : lineUnit,
          unitPrice,
          lineTotal: numOrNull(l.lineTotal),
          matched: true,
          invoiceUnits: units,
          unitCost: perUnitPrice,
        },
      });

      // Positive check_in movement in single units. Price history is derived from invoice_lines.
      await tx.stockMovement.create({
        data: {
          type: "check_in",
          productId,
          warehouseId,
          quantity: units,
          unit: per ? prod!.unitOfMeasure : lineUnit,
          unitPrice: perUnitPrice,
          sourceInvoiceId: invoice.id,
          userId: user.id,
          ...(per ? { reason: `${qty} case${qty === 1 ? "" : "s"} × ${per}` } : {}),
        },
      });
      itemCount += units;
      posted.push({ productId, units, unit: per ? prod!.unitOfMeasure : lineUnit });
    }

    return { invoiceId: invoice.id, itemCount, lineCount: lines.length, posted };
  });

  // An existing product picked on this invoice that is inactive (off the catalog)
  // is turned back on and queued for super-admin approval, so received stock is
  // never hidden from check-out or the catalog (lib/received-product.ts). Non-fatal.
  const pendingApproval: string[] = [];
  const surfaced = await surfaceReceivedProducts(
    prisma,
    lines.map((l) => l.productId).filter((x): x is string => !!x),
    { distributor, invoiceNumber: invoiceNumber || "(no number)", warehouseName: warehouse.name, date: invoiceDate.toISOString().slice(0, 10) },
  ).catch(() => []);
  for (const p of surfaced) if (p.queue === "request") pendingApproval.push(p.name);

  // Route each brand-new product into the super-admin approval queue so an unknown
  // product checked IN prompts a decision (create / merge / decline) — the learning
  // loop. No onHandQty on the request (stock already posted via check_in), so
  // approval/merge never double-counts. Non-fatal; never fails the check-in.
  if (createdProducts.length > 0 || pendingApproval.length > 0) {
    try {
      for (const p of createdProducts) {
        await prisma.productRequest.create({
          data: {
            status: "pending",
            productId: p.id,
            proposedName: p.name,
            reason: `Received on ${distributor} invoice${invoiceNumber ? ` ${invoiceNumber}` : ""} at ${warehouse.name} — needs catalog approval before it can be checked out.`,
            onHandQty: null,
            warehouseId,
            branch: user.branch ?? null,
            requestedByUserId: user.id,
            requestedByName: user.name,
          },
        });
        pendingApproval.push(p.name);
      }
      const recipients = await superAdminRecipients(user.id);
      if (recipients.length > 0) {
        const list = pendingApproval.map((n) => `• ${n}`).join("\n");
        const where = user.branch ? ` at ${branchLabel(user.branch)}` : "";
        await postSystemThread({
          subject: `${pendingApproval.length} new product${pendingApproval.length === 1 ? "" : "s"} from check-in need approval`,
          body:
            `${user.name} checked in ${pendingApproval.length === 1 ? "a product" : "products"} not yet on the approved catalog${where}:\n\n${list}\n\n` +
            `Create a product profile, merge into an existing product, or decline — in Inventory Administration → Requests: ${appUrl()}/manage/product-requests`,
          recipients,
          contextType: "alert",
          contextLabel: "Product approval request",
          contextHref: "/manage/product-requests",
          branch: user.branch ?? null,
        }).catch(() => {});
      }
    } catch {
      /* approval routing is non-critical; never fail the check-in on its account */
    }
  }

  // Run the anomaly + reorder agents on the freshly confirmed invoice
  // (best-effort). A receipt shifts on-hand and the purchasing pattern, so the
  // low-stock scan is refreshed here too.
  try {
    await runAnomalyChecks();
    await runReorderChecks();
  } catch {
    /* alerts are non-critical; never fail the check-in on their account */
  }

  // What was received, per product, so the receipt screen can hand it straight to
  // a technician (Julie 2026-12-09: "a technician picks their product up directly
  // … it is immediately disbursed to the technician"). Only approved, confirmed,
  // received product can be checked out from this warehouse right away.
  const byProduct = new Map<string, { units: number; unit: string | null }>();
  for (const p of result.posted) {
    const r = byProduct.get(p.productId) ?? { units: 0, unit: p.unit };
    r.units += p.units;
    byProduct.set(p.productId, r);
  }
  const receivedProducts = byProduct.size
    ? await prisma.product.findMany({ where: { id: { in: [...byProduct.keys()] } }, select: { id: true, name: true, active: true, approved: true, confirmed: true } })
    : [];
  const received = receivedProducts
    .map((p) => ({
      productId: p.id,
      name: p.name,
      units: byProduct.get(p.id)!.units,
      unit: byProduct.get(p.id)!.unit,
      // Received here ⇒ dispensable here, even while awaiting catalog approval
      // (COO 2026-12-03; the check-out API applies the same exception).
      dispensable: true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json({
    ok: true,
    invoiceId: result.invoiceId,
    receipt: {
      warehouseId,
      received,
      warehouse: warehouse.name,
      distributor,
      invoiceNumber: invoiceNumber || "(none)",
      itemCount: result.itemCount,
      lineCount: result.lineCount,
      skippedLines,
      pendingApproval,
    },
  });
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function parseDate(s: string): Date {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
