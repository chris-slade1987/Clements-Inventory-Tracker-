"use client";

// Global "submitted" confirmation (COO 2026-12-17): whenever a form is submitted,
// signed, approved or published to another person, a dialog confirms it, names
// WHO was notified (and how — Inbox / email) and WHERE the record was saved.
//
// One provider is mounted in AppShell (and around the public token-sign pages);
// any client form calls:
//
//   const { confirmSubmitted } = useSubmitConfirmation();
//   const data = await res.json();
//   confirmSubmitted({ title: "Review approved", summary: "…", ...receiptOf(data) });
//
// The `notified` / `savedTo` lists come from the API (lib/submit-receipt.ts),
// built from the exact recipients the handler notified — the client never guesses.
// The provider lives in the layout, so the dialog survives a router.push/refresh:
// callers keep their existing redirect/refresh and the confirmation stays up.
// `confirmSubmitted` resolves when the dialog closes, for callers that must wait
// (e.g. before a full-page navigation).
//
// Brand: forest-green chrome band, light content canvas, weight-300 type, thin
// 1.6-stroke line icons, no emoji. A form submission is not a celebration, so
// Buzz is intentionally not used here. Motion: one 180ms ease-out entrance,
// skipped under prefers-reduced-motion.

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { NotifiedPerson, SavedLocation, SubmitReceipt } from "@/lib/submit-receipt";
import { btn } from "@/components/ui";

export type { NotifiedPerson, SavedLocation, SubmitReceipt };

export type SubmitConfirmationInput = {
  /** Headline, past tense: "Review approved", "Callout logged". */
  title: string;
  /** One sentence on what happened. */
  summary?: string;
  /** People told about it (from the API). Empty → "No one else was notified." */
  notified?: NotifiedPerson[];
  /** Where the record now lives (from the API, or the page's own known location). */
  savedTo?: SavedLocation[];
  /** Optional follow-on action shown as the primary button. */
  next?: { label: string; href: string };
  /** Optional extra line (e.g. "They'll be asked to sign next."). */
  note?: string;
  /** Eyebrow above the title; defaults to "Submitted". */
  eyebrow?: string;
};

type Ctx = { confirmSubmitted: (input: SubmitConfirmationInput) => Promise<void> };

const SubmitConfirmationContext = createContext<Ctx | null>(null);

/** Pull the receipt fields out of an API response body, defensively. */
export function receiptOf(data: unknown): SubmitReceipt {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const notified = Array.isArray(d.notified)
    ? (d.notified as NotifiedPerson[]).filter((p) => p && typeof p.name === "string")
    : undefined;
  const savedTo = Array.isArray(d.savedTo)
    ? (d.savedTo as SavedLocation[]).filter((s) => s && typeof s.label === "string")
    : undefined;
  return { notified, savedTo };
}

const CHANNEL_LABEL: Record<string, string> = { inbox: "Inbox", email: "Email" };

function Icon({ d, className = "h-5 w-5" }: { d: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {d}
    </svg>
  );
}

