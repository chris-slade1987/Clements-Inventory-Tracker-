import { NextResponse } from "next/server";
import { getSessionUser, isBoardObserver } from "@/lib/auth";
import { userCanAccess } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { saveUpload } from "@/lib/storage";
import { parseInvoice, invoiceReaderMode } from "@/lib/invoice/parse";
import { matchProduct } from "@/lib/invoice/match";
import { resolveInvoiceWarehouse, DEFAULT_SUPPLIER_STORES } from "@/lib/invoice/branch";

export const runtime = "nodejs";
export const maxDuration = 60;

const ACCEPTED = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isBoardObserver(user)) return NextResponse.json({ error: "Board observers have read-only access." }, { status: 403 });
  if (user.role !== "admin" && user.role !== "manager" && !(await userCanAccess(user, "check-in")))
    return NextResponse.json({ error: "You don't have access to Check-In." }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json({ error: "Upload an invoice file." }, { status: 400 });
  }
  const mime = file.type || "application/octet-stream";
  if (!ACCEPTED.includes(mime)) {
    return NextResponse.json(
      { error: "Upload a PDF or an image (JPEG, PNG, WEBP)." },
      { status: 400 }
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  // Persist the original invoice (Vercel Blob in prod, local in dev). Best-effort:
  // the parse still works from the in-memory bytes if storage isn't available.
  const rawName = (file as File).name || "invoice";
  const filePath = await saveUpload(bytes, rawName, mime, "invoices");

  // Parse (Claude vision or mock).
  let invoice;
  try {
    invoice = await parseInvoice(bytes.toString("base64"), mime);
  } catch (e) {
    return NextResponse.json(
      { error: `Invoice reader failed: ${(e as Error).message}` },
      { status: 502 }
    );
  }

  // Auto-match each line to a catalog product.
  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, name: true, distributorSku: true },
  });
  const matches = invoice.lines.map((l) =>
    matchProduct(l.description, null, products)
  );

  // The warehouse comes from the invoice's local branch (then ship-to) — never a
  // default branch (Julie 2026-12-09). The supplier-store table overrides the
  // built-in SiteOne/Helena store map.
  const [warehouses, dbStores] = await Promise.all([
    prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true } }),
    prisma.supplierStore.findMany({ select: { vendor: true, storeLocation: true, branch: true } }).catch(() => []),
  ]);
  const warehouse = resolveInvoiceWarehouse(invoice, warehouses, [...dbStores, ...DEFAULT_SUPPLIER_STORES]);

  return NextResponse.json({
    ok: true,
    mode: invoiceReaderMode(),
    filePath,
    invoice,
    matches,
    warehouse,
  });
}
