"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import DateInput from "@/components/DateInput";
import { btn } from "@/components/ui";

/** Custom From–To range for the inventory dashboard (Julie 2026-12-09: "choose the
 *  historical date range"). Keeps the selected branch. */
export default function RangePicker({ branch, from, to, active }: { branch: string | null; from: string; to: string; active: boolean }) {
  const router = useRouter();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [open, setOpen] = useState(active);
  const bad = !!f && !!t && f > t;
  function go() {
    if (!f || !t || bad) return;
    const p = new URLSearchParams();
    if (branch) p.set("branch", branch);
    p.set("range", "custom");
    p.set("from", f);
    p.set("to", t);
    router.push(`/dashboard?${p.toString()}`);
  }
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="rounded-lg px-2.5 py-1 text-xs font-medium text-muted hover:bg-black/[0.04] hover:text-ink">
        Custom range…
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-[11px] font-medium text-muted">
        From
        <DateInput className="mt-1" value={f} onChange={setF} max={t || undefined} />
      </label>
      <label className="text-[11px] font-medium text-muted">
        To
        <DateInput className="mt-1" value={t} onChange={setT} min={f || undefined} />
      </label>
      <button onClick={go} disabled={!f || !t || bad} className={btn.primary}>
        Show range
      </button>
      {bad ? <span className="text-xs text-red-700">From must be on or before To.</span> : null}
    </div>
  );
}