const COLLAPSE_AFTER = 5;

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function Dialog({ input, onClose }: { input: SubmitConfirmationInput; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const primaryRef = useRef<HTMLButtonElement | HTMLAnchorElement | null>(null);
  const titleId = useId();
  const descId = useId();

  // Focus trap + Esc, restore focus on close, lock page scroll while open.
  useEffect(() => {
    const node = ref.current;
    const restoreTo = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (primaryRef.current ?? node)?.focus?.();
    const focusables = () =>
      node ? Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetWidth > 0 || el.offsetHeight > 0) : [];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (f.length === 0) {
        e.preventDefault();
        node?.focus();
        return;
      }
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !node?.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !node?.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (restoreTo && document.contains(restoreTo)) restoreTo.focus?.();
    };
  }, [onClose]);

  const notified = input.notified ?? [];
  const savedTo = input.savedTo ?? [];
  // Long lists (e.g. a message to a whole group) collapse so "Saved to" stays in view.
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? notified : notified.slice(0, COLLAPSE_AFTER);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-[#061F11]/55 motion-safe:animate-[submit-fade_180ms_ease-out]"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={input.summary ? descId : undefined}
        tabIndex={-1}
        className="surface-light relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-[0_1px_2px_rgba(8,37,24,0.04),0_24px_48px_-24px_rgba(8,37,24,0.6)] focus:outline-none sm:rounded-2xl motion-safe:animate-[submit-in_200ms_ease-out]"
      >
        {/* Forest chrome band — identity + the confirmation itself. */}
        <div className="bg-forest-grad px-5 pb-5 pt-5 text-[#EEF4F0]">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-[#A7BDB0]">
              <Icon d={<path d="M20 6L9 17l-5-5" />} className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-[0.18em] text-[#A7BDB0]">{input.eyebrow ?? "Submitted"}</p>
              <h2 id={titleId} className="mt-0.5 text-xl font-light leading-snug tracking-[-0.01em]">
                {input.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#A7BDB0] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <Icon d={<path d="M6 6l12 12M18 6L6 18" />} />
            </button>
          </div>
          {input.summary ? (
            <p id={descId} className="mt-3 text-sm font-light leading-relaxed text-[#EEF4F0]/90">
              {input.summary}
            </p>
          ) : null}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-ink">
          <section aria-label="Who was notified">
            <h3 className="text-[11px] uppercase tracking-[0.18em] text-muted">
              Notified{notified.length > 1 ? ` · ${notified.length}` : ""}
            </h3>
            {notified.length ? (
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                {shown.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
                      <Icon d={<><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4" /></>} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{p.name}</p>
                      {p.role ? <p className="truncate text-xs text-muted">{p.role}</p> : null}
                    </div>
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      {(p.channels ?? []).map((c) => (
                        <span key={c} className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] text-brand-700">
                          {CHANNEL_LABEL[c] ?? c}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">No one else was notified.</p>
            )}
            {notified.length > COLLAPSE_AFTER ? (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                aria-expanded={showAll}
                className="mt-2 min-h-11 text-sm text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-600"
              >
                {showAll ? "Show fewer" : `Show all ${notified.length}`}
              </button>
            ) : null}
          </section>

          {savedTo.length ? (
            <section aria-label="Where it was saved">
              <h3 className="text-[11px] uppercase tracking-[0.18em] text-muted">Saved to</h3>
              <ul className="mt-2 space-y-1.5">
                {savedTo.map((s, i) => (
                  <li key={`${s.label}-${i}`} className="flex items-start gap-2.5 text-sm">
                    <span className="mt-0.5 text-brand-600">
                      <Icon d={<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />} className="h-4 w-4" />
                    </span>
                    {s.href ? (
                      <Link href={s.href} onClick={onClose} className="text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-600">
                        {s.label}
                      </Link>
                    ) : (
                      <span>{s.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {input.note ? <p className="border-l-[3px] border-brand-600 pl-3 text-sm text-muted">{input.note}</p> : null}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">
          {input.next ? (
            <>
              <button type="button" onClick={onClose} className={`${btn.secondary} min-h-11`}>
                Done
              </button>
              <Link
                ref={primaryRef as React.RefObject<HTMLAnchorElement>}
                href={input.next.href}
                onClick={onClose}
                className={`${btn.primary} min-h-11`}
              >
                {input.next.label}
              </Link>
            </>
          ) : (
            <button
              ref={primaryRef as React.RefObject<HTMLButtonElement>}
              type="button"
              onClick={onClose}
              className={`${btn.primary} min-h-11 sm:min-w-28`}
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Mount once near the root of a client tree (AppShell does this for the app). */
export function SubmitConfirmationProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<SubmitConfirmationInput | null>(null);
  const resolver = useRef<(() => void) | null>(null);

  const close = useCallback(() => {
    setCurrent(null);
    const r = resolver.current;
    resolver.current = null;
    r?.();
  }, []);

  const confirmSubmitted = useCallback((input: SubmitConfirmationInput) => {
    // A newer confirmation replaces an open one; settle the older promise first.
    resolver.current?.();
    return new Promise<void>((resolve) => {
      resolver.current = resolve;
      setCurrent(input);
    });
  }, []);

  const value = useMemo(() => ({ confirmSubmitted }), [confirmSubmitted]);

  return (
    <SubmitConfirmationContext.Provider value={value}>
      {children}
      {current ? <Dialog input={current} onClose={close} /> : null}
    </SubmitConfirmationContext.Provider>
  );
}

/**
 * Access `confirmSubmitted`. Outside a provider it degrades to a no-op that
 * resolves immediately, so a form never breaks if it's rendered somewhere
 * without the provider.
 */
export function useSubmitConfirmation(): Ctx {
  const ctx = useContext(SubmitConfirmationContext);
  return ctx ?? NOOP;
}

const NOOP: Ctx = { confirmSubmitted: () => Promise.resolve() };
