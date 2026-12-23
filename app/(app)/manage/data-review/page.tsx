import { redirect } from "next/navigation";
import { requireUser, isSuperAdmin } from "@/lib/auth";
import { loadInventoryDataReview } from "@/lib/inventory-data-review";
import DataReviewClient from "./DataReviewClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Inventory Data Review — super-admin-only, READ-ONLY (COO 2026-12-23). The
// production data audit that comes before any inventory correction: negative
// balances, look-alike products, mixed units, duplicate invoices/receipts/entries,
// mis-dated rows, balances that may be historically wrong, and pending approvals
// already holding stock. Nothing here writes; Julie approves any clean-up, which is
// later posted as reversals/adjustments (never edits or deletes).
export default async function DataReviewPage() {
  const user = await requireUser();
  if (!isSuperAdmin(user)) redirect("/manage/products");
  const report = await loadInventoryDataReview();
  return <DataReviewClient report={report} />;
}
