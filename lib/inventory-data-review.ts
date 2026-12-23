import "server-only";
import { prisma } from "@/lib/prisma";
import { analyzeInventoryData, type RvReport } from "@/lib/inventory-data-review-core";

// Loads the rows for the READ-ONLY Inventory Data Review (Settings → Inventory
// Administration → Data Review, super admins only) and runs the checks in
// lib/inventory-data-review-core.ts. Every query here is a findMany — this file
// never writes, so opening the screen can't change production inventory.
export async function loadInventoryDataReview(): Promise<RvReport> {
  const [warehouses, products, movements, invoices, invoiceLines, checkouts, requests, technicians, users] = await Promise.all([
    prisma.warehouse.findMany({ select: { id: true, name: true } }),
    prisma.product.findMany({ select: { id: true, name: true, active: true, approved: true, confirmed: true, unitOfMeasure: true, unitsPerCase: true, notes: true } }),
    prisma.stockMovement.findMany({
      select: {
        id: true, type: true, productId: true, warehouseId: true, technicianId: true, technicianNameRaw: true, quantity: true, unit: true,
        sourceInvoiceId: true, reason: true, userId: true, reversalOfId: true, checkoutLineId: true, createdAt: true, movementDate: true,
        source: true, externalRef: true,
      },
    }),
    prisma.invoice.findMany({ select: { id: true, distributor: true, invoiceNumber: true, invoiceDate: true, warehouseId: true, status: true, createdAt: true, total: true, uploadedById: true, importBatchId: true } }),
    prisma.invoiceLine.findMany({ select: { invoiceId: true, productId: true } }),
    prisma.checkout.findMany({ select: { id: true, status: true, warehouseId: true, technicianId: true, createdAt: true, submittedAt: true, lines: { select: { id: true, productId: true, quantity: true } } } }),
    prisma.productRequest.findMany({ select: { id: true, status: true, productId: true, proposedName: true, requestedByName: true, branch: true, warehouseId: true, onHandQty: true, createdAt: true, reason: true } }),
    prisma.technician.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({ select: { id: true, name: true } }),
  ]);
  return analyzeInventoryData({
    warehouses, products, movements, invoices, invoiceLines, checkouts, requests, technicians,
    users,
  });
}
