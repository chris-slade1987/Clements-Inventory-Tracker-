"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui";

// Super admins / HR load the technicians' year-to-date pay for the annual reviews
// (the compensation CSV built from the Paychex stubs). Each person's pay shows
// only on their own review.
export default function CompUploadCard({ loaded, total }: { loaded: number; total: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-ink">Compensation for the reviews</h2>
          <p className="mt-0.5 max-w-xl text-xs text-muted">Upload the technician compensation CSV (year-to-date pay from the Paychex stubs). Each technician&rsquo;s pay appears only on their own review. {loaded} of {total} loaded.</p>
        </div>
        <label className={btn.secondary + " cursor-pointer"}>
          {busy ? "Uploading…" : "Upload CSV"}
          <input type="file" accept=".csv,text/csv" className="hidden" disabled={busy} onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setBusy(true); setMsg(null);
            const r = await fetch("/api/tech-reviews/compensation", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: await f.text() }) });
            const j = await r.json().catch(() => ({}));
            setBusy(false); e.target.value = "";
            if (!r.ok) { setMsg(j.error ?? "Upload failed"); return; }
            setMsg(`Loaded ${j.saved} technician${j.saved === 1 ? "" : "s"}${j.unknown?.length ? ` · not matched: ${j.unknown.join(", ")}` : ""}`);
            router.refresh();
          }} />
        </label>
      </div>
      {msg ? <p className="mt-2 text-xs text-ink">{msg}</p> : null}
    </Card>
  );
}
