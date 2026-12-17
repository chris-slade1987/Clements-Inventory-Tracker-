"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/components/ui";
import { useSubmitConfirmation, receiptOf } from "@/components/SubmitConfirmation";
import {
  METRICS, RATING_ITEMS, COMMENT_PROMPTS, TIERS, BAND_LABEL, TARGET_REASONS, SPEED_LABEL, ratingMet,
  scoreReview, speedStatusFromData, tierWithoutOverrides, callbackBand, speedOutcome, daysUntilDue,
  normRouteType, ROUTE_TYPE_LABEL, SEVERE_PATTERN_MIN, serviceCancelPct, techSignoffRequired,
  type Inputs, type MetricKey, type TargetOverride, type MetricResult, type Band,
} from "@/lib/tech-review-score";
import type { CompEstimate } from "@/lib/tech-review-comp";
import {
  raiseEligibility, eligibilityContext, recommendationIssues, payTypeFromComp, ratePct, describeRecommendation, hasIncrease,
  PAY_TYPE_LABEL, COMMISSION_CAP_PCT, stepValue, recommendationCost, type PayType, type Recommendation, type Eligibility,
} from "@/lib/tech-review-raise";
import { ScoreDial, MonthlyBars, Bullet, Donut, StackBar, DayTimeline, WeightRow, LineChart, money, pct, C } from "./Viz";

// ── Types handed down from the server page ───────────────────────────────────
export type ReviewTech = {
  route: string; branch: string; technician: string; routeType: string; monthsWorked: number | null;
  production: { avgMonth: number | null; avgMonthFullCredit: number | null; months: number[]; growthPct: number | null; growthVsBranch: number | null; branchGrowthMedian: number | null };
  accounts: { gains: number | null; losses: number | null; net: number | null; netValue: number | null; activeEst: number | null; openOrders: number | null };
  cancels: { annualPct: number | null; all: number | null; service: number | null; life: number | null; unclear: number | null; servicePer100: number | null; reasons: { reason: string; group: string; count: number }[] };
  callbacks: { pctOfStops: number | null; count: number | null };
  gps: null | { days: number | null; start: string; end: string; spanHrs: number | null; driveHrs: number | null; idlePct: number | null; milesPerDay: number | null; invoicesPerDay: number | null; prodPerDay: number | null; daysNoGps: number | null; afterHoursTrips: number | null; weekendDays: number | null; earlyEndPct: number | null };
  speeding: { miles: number | null; events: number | null; severe: number | null; max: number | null; over80: number | null; per1k: number | null; severePer1k: number | null; severeEvents: { date: string; time: string; limit: number; speed: number; where: string }[] };
  flags: string[];
};
export type ReviewBench = {
  serviceCancelPct?: number | null; avgMonthPest?: number | null; avgMonthLawn?: number | null; monthlyPestMedian?: number[]; monthlyLawnMedian?: number[];
  avgMonthPestLawn: number | null; growthPct: number | null; annualCancelPct: number | null; callbacksPct: number | null; idlePct: number | null; prodPerDay: number | null; severePer1k: number | null; monthlyPestLawnMedian: number[] };
