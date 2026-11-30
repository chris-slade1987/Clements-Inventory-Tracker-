"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";

// Super admins: SmarterLaunch sellers not matched to an employee profile. Pick the
// person; their sales then count for them (advisor boards, or restricted Other sales).
export default function SellerMatchList({ sellers, employees }: { sellers: { name: string; proposals: number }[]; employees: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function assign(name: string, employeeId: string) {
    if (!employeeId) return;
    setBusy(name); setErr(null);
    const res = await fetch("/api/sales/smarterlaunch/sellers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, employeeId }) });
    setBusy(null);
    if (!res.ok) { setErr((await res.json().catch(() => null))?.error ?? "Couldn't save."); return; }
    router.refresh();
  }
  if (!sellers.length) return null;
  return (
    <div className="mb-6">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">SmarterLaunch sellers to match · super admins</h2>
      <Card className="p-4">
        <p className="mb-3 text-xs text-muted">These SmarterLaunch users didn&rsquo;t match an employee profile, so their sales sit under Other sales as &ldquo;No profile match.&rdquo; Pick who each one is.</p>
        {err ? <p className="mb-2 text-sm text-red-600">{err}</p> : null}
        <ul className="divide-y divide-line">
          {sellers.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-sm text-ink">{s.name} <span className="text-xs text-muted">· {s.proposals} proposal{s.proposals === 1 ? "" : "s"}</span></span>
              <select
                defaultValue=""
                disabled={busy === s.name}
                onChange={(e) => assign(s.name, e.target.value)}
                className="min-h-[40px] rounded-lg border border-line bg-white px-3 text-sm"
                aria-label={`Employee for ${s.name}`}
              >
                <option value="">{busy === s.name ? "Saving…" : "Choose employee…"}</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
