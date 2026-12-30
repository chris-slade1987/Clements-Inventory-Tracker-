"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Clear (archive) or Restore a discussion from YOUR Messages list only. A cleared
// discussion comes back on its own if someone replies.
export default function ThreadRowActions({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const act = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    await fetch("/api/threads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: archived ? "unarchive" : "archive", id }) }).catch(() => null);
    setBusy(false);
    router.refresh();
  };
  return (
    <button
      type="button"
      onClick={act}
      disabled={busy}
      className="min-h-[44px] shrink-0 rounded-lg px-3 text-xs font-medium text-muted hover:bg-black/[0.04] hover:text-ink disabled:opacity-50"
      title={archived ? "Put back in your Messages list" : "Remove from your Messages list (comes back if someone replies)"}
    >
      {busy ? "…" : archived ? "Restore" : "Clear"}
    </button>
  );
}