export type ReviewInspection = { id: string; month: number; date: string; grade: string; score: number; maxScore: number; scorePct: number; ratings: Record<string, number>; ratingIssues: Record<string, string>; checks: Record<string, boolean>; notes: string | null; inspectorName: string | null; vehicle: { name: string } | null; photos: { id: string; kind: string; photoUrl: string }[] };
export type TechSales = { signed: number; firstYear: number; annual: number; open: number };
export type ReviewState = {
  id: string; year: number; status: string; technicianName: string;
  targets: Partial<Record<MetricKey, TargetOverride>>; nextYear: Record<string, { target?: number | null; by?: string; note?: string }>;
  exclusions: Partial<Record<MetricKey, { reason: string }>>; speedingDecision: "confirmed" | "overturned" | null; speedingNote: string | null;
  ratings: Record<string, { score?: number | null; note?: string; action?: string }>; comments: Record<string, string>;
  overrideLog: { at: string; by: string; field: string; before: unknown; after: unknown; reason?: string }[];
  approvedAt: string | null; approvedByName: string | null; acknowledgedAt: string | null; acknowledgedName: string | null;
  /** Last time the draft was saved (null = never opened for editing). */
  savedAt?: string | null;
  recommendation?: Recommendation;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const GROUP_COLOR: Record<string, string> = { "Service-related": "#0b3d20", "Life event": "#74a96e", Unclear: "#c3dac9" };
const fmtMetric = (k: MetricKey, v: number | null) => (v == null ? "—" : k === "production" ? money(v) : k === "growth" ? `${v > 0 ? "+" : ""}${v.toFixed(1)}%` : pct(v));
const fmtTarget = (k: MetricKey, v: number | null) => (v == null ? "—" : k === "production" ? money(v) : `${v}%`);

function Section({ id, eyebrow, title, sub, children, aside }: { id: string; eyebrow: string; title: string; sub?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted">{eyebrow}</div>
          <h2 className="text-xl font-light tracking-tight text-ink">{title}</h2>
          {sub ? <p className="mt-0.5 max-w-3xl text-sm text-muted">{sub}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`surface-light rounded-2xl border border-line bg-white p-4 text-ink shadow-sm sm:p-5 ${className}`}>{children}</div>;
}
function BandBadge({ band, state }: { band: Band | null; state?: MetricResult["state"] }) {
  if (state === "excluded") return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Left out · data problem</span>;
  if (state === "no_data") return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Not enough history</span>;
  if (state === "needs_target") return <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Needs a target</span>;
  if (state === "not_scored") return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Not scored · service route</span>;
  if (band == null) return null;
  const cls = band === 3 ? "bg-emerald-600 text-white" : band === 2 ? "bg-brand-100 text-brand-800" : "bg-amber-100 text-amber-800";
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>{BAND_LABEL[band]}</span>;
}

export default function TechReviewForm(props: {
  review: ReviewState; tech: ReviewTech; bench: ReviewBench; periodLabel: string; dueDate: string;
  inspections: ReviewInspection[]; sales?: TechSales | null; frozen?: ReturnType<typeof scoreReview> | null; comp: { estimate: CompEstimate; paydaysYtd: number; paydaysFullYear: number; hireDate?: string; commissionRate?: string; payType?: string; currentBaseAnnual?: number; base?: number; commissions?: number } | null;
  canEdit: boolean; isTech: boolean; canReopen: boolean; canSeePay: boolean; viewerName: string; supervisorName: string | null; approverView: boolean;
}) {
  const { tech, bench, canEdit, isTech } = props;
  const router = useRouter();
  const [rv, setRv] = useState<ReviewState>(props.review);
  const locked = rv.status === "approved" || rv.status === "acknowledged";
  const editable = canEdit && !locked;
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);

  const inputs: Inputs = useMemo(() => ({
    routeType: normRouteType(tech.routeType),
    values: { production: tech.production.avgMonth, growth: tech.production.growthPct, cancels: serviceCancelPct(tech.cancels), idle: tech.gps?.idlePct ?? null },
    targets: rv.targets, exclusions: rv.exclusions, ratings: rv.ratings,
    speedStatus: speedStatusFromData(tech.speeding), speedingDecision: rv.speedingDecision,
  }), [tech, rv.targets, rv.exclusions, rv.ratings, rv.speedingDecision]);
  // An approved review keeps the result it was approved with, even if the rules change later.
  const live = useMemo(() => scoreReview(inputs), [inputs]);
  const res = locked && props.frozen ? props.frozen : live;
  const plainTier = useMemo(() => tierWithoutOverrides(inputs), [inputs]);
  const speed = speedOutcome(inputs.speedStatus, rv.speedingDecision);

  const [savedAt, setSavedAt] = useState<string | null>(props.review.savedAt ?? null);
  const { confirmSubmitted } = useSubmitConfirmation();
  const lastResp = useRef<unknown>(null);
  async function send(body: unknown): Promise<boolean> {
    setSaving("saving"); setErr(null);
    const r = await fetch(`/api/tech-reviews/${rv.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error ?? "Couldn't save"); setSaving("error"); return false; }
    lastResp.current = await r.json().catch(() => null);
    setSaving("saved"); setSavedAt(new Date().toISOString());
    setRv((s) => (s.status === "not_started" ? { ...s, status: "in_progress" } : s));
    return true;
  }
  async function save(patch: Record<string, unknown>, local: Partial<ReviewState>, logField?: { field: string; before: unknown; after: unknown; reason?: string }) {
    const ok = await send({ action: "save", patch });
    if (ok) setRv((s) => ({ ...s, ...local, status: s.status === "not_started" ? "in_progress" : s.status, overrideLog: logField ? [...s.overrideLog, { at: new Date().toISOString(), by: props.viewerName, ...logField }] : s.overrideLog }));
    return ok;
  }
  // Debounced saves for typing (ratings notes, comments). Pending saves are kept so
  // "Save draft" (and leaving the page) can flush them right away.
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<string, () => void>>({});
  function debounced(key: string, fn: () => void) {
    clearTimeout(timers.current[key]);
    pending.current[key] = fn;
    timers.current[key] = setTimeout(() => { delete pending.current[key]; fn(); }, 700);
  }
  function flushPending() {
    for (const [k, fn] of Object.entries(pending.current)) { clearTimeout(timers.current[k]); delete pending.current[k]; fn(); }
  }
  async function saveDraft() {
    flushPending();
    await send({ action: "save", patch: {} });
  }
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length) { flushPending(); e.preventDefault(); } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  const daysLeft = daysUntilDue(props.dueDate);
  const ready = res.ratingsComplete || locked;
  const shownScore = ready ? res.score : null;
  const tierLabel = ready && res.tier ? TIERS[res.tier].label : "In progress";
  // The manager's recommended increase (COO 2026-12-07).
  const rec = rv.recommendation ?? {};
  const dataPayType = payTypeFromComp(props.comp ? { payType: props.comp.payType, commissionRate: props.comp.commissionRate, base: props.comp.base, commissions: props.comp.commissions } : null);
  const payType: PayType | null = rec.payType ?? dataPayType;
  const currentRate = ratePct(props.comp?.commissionRate);
  const elig = raiseEligibility({ tier: res.tier, ready: res.ratingsComplete, payType, currentRatePct: currentRate, ctx: eligibilityContext(res, tech.speeding, rv.ratings, rv.speedingDecision) });
  const recIssues = recommendationIssues(rec, elig, payType);
  const isOverride = elig.state === "not_eligible" && !!rec.override && hasIncrease(rec);
  const tierSub = isOverride ? "Increase by override" : ready && res.increasePct != null ? (res.increasePct > 0 ? "Eligible for an increase" : "No increase") : "Score shows once rated";
  const overrides = [
    ...METRICS.filter((m) => rv.targets[m.key]).map((m) => ({ k: `t-${m.key}`, text: `${m.label} target set to ${fmtTarget(m.key, rv.targets[m.key]!.meets)}${rv.targets[m.key]!.exceeds != null ? ` (goal ${fmtTarget(m.key, rv.targets[m.key]!.exceeds ?? null)})` : ""}`, reason: rv.targets[m.key]!.reason })),
    ...METRICS.filter((m) => rv.exclusions[m.key]).map((m) => ({ k: `x-${m.key}`, text: `${m.label} left out as a data problem`, reason: rv.exclusions[m.key]!.reason })),
    ...(rv.speedingDecision === "overturned" ? [{ k: "sp", text: `Speeding ${SPEED_LABEL[inputs.speedStatus]} overturned`, reason: rv.speedingNote ?? undefined }] : []),
  ];
  const [commentVer, setCommentVer] = useState(0);
  const metCount = RATING_ITEMS.filter((it) => ratingMet(rv.ratings[it.key]?.score) === true).length;
  const points = useMemo(() => talkingPoints(tech, res, props.sales ?? null, rv.ratings), [tech, res, props.sales, rv.ratings]);
  // Data notes, minus the ones a card above already shows (COO 2026-12-07).
  const notes = tech.flags.filter((f) => !/^Idling|^High callback|speeding events at|^Partial year \(\d+ months\)|open orders/i.test(f));
  const tierChanged = !!res.tier && !!plainTier && res.tier !== plainTier && overrides.length > 0;

  return (
    <div className="space-y-8 pb-24">
      {/* ── Hero ── */}
      <div className="overflow-hidden rounded-3xl bg-forest-grad text-[#eef4f0] shadow-lg">
        <div className="flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#a7bdb0]">{props.review.year} annual technician review · {props.periodLabel}</div>
            <h1 className="mt-1 text-3xl font-light tracking-tight sm:text-4xl">{tech.technician}</h1>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {[`Route ${tech.route}`, tech.branch, ROUTE_TYPE_LABEL[normRouteType(tech.routeType)], tech.monthsWorked ? `${tech.monthsWorked} months on route` : null, props.supervisorName ? `Manager: ${props.supervisorName}` : null]
                .filter(Boolean).map((t) => <span key={t as string} className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1">{t}</span>)}
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { l: "Avg monthly production", v: money(tech.production.avgMonth) },
                { l: "Route growth", v: fmtMetric("growth", tech.production.growthPct) },
                { l: "Driving safety", v: SPEED_LABEL[speed.effective] + (speed.pending ? " · to check" : "") },
                { l: "Status", v: rv.status === "acknowledged" ? "Signed by both" : rv.status === "approved" ? "Approved" : rv.status === "in_progress" ? "Draft" : "Not started" },
              ].map((x) => (
                <div key={x.l} className="rounded-xl border border-white/10 bg-white/[.04] px-3 py-2.5">
                  <div className="text-[10.5px] uppercase tracking-wider text-[#a7bdb0]">{x.l}</div>
                  <div className="mt-0.5 text-lg font-light tabular-nums">{x.v}</div>
                </div>
              ))}
            </div>
            {/* Score breakdown at a glance (COO 2026-12-07) */}
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="How each scored item came out">
              {[...res.metrics.map((m) => ({ k: m.key, l: m.label, w: ready ? m.effectiveWeight : m.weight, s: m.state === "scored" ? BAND_LABEL[m.band as Band] : m.state === "not_scored" ? "Not scored" : m.state === "excluded" ? "Left out" : m.state === "needs_target" ? "Needs target" : "No data", b: m.band })),
                { k: "ratings", l: "Performance standards", w: ready ? res.ratingsEffectiveWeight : 30, s: res.ratingsComplete ? `${metCount} of ${RATING_ITEMS.length} met` : "Not marked", b: res.ratingsComplete ? (metCount === RATING_ITEMS.length ? 3 : 1) : null }]
                .map((x) => (
                  <span key={x.k} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${x.b === 3 ? "border-emerald-300/40 bg-emerald-400/15 text-emerald-50" : x.b === 2 ? "border-white/20 bg-white/10 text-white" : x.b === 1 ? "border-amber-300/40 bg-amber-300/15 text-amber-100" : "border-white/10 bg-white/5 text-[#a7bdb0]"}`}>
                    <span className="opacity-80">{x.l}</span><b className="font-medium">{x.s}</b>{x.w ? <span className="opacity-60">{Math.round(x.w)}%</span> : null}
                  </span>
                ))}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <ScoreDial score={shownScore} label={tierLabel} sub={tierSub} />
            {!locked && !isTech ? <div className="text-xs text-[#a7bdb0]">{daysLeft >= 0 ? `Due Dec 20 · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : "Past the Dec 20 due date"}</div> : null}
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto border-t border-white/10 px-3 py-2 text-xs sm:px-5">
          {[["safety", "Safety"], ["performance", "Performance"], ["discussion", "Discussion"], ["ratings", "Ratings & comments"], ...(props.canSeePay ? [["pay", "Compensation"]] : []), ["summary", "Score"], ...(props.canSeePay && (!isTech || locked) ? [["increase", "Increase"]] : []), ["signoff", "Sign-off"]].map(([id, l]) => (
            <a key={id} href={`#${id}`} className="shrink-0 rounded-full px-3 py-1.5 text-[#cfe0d6] hover:bg-white/10 hover:text-white">{l}</a>
          ))}
        </nav>
      </div>

      {/* ── Save state / errors / approver view ── */}
      {err ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">{err}</div> : null}
      {editable ? (
        <div className="sticky top-2 z-30 -mt-4 flex justify-end">
          <div className="surface-light flex items-center gap-3 rounded-full border border-line bg-white py-1 pl-4 pr-1 text-xs text-muted shadow-sm">
            <span>
              <span className="font-medium text-ink">Draft</span>
              {" · "}{saving === "saving" ? "Saving…" : saving === "error" ? "Not saved" : savedAt ? `Saved ${new Date(savedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Not saved yet"}
            </span>
            <button type="button" onClick={saveDraft} disabled={saving === "saving"} className="rounded-full bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-60">Save draft</button>
          </div>
        </div>
      ) : null}
      {editable && !isTech ? (
        <Panel className="border-brand-200 bg-brand-50/60">
          <p className="text-sm text-ink"><b className="font-medium">This review is a draft until you approve it.</b> Fill it in ahead of the meeting: rate, write notes, adjust targets, and come back as often as you like. Every change saves as you go, and <b className="font-medium">Save draft</b> saves anything still being typed. The technician can&rsquo;t see the review until you approve it.</p>
        </Panel>
      ) : null}
      {!isTech && overrides.length ? (
        <Panel className={tierChanged ? "border-amber-300 bg-amber-50/60" : ""}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-ink">Manager overrides on this review ({overrides.length})</h3>
            {tierChanged ? <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-medium text-amber-900">Changed the result: {TIERS[plainTier!].label} → {TIERS[res.tier!].label}</span> : <span className="text-xs text-muted">Result unchanged by overrides</span>}
          </div>
          <ul className="mt-2 space-y-1 text-sm">{overrides.map((o) => <li key={o.k} className="text-ink">{o.text}{o.reason ? <span className="text-muted"> — {o.reason}</span> : null}</li>)}</ul>
        </Panel>
      ) : null}

      {/* ── 1. Driving safety (gate) ── */}
      <Section id="safety" eyebrow="1 · High priority" title="Driving safety" sub="Verizon Connect speeding events, Aug 31 – Nov 30, per 1,000 miles driven. Severe means 20+ mph over the limit or 80+ mph. It's the pattern that counts: two or three severe events are for discussion and don't lower the result. This isn't averaged into the score; it decides the most the result can be.">
        <SafetyPanel tech={tech} bench={bench} rv={rv} editable={editable} isTech={isTech}
          onDecide={async (d, note) => save({ speedingDecision: d, speedingNote: note }, { speedingDecision: d, speedingNote: note }, { field: "speeding", before: rv.speedingDecision ?? "pending", after: d ?? "pending", reason: note })} />
      </Section>

      {/* ── 2. Scored performance ── */}
      <Section id="performance" eyebrow="2 · Scored" title="Route performance" sub="Each item is Exceeds (3), Met (2) or Below (1) against its target, then weighted. A manager can change a target or leave out a number with a data problem; both need a reason and are logged.">
        <div className="space-y-4">
          <ProductionPanel tech={tech} bench={bench} result={res.metrics[0]} rv={rv} editable={editable} isTech={isTech}
            onTarget={(o) => setTarget("production", o)}
            onExclude={(x) => exclude("production", x)}
            onNextYear={(n) => save({ nextYear: { production: n } }, { nextYear: { ...rv.nextYear, production: n } })} />
          <div className="grid gap-4 lg:grid-cols-3">
            {(["growth", "cancels", "idle"] as MetricKey[]).map((k) => (
              <MetricCard key={k} k={k} tech={tech} bench={bench} result={res.metrics.find((m) => m.key === k)!} rv={rv} editable={editable} isTech={isTech}
                onTarget={(o) => setTarget(k, o)} onExclude={(x) => exclude(k, x)} />
            ))}
          </div>
        </div>
      </Section>

      {/* ── 3. Discussion only ── */}
      <Section id="discussion" eyebrow="3 · Discussion only — not scored" title="Patterns to talk through" sub="These help the conversation. None of them changes the score this year.">
        <div className="grid gap-4 lg:grid-cols-2">
          <CustomersPanel tech={tech} />
          <CallbacksPanel tech={tech} bench={bench} />
          <DayPanel tech={tech} bench={bench} />
          <SalesPanel sales={props.sales ?? null} isTech={isTech} />
        </div>
        <div className="mt-4"><InspectionsPanel items={props.inspections} /></div>
        {!isTech && notes.length ? (
          <Panel className="mt-4">
            <h3 className="text-sm font-medium text-ink">Data notes for the manager</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">{notes.map((f) => <li key={f}>{f}</li>)}</ul>
          </Panel>
        ) : null}
      </Section>

      {/* ── 4. Performance standards + comments ── */}
      <Section id="ratings" eyebrow="4 · Manager-rated · 30% of the score" title="Technician performance standards" sub="Each standard is Met or Not met. Meeting the standard is full credit; Not met lowers the score and needs a corrective action.">
        <Panel>
          <div className="divide-y divide-line">
            {RATING_ITEMS.map((it) => {
              const cur = rv.ratings[it.key] ?? {};
              const met = ratingMet(cur.score);
              const save = (v: typeof cur, debounce = false) => {
                setRv((x) => ({ ...x, ratings: { ...x.ratings, [it.key]: v } }));
                const go = () => send({ action: "save", patch: { ratings: { [it.key]: v } } });
                if (debounce) debounced(`r-${it.key}`, go); else go();
              };
              return (
                <div key={it.key} className="py-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink">{it.label}</div>
                      <ul className="mt-1 space-y-0.5 text-xs text-muted">{it.standard.map((l) => <li key={l} className="flex gap-1.5"><span>•</span><span>{l}</span></li>)}</ul>
                    </div>
                    <div className="flex gap-1.5" role="radiogroup" aria-label={it.label}>
                      {([[3, "Met"], [1, "Not met"]] as const).map(([s, l]) => {
                        const on = s === 3 ? met === true : met === false;
                        return (
                          <button key={s} type="button" role="radio" aria-checked={on} disabled={!editable}
                            onClick={() => save({ ...cur, score: s })}
                            className={`h-11 min-w-[96px] rounded-xl border px-3 text-sm transition-colors ${on ? (s === 3 ? "border-emerald-700 bg-emerald-700 text-white" : "border-amber-500 bg-amber-100 text-amber-900") : "border-line bg-white text-ink hover:bg-brand-50"} disabled:cursor-default`}>
                            {l}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {met === false ? (
                    editable ? (
                      <label className="mt-3 block">
                        <span className="text-xs font-medium text-amber-900">Corrective action (required)</span>
                        <textarea rows={2} className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-ink placeholder:text-muted ${(cur.action ?? "").trim() ? "border-line" : "border-amber-400 bg-amber-50/40"}`}
                          placeholder="What needs to change, by when, and how you'll follow up" defaultValue={cur.action ?? ""}
                          onChange={(e) => save({ ...cur, action: e.target.value }, true)} />
                      </label>
                    ) : <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950"><b className="font-medium">Corrective action:</b> {cur.action || "—"}</div>
                  ) : null}
                  {editable || cur.note ? (
                    <input className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink placeholder:text-muted" placeholder="Notes (optional)" defaultValue={cur.note ?? ""} readOnly={!editable}
                      onChange={(e) => save({ ...cur, note: e.target.value }, true)} />
                  ) : null}
                </div>
              );
            })}
          </div>
        </Panel>
        {editable && !isTech ? (
          <TalkingPoints points={points}
            onAdd={(key, lines) => {
              const cur = (rv.comments[key] ?? "").trim();
              const add = lines.map((l) => `• ${l}`).filter((l) => !cur.includes(l)).join("\n");
              if (!add) return;
              const v = cur ? `${cur}\n${add}` : add;
              setRv((x) => ({ ...x, comments: { ...x.comments, [key]: v } }));
              setCommentVer((n) => n + 1);
              send({ action: "save", patch: { comments: { [key]: v } } });
            }} />
        ) : null}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {COMMENT_PROMPTS.map((p, i) => (
            <Panel key={p.key} className={i === COMMENT_PROMPTS.length - 1 ? "lg:col-span-2" : ""}>
              <label className="block">
                <span className="text-sm font-medium text-ink">{p.label}</span>
                <span className="block text-xs text-muted">{p.hint}</span>
                {editable ? (
                  <textarea key={`${p.key}-${commentVer}`} rows={3} className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink" defaultValue={rv.comments[p.key] ?? ""}
                    onChange={(e) => { const v = e.target.value; setRv((x) => ({ ...x, comments: { ...x.comments, [p.key]: v } })); debounced(`c-${p.key}`, () => send({ action: "save", patch: { comments: { [p.key]: v } } })); }} />
                ) : <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{rv.comments[p.key] || <span className="text-muted">—</span>}</p>}
              </label>
            </Panel>
          ))}
        </div>
      </Section>

      {/* ── 5. Compensation ── */}
      {props.canSeePay ? (
        <Section id="pay" eyebrow="5 · Your total compensation" title="What you earn — annualized estimate"
          sub={props.comp ? `An estimate, not a pay statement: ${props.comp.paydaysYtd} of ${props.comp.paydaysFullYear} paydays so far this year (through the Nov 27 pay stub)${props.comp.paydaysYtd < props.comp.paydaysFullYear ? `, scaled to a full year of ${props.comp.paydaysFullYear} paydays` : ""}. Benefits use your current enrollment.` : undefined}>
          {props.comp ? <PayPanel comp={props.comp} /> : <Panel><p className="text-sm text-muted">Compensation hasn&rsquo;t been loaded for this review yet. A super admin or HR uploads it from the reviews overview.</p></Panel>}
        </Section>
      ) : null}

      {/* ── 6. Score summary ── */}
      <Section id="summary" eyebrow="6 · Result" title="How the score adds up">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel>
            {res.metrics.map((m) => <WeightRow key={m.key} label={`${m.label} · ${m.state === "scored" ? BAND_LABEL[m.band as Band] : "—"}`} weight={ready ? m.effectiveWeight : m.weight} band={m.band} state={m.state} />)}
            <WeightRow label={`Performance standards · ${res.ratingsComplete ? `${metCount} of ${RATING_ITEMS.length} met` : "not finished"}`} weight={ready ? res.ratingsEffectiveWeight : 30} band={res.ratingsComplete ? res.ratingsAvg : null} state={res.ratingsComplete ? "scored" : "needs"} />
            {!ready ? <p className="mt-2 text-xs text-muted">Weights shown before re-weighting. Items with no data or left out drop out and the rest scale up once the review is complete.</p> : null}
            <div className="mt-3 grid gap-1 border-t border-line pt-3 text-xs text-muted">
              <div>Callbacks · 0% — never counted against a technician.</div>
              <div>Vehicle inspections · 0% this year — scored from the 2027 review.</div>
            </div>
          </Panel>
          <Panel className="flex flex-col justify-center">
            <div className="text-[11px] uppercase tracking-wider text-muted">Result</div>
            <div className="mt-1 flex items-baseline gap-2"><span className="text-4xl font-light tabular-nums text-ink">{shownScore != null ? shownScore.toFixed(2) : "—"}</span><span className="text-sm text-muted">of 3.00 · {tierLabel}</span></div>
            <div className="mt-2 text-sm text-ink">{!ready ? "Mark the four performance standards to see the result" : res.increasePct == null ? "—" : res.increasePct > 0 ? `Eligible for an increase · guideline +${res.increasePct.toFixed(1)}%` : "Not eligible for an increase this year"}</div>
            {ready && res.capped ? <div className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">Capped by the confirmed speeding {res.capped === "fail" ? "Fail" : "Caution"} (would have been {TIERS[res.rawTier!].label})</div> : null}
            <div className="mt-3 text-[11px] text-muted">Exceptional 2.60+ · +1.0% &nbsp;·&nbsp; Strong 2.00+ · +0.5% &nbsp;·&nbsp; Developing · none</div>
          </Panel>
        </div>
      </Section>

      {/* ── 7. Recommended increase ── */}
      {props.canSeePay && (!isTech || locked) ? (
        <Section id="increase" eyebrow="7 · Manager recommendation" title="Recommended increase"
          sub="Whether the technician is eligible, and the increase their manager recommends: a commission step for commission pay (capped at 30%), a dollar amount for salary or hybrid pay.">
          <RecommendPanel rec={rec} elig={elig} payType={payType} dataPayType={dataPayType} currentRate={currentRate}
            currentBaseAnnual={props.comp?.currentBaseAnnual ?? null} issues={recIssues}
            commissionsAnnual={props.comp?.estimate.earnings.find((x) => x.key === "commissions")?.value ?? null} editable={editable && !isTech} hasComp={!!props.comp}
            onSave={(next, debounce) => {
              setRv((s) => ({ ...s, recommendation: next }));
              const go = () => send({ action: "save", patch: { recommendation: next } });
              if (debounce) debounced("rec", go); else go();
            }} />
        </Section>
      ) : null}

      {/* ── 8. Sign-off ── */}
      <Section id="signoff" eyebrow="8 · Sign-off" title="Certification and acknowledgment">
        <SignOff rv={rv} blockers={[...res.blockers, ...recIssues]} editable={editable} canEdit={canEdit} isTech={isTech} canReopen={props.canReopen} viewerName={props.viewerName}
          onApprove={async (name) => {
            if (!(await send({ action: "approve", signedName: name }))) return;
            confirmSubmitted({ title: "Annual review approved", summary: `You signed and approved ${tech.technician}'s ${props.review.year} annual review. It's now locked.`, ...receiptOf(lastResp.current) });
            router.refresh();
          }}
          onAck={async (name) => {
            if (!(await send({ action: "acknowledge", signedName: name }))) return;
            confirmSubmitted({ title: "Review acknowledged", summary: "Your signature is recorded on your annual review.", eyebrow: "Signed", ...receiptOf(lastResp.current) });
            router.refresh();
          }}
          onReopen={async (reason) => { if (await send({ action: "reopen", reason })) router.refresh(); }} />
      </Section>

      {!isTech && rv.overrideLog.length ? (
        <details className="surface-light rounded-2xl border border-line p-4 text-sm">
          <summary className="cursor-pointer text-ink">Change log ({rv.overrideLog.length})</summary>
          <ul className="mt-3 space-y-1.5 text-xs">
            {[...rv.overrideLog].reverse().map((l, i) => (
              <li key={i} className="text-muted"><span className="text-ink">{new Date(l.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {l.by}</span> — {l.field}: {JSON.stringify(l.before)} → {JSON.stringify(l.after)}{l.reason ? ` (${l.reason})` : ""}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );

  function setTarget(k: MetricKey, o: TargetOverride | null) {
    return save({ targets: { [k]: o } }, {}, { field: `target.${k}`, before: rv.targets[k] ?? "company target", after: o ?? "company target", reason: o?.reason ?? "Reset to the company target" })
      .then((ok) => { if (ok) setRv((s) => { const t = { ...s.targets }; if (o) t[k] = o; else delete t[k]; return { ...s, targets: t }; }); return ok; });
  }
  function exclude(k: MetricKey, x: { reason: string } | null) {
    return save({ exclusions: { [k]: x } }, {}, { field: `exclude.${k}`, before: rv.exclusions[k] ? "excluded" : "scored", after: x ? "excluded" : "scored", reason: x?.reason ?? "Put back into the score" })
      .then((ok) => { if (ok) setRv((s) => { const e = { ...s.exclusions }; if (x) e[k] = x; else delete e[k]; return { ...s, exclusions: e }; }); return ok; });
  }
}

// ── Target + data-problem controls shared by every scored card ───────────────
function TargetControls({ k, result, rv, editable, isTech, onTarget, onExclude }: {
  k: MetricKey; result: MetricResult; rv: ReviewState; editable: boolean; isTech: boolean;
  onTarget: (o: TargetOverride | null) => Promise<boolean>; onExclude: (x: { reason: string } | null) => Promise<boolean>;
}) {
  const def = METRICS.find((m) => m.key === k)!;
  const o = rv.targets[k];
  const [mode, setMode] = useState<null | "target" | "exclude">(null);
  const [meets, setMeets] = useState<string>(result.meets != null ? String(result.meets) : "");
  const [exceeds, setExceeds] = useState<string>(result.exceeds != null ? String(result.exceeds) : "");
  const [touchedGoal, setTouchedGoal] = useState(false);
  const [code, setCode] = useState<string>(o?.reasonCode ?? "");
  const [reason, setReason] = useState<string>(o?.reason ?? "");
  const [xReason, setXReason] = useState<string>(rv.exclusions[k]?.reason ?? "");
  const unit = k === "production" ? "$" : "%";
  const autoGoal = (m: number) => (k === "production" ? Math.round((m * 19000) / 17500 / 50) * 50 : k === "growth" ? m + 7 : k === "cancels" ? Math.max(0, m - 4) : Math.max(0, m - 5));
  return (
    <div className="mt-3 space-y-2">
      <div className="text-xs text-muted">
        {result.meets == null ? "No company target for this route type — the manager sets it." : (
          <>Target {def.better === "lower" ? "at or under" : "at or above"} <b className="font-medium text-ink">{fmtTarget(k, result.meets)}</b>{result.exceeds != null ? <> · Exceeds {def.better === "lower" ? (def.strict ? "under" : "at or under") : "at"} <b className="font-medium text-ink">{fmtTarget(k, result.exceeds)}</b></> : null}
            {o ? <span className="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-800">{isTech ? "Set by your manager" : "Set by manager"}</span> : <span className="ml-1 text-[11px]">(company)</span>}</>
        )}
        {o?.reason ? <div className="mt-0.5">Reason: {o.reason}</div> : null}
        {rv.exclusions[k] ? <div className="mt-0.5">Left out: {rv.exclusions[k]!.reason}</div> : null}
      </div>
      {editable && mode == null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-brand-50" onClick={() => setMode("target")}>{o ? "Edit target" : "Change target"}</button>
          {o ? <button type="button" className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-brand-50" onClick={() => onTarget(null)}>Use company target</button> : null}
          {rv.exclusions[k]
            ? <button type="button" className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-brand-50" onClick={() => onExclude(null)}>Put back in the score</button>
            : result.value != null ? <button type="button" className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:bg-brand-50" onClick={() => setMode("exclude")}>Mark as a data problem</button> : null}
        </div>
      ) : null}
      {editable && mode === "target" ? (
        <div className="space-y-2 rounded-xl border border-brand-200 bg-brand-50/50 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">Target ({def.better === "lower" ? "at or under" : "at or above"} = Met)
              <div className="mt-1 flex items-center rounded-lg border border-line bg-white px-2"><span className="text-muted">{unit === "$" ? "$" : ""}</span>
                <input inputMode="decimal" className="w-full bg-transparent px-1 py-2 text-sm text-ink outline-none" value={meets} onChange={(e) => { setMeets(e.target.value); const n = Number(e.target.value); if (!touchedGoal && Number.isFinite(n) && e.target.value) setExceeds(String(autoGoal(n))); }} />
                <span className="text-muted">{unit === "%" ? "%" : ""}</span></div>
            </label>
            <label className="text-xs text-muted">Stretch goal (= Exceeds)
              <div className="mt-1 flex items-center rounded-lg border border-line bg-white px-2"><span className="text-muted">{unit === "$" ? "$" : ""}</span>
                <input inputMode="decimal" className="w-full bg-transparent px-1 py-2 text-sm text-ink outline-none" value={exceeds} onChange={(e) => { setExceeds(e.target.value); setTouchedGoal(true); }} />
                <span className="text-muted">{unit === "%" ? "%" : ""}</span></div>
            </label>
          </div>
          <select className="w-full rounded-lg border border-line bg-white px-2 py-2 text-sm text-ink" value={code} onChange={(e) => setCode(e.target.value)}>
            <option value="">Why? Choose a reason…</option>
            {TARGET_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
          <input className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="In a sentence (shown to the approver and on the technician's copy)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className={btn.primary + " !py-2"} disabled={!meets || !code || !reason.trim()}
              onClick={async () => { const label = TARGET_REASONS.find((r) => r.code === code)?.label ?? ""; const ok = await onTarget({ meets: Number(meets), exceeds: exceeds === "" ? null : Number(exceeds), reasonCode: code, reason: `${label}: ${reason.trim()}` }); if (ok) setMode(null); }}>Save target</button>
            <button type="button" className={btn.secondary + " !py-2"} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
      {editable && mode === "exclude" ? (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs text-muted">This number drops out of the score and the other weights scale up. It does not count as Met.</p>
          <input className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="What's wrong with the data? (e.g. accounts transferred in from route 14)" value={xReason} onChange={(e) => setXReason(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className={btn.primary + " !py-2"} disabled={!xReason.trim()} onClick={async () => { if (await onExclude({ reason: xReason.trim() })) setMode(null); }}>Leave it out</button>
            <button type="button" className={btn.secondary + " !py-2"} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProductionPanel({ tech, bench, result, rv, editable, isTech, onTarget, onExclude, onNextYear }: {
  tech: ReviewTech; bench: ReviewBench; result: MetricResult; rv: ReviewState; editable: boolean; isTech: boolean;
  onTarget: (o: TargetOverride | null) => Promise<boolean>; onExclude: (x: { reason: string } | null) => Promise<boolean>;
  onNextYear: (n: { target?: number | null; by?: string; note?: string }) => Promise<boolean>;
}) {
  const months = tech.production.months;
  const first = months.findIndex((v) => v > 0);
  const labels = MONTHS.slice(first < 0 ? 0 : first);
  const vals = months.slice(first < 0 ? 0 : first);
  const rt = normRouteType(tech.routeType);
  const medAvg = rt === "lawn" ? bench.avgMonthLawn ?? null : rt === "pest" ? bench.avgMonthPest ?? bench.avgMonthPestLawn : null;
  const medMonthly = rt === "lawn" ? bench.monthlyLawnMedian : rt === "pest" ? bench.monthlyPestMedian ?? bench.monthlyPestLawnMedian : undefined;
  const medLabel = rt === "lawn" ? "company lawn-route median" : "company pest-route median";
  const med = medMonthly ? medMonthly.slice(first < 0 ? 0 : first) : undefined;
  const cum = vals.map((_, i) => vals.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const pace = result.meets != null ? vals.map((_, i) => result.meets! * (i + 1)) : null;
  const ny = rv.nextYear.production ?? {};
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h3 className="text-base font-medium text-ink">Monthly production</h3><span className="text-xs text-muted">{result.state === "not_scored" ? "Not scored on a service route" : `30% of the score · ${rt === "lawn" ? "lawn target $25,000" : rt === "pest" ? "pest/GHP target $17,500" : "manager-set target"}`}</span></div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-light tabular-nums text-ink">{money(tech.production.avgMonth)}</span>
            <span className="text-sm text-muted">average a month{medAvg != null ? ` · ${medLabel} ${money(medAvg)}` : ""}</span>
          </div>
        </div>
        <BandBadge band={result.band} state={result.state} />
      </div>
      <div className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <div className="mb-1 text-xs text-muted">Production by month{result.meets != null ? " · lighter bars are below target" : ""}{med ? ` · dotted line = ${medLabel}` : ""}</div>
          <MonthlyBars values={vals} labels={labels} target={result.meets} goal={result.exceeds} median={med} />
        </div>
        <div>
          <div className="mb-1 text-xs text-muted">Year to date against the pace your target sets</div>
          <LineChart labels={labels} series={[
            { key: "ytd", label: "Your production, year to date", values: cum, color: C.bar },
            ...(pace ? [{ key: "pace", label: "Target pace", values: pace, color: C.target, dashed: true }] : []),
          ]} />
        </div>
      </div>
      <Bullet value={tech.production.avgMonth} meets={result.meets} exceeds={result.exceeds} better="higher" max={Math.max(30000, (result.exceeds ?? 0) * 1.1, (tech.production.avgMonth ?? 0) * 1.1)} format={money} median={medAvg} />
      {result.state === "not_scored" ? <p className="mt-2 text-xs text-muted">{result.note}. A manager can still set a target below if one fits this route.</p> : null}
      <TargetControls k="production" result={result} rv={rv} editable={editable} isTech={isTech} onTarget={onTarget} onExclude={onExclude} />
      <NextYear ny={ny} editable={editable} onSave={onNextYear} />
      {tech.production.avgMonthFullCredit && tech.production.avgMonth && tech.production.avgMonthFullCredit - tech.production.avgMonth > 50 ? (
        <p className="mt-3 text-xs text-muted">Two-technician jobs are split evenly. With full credit for every shared job the average would be {money(tech.production.avgMonthFullCredit)}.</p>
      ) : null}
    </Panel>
  );
}

function NextYear({ ny, editable, onSave }: { ny: { target?: number | null; by?: string; note?: string }; editable: boolean; onSave: (n: { target?: number | null; by?: string; note?: string }) => Promise<boolean> }) {
  const [t, setT] = useState(ny.target != null ? String(ny.target) : "");
  const [by, setBy] = useState(ny.by ?? "");
  const [note, setNote] = useState(ny.note ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const push = (n: { target?: number | null; by?: string; note?: string }) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => onSave(n), 700); };
  if (!editable && ny.target == null && !ny.note) return null;
  return (
    <div className="mt-4 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3">
      <div className="text-xs font-medium uppercase tracking-wider text-brand-800">Next year&rsquo;s production target</div>
      {editable ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[160px_180px_minmax(0,1fr)]">
          <div className="flex items-center rounded-lg border border-line bg-white px-2"><span className="text-muted">$</span><input inputMode="decimal" className="w-full bg-transparent px-1 py-2 text-sm text-ink outline-none" placeholder="15,000" value={t} onChange={(e) => { setT(e.target.value); push({ target: e.target.value ? Number(e.target.value.replace(/,/g, "")) : null, by, note }); }} /></div>
          <input className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="By when (e.g. July 31, 2027)" value={by} onChange={(e) => { setBy(e.target.value); push({ target: t ? Number(t.replace(/,/g, "")) : null, by: e.target.value, note }); }} />
          <input className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="Note (e.g. as the route grows into the acquired accounts)" value={note} onChange={(e) => { setNote(e.target.value); push({ target: t ? Number(t.replace(/,/g, "")) : null, by, note: e.target.value }); }} />
        </div>
      ) : (
        <p className="mt-1 text-sm text-ink">{ny.target != null ? `${money(ny.target)} a month` : ""}{ny.by ? ` by ${ny.by}` : ""}{ny.note ? <span className="text-muted"> — {ny.note}</span> : null}</p>
      )}
      <p className="mt-1 text-[11px] text-muted">Carries forward as the starting target on the next review.</p>
    </div>
  );
}

function MetricCard({ k, tech, bench, result, rv, editable, isTech, onTarget, onExclude }: {
  k: MetricKey; tech: ReviewTech; bench: ReviewBench; result: MetricResult; rv: ReviewState; editable: boolean; isTech: boolean;
  onTarget: (o: TargetOverride | null) => Promise<boolean>; onExclude: (x: { reason: string } | null) => Promise<boolean>;
}) {
  const def = METRICS.find((m) => m.key === k)!;
  const median = k === "growth" ? bench.growthPct : k === "cancels" ? bench.serviceCancelPct ?? null : bench.idlePct;
  const max = k === "growth" ? Math.max(40, (result.value ?? 0) * 1.1) : k === "cancels" ? Math.max(30, (result.value ?? 0) * 1.1) : Math.max(50, (result.value ?? 0) * 1.1);
  return (
    <Panel>
      <div className="flex items-start justify-between gap-2">
        <div><h3 className="text-base font-medium text-ink">{def.label}</h3><div className="text-xs text-muted">{def.weight}% of the score</div></div>
        <BandBadge band={result.band} state={result.state} />
      </div>
      <div className="mt-2 text-3xl font-light tabular-nums text-ink">{fmtMetric(k, result.value)}</div>
      <div className="text-xs text-muted">Company median {fmtMetric(k, median ?? null)}</div>
      <Bullet value={k === "growth" ? (result.value == null ? null : Math.max(0, result.value)) : result.value} meets={result.meets} exceeds={result.exceeds} better={def.better} max={max} format={(n) => fmtMetric(k, n)} median={median != null && k === "growth" ? Math.max(0, median) : median} />
      <p className="mt-2 text-xs text-muted">{def.blurb}{k === "growth" && tech.production.branchGrowthMedian != null ? ` Branch median ${fmtMetric("growth", tech.production.branchGrowthMedian)}.` : ""}</p>
      <TargetControls k={k} result={result} rv={rv} editable={editable} isTech={isTech} onTarget={onTarget} onExclude={onExclude} />
    </Panel>
  );
}

function SafetyPanel({ tech, bench, rv, editable, isTech, onDecide }: {
  tech: ReviewTech; bench: ReviewBench; rv: ReviewState; editable: boolean; isTech: boolean;
  onDecide: (d: "confirmed" | "overturned" | null, note: string) => Promise<boolean>;
}) {
  const sp = tech.speeding;
  const status = speedStatusFromData(sp);
  const out = speedOutcome(status, rv.speedingDecision);
  const [note, setNote] = useState(rv.speedingNote ?? "");
  const [showAll, setShowAll] = useState(false);
  const tone = out.effective === "fail" ? "bg-red-600 text-white" : out.effective === "caution" ? "bg-amber-400 text-amber-950" : out.effective === "pass" ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700";
  const events = showAll ? sp.severeEvents : sp.severeEvents.slice(0, 6);
  return (
    <Panel>
      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div>
          <div className={`inline-flex items-center rounded-2xl px-4 py-3 text-2xl font-light ${tone}`}>{SPEED_LABEL[out.effective]}</div>
          {out.pending ? <div className="mt-2 text-xs font-medium text-amber-800">Pending the manager&rsquo;s check</div> : rv.speedingDecision ? <div className="mt-2 text-xs text-muted">{rv.speedingDecision === "confirmed" ? "Confirmed" : `Overturned (data said ${SPEED_LABEL[status]})`} by the manager{rv.speedingNote ? `: ${rv.speedingNote}` : ""}</div> : null}
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[{ l: "Miles", v: sp.miles?.toLocaleString() ?? "—" }, { l: "Severe", v: sp.severe ?? 0 }, { l: "80+ mph", v: sp.over80 ?? 0 }].map((x) => (
              <div key={x.l} className="rounded-xl bg-canvas px-2 py-2"><div className="text-lg font-light tabular-nums text-ink">{x.v}</div><div className="text-[10.5px] uppercase tracking-wider text-muted">{x.l}</div></div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">Severe events count only as a pattern ({SEVERE_PATTERN_MIN} or more); fewer are for discussion. Pass: 1.0 or fewer severe events per 1,000 miles and no 80+ mph. Caution: 1.0–2.5 with a pattern, or one 80+ mph event (caps the result at Strong). Fail: over 2.5 with a pattern, or three or more 80+ mph events (no increase).</p>
          {(sp.severe ?? 0) > 0 && (sp.severe ?? 0) < SEVERE_PATTERN_MIN ? <p className="mt-2 rounded-lg bg-canvas px-2.5 py-1.5 text-[11px] text-ink">{sp.severe} severe event{sp.severe === 1 ? "" : "s"}: worth talking through, but not a pattern, so it doesn&rsquo;t affect the result.</p> : null}
        </div>
        <div className="min-w-0">
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-xs text-muted">Severe events per 1,000 miles</div>
            <div className="text-2xl font-light tabular-nums text-ink">{sp.severePer1k != null ? sp.severePer1k.toFixed(2) : "—"}</div>
          </div>
          <Bullet value={sp.severePer1k} meets={2.5} exceeds={1.0} better="lower" max={Math.max(4, Math.min(40, (sp.severePer1k ?? 0) * 1.15))} format={(n) => n.toFixed(2)} median={bench.severePer1k} />
          <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-[10.5px] text-muted">
            <span>Pass: 1.0 or less</span><span>Caution: 1.0–2.5</span><span>Fail: over 2.5</span><span>Line = company median {bench.severePer1k != null ? bench.severePer1k.toFixed(2) : "—"}</span>
          </div>
          {(sp.severe ?? 0) < SEVERE_PATTERN_MIN && (sp.severePer1k ?? 0) > 1 ? <div className="mt-1 text-[11px] text-muted">Fewer than {SEVERE_PATTERN_MIN} severe events, so the rate doesn&rsquo;t count against the result.</div> : null}
          {sp.severeEvents.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead><tr className="border-b border-line text-left text-xs text-muted"><th className="py-1.5 font-medium">When</th><th className="py-1.5 text-right font-medium">Speed</th><th className="py-1.5 text-right font-medium">Limit</th><th className="py-1.5 pl-4 font-medium">Where</th></tr></thead>
                <tbody>
                  {events.map((e, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="py-1.5 tabular-nums text-muted">{new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {e.time}</td>
                      <td className={`py-1.5 text-right tabular-nums font-medium ${e.speed >= 80 ? "text-red-700" : "text-ink"}`}>{e.speed}</td>
                      <td className="py-1.5 text-right tabular-nums text-muted">{e.limit}</td>
                      <td className="max-w-[280px] truncate py-1.5 pl-4 text-muted">{e.where}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {sp.severeEvents.length > 6 ? <button type="button" className="mt-2 text-xs text-brand-700 underline" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show fewer" : (sp.severe ?? 0) > sp.severeEvents.length ? `Show the ${sp.severeEvents.length} fastest of ${sp.severe} severe events` : `Show all ${sp.severeEvents.length} severe events`}</button> : null}
            </div>
          ) : <p className="mt-4 text-sm text-muted">No severe speeding events in the period.</p>}
          {editable && (status === "caution" || status === "fail") ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div className="text-sm font-medium text-ink">Check the events, then confirm or overturn</div>
              <p className="text-xs text-muted">Overturn only for a GPS error or a wrong driver on the truck. Say what you checked.</p>
              <input className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="What you checked (required)" value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btn.primary + " !py-2"} disabled={!note.trim()} onClick={() => onDecide("confirmed", note.trim())}>Confirm {SPEED_LABEL[status]}</button>
                <button type="button" className={btn.secondary + " !py-2"} disabled={!note.trim()} onClick={() => onDecide("overturned", note.trim())}>Overturn (data error)</button>
                {rv.speedingDecision ? <button type="button" className="text-xs text-muted underline" onClick={() => onDecide(null, "Reset to pending")}>Reset</button> : null}
              </div>
            </div>
          ) : null}
          {isTech && out.effective !== "pass" && out.effective !== "none" ? <p className="mt-3 text-xs text-muted">Safe driving protects you, our customers and everyone on the road. Talk with your manager about a plan.</p> : null}
        </div>
      </div>
    </Panel>
  );
}

// ── Talking points drafted from the numbers (COO 2026-12-07) ─────────────────
type Points = { strengths: string[]; workOn: string[] };
function talkingPoints(tech: ReviewTech, res: ReturnType<typeof scoreReview>, sales: TechSales | null, ratings: ReviewState["ratings"]): Points {
  const strengths: string[] = []; const workOn: string[] = [];
  const m = (k: MetricKey) => res.metrics.find((x) => x.key === k)!;
  const p = m("production");
  if (p.state === "scored" && p.value != null && p.meets) {
    const over = ((p.value - p.meets) / p.meets) * 100;
    if (p.band === 3) strengths.push(`Production averaged ${money(p.value)} a month, ${Math.round(over)}% over the ${money(p.meets)} target.`);
    else if (p.band === 2) strengths.push(`Production met the target: ${money(p.value)} a month against ${money(p.meets)}.`);
    else workOn.push(`Production averaged ${money(p.value)} a month, ${Math.round(-over)}% short of the ${money(p.meets)} target. Agree on how to close the gap.`);
  }
  const g = m("growth");
  if (g.state === "scored" && g.value != null) {
    if (g.band === 3) strengths.push(`Grew the route ${g.value > 0 ? "+" : ""}${g.value.toFixed(1)}%, ahead of the +${g.exceeds ?? 7}% goal.`);
    else if (g.band === 1) workOn.push(`Route production is down ${Math.abs(g.value).toFixed(1)}% from early in the year. Talk through what changed.`);
  }
  const c = m("cancels");
  if (c.state === "scored" && c.value != null) {
    const svc = tech.cancels.reasons.filter((r) => r.group === "Service-related").map((r) => `${r.count} ${r.reason.toLowerCase()}`).join(", ");
    if (c.band === 3) strengths.push(`Very few customers left over the service: ${c.value.toFixed(1)}% a year${svc ? ` (${svc})` : ""}.`);
    else if (c.band === 1) workOn.push(`Service-related cancellations ran ${c.value.toFixed(1)}% a year (target ${c.meets}%)${svc ? `: ${svc}` : ""}. Go through those customers together.`);
  }
  const i = m("idle");
  if (i.state === "scored" && i.value != null) {
    if (i.band === 3) strengths.push(`Low idle time: ${i.value.toFixed(1)}% of engine time.`);
    else if (i.band === 1) workOn.push(`Idle time is ${i.value.toFixed(1)}% of engine time (target under ${i.meets}%). Turn the truck off when it's parked.`);
  }
  const sp = tech.speeding; const status = speedStatusFromData(sp);
  if (status === "fail" || status === "caution") workOn.push(`Speeding: ${sp.severe ?? 0} severe events${sp.max ? `, up to ${sp.max} mph` : ""}${(sp.over80 ?? 0) > 0 ? `, ${sp.over80} at 80+ mph` : ""}. Slow down. This is a safety issue first.`);
  else if ((sp.severe ?? 0) > 0) workOn.push(`${sp.severe} severe speeding event${sp.severe === 1 ? "" : "s"}: not a pattern, but worth a word.`);
  else if (status === "pass") strengths.push("Clean driving: no severe speeding events.");
  const cb = tech.callbacks.pctOfStops;
  if (cb != null && cb < 2) strengths.push(`Very few callbacks: ${cb.toFixed(1)}% of stops.`);
  if ((tech.accounts.net ?? 0) > 0) strengths.push(`The route gained ${tech.accounts.net} accounts on net this year.`);
  if (sales && sales.signed > 0) strengths.push(`Sold ${sales.signed} agreement${sales.signed === 1 ? "" : "s"} worth ${money(sales.firstYear)} in first-year revenue.`);
  const marks = RATING_ITEMS.map((it) => ({ it, met: ratingMet(ratings[it.key]?.score), action: ratings[it.key]?.action }));
  if (marks.every((m) => m.met === true)) strengths.push("Met all four performance standards: communication, uniform, vehicle and customer interaction.");
  for (const m of marks) if (m.met === false) workOn.push(`Not met: ${m.it.label.toLowerCase()}${m.action?.trim() ? `. Corrective action: ${m.action.trim()}` : ""}.`);
  return { strengths, workOn };
}

function TalkingPoints({ points, onAdd }: { points: Points; onAdd: (key: string, lines: string[]) => void }) {
  if (!points.strengths.length && !points.workOn.length) return null;
  const col = (title: string, lines: string[], key: string, btn: string, tone: string) => (
    <div className="min-w-0">
      <div className={`text-xs font-medium uppercase tracking-wider ${tone}`}>{title}</div>
      {lines.length ? <ul className="mt-1.5 space-y-1 text-sm text-ink">{lines.map((l) => <li key={l} className="flex gap-2"><span className="text-muted">•</span><span>{l}</span></li>)}</ul> : <p className="mt-1.5 text-sm text-muted">Nothing stands out.</p>}
      {lines.length ? <button type="button" onClick={() => onAdd(key, lines)} className="mt-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50">{btn}</button> : null}
    </div>
  );
  return (
    <Panel className="mt-4 border-brand-200">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-medium text-ink">Suggested talking points</h3>
        <span className="text-xs text-muted">Drafted from the numbers on this review. Add them to the comments below, then edit in your own words.</span>
      </div>
      <div className="mt-3 grid gap-5 md:grid-cols-2">
        {col("Strengths", points.strengths, "success", "Add to \u201cQualities most instrumental\u201d", "text-emerald-800")}
        {col("To work on", points.workOn, "improve", "Add to \u201cAreas for improvement\u201d", "text-amber-800")}
      </div>
    </Panel>
  );
}

function SalesPanel({ sales, isTech }: { sales: TechSales | null; isTech: boolean }) {
  return (
    <Panel>
      <h3 className="text-base font-medium text-ink">Sales {isTech ? "you" : "they"} brought in</h3>
      <p className="mb-3 text-xs text-muted">Agreements sold through SmarterLaunch (live since Nov 1) and the November WorkWave Sales Center deals. A strength to recognize. Not scored.</p>
      {sales && (sales.signed > 0 || sales.open > 0) ? (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[{ l: "Signed", v: String(sales.signed) }, { l: "First-year $", v: money(sales.firstYear) }, { l: "Open quotes", v: String(sales.open) }].map((x) => (
            <div key={x.l} className="rounded-xl bg-canvas px-2 py-2"><div className="text-lg font-light tabular-nums text-ink">{x.v}</div><div className="text-[10.5px] uppercase tracking-wider text-muted">{x.l}</div></div>
          ))}
        </div>
      ) : <p className="text-sm text-muted">No sales on record yet this year.</p>}
    </Panel>
  );
}

function CallbacksPanel({ tech, bench }: { tech: ReviewTech; bench: ReviewBench }) {
  const p = tech.callbacks.pctOfStops; const b = callbackBand(p);
  return (
    <Panel>
      <div className="flex items-start justify-between gap-2"><h3 className="text-base font-medium text-ink">Callbacks</h3>{b ? <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${b.tone === "good" ? "bg-emerald-50 text-emerald-800" : b.tone === "discuss" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{b.label}</span> : null}</div>
      <p className="mt-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900"><b className="font-medium">Callbacks never count against a technician.</b> They&rsquo;re here only so you and your manager can look for patterns together and find where the company can help.</p>
      <div className="mt-3 flex items-baseline gap-3"><span className="text-3xl font-light tabular-nums text-ink">{pct(p)}</span><span className="text-sm text-muted">of stops · {tech.callbacks.count ?? 0} callbacks · company median {pct(bench.callbacksPct)}</span></div>
      <div className="relative mt-3 h-3 overflow-hidden rounded-full">
        <div className="absolute inset-y-0 left-0 bg-[#c9e3d1]" style={{ width: "25%" }} /><div className="absolute inset-y-0 bg-[#e3eee6]" style={{ left: "25%", width: "25%" }} /><div className="absolute inset-y-0 right-0 bg-[#f6ebcf]" style={{ left: "50%" }} />
        {p != null ? <div className="absolute top-0 h-3 w-1.5 -translate-x-1/2 rounded-full bg-ink ring-2 ring-white" style={{ left: `${Math.min(100, (p / 8) * 100)}%` }} /> : null}
      </div>
      <div className="mt-1 flex justify-between text-[10.5px] text-muted"><span>0%</span><span>2%</span><span>4%</span><span>8%+</span></div>
    </Panel>
  );
}

function DayPanel({ tech, bench }: { tech: ReviewTech; bench: ReviewBench }) {
  const g = tech.gps;
  return (
    <Panel>
      <h3 className="text-base font-medium text-ink">A typical day on the route</h3>
      <p className="mb-3 text-xs text-muted">Weekday medians from GPS, Aug 4 – Nov 30.</p>
      {g ? (
        <>
          <DayTimeline start={g.start} end={g.end} driveHrs={g.driveHrs} idlePct={g.idlePct} />
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[{ l: "$ per day", v: money(g.prodPerDay), s: `median ${money(bench.prodPerDay)}` }, { l: "Invoices / day", v: g.invoicesPerDay?.toFixed(1) ?? "—" }, { l: "Miles / day", v: g.milesPerDay?.toFixed(0) ?? "—" }].map((x) => (
              <div key={x.l} className="rounded-xl bg-canvas px-2 py-2"><div className="text-lg font-light tabular-nums text-ink">{x.v}</div><div className="text-[10.5px] uppercase tracking-wider text-muted">{x.l}</div>{x.s ? <div className="text-[10px] text-muted">{x.s}</div> : null}</div>
            ))}
          </div>
          {(g.afterHoursTrips ?? 0) >= 15 || (g.weekendDays ?? 0) >= 8 || (g.daysNoGps ?? 0) >= 5 ? (
            <ul className="mt-3 space-y-0.5 text-xs text-muted">
              {(g.afterHoursTrips ?? 0) >= 15 ? <li>{g.afterHoursTrips} trips started after 7 PM</li> : null}
              {(g.weekendDays ?? 0) >= 8 ? <li>{g.weekendDays} weekend days driving</li> : null}
              {(g.daysNoGps ?? 0) >= 5 ? <li>{g.daysNoGps} production days with no GPS on the truck (likely a spare)</li> : null}
            </ul>
          ) : null}
        </>
      ) : <p className="text-sm text-muted">No GPS data for this technician&rsquo;s truck in the period.</p>}
    </Panel>
  );
}

// Accounts gained and lost + why customers cancelled, in one place (COO 2026-12-07).
function CustomersPanel({ tech }: { tech: ReviewTech }) {
  const a = tech.accounts;
  const order = ["Service-related", "Life event", "Unclear"];
  const slices = tech.cancels.reasons.map((r) => ({ key: r.reason, label: r.reason, value: r.count, color: GROUP_COLOR[r.group] ?? "#d9deda", group: r.group }))
    .sort((x, y) => order.indexOf(x.group!) - order.indexOf(y.group!) || y.value - x.value);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const groups = order.map((g) => ({ g, n: slices.filter((x) => x.group === g).reduce((s, x) => s + x.value, 0) })).filter((x) => x.n > 0);
  const top = Math.max(a.gains ?? 0, a.losses ?? 0, 1);
  const net = a.net ?? null;
  return (
    <Panel className="lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-medium text-ink">Customers gained and lost</h3>
          <p className="text-xs text-muted">Jan–Nov. Accounts gained and lost come from PestPac Gain &amp; Loss; route transfers count there too, so read them as context. The reasons are from the route&rsquo;s cancelled services.</p>
        </div>
        {net != null ? <span className={`rounded-full px-3 py-1 text-xs font-medium ${net > 0 ? "bg-emerald-50 text-emerald-800" : net < 0 ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700"}`}>Net {net > 0 ? `+${net}` : net} accounts{a.netValue != null ? ` · ${a.netValue >= 0 ? "+" : "−"}${money(Math.abs(a.netValue))} a year` : ""}</span> : null}
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <div className="space-y-3">
            {[{ l: "Gained", v: a.gains, c: C.bar }, { l: "Lost", v: a.losses, c: "#a7bdb0" }].map((x) => (
              <div key={x.l}>
                <div className="flex items-baseline justify-between text-sm"><span className="text-ink">{x.l}</span><span className="text-2xl font-light tabular-nums text-ink">{x.v ?? "—"}</span></div>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-[#eef1ef]"><div className="h-full rounded-full" style={{ width: `${((x.v ?? 0) / top) * 100}%`, background: x.c }} /></div>
              </div>
            ))}
          </div>
          {groups.length ? (
            <div className="mt-5">
              <div className="mb-1.5 text-xs text-muted">Why they cancelled · {total} cancelled service{total === 1 ? "" : "s"}</div>
              <div className="flex h-3 w-full overflow-hidden rounded-full">
                {groups.map((x) => <div key={x.g} className="h-full border-r-2 border-white last:border-r-0" style={{ width: `${(x.n / total) * 100}%`, background: GROUP_COLOR[x.g] }} title={`${x.g}: ${x.n}`} />)}
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {groups.map((x) => (
                  <li key={x.g} className="flex items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GROUP_COLOR[x.g] }} />
                    <span className="flex-1 text-ink">{x.g}</span>
                    <span className="tabular-nums text-ink">{x.n}</span>
                    <span className="w-10 text-right tabular-nums text-muted">{Math.round((x.n / total) * 100)}%</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Only service-related reasons (unhappy, new vendor) count toward the score. Moves, finances and unclear reasons are for discussion.</p>
            </div>
          ) : null}
        </div>
        <div>
          <div className="mb-2 text-xs text-muted">Every cancel reason</div>
          <Donut slices={slices} center={total ? `${Math.round(((tech.cancels.service ?? 0) / total) * 100)}%` : "0"} centerSub="service-related" />
        </div>
      </div>
    </Panel>
  );
}

function InspectionsPanel({ items }: { items: ReviewInspection[] }) {
  const LABEL: Record<string, string> = { outside: "Outside", inside: "Inside", toolbox: "Toolbox", truckbed: "Truck bed" };
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-base font-medium text-ink">Vehicle inspections</h3><p className="text-xs text-muted">For discussion this year. Vehicle inspections will be scored starting with the 2027 review.</p></div>
        {items.length ? <span className="text-xs text-muted">{items.length} on file · average {Math.round(items.reduce((s, i) => s + i.scorePct, 0) / items.length)}%</span> : null}
      </div>
      {items.length ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {items.map((i) => {
            const failed = Object.entries(i.checks).filter(([, v]) => v === false).map(([k]) => k.replace(/_/g, " "));
            return (
              <div key={i.id} className="rounded-xl border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm text-ink">{new Date(i.date).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}{i.vehicle ? <span className="text-muted"> · {i.vehicle.name}</span> : null}</div>
                  <span className={`inline-grid h-8 min-w-8 place-items-center rounded-full px-2 text-sm font-medium ${i.grade === "A" || i.grade === "B" ? "bg-emerald-100 text-emerald-800" : i.grade === "C" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700"}`}>{i.grade || "—"}</span>
                </div>
                <div className="mt-1 text-xs text-muted">{i.score}/{i.maxScore} points ({Math.round(i.scorePct)}%){i.inspectorName ? ` · by ${i.inspectorName}` : ""}</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(i.ratings).map(([k, v]) => <span key={k} className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-ink" title={i.ratingIssues[k] || ""}>{LABEL[k] ?? k} {v}/3</span>)}
                </div>
                {failed.length ? <div className="mt-2 text-xs text-amber-800">Missed: {failed.join(", ")}</div> : null}
                {Object.values(i.ratingIssues).some(Boolean) ? <div className="mt-1 text-xs text-muted">{Object.values(i.ratingIssues).filter(Boolean).join(" · ")}</div> : null}
                {i.photos.length ? <div className="mt-2 flex gap-1.5">{i.photos.slice(0, 4).map((p) => <a key={p.id} href={p.photoUrl} target="_blank" rel="noreferrer"><img src={p.photoUrl} alt={p.kind.replace(/_/g, " ")} className="h-14 w-14 rounded-lg object-cover" /></a>)}</div> : null}
              </div>
            );
          })}
        </div>
      ) : <p className="mt-3 text-sm text-muted">No vehicle inspections on file for this technician yet this year.</p>}
    </Panel>
  );
}

// The manager's recommended increase (COO 2026-12-07): eligibility from the result,
// commission steps capped at 30%, a dollar amount for salary or hybrid pay.
function RecommendPanel({ rec, elig, payType, dataPayType, currentRate, currentBaseAnnual, commissionsAnnual, issues, editable, hasComp, onSave }: {
  rec: Recommendation; elig: Eligibility; payType: PayType | null; dataPayType: PayType | null; currentRate: number | null;
  currentBaseAnnual: number | null; commissionsAnnual: number | null; issues: string[]; editable: boolean; hasComp: boolean;
  onSave: (next: Recommendation, debounce?: boolean) => void;
}) {
  const [dollars, setDollars] = useState(rec.dollars != null ? String(rec.dollars) : "");
  const [reason, setReason] = useState(rec.reason ?? "");
  const [note, setNote] = useState(rec.note ?? "");
  const [ovReason, setOvReason] = useState(rec.overrideReason ?? "");
  const set = (patch: Partial<Recommendation>, debounce = false) => onSave({ ...rec, ...patch }, debounce);
  const tone = elig.state === "eligible" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : elig.state === "not_eligible" ? "border-slate-200 bg-slate-50 text-slate-700" : "border-amber-200 bg-amber-50 text-amber-900";
  const d = Number(dollars.replace(/[$,\s]/g, ""));
  const pending = elig.state === "pending";
  // Override of a not-eligible result (COO 2026-12-16): always allowed, with a reason.
  const overriding = elig.state === "not_eligible" && !!rec.override;
  // Drafting (pending): the guideline isn't known yet, so a reason is optional for a step
  // (required at approval only if the step differs from the guideline it ends up with).
  const needReason = rec.none || (rec.commissionPct != null && elig.guidelinePct != null && Math.abs(rec.commissionPct - elig.guidelinePct) > 1e-9);
  const showReason = needReason || (pending && hasIncrease(rec));
  const pill = (on: boolean) => `h-11 rounded-xl border px-4 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${on ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink hover:bg-brand-50"}`;
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted">Current pay</div>
          <div className="mt-0.5 text-lg font-light text-ink">
            {payType ? PAY_TYPE_LABEL[payType] : "Not on file"}
            {payType !== "salary" && currentRate != null ? <span className="text-muted"> · {currentRate}% commission</span> : null}
            {payType !== "commission" && currentBaseAnnual ? <span className="text-muted"> · base about {money(currentBaseAnnual)} a year</span> : null}
          </div>
          <div className="text-xs text-muted">{rec.payType && rec.payType !== dataPayType ? `Changed by the manager (payroll shows ${dataPayType ? PAY_TYPE_LABEL[dataPayType].toLowerCase() : "nothing"})` : hasComp ? "From the last three paychecks" : "Pay data not loaded yet; pick the pay type"}</div>
        </div>
        {editable ? (
          <label className="text-xs text-muted">Pay type
            <select className="ml-2 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink" value={payType ?? ""}
              onChange={(e) => set({ payType: (e.target.value || null) as PayType | null, commissionPct: null, dollars: null })}>
              <option value="">Choose…</option>
              {(["commission", "salary", "hybrid"] as PayType[]).map((p) => <option key={p} value={p}>{PAY_TYPE_LABEL[p]}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      <div className={`mt-4 rounded-xl border px-4 py-3 text-sm ${tone}`}>
        <b className="font-medium">{elig.state === "eligible" ? "Eligible for an increase" : elig.state === "not_eligible" ? "Not eligible" : "Eligibility pending"}.</b> {elig.reason}
        {pending && payType !== "salary" && payType !== "hybrid" && !elig.allowCommission ? <span className="block text-xs opacity-80">Already at the {COMMISSION_CAP_PCT}% commission cap, so a commission increase isn&rsquo;t possible. If the pay type is wrong, change it above.</span> : null}
        {elig.state === "eligible" && !elig.capChecked && payType !== "salary" ? <span className="block text-xs opacity-80">The current commission rate isn&rsquo;t on file, so the {COMMISSION_CAP_PCT}% cap can&rsquo;t be checked.</span> : null}
      </div>

      {elig.state === "not_eligible" && hasIncrease(rec) && !rec.override ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          A draft recommendation is saved ({describeRecommendation(rec, currentRate)}), but this result isn&rsquo;t eligible for an increase.
          {editable ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => set({ override: true })} className="h-11 rounded-xl border border-amber-300 bg-white px-4 text-sm text-amber-900 hover:bg-amber-100">Keep it as an override</button>
              <button type="button" onClick={() => { set({ commissionPct: null, dollars: null, none: false }); setDollars(""); }} className="h-11 rounded-xl border border-amber-300 bg-white px-4 text-sm text-amber-900 hover:bg-amber-100">Remove the recommended increase</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {elig.state === "not_eligible" && editable && !rec.override && !hasIncrease(rec) ? (
        <button type="button" onClick={() => set({ override: true, none: false })} className="mt-3 h-11 rounded-xl border border-line bg-white px-4 text-sm text-ink hover:bg-brand-50">
          Override and recommend an increase anyway
        </button>
      ) : null}

      {overriding ? (
        <div className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b className="font-medium">Override.</b> This result isn&rsquo;t eligible ({elig.causeShort ?? "see above"}), and the reviewer is recommending an increase anyway. The override and its reason are shown on this review, in the change log, to the approver and to the super admins.
          {editable ? (
            <>
              <input className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-ink" placeholder="Why override the result? (required)" value={ovReason}
                onChange={(e) => { setOvReason(e.target.value); set({ overrideReason: e.target.value }, true); }} />
              <button type="button" onClick={() => { set({ override: false, overrideReason: undefined, commissionPct: null, dollars: null }); setOvReason(""); setDollars(""); }} className="mt-2 h-11 rounded-xl border border-amber-300 bg-white px-4 text-sm text-amber-900 hover:bg-amber-100">Cancel the override</button>
            </>
          ) : <div className="mt-1">Reason: {rec.overrideReason || "—"}</div>}
        </div>
      ) : null}

      {elig.state === "eligible" || overriding || (pending && (editable || hasIncrease(rec) || rec.none)) ? (
        editable ? (
          <div className="mt-4 space-y-4">
            {elig.allowCommission ? (
              <div>
                <div className="mb-1.5 text-sm text-ink">Commission increase</div>
                <div className="flex flex-wrap gap-2">
                  {elig.steps.map((s) => (
                    <button key={s.pct} type="button" disabled={!s.allowed} onClick={() => set({ commissionPct: rec.commissionPct === s.pct ? null : s.pct, none: false })} className={pill(rec.commissionPct === s.pct && !rec.none)}
                      title={!s.allowed ? `Would pass the ${COMMISSION_CAP_PCT}% cap` : undefined}>
                      +{s.pct}%{s.newRatePct != null ? <span className="opacity-75"> → {s.newRatePct}%</span> : null}
                      {stepValue(s.pct, commissionsAnnual, currentRate) != null ? <span className="ml-1.5 text-xs opacity-75">≈ +{money(stepValue(s.pct, commissionsAnnual, currentRate))}/yr</span> : null}
                      {elig.guidelinePct === s.pct ? <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">Guideline</span> : null}
                    </button>
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-muted">Options run from +0.5% to +1.0%; the rate can&rsquo;t go past {COMMISSION_CAP_PCT}%.{commissionsAnnual && currentRate ? ` Dollar values: annualized commissions (${money(commissionsAnnual)}) ÷ ${currentRate}% × the step.` : ""}</div>
              </div>
            ) : null}
            {elig.allowDollars ? (
              <div>
                <label className="mb-1.5 block text-sm text-ink" htmlFor="rec-dollars">Salary increase{payType === "hybrid" ? " (optional with a commission step)" : ""}</label>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center rounded-xl border border-line bg-white px-3">
                    <span className="text-muted">$</span>
                    <input id="rec-dollars" inputMode="decimal" className="h-11 w-36 bg-transparent px-1 text-sm text-ink outline-none" placeholder="0" value={dollars}
                      onChange={(e) => { setDollars(e.target.value); const v = Number(e.target.value.replace(/[$,\s]/g, "")); set({ dollars: e.target.value.trim() === "" ? null : Number.isFinite(v) ? v : null, none: false }, true); }} />
                    <span className="text-xs text-muted">a year</span>
                  </div>
                  {d > 0 ? <span className="text-xs text-muted">≈ {money(d / 26)} per paycheck{currentBaseAnnual ? ` · new base about ${money(currentBaseAnnual + d)} (+${((d / currentBaseAnnual) * 100).toFixed(1)}%)` : ""}</span> : null}
                </div>
              </div>
            ) : null}
            {!overriding ? (
              <div>
                <button type="button" onClick={() => { set({ none: !rec.none, commissionPct: null, dollars: null }); setDollars(""); }} className={pill(!!rec.none)}>No increase recommended</button>
              </div>
            ) : null}
            {showReason && !overriding ? (
              <input className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder={rec.none ? "Why no increase? (required)" : needReason ? "Why different from the guideline? (required)" : "Reason (needed at approval if it differs from the guideline)"} value={reason}
                onChange={(e) => { setReason(e.target.value); set({ reason: e.target.value }, true); }} />
            ) : null}
            <textarea className="min-h-[70px] w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink" placeholder="Note for HR (optional), e.g. effective date or what the increase is tied to" value={note}
              onChange={(e) => { setNote(e.target.value); set({ note: e.target.value }, true); }} />
            {pending ? (
              <div className="text-xs text-muted">{hasIncrease(rec) || rec.none ? `Draft: ${describeRecommendation(rec, currentRate)}. ` : ""}Saved with your draft and checked against the result when you approve.</div>
            ) : issues.length ? <ul className="list-disc space-y-0.5 rounded-xl bg-amber-50 py-2 pl-8 pr-3 text-xs text-amber-900">{issues.map((x) => <li key={x}>{x}</li>)}</ul> : <div className="text-xs text-emerald-800">Recommendation complete: {describeRecommendation(rec, currentRate)}{(() => { const c = recommendationCost(rec, commissionsAnnual, currentRate); return c.total > 0 ? ` · about ${money(c.total)} a year` : ""; })()}</div>}
          </div>
        ) : (
          <div className="mt-4 text-sm text-ink">
            <div className="text-lg font-light">{describeRecommendation(rec, currentRate)}{(() => { const c = recommendationCost(rec, commissionsAnnual, currentRate); return c.total > 0 ? <span className="text-sm text-muted"> · about {money(c.total)} a year</span> : null; })()}</div>
            {rec.reason ? <div className="mt-1 text-muted">Reason: {rec.reason}</div> : null}
            {rec.note ? <div className="mt-1 text-muted">Note: {rec.note}</div> : null}
            {rec.override && hasIncrease(rec) ? <div className="mt-1 font-medium text-amber-900">Override: recommended although the result wasn&rsquo;t eligible. Reason: {rec.overrideReason || "—"}</div> : null}
            <div className="mt-2 text-[11px] text-muted">{pending ? "Draft recommendation; checked when the review is approved." : "Recommended by the manager. Final pay changes are confirmed by HR."}</div>
          </div>
        )
      ) : null}
    </Panel>
  );
}

function PayPanel({ comp }: { comp: { estimate: CompEstimate; paydaysYtd: number; paydaysFullYear: number; hireDate?: string; commissionRate?: string } }) {
  const e = comp.estimate;
  const EARN: Record<string, string> = { base: "#74a96e", commissions: "#1f5836", bonus: "#4f8a5f", vacation: "#a7bdb0" };
  const SIDE: Record<string, string> = { takeHome: "#1f5836", taxes: "#a7bdb0", benefits: "#74a96e", k401: "#4f8a5f", other: "#dce9df" };
  const CO: Record<string, string> = { benefits: "#4f8a5f", k401: "#1f5836", taxes: "#a7bdb0" };
  return (
    <div className="space-y-4">
      <div className="surface-light overflow-hidden rounded-2xl border border-line shadow-sm">
        <div className="grid gap-px bg-line sm:grid-cols-3">
          {[
            { l: "Estimated total compensation", v: money(e.totalComp), s: "Gross pay plus what the company pays on top" },
            { l: "Estimated gross pay", v: money(e.gross), s: comp.commissionRate ? `Commission rate ${(Number(comp.commissionRate) * 100).toFixed(0)}%` : "Before taxes and deductions" },
            { l: "Estimated take-home pay", v: money(e.takeHome), s: "After taxes, benefits and savings" },
          ].map((x, i) => (
            <div key={x.l} className={`px-5 py-4 ${i === 0 ? "bg-forest-grad text-[#eef4f0]" : "bg-white"}`}>
              <div className={`text-[11px] uppercase tracking-wider ${i === 0 ? "text-[#a7bdb0]" : "text-muted"}`}>{x.l}</div>
              <div className="mt-1 text-3xl font-light tabular-nums">{x.v}</div>
              <div className={`text-xs ${i === 0 ? "text-[#a7bdb0]" : "text-muted"}`}>{x.s}</div>
            </div>
          ))}
        </div>
        <div className="border-t border-line px-5 py-2 text-[11px] text-muted">Annualized estimate{e.annualized ? ` (× ${e.factor.toFixed(2)} from ${comp.paydaysYtd} paydays)` : ""} — not a pay statement. Employer payroll taxes are estimated at 7.65% of gross.</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <h3 className="text-base font-medium text-ink">What makes up your gross pay</h3>
          <div className="mt-3 text-3xl font-light tabular-nums text-ink">{money(e.gross)}<span className="ml-2 text-sm text-muted">gross pay a year</span></div>
          <div className="mt-3"><StackBar parts={e.earnings.filter((x) => x.value > 0).map((x) => ({ key: x.key, label: x.label, value: Math.round(x.value), color: EARN[x.key] ?? "#d9deda" }))} /></div>
        </Panel>
        <Panel>
          <h3 className="text-base font-medium text-ink">Where your gross pay goes</h3>
          <p className="mb-3 text-xs text-muted">From your pay stubs, scaled to a year.</p>
          <StackBar parts={e.employeeSide.map((x) => ({ ...x, color: SIDE[x.key] ?? "#d9deda" }))} />
        </Panel>
      </div>
      <Panel>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-medium text-ink">What the company pays on top of your pay</h3>
          <span className="text-sm tabular-nums text-ink">{money(e.companyTotal)} a year</span>
        </div>
        <div className="mt-3"><StackBar parts={e.companyPaid.map((x) => ({ ...x, color: CO[x.key] ?? "#d9deda" }))} /></div>
        <div className="mt-4">
          <div className="mb-1 text-xs text-muted">Your total compensation</div>
          <StackBar height={14} parts={[{ key: "gross", label: "Gross pay", value: e.gross, color: "#1f5836" }, { key: "co", label: "Company-paid benefits, 401(k) match and payroll taxes", value: e.companyTotal, color: "#74a96e" }]} />
        </div>
        {e.benefitPlans.length ? <p className="mt-3 text-xs text-muted">Enrolled: {e.benefitPlans.join(" · ")}</p> : <p className="mt-3 text-xs text-muted">Not currently enrolled in company health benefits.</p>}
      </Panel>
    </div>
  );
}

function SignOff({ rv, blockers, editable, canEdit, isTech, canReopen, viewerName, onApprove, onAck, onReopen }: {
  rv: ReviewState; blockers: string[]; editable: boolean; canEdit: boolean; isTech: boolean; canReopen: boolean; viewerName: string;
  onApprove: (n: string) => void; onAck: (n: string) => void; onReopen: (r: string) => void;
}) {
  const [name, setName] = useState(viewerName);
  const [reason, setReason] = useState("");
  const fmt = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" }) : "");
  const techSigns = techSignoffRequired(rv.year); // 2026: the manager's approval is final (COO 2026-12-17)
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel>
        <h3 className="text-sm font-medium text-ink">Manager certification</h3>
        <p className="mt-1 text-xs text-muted">By signing, I confirm that the evaluation has been conducted thoroughly and fairly, and the information provided accurately reflects the employee&rsquo;s performance over the review period.</p>
        {rv.approvedAt ? (
          <div className="mt-3 text-sm text-ink">Signed <span className="font-medium">{rv.approvedByName}</span> · {fmt(rv.approvedAt)}</div>
        ) : editable ? (
          <div className="mt-3 space-y-2">
            {blockers.length ? <ul className="space-y-0.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{blockers.map((b) => <li key={b}>· {b}</li>)}</ul> : null}
            <input className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink" value={name} onChange={(e) => setName(e.target.value)} aria-label="Type your name to sign" />
            <button type="button" className={btn.primary + " w-full"} disabled={!!blockers.length || !name.trim()} onClick={() => onApprove(name.trim())}>{techSigns ? "Approve and send to HR and the technician" : "Approve and send to HR"}</button>
            {!techSigns ? <p className="text-[11px] text-muted">Your approval is final for the {rv.year} reviews: technicians don&rsquo;t sign this year.</p> : null}
          </div>
        ) : <div className="mt-3 text-sm text-muted">Waiting for the manager.</div>}
        {canReopen && rv.approvedAt ? (
          <details className="mt-3 text-xs"><summary className="cursor-pointer text-muted">Reopen (super admin)</summary>
            <div className="mt-2 flex gap-2"><input className="flex-1 rounded-lg border border-line px-2 py-1.5 text-sm" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} /><button type="button" className={btn.secondary + " !py-1.5"} disabled={!reason.trim()} onClick={() => onReopen(reason.trim())}>Reopen</button></div>
          </details>
        ) : null}
      </Panel>
      <Panel>
        <h3 className="text-sm font-medium text-ink">Technician acknowledgment</h3>
        <p className="mt-1 text-xs text-muted">By signing, I confirm that I have reviewed and discussed the contents of this evaluation with my manager.</p>
        {rv.acknowledgedAt ? (
          <div className="mt-3 text-sm text-ink">Signed <span className="font-medium">{rv.acknowledgedName}</span> · {fmt(rv.acknowledgedAt)}</div>
        ) : !techSigns ? (
          <div className="mt-3 text-sm text-muted">Not required for the {rv.year} reviews: technicians aren&rsquo;t on Canopy yet, so the manager&rsquo;s approval is final. From the 2027 reviews, every technician signs their review.</div>
        ) : isTech && rv.status === "approved" ? (
          <div className="mt-3 space-y-2">
            <input className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink" value={name} onChange={(e) => setName(e.target.value)} aria-label="Type your name to sign" />
            <button type="button" className={btn.primary + " w-full"} disabled={!name.trim()} onClick={() => onAck(name.trim())}>Sign my review</button>
          </div>
        ) : <div className="mt-3 text-sm text-muted">{rv.status === "approved" ? "Waiting for the technician to sign." : canEdit ? "The technician signs after you approve." : "Not yet."}</div>}
      </Panel>
    </div>
  );
}
