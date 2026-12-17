"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui";
import Glyph from "@/components/Glyph";
import type { ReviewForm as FormDef, ReviewItem } from "@/lib/review-forms";
import { incompleteQuestionsForRole } from "@/lib/review-forms";
import { useSubmitConfirmation, receiptOf } from "@/components/SubmitConfirmation";

const INCOMPLETE_HINT = "Finish all your questions before you can sign";

type SigState = {
  reviewerSignedName: string | null;
  reviewerSignedAt: string | null;
  employeeSignedName: string | null;
  employeeSignedAt: string | null;
  hrSignedName: string | null;
  hrSignedAt: string | null;
};

const ACK = {
  reviewer: "I certify that I conducted this review with the employee and that the responses recorded are accurate to the best of my knowledge.",
  employee: "I acknowledge that I participated in this review and that it was discussed with me. My signature indicates receipt and participation, not necessarily agreement.",
  hr: "Reviewed and approved by Human Resources. This review is complete and filed to the employee's personnel record.",
};

export default function ReviewForm({
  reviewId,
  form,
  initialResponses,
  employeeName,
  reviewerName,
  status,
  sig,
  canEdit,
  canSignReviewer,
  canSignEmployee,
  canApproveHr,
  canReset,
  canResend,
}: {
  reviewId: string;
  form: FormDef;
  initialResponses: Record<string, string>;
  employeeName: string;
  reviewerName: string | null;
  status: string;
  sig: SigState;
  canEdit: boolean;
  canSignReviewer: boolean;
  canSignEmployee: boolean;
  canApproveHr: boolean;
  canReset: boolean;
  canResend: boolean;
}) {
  const router = useRouter();
  const [r, setR] = useState<Record<string, string>>(initialResponses ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (key: string, v: string) => { setR((s) => ({ ...s, [key]: v })); setSaved(false); };

  const answered = useMemo(() => {
    const items = form.sections.flatMap((s) => s.items);
    return items.filter((it) => (r[it.key] ?? "").trim()).length;
  }, [r, form]);
  const totalItems = form.sections.flatMap((s) => s.items).length;

  // The same completeness rule the server enforces, so the Sign control's enabled
  // state matches exactly whether a sign would be accepted.
  const reviewerIncomplete = useMemo(() => incompleteQuestionsForRole(form, r, "reviewer").length > 0, [form, r]);
  const employeeIncomplete = useMemo(() => incompleteQuestionsForRole(form, r, "employee").length > 0, [form, r]);

  // Persist the current answers (no refresh). Returned to the Sign flow so a
  // reviewer/HR signer's unsaved edits are written before the server completeness
  // check runs — otherwise they could pass the local gate but be rejected server-
  // side on stale responses.
  async function persist(): Promise<boolean> {
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", reviewId, responses: r, overallRating: r.overall_rating ?? null, nextSteps: r.next_steps ?? null }),
    });
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d.error ?? "Save failed."); return false; }
    return true;
  }

  async function save() {
    setBusy(true); setError(null);
    const ok = await persist();
    setBusy(false);
    if (!ok) return;
    setSaved(true); router.refresh();
  }

  return (
    <div className="space-y-4 max-w-3xl pb-28">
      {form.sections.map((section) => (
        <div key={section.title} className="space-y-2">
          <div className="flex items-baseline gap-2 pt-1">
            <h3 className="text-sm font-semibold text-ink">{section.title}</h3>
          </div>
          {section.items.map((it) => (
            <ItemRow key={it.key} it={it} value={r[it.key] ?? ""} onChange={(v) => set(it.key, v)} readOnly={!canEdit} />
          ))}
        </div>
      ))}

      {/* Signatures */}
      <Card className="p-4">
        <div className="text-sm font-medium text-ink mb-1">Signatures</div>
        <p className="text-xs text-muted mb-3">Three signatures finalize this review: the reviewer, the employee, then HR approval.</p>
        <div className="space-y-2">
          <SignRow label={`Reviewer${reviewerName ? ` · ${reviewerName}` : ""}`} name={sig.reviewerSignedName} at={sig.reviewerSignedAt}
            canSign={canSignReviewer} canReset={canReset} reviewId={reviewId} role="reviewer" statement={ACK.reviewer} defaultName={reviewerName ?? ""} onDone={() => router.refresh()}
            incomplete={reviewerIncomplete} incompleteHint={INCOMPLETE_HINT} onBeforeSign={canEdit ? persist : undefined} />
          <SignRow label={`Employee · ${employeeName}`} name={sig.employeeSignedName} at={sig.employeeSignedAt}
            canSign={canSignEmployee} canReset={canReset} reviewId={reviewId} role="employee" statement={ACK.employee} defaultName={employeeName} onDone={() => router.refresh()}
            incomplete={employeeIncomplete} incompleteHint={INCOMPLETE_HINT} onBeforeSign={canEdit ? persist : undefined} />
          <SignRow label="HR final approval" name={sig.hrSignedName} at={sig.hrSignedAt}
            canSign={canApproveHr} canReset={canReset} locked={!sig.reviewerSignedAt || !sig.employeeSignedAt} lockedHint="Awaiting reviewer & employee signatures"
            reviewId={reviewId} role="hr" statement={ACK.hr} defaultName="" onDone={() => router.refresh()} />
        </div>

        {canReset || canResend ? <HrTools reviewId={reviewId} status={status} canReset={canReset} canResend={canResend} onDone={() => router.refresh()} /> : null}
      </Card>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {/* Sticky save bar (reviewer/HR while editing) */}
      {canEdit ? (
        <div className="save-bar-fixed fixed bottom-0 inset-x-0 sm:left-60 border-t border-line bg-surface/95 backdrop-blur px-4 py-3 z-20">
          <div className="save-bar-row max-w-3xl mx-auto">
            <div className="text-sm">
              <div className="font-semibold tabular-nums">{answered}/{totalItems} answered</div>
              <div className="text-xs text-muted capitalize">{status.replace(/_/g, " ")}</div>
            </div>
            <button onClick={save} disabled={busy} className={`${btn.primary} inline-flex items-center gap-1.5`}>{busy ? "Saving…" : saved ? (<><Glyph name="check" className="h-4 w-4" />Saved</>) : "Save review"}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ItemRow({ it, value, onChange, readOnly }: { it: ReviewItem; value: string; onChange: (v: string) => void; readOnly: boolean }) {
  const whoTag = it.who === "employee" ? "Employee" : "Reviewer";
  return (
    <Card className="p-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 text-sm text-ink">
          {it.label}
          <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 align-middle">{whoTag}</span>
          {it.added ? <span className="ml-1 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-600 align-middle">added</span> : null}
        </div>
        {(it.type === "yesno" || it.type === "choice") ? (
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
            {(it.type === "yesno" ? ["Yes", "No"] : it.options ?? []).map((opt) => {
              const sel = value === opt;
              return (
                <button key={opt} type="button" disabled={readOnly} onClick={() => onChange(opt)}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:opacity-100 ${sel ? "bg-emerald-grad text-white shadow" : readOnly ? "text-slate-400" : "text-slate-600 hover:text-slate-900"}`}>
                  {opt}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      {it.type === "text" ? (
        readOnly
          ? <p className="mt-2 text-sm text-muted whitespace-pre-line">{value || "—"}</p>
          : <input value={value} onChange={(e) => onChange(e.target.value)} className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
      ) : null}
      {it.type === "number" ? (
        readOnly
          ? <p className="mt-2 text-sm text-muted whitespace-pre-line">{value || "—"}</p>
          : <input type="number" inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
      ) : null}
      {it.type === "textarea" ? (
        readOnly
          ? <p className="mt-2 text-sm text-muted whitespace-pre-line">{value || "—"}</p>
          : <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={2} className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
      ) : null}
    </Card>
  );
}

function SignRow({
  label, name, at, canSign, canReset, locked, lockedHint, reviewId, role, statement, defaultName, onDone,
  incomplete, incompleteHint, onBeforeSign,
}: {
  label: string; name: string | null; at: string | null; canSign: boolean; canReset?: boolean; locked?: boolean; lockedHint?: string;
  reviewId: string; role: string; statement: string; defaultName: string; onDone: () => void;
  /** This role still has unanswered questions — the Sign control is disabled. */
  incomplete?: boolean; incompleteHint?: string;
  /** Persist in-progress answers before signing (for a signer who can also edit). */
  onBeforeSign?: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [nm, setNm] = useState(defaultName);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirmSubmitted } = useSubmitConfirmation();

  async function sign() {
    if (!nm.trim()) return setError("Type your full name to sign.");
    if (!ack) return setError("Confirm the acknowledgment to sign.");
    setBusy(true); setError(null);
    if (onBeforeSign) {
      const ok = await onBeforeSign();
      if (!ok) { setBusy(false); return setError("Couldn't save your answers — try again before signing."); }
    }
    const res = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sign", reviewId, role, signerName: nm, agree: true }) });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setError(d.error ?? "Sign failed.");
    setOpen(false); setAck(false);
    confirmSubmitted({
      eyebrow: "Signed",
      title: role === "hr" ? "Review approved and completed" : role === "reviewer" ? "Review signed" : "Signature recorded",
      summary:
        role === "hr" ? "HR final approval is recorded. The review is complete and filed."
        : role === "reviewer" ? "Your reviewer signature is recorded. It now goes to the employee to sign."
        : "The employee signature is recorded.",
      ...receiptOf(d),
    });
    onDone();
  }

  async function reset() {
    if (!confirm(`Reset the ${role} signature? They'll need to sign again.`)) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset_signature", reviewId, role }) });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setError(d.error ?? "Reset failed.");
    confirmSubmitted({ eyebrow: "Updated", title: "Signature reset", summary: `The ${role} signature was cleared and they've been asked to sign again.`, ...receiptOf(d) });
    onDone();
  }

  return (
    <div className="text-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="w-44 shrink-0 text-muted">{label}</span>
        {name && at ? (
          <span className="flex-1 flex items-center gap-2 text-ink"><Glyph name="check" className="h-4 w-4 text-emerald-600" /> {name} <span className="text-xs text-muted">· {new Date(at).toLocaleDateString()}</span>
            {canReset ? <button onClick={reset} disabled={busy} className="text-xs font-medium text-red-600 hover:underline">Reset</button> : null}
          </span>
        ) : locked ? (
          <span className="flex-1 text-xs text-muted italic">{lockedHint ?? "Not yet available"}</span>
        ) : canSign && incomplete ? (
          <span className="flex-1 text-xs text-amber-700 italic">{incompleteHint ?? "Finish all your questions before you can sign"}</span>
        ) : canSign ? (
          <button onClick={() => { setOpen(!open); setError(null); }} className="text-xs font-medium text-brand-700 hover:underline">{open ? "Cancel" : "Sign here"}</button>
        ) : (
          <span className="flex-1 text-xs text-muted italic">Awaiting signature</span>
        )}
      </div>
      {open && canSign && !locked && !incomplete ? (
        <div className="mt-1.5 ml-0 sm:ml-44 rounded-lg bg-black/[0.02] p-2 space-y-2">
          <p className="text-[11px] text-muted italic">&ldquo;{statement}&rdquo;</p>
          <input value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Type full name to sign" className="w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
          <label className="flex items-center gap-2 text-xs text-ink"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I have read and agree to the statement above.</label>
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
          <button onClick={sign} disabled={busy} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50">{busy ? "Signing…" : "Apply signature"}</button>
        </div>
      ) : null}
      {error && !open ? <p className="ml-0 sm:ml-44 mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

function HrTools({ reviewId, status, canReset, canResend, onDone }: { reviewId: string; status: string; canReset: boolean; canResend: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const dismissed = status === "dismissed";
  const { confirmSubmitted } = useSubmitConfirmation();

  async function act(action: "reopen" | "recreate" | "dismiss" | "undismiss" | "resend", confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusy(true); setError(null); setNote(null);
    const res = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reviewId }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { return setError(d.error ?? "Failed."); }
    if (action === "resend") {
      setNote(d.emailedTo ? `Sent the sign link to ${d.emailedTo} and their inbox.` : "Sent to their inbox (no email on file).");
      confirmSubmitted({ eyebrow: "Sent", title: "Review resent", summary: "The employee's sign link was sent again. Signatures and status are unchanged.", ...receiptOf(d) });
      return;
    }
    if (action === "reopen" || action === "recreate") {
      confirmSubmitted({
        eyebrow: "Updated",
        title: action === "reopen" ? "Review reopened" : "Review recreated",
        summary: action === "reopen" ? "All signatures were cleared; the answers are kept." : "Signatures and answers were cleared so the review starts fresh.",
        ...receiptOf(d),
      });
    }
    onDone();
  }

  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">{canReset ? "HR tools" : "Review tools"}</div>
      {dismissed ? (
        canReset ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-medium text-muted">Dismissed — bypassed, off the outstanding list</span>
            <button onClick={() => act("undismiss")} disabled={busy} className="text-xs font-medium text-brand-700 hover:underline">Restore review</button>
          </div>
        ) : (
          <span className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-medium text-muted">Dismissed — bypassed</span>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {canResend ? (
            <button onClick={() => act("resend", "Resend this review to the employee so they can review and sign it?")} disabled={busy} className="text-xs font-medium text-brand-700 hover:underline">Resend to employee</button>
          ) : null}
          {canResend && canReset ? <span className="text-muted">·</span> : null}
          {canReset ? (
            <>
              <button onClick={() => act("reopen", "Reopen this review for editing? All signatures are cleared but the answers are kept — the employee and HR are notified of the revision.")} disabled={busy} className="text-xs font-medium text-brand-700 hover:underline">Reopen &amp; clear signatures</button>
              <span className="text-muted">·</span>
              <button onClick={() => act("recreate", "Recreate this review from scratch? All answers AND signatures are cleared — this can't be undone.")} disabled={busy} className="text-xs font-medium text-red-600 hover:underline">Recreate (clear all answers)</button>
              <span className="text-muted">·</span>
              <button onClick={() => act("dismiss", "Dismiss this review? It will be bypassed and drop off the outstanding list. You can restore it later.")} disabled={busy} className="text-xs font-medium text-red-600 hover:underline">Dismiss review</button>
            </>
          ) : null}
        </div>
      )}
      <p className="mt-1 text-[11px] text-muted">
        {dismissed
          ? "This review is bypassed. Restore it to put it back on the outstanding list."
          : canReset
            ? "Resend sends the employee their copy to sign. Reopen keeps the answers and returns the review to editable (employee + HR are re-notified). Recreate wipes it to a blank form. Dismiss bypasses a review that isn't needed."
            : "Resend sends the employee their copy to review and sign."}
      </p>
      {note ? <p className="mt-1 text-xs text-emerald-700">{note}</p> : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
