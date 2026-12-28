"use client";

import { useState } from "react";
import { btn } from "@/components/ui";

const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder-white/40 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30";

export default function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Sign in failed.");
        setBusy(false);
        return;
      }
      // Full-page navigation (NOT router.push) so no stale client Router Cache
      // from a previously signed-in account can render — that was causing the
      // wrong "Welcome <name>" when switching accounts in one browser.
      window.location.assign(typeof data.redirect === "string" ? data.redirect : "/dashboard");
    } catch {
      setError("Network error. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm">
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block text-xs text-mint mb-1.5">Email</label>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs text-mint mb-1.5">Password</label>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className={inputCls}
          />
        </div>
        {error ? (
          <p className="text-sm text-red-300" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className={`${btn.primary} w-full`}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <a href="/forgot-password" className="mt-4 inline-block text-xs text-mint/80 underline underline-offset-2">Forgot password?</a>
    </div>
  );
}
