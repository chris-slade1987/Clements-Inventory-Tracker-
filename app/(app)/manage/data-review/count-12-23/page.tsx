import { redirect } from "next/navigation";
import { requireUser, isSuperAdmin } from "@/lib/auth";
import { loadCountPreview1223 } from "@/lib/count-sheet-preview";
import { readResetState } from "@/lib/inventory-reset";
import CountPreviewClient from "./CountPreviewClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 12/23/2026 manager physical count — PREVIEW ONLY (COO 2026-12-29). Super admins.
// Shows what each sheet count would change against the live balance as of the count;
// writes nothing. Posting happens only after Julie approves (as adjustment movements).
export default async function CountPreviewPage() {
  const user = await requireUser();
  if (!isSuperAdmin(user)) redirect("/manage/products");
  const [preview, reset] = await Promise.all([loadCountPreview1223(), readResetState()]);
  return <CountPreviewClient preview={preview} reset={reset} />;
}
