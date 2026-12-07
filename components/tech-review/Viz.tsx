"use client";

// Annual technician review — chart kit (hand-drawn SVG, CanopyOS tokens). Thin
// marks, rounded data ends, recessive grid, hover tooltips; text stays in ink
// tokens and color carries identity or a single status. No chart library.

import { useEffect, useRef, useState, type ReactNode } from "react";

export const C = {
  ink: "#1d2a23", muted: "#5c6b62", grid: "#e6ebe8", axis: "#cfd6d2",
  bar: "#2e6f47", barSoft: "#a3c6ab", median: "#8a968f", target: "#1d2a23", goal: "#1f7a45",
  good: "#1f7a45", warn: "#b7861f", bad: "#dc2626",
  zoneBelow: "#f6ebcf", zoneMet: "#e3eee6", zoneExceeds: "#c9e3d1",
};
export const money = (n: number | null | undefined) => (n == null ? "—" : `$${Math.round(n).toLocaleString("en-US")}`);
export const short$ = (n: number) => (Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(Math.abs(n) >= 10_000 ? 0 : 1)}K` : `$${Math.round(n)}`);
export const pct = (n: number | null | undefined, d = 1) => (n == null ? "—" : `${n.toFixed(d)}%`);

function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver((e) => setW(Math.round(e[0].contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w || fallback] as const;
}

function Tip({ tip }: { tip: { x: number; y: number; lines: string[] } | null }) {
  if (!tip) return null;
  return (
    <div role="tooltip" className="surface-light pointer-events-none absolute z-20 w-max max-w-[240px] -translate-x-1/2 -translate-y-full rounded-lg border border-line px-3 py-2 text-xs text-ink shadow-lg" style={{ left: tip.x, top: tip.y - 8 }}>
      <div className="font-medium">{tip.lines[0]}</div>
      {tip.lines.slice(1).map((l, i) => <div key={i} className="tabular-nums text-muted">{l}</div>)}
    </div>
  );
}

// ── Score dial: weighted 1–3 score as a ring, tier in the middle ──────────────
export function ScoreDial({ score, label, sub, size = 148, onForest = true }: { score: number | null; label: string; sub?: string; size?: number; onForest?: boolean }) {
  const r = size / 2 - 10, c = 2 * Math.PI * r;
  const frac = score == null ? 0 : Math.max(0, Math.min(1, (score - 1) / 2));
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = setTimeout(() => setShown(frac), 60); return () => clearTimeout(t); }, [frac]);
  const track = onForest ? "rgba(255,255,255,.12)" : C.grid;
  const fg = onForest ? "#eef4f0" : C.ink;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Score ${score ?? "not yet"} of 3, ${label}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={9} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={onForest ? "#74a96e" : C.bar} strokeWidth={9} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - shown)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: "stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1)" }} />
      <text x="50%" y="45%" textAnchor="middle" fontSize={30} fontWeight={300} fill={fg} style={{ fontVariantNumeric: "tabular-nums" }}>{score == null ? "—" : score.toFixed(2)}</text>
      <text x="50%" y="60%" textAnchor="middle" fontSize={12} fill={fg}>{label}</text>
      {sub ? <text x="50%" y="72%" textAnchor="middle" fontSize={10.5} fill={onForest ? "#a7bdb0" : C.muted}>{sub}</text> : null}
    </svg>
  );
}

// ── Monthly production: vertical bars + target / goal lines + company median ──
export function MonthlyBars({ values, labels, target, goal, median, height = 240 }: {
  values: number[]; labels: string[]; target?: number | null; goal?: number | null; median?: number[]; height?: number;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(620);
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const H = height, padT = 18, padB = 26, padL = 44, padR = 8;
  const plotH = H - padT - padB, plotW = W - padL - padR;
  const max = Math.max(...values, target ?? 0, goal ?? 0, ...(median ?? []), 1) * 1.08;
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const slot = plotW / values.length, bw = Math.min(34, slot * 0.58);
  const ticks = [0.25, 0.5, 0.75, 1].map((f) => max * f / 1.08);
  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      <svg width={W} height={H} role="img" aria-label="Production by month" className="block overflow-visible">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={C.grid} />
            <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill={C.muted}>{short$(t)}</text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={C.axis} />
        {values.map((v, i) => {
          const cx = padL + slot * i + slot / 2;
          const h = Math.max(0, y(0) - y(v));
          const met = target != null && v >= target;
          return (
            <g key={i}>
              <rect x={cx - slot / 2} y={padT} width={slot} height={plotH + padB} fill="transparent"
                onMouseMove={() => setTip({ x: cx, y: y(v), lines: [labels[i], v ? money(v) : "No production", ...(median?.[i] ? [`Company median ${money(median[i])}`] : []), ...(target != null && v ? [met ? "At or above target" : "Below target"] : [])] })} />
              {v > 0 ? <path d={roundTop(cx - bw / 2, y(v), bw, h, 4)} fill={target != null && !met ? C.barSoft : C.bar} style={{ transformOrigin: `${cx}px ${y(0)}px`, animation: `trv-grow 700ms ${i * 40}ms both cubic-bezier(.2,.7,.2,1)` }} /> : null}
              <text x={cx} y={H - 8} textAnchor="middle" fontSize={10.5} fill={C.muted}>{labels[i]}</text>
            </g>
          );
        })}
        {median && median.length === values.length ? (
          <polyline fill="none" stroke={C.median} strokeWidth={2} strokeDasharray="1 4" strokeLinecap="round"
            points={median.map((m, i) => `${padL + slot * i + slot / 2},${y(m)}`).join(" ")} />
        ) : null}
        {target != null ? <RefLine y={y(target)} x1={padL} x2={W - padR} color={C.target} label={`Target ${money(target)}`} below /> : null}
        {goal != null && goal !== target ? <RefLine y={y(goal)} x1={padL} x2={W - padR} color={C.goal} label={`Goal ${money(goal)}`} /> : null}
      </svg>
      <style>{`@keyframes trv-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}@media (prefers-reduced-motion: reduce){path{animation:none!important}}`}</style>
      <Tip tip={tip} />
    </div>
  );
}
function RefLine({ y, x1, x2, color, label, below }: { y: number; x1: number; x2: number; color: string; label: string; below?: boolean }) {
  const ty = below ? y + 13 : y - 5;
  return (
    <g pointerEvents="none">
      <line x1={x1} x2={x2} y1={y} y2={y} stroke={color} strokeWidth={1.5} strokeDasharray="5 4" />
      <rect x={x2 - 96} y={ty - 10} width={96} height={13} rx={3} fill="white" opacity={0.9} />
      <text x={x2 - 2} y={ty} textAnchor="end" fontSize={10.5} fill={color} fontWeight={500}>{label}</text>
    </g>
  );
}
function roundTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
}

// ── Bullet gauge: value against Below / Met / Exceeds zones ─────────────────
export function Bullet({ value, meets, exceeds, better, max, format, median }: {
  value: number | null; meets: number | null; exceeds: number | null; better: "higher" | "lower"; max: number; format: (n: number) => string; median?: number | null;
}) {
  const W = 100; // percent-based
  const x = (v: number) => `${Math.max(0, Math.min(1, v / max)) * W}%`;
  const zones: { from: number; to: number; fill: string }[] = [];
  if (meets != null) {
    if (better === "higher") {
      zones.push({ from: 0, to: meets, fill: C.zoneBelow });
      zones.push({ from: meets, to: exceeds ?? max, fill: C.zoneMet });
      if (exceeds != null) zones.push({ from: exceeds, to: max, fill: C.zoneExceeds });
    } else {
      if (exceeds != null) zones.push({ from: 0, to: exceeds, fill: C.zoneExceeds });
      zones.push({ from: exceeds ?? 0, to: meets, fill: C.zoneMet });
      zones.push({ from: meets, to: max, fill: C.zoneBelow });
    }
  }
  return (
    <div className="relative mt-3 h-7" role="img" aria-label={value == null ? "No data" : `Value ${format(value)}`}>
      <div className="absolute inset-x-0 top-2 h-3 overflow-hidden rounded-full bg-[#eef1ef]">
        {zones.map((z, i) => <div key={i} className="absolute top-0 h-full" style={{ left: x(z.from), width: `calc(${x(z.to)} - ${x(z.from)})`, background: z.fill }} />)}
      </div>
      {median != null ? <div className="absolute top-1 h-5 w-px bg-[#8a968f]" style={{ left: x(median) }} title={`Company median ${format(median)}`} /> : null}
      {value != null ? (
        <div className="absolute top-0 h-7 -translate-x-1/2 transition-[left] duration-700" style={{ left: x(value) }}>
          <div className="mx-auto h-7 w-1.5 rounded-full bg-[#1d2a23] ring-2 ring-white" />
        </div>
      ) : null}
    </div>
  );
}

// ── Donut with a grouped legend ──────────────────────────────────────────────
export type DonutSlice = { key: string; label: string; value: number; color: string; group?: string };
export function Donut({ slices, center, centerSub, size = 170, format = (n: number) => String(n) }: { slices: DonutSlice[]; center: string; centerSub: string; size?: number; format?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return <p className="py-8 text-center text-sm text-muted">Nothing recorded.</p>;
  const R = size / 2 - 6, r = R * 0.62, cx = size / 2, cy = size / 2;
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((a, x) => a + x.value, 0));
  const h = hover != null ? slices[hover] : null;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Donut chart" className="shrink-0">
        {slices.map((s, i) => {
          const a0 = -Math.PI / 2 + (starts[i] / total) * 2 * Math.PI;
          const a1 = -Math.PI / 2 + ((starts[i] + s.value) / total) * 2 * Math.PI - (slices.length > 1 ? 0.0001 : 0);
          const large = a1 - a0 > Math.PI ? 1 : 0;
          // Rounded so the server and browser draw the same path (no hydration mismatch).
          const p = (rad: number, a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
          const d = slices.length === 1
            ? `M ${cx - R},${cy} A ${R} ${R} 0 1 1 ${cx + R},${cy} A ${R} ${R} 0 1 1 ${cx - R},${cy} M ${cx - r},${cy} A ${r} ${r} 0 1 0 ${cx + r},${cy} A ${r} ${r} 0 1 0 ${cx - r},${cy}`
            : `M ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${large} 0 ${p(r, a0)} Z`;
          return <path key={s.key} d={d} fill={s.color} stroke="#fff" strokeWidth={2} fillRule="evenodd" opacity={hover != null && hover !== i ? 0.4 : 1} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />;
        })}
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize={h ? 18 : 22} fontWeight={300} fill={C.ink}>{h ? `${Math.round((h.value / total) * 100)}%` : center}</text>
        <text x={cx} y={cy + 15} textAnchor="middle" fontSize={10.5} fill={C.muted}>{h ? trunc(h.label, 20) : centerSub}</text>
      </svg>
      <ul className="w-full min-w-0 space-y-0.5 text-xs">
        {slices.map((s, i) => (
          <li key={s.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={`flex items-center gap-2 rounded-md px-1.5 py-0.5 ${hover === i ? "bg-brand-50" : ""}`}>
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate text-ink">{s.label}{s.group ? <span className="text-muted"> · {s.group}</span> : null}</span>
            <span className="tabular-nums text-ink">{format(s.value)}</span>
            <span className="w-9 text-right tabular-nums text-muted">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
function trunc(s: string, n: number) { return s.length > n ? s.slice(0, n - 1) + "…" : s; }

// ── Stacked horizontal bar with a legend (pay breakdowns) ───────────────────
export function StackBar({ parts, total, height = 22 }: { parts: { key: string; label: string; value: number; color: string }[]; total?: number; height?: number }) {
  const sum = total ?? parts.reduce((s, p) => s + p.value, 0);
  const [hover, setHover] = useState<string | null>(null);
  if (sum <= 0) return null;
  return (
    <div>
      <div className="flex w-full overflow-hidden rounded-lg" style={{ height }}>
        {parts.map((p) => (
          <div key={p.key} title={`${p.label}: ${money(p.value)}`} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}
            className="h-full border-r-2 border-white transition-opacity last:border-r-0" style={{ width: `${(p.value / sum) * 100}%`, background: p.color, opacity: hover && hover !== p.key ? 0.45 : 1 }} />
        ))}
      </div>
      <ul className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)} className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
            <span className="min-w-0 flex-1 truncate text-ink">{p.label}</span>
            <span className="tabular-nums text-ink">{money(p.value)}</span>
            <span className="w-9 text-right tabular-nums text-muted">{Math.round((p.value / sum) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── A day on the road: median start → end on a 5 AM – 8 PM scale ────────────
export function DayTimeline({ start, end, driveHrs, idlePct, compareStart, compareEnd }: { start: string; end: string; driveHrs: number | null; idlePct: number | null; compareStart?: string; compareEnd?: string }) {
  const toH = (s: string) => { const [h, m] = s.split(":").map(Number); return h + (m || 0) / 60; };
  const lo = 5, hi = 20; const x = (h: number) => `${((Math.max(lo, Math.min(hi, h)) - lo) / (hi - lo)) * 100}%`;
  const s = toH(start), e = toH(end); const span = e - s;
  const drive = driveHrs ?? 0;
  const fmt = (h: number) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); const ap = hh >= 12 ? "PM" : "AM"; return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${ap}`; };
  return (
    <div>
      <div className="relative h-12">
        {[6, 8, 10, 12, 14, 16, 18].map((h) => (
          <div key={h} className="absolute top-0 h-full border-l border-dashed border-[#e6ebe8]" style={{ left: x(h) }}>
            <span className="absolute -bottom-4 -translate-x-1/2 text-[10px] text-muted">{((h + 11) % 12) + 1}{h >= 12 ? "p" : "a"}</span>
          </div>
        ))}
        {compareStart && compareEnd ? <div className="absolute top-1 h-2 rounded-full bg-[#dfe5e1]" style={{ left: x(toH(compareStart)), width: `calc(${x(toH(compareEnd))} - ${x(toH(compareStart))})` }} title="Company median day" /> : null}
        <div className="absolute top-5 flex h-5 overflow-hidden rounded-full" style={{ left: x(s), width: `calc(${x(e)} - ${x(s)})` }}>
          <div className="h-full bg-[#2e6f47]" style={{ width: `${span > 0 ? Math.min(100, (drive / span) * 100) : 0}%` }} title={`Driving ${drive.toFixed(1)} h`} />
          <div className="h-full flex-1 bg-[#a3c6ab]" title="Stopped / at service" />
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span><b className="font-medium text-ink">{fmt(s)}</b> first start</span>
        <span><b className="font-medium text-ink">{fmt(e)}</b> last arrival</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#2e6f47]" />Driving {drive.toFixed(1)} h</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#a3c6ab]" />Stopped / servicing</span>
        {compareStart ? <span className="inline-flex items-center gap-1.5"><span className="inline-block h-1.5 w-4 rounded-full bg-[#dfe5e1]" />Company median day</span> : null}
        {idlePct != null ? <span>Idle {idlePct.toFixed(1)}% of engine time</span> : null}
      </div>
    </div>
  );
}

