"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// "Not needed here" on a reorder suggestion (hidden 90 days at that warehouse and fed to
// the nightly Claude review), or "Undo" on a hidden one.
export default function ReorderFeedbackButton({ productId, warehouseId, undo = false }: { productId: string; warehouseId: string; undo?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    let note: string | null = null;
    if (!undo) {
      note = window.prompt("Why isn't this needed here? (optional — helps Canopy learn your branch)", "");
      if (note === null) return; // cancelled
    }
    setBusy(true);
    await fetch("/api/inventory/reorder-feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId, warehouseId, action: undo ? "undo" : "not_needed", note: note || undefined }) }).catch(() => null);
    setBusy(false);
    router.refresh();
  };
  return (
    <button type="button" onClick={go} disabled={busy} className="min-h-[44px] shrink-0 rounded-lg px-2 text-xs font-medium text-muted hover:bg-black/[0.04] hover:text-ink disabled:opacity-50">
      {busy ? "…" : undo ? "Undo" : "Not needed here"}
    </button>
  );
}
