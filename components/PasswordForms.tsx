"use client";

import { useState } from "react";
import { btn } from "@/components/ui";

// Public sign-in helpers (COO 2026-12-28): "Forgot password?" and the one-time
// set/reset link page. Same dark card as the sign-in form.
const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder-white/40 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30";
const card = "rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setDone(d.message ?? "If that email has a Canopy sign-in, a reset link is on its way.");
    setBusy(false);
  }

  if (done) return <div className={card}><p className="text-sm text-white">{done}</p><a href="/login" className="mt-4 inline-block text-sm text-mint underline underline-offset-2">Back to sign in</a></div>;
  return (
    <div className={card}>
      <form onSubmit={onSubmit} className="space-y-4">
        <p className="text-sm text-mint">Enter your work email. We&apos;ll email you a link to choose a new password.</p>
        <div>
          <label className="block text-xs text-mint mb-1.5">Work email</label>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required className={inputCls} />
        </div>
        <button type="submit" disabled={busy} className={`${btn.primary} w-full`}>{busy ? "Sending…" : "Email me a reset link"}</button>
      </form>
      <a href="/login" className="mt-4 inline-block text-xs text-mint/80 underline underline-offset-2">Back to sign in</a>
    </div>
  );
}

export function SetPasswordForm({ token, email, setup }: { token: string; email: string; setup: boolean }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pw !== pw2) return setError("The two passwords don't match.");
    setBusy(true);
    const res = await fetch("/api/auth/set-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: pw }) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) { setError(d.error ?? "Could not set your password."); setBusy(false); return; }
    window.location.assign(typeof d.redirect === "string" ? d.redirect : "/");
  }

  return (
    <div className={card}>
      <form onSubmit={onSubmit} className="space-y-4">
        <p className="text-sm text-mint">
          {setup ? "Welcome! Choose a password to finish setting up your sign-in for" : "Choose a new password for"} <span className="font-medium text-white">{email}</span>.
        </p>
        {/* Hidden username field so password managers save the pair correctly. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <div>
          <label className="block text-xs text-mint mb-1.5">New password</label>
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={10} className={inputCls} />
          <p className="mt-1 text-[11px] text-mint/70">At least 10 characters. A short phrase works well, e.g. three words and a number.</p>
        </div>
        <div>
          <label className="block text-xs text-mint mb-1.5">Type it again</label>
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required className={inputCls} />
        </div>
        {error ? <p className="text-sm text-red-300" role="alert">{error}</p> : null}
        <button type="submit" disabled={busy} className={`${btn.primary} w-full`}>{busy ? "Saving…" : setup ? "Set password and sign in" : "Save and sign in"}</button>
      </form>
    </div>
  );
}
