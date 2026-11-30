"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";

// Month dropdown for a dashboard: defaults to the current month; picking an earlier
// month adds ?month=YYYY-MM (other filters are kept). COO 2026-11-30.
export default function MonthSelect({ months, value, current, labels }: { months: string[]; value: string; current: string; labels: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">Month</span>
      <select
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams(params.toString());
          if (e.target.value === current) q.delete("month"); else q.set("month", e.target.value);
          router.push(`${pathname}${q.toString() ? `?${q.toString()}` : ""}`);
        }}
        className="min-h-[40px] rounded-lg border border-line bg-white px-3 text-sm text-ink"
      >
        {months.map((m) => <option key={m} value={m}>{labels[m] ?? m}{m === current ? " (this month)" : ""}</option>)}
      </select>
    </label>
  );
}