// ── Side-by-side comparison bars (this tech vs company) ─────────────────────
export function CompareBars({ items, format }: { items: { label: string; value: number | null; color?: string }[]; format: (n: number) => string }) {
  const max = Math.max(...items.map((i) => i.value ?? 0), 1);
  return (
    <div className="flex h-36 items-end gap-5">
      {items.map((it) => (
        <div key={it.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-sm tabular-nums text-ink">{it.value == null ? "—" : format(it.value)}</span>
          <div className="w-full max-w-[56px] rounded-t-md transition-[height] duration-700" style={{ height: `${((it.value ?? 0) / max) * 75}%`, background: it.color ?? C.bar, minHeight: it.value ? 3 : 0 }} />
          <span className="w-full truncate text-center text-[11px] text-muted">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

// ── Weight contribution bars (score summary) ─────────────────────────────────
export function WeightRow({ label, weight, band, state, children }: { label: string; weight: number; band: number | null; state: string; children?: ReactNode }) {
  const b = band == null ? null : Math.round(band);
  const tone = b === 3 ? "bg-[#1f7a45]" : b === 2 ? "bg-[#4f8a5f]" : b === 1 ? "bg-[#e3b23c]" : "bg-[#d9deda]";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-1.5">
      <div className="min-w-0 truncate text-sm text-ink">{label}</div>
      <div className="text-xs tabular-nums text-muted">{state === "scored" ? `${weight.toFixed(0)}% of score` : state === "excluded" ? "Left out (data problem)" : state === "no_data" ? "Not enough history" : state === "needs_target" ? "Needs a target" : "Not scored"}</div>
      <div className="col-span-2 h-2 overflow-hidden rounded-full bg-[#eef1ef]">
        <div className={`h-full rounded-full ${tone} transition-[width] duration-700`} style={{ width: `${state === "scored" ? ((band ?? 0) / 3) * 100 : 0}%` }} />
      </div>
      {children}
    </div>
  );
}

export function Sparkline({ values, width = 120, height = 32, color = C.bar }: { values: number[]; width?: number; height?: number; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values), min = Math.min(...values, 0);
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) => height - 3 - ((v - min) / Math.max(1, max - min)) * (height - 6);
  return (
    <svg width={width} height={height} aria-hidden>
      <polyline fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={3} fill={color} />
    </svg>
  );
}

// ── Line chart (e.g. year-to-date production vs the pace a target sets) ──────
export function LineChart({ series, labels, height = 220, format = short$ }: {
  series: { key: string; label: string; values: (number | null)[]; color: string; dashed?: boolean }[]; labels: string[]; height?: number; format?: (n: number) => string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(560);
  const [hi, setHi] = useState<number | null>(null);
  const H = height, padT = 14, padB = 26, padL = 48, padR = 10;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null));
  const max = Math.max(...all, 1) * 1.06;
  const x = (i: number) => padL + (labels.length === 1 ? plotW / 2 : (i / (labels.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHi(null)}>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "4 3" : undefined} /></svg>{s.label}</span>)}
      </div>
      <svg width={W} height={H} role="img" aria-label="Line chart" className="block overflow-visible">
        {[0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={padL} x2={W - padR} y1={y(max * f / 1.06)} y2={y(max * f / 1.06)} stroke={C.grid} /><text x={padL - 6} y={y(max * f / 1.06) + 3} textAnchor="end" fontSize={10} fill={C.muted}>{format(max * f / 1.06)}</text></g>)}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={C.axis} />
        {labels.map((l, i) => <text key={l} x={x(i)} y={H - 8} textAnchor="middle" fontSize={10.5} fill={C.muted}>{l}</text>)}
        {series.map((s) => {
          const pts = s.values.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
          return <polyline key={s.key} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "5 4" : undefined} points={pts} />;
        })}
        {hi != null ? <line x1={x(hi)} x2={x(hi)} y1={padT} y2={y(0)} stroke={C.axis} /> : null}
        {hi != null ? series.map((s) => s.values[hi] != null ? <circle key={s.key} cx={x(hi)} cy={y(s.values[hi]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} /> : null) : null}
        {labels.map((_, i) => <rect key={i} x={x(i) - plotW / labels.length / 2} y={padT} width={plotW / labels.length} height={plotH} fill="transparent" onMouseEnter={() => setHi(i)} />)}
      </svg>
      {hi != null ? (
        <div className="surface-light pointer-events-none absolute z-20 w-max -translate-x-1/2 rounded-lg border border-line px-3 py-2 text-xs shadow-lg" style={{ left: x(hi), top: 18 }}>
          <div className="font-medium text-ink">{labels[hi]}</div>
          {series.map((s) => <div key={s.key} className="tabular-nums text-muted">{s.label}: {s.values[hi] == null ? "—" : format(s.values[hi]!)}</div>)}
        </div>
      ) : null}
    </div>
  );
}
