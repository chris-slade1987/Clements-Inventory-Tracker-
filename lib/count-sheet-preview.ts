import "server-only";
import { prisma } from "@/lib/prisma";
import { resolveProductAlias } from "@/lib/product-aliases";
import { uomCode } from "@/lib/uom";
import { buildCountPreview, type CountPreview, type CountSheet } from "@/lib/count-sheet-preview-core";
import sheet1223 from "@/prisma/data/inventory-counts/2026-12-23-branch-count.json";

// READ-ONLY loader for the 12/23/2026 manager physical-count preview. Reads live
// balances; writes nothing. See lib/count-sheet-preview-core.ts.

// End of 12/23/2026 in Eastern time (EST = UTC−5). Movements on or before this are the
// balance "as of the count"; later ones are activity since the count.
export const COUNT_1223_CUTOFF = new Date("2026-12-24T05:00:00Z");

async function balances(before?: Date) {
  const rows = await prisma.stockMovement.groupBy({
    by: ["warehouseId", "productId"],
    where: before ? { createdAt: { lt: before } } : {},
    _sum: { quantity: true },
  });
  const m = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!m.has(r.warehouseId)) m.set(r.warehouseId, new Map());
    m.get(r.warehouseId)!.set(r.productId, r._sum.quantity ?? 0);
  }
  return m;
}

export async function loadCountPreview1223(): Promise<CountPreview & { postedAlready: number }> {
  const [products, warehouses, atCount, current, postedAlready] = await Promise.all([
    prisma.product.findMany({ select: { id: true, name: true, unitOfMeasure: true, approved: true, active: true } }),
    prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true } }),
    balances(COUNT_1223_CUTOFF),
    balances(),
    // Safety check: has anything from this sheet been posted already?
    prisma.stockMovement.count({ where: { type: "adjustment", reason: { contains: "12/23/2026 manager count" } } }),
  ]);
  const preview = buildCountPreview({
    sheet: sheet1223 as CountSheet,
    products,
    warehouses,
    balanceAtCount: atCount,
    current,
    countCutoff: COUNT_1223_CUTOFF.toISOString(),
    aliasOf: resolveProductAlias,
    unitCode: uomCode,
  });
  return { ...preview, postedAlready };
}
