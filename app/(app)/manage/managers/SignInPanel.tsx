"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui";

// Super-admin sign-in controls (COO 2026-12-28): who can sign in, who still needs to
// set a password, lockouts — and one-time set/reset links instead of shared passwords.
export type SignInRow = {
  id: string; name: string; email: string; level: string; branch: string | null; active: boolean;
  status: "own" | "shared" | "not_set" | "inactive";
  locked: boolean; lastLoginAt: string | null; linkExpiresAt: string | null; hasProfile: boolean;
};
export type SignInEvent = { at: string; who: string | null; by: string | null; action: string; detail: string | null };

const STATUS: Record<SignInRow["status"], { label: string; cls: string }> = {
  own: { label: "Own password", cls: "bg-brand-100 text-brand-800" },
  shared: { label: "Old shared password", cls: "bg-red-100 text-red-800" },
  not_set: { label: "Hasn't chosen own yet", cls: "bg-amber-100 text-amber-900" },
  inactive: { label: "Deactivated", cls: "bg-slate-100 text-slate-500" },
};
const ACTION_LABEL: Record<string, string> = {
  setup_link_sent: "Setup link emailed", reset_link_sent: "Reset link emailed", link_copied: "Link copied",
  password_set_by_user: "Set their own password", temp_password_set: "Temporary password set", unlocked: "Unlocked",
  locked: "Locked (wrong passwords)", signed_out_everywhere: "Signed out everywhere", email_changed: "Email changed",
  deactivated: "Deactivated", reactivated: "Reactivated", login_created: "Login created", shared_password_retired: "Shared password turned off",
  sales_links_sent: "Sales team links sent", sales_links_not_sent: "Sales team links NOT sent", sales_links_already_sent: "Sales team links already sent",
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : "—");

type Advisor = { name: string; status: string; email?: string; detail?: string; profileEmail?: string };
const ADVISOR_NOTE: Record<string, string> = {
  ok: "login ready at the Service Advisor level", created: "login created at the Service Advisor level", updated: "login set to the Service Advisor level",
  no_profile: "NO employee profile found — add them under People, then redeploy", no_email: "profile has NO company email — add it on their profile",
  email_taken: "their email already belongs to another login — check Users & Access", kept_higher_level: "already has a higher access level (left as is)",
};

export type NoLogin = { id: string; name: string; email: string | null; suggested?: string | null; branch: string | null; title: string | null; status: string };
const LEVEL_OPTIONS: [string, string][] = [["sales", "Service Advisor"], ["technician", "Technician"], ["csr", "CSR"], ["manager", "Branch Manager"], ["sales_director", "Sales Director"], ["admin", "Admin"]];
const guessLevel = (t: string | null) => (/advisor|sales/i.test(t ?? "") ? "sales" : /csr|customer service/i.test(t ?? "") ? "csr" : /manager/i.test(t ?? "") ? "manager" : "technician");

export type SalesSend = { status: string; at: string; followup?: boolean; skipped?: string[]; steps?: { step: string; ok: boolean; detail?: string }[]; sent?: { name: string; email: string; purpose: string; status: string; at: string }[] };

export default function SignInPanel({ rows, events, advisors = [], salesSends = [], noLogin = [] }: { rows: SignInRow[]; events: SignInEvent[]; advisors?: Advisor[]; salesSends?: SalesSend[]; noLogin?: NoLogin[] }) {
  const [nlQ, setNlQ] = useState("");
  const [creating, setCreating] = useState<{ id: string; name: string; email: string; level: string; suggested?: boolean } | null>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "attention">("attention");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState<{ name: string; url: string } | null>(null);
  const [emailFor, setEmailFor] = useState<SignInRow | null>(null);
  const [newEmail, setNewEmail] = useState("");

  const shared = rows.filter((r) => r.active && r.status === "shared").length;
  const counts = useMemo(() => ({
    own: rows.filter((r) => r.status === "own").length, notSet: rows.filter((r) => r.status === "not_set").length,
    locked: rows.filter((r) => r.locked).length,
  }), [rows]);
  const needs = (r: SignInRow) => r.active && (r.status !== "own" || r.locked);
  const visible = rows.filter((r) => (filter === "all" || needs(r)) && (!q || `${r.name} ${r.email}`.toLowerCase().includes(q.toLowerCase())));

  async function act(body: Record<string, unknown>, key: string, done: (d: Record<string, unknown>) => string) {
    setBusy(key); setMsg(null);
    const res = await fetch("/api/manage/logins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (!res || !res.ok) { setMsg({ ok: false, text: d.error ?? "That didn't work." }); return null; }
    setMsg({ ok: true, text: done(d) });
    router.refresh();
    return d;
  }
  const emailNote = (s: unknown) => (s === "sent" ? "" : s === "skipped_no_provider" ? " Email isn't configured, so nothing was sent — use Copy link instead." : ` Email status: ${String(s)} — use Copy link if it doesn't arrive.`);

  return (
    <Card className="mb-6 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Sign-ins &amp; passwords</h2>
          <p className="text-xs text-muted">Super admins only. Nobody ever sees a password: people set their own from a one-time link (72 hours), or use “Forgot password?” on the sign-in page.</p>
        </div>
        <div className="flex gap-3 text-xs text-muted">
          <span><b className="text-ink">{counts.own}</b> own password</span>
          <span><b className="text-ink">{counts.notSet}</b> still to choose</span>
          <span><b className="text-ink">{shared}</b> old shared</span>
          <span><b className="text-ink">{counts.locked}</b> locked</span>
        </div>
      </div>

      {advisors.length ? (
        <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3 text-xs">
          <p className="font-medium text-ink">Service advisor rollout</p>
          <ul className="mt-1 space-y-0.5">
            {advisors.map((a) => (
              <li key={a.name} className={["ok", "created", "updated", "kept_higher_level"].includes(a.status) ? "" : "text-red-700"}>
                <b>{a.name}</b>{a.email ? ` (${a.email})` : ""} — {ADVISOR_NOTE[a.status] ?? a.status}{a.profileEmail === "added" ? " · company email added to profile" : a.profileEmail === "was_there" ? " · profile email was already there" : a.profileEmail === "taken" ? " · email NOT added: another profile already has it" : ""}
              </li>
            ))}
          </ul>
          {salesSends.map((ss, i) => (
            <div key={i} className="mt-2 border-t border-line pt-2">
              <p className="font-medium text-ink">{ss.followup ? "Follow-up" : "8 PM"} sales team set-password emails ({when(ss.at)}): {ss.status === "sent" ? "sent" : ss.status === "running" ? "in progress" : ss.status === "partly_sent" ? "partly sent" : ss.status === "already_sent" ? "nothing left to send" : "NOT sent — a check failed"}</p>
              {ss.skipped?.length ? <p className="text-muted">Already sent earlier: {ss.skipped.join(", ")}</p> : null}
              {(ss.sent ?? []).map((x) => <p key={x.name}>{x.name} ({x.email}) — {x.purpose} link, {x.status} {when(x.at)}</p>)}
              {(ss.steps ?? []).filter((x) => !x.ok).map((x) => <p key={x.step} className="text-red-700">Failed: {x.step}{x.detail ? ` (${x.detail})` : ""}</p>)}
              {ss.steps?.length ? <p className="text-muted">Live sign-in self-test: {ss.steps.filter((x) => x.ok).length}/{ss.steps.length} checks passed.</p> : null}
            </div>
          ))}
          <p className="mt-1 text-muted">To send a link yourself, use “Email setup link” on their rows below (switch the filter to Everyone if needed).</p>
        </div>
      ) : null}

      {shared > 0 ? (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p><b>{shared}</b> active login{shared === 1 ? " is" : "s are"} still on the old shared password. Anyone who knows the address could sign in as them (they&apos;d be forced to change it, but it would be the wrong person).</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button disabled={!!busy} className={btn.secondary} onClick={() => { if (confirm(`Email a setup link to all ${shared} people still on the shared password?`)) void act({ action: "sendSetupToShared" }, "bulk", (d) => `Setup links: ${JSON.stringify(d.results ?? {})} of ${d.total}.`); }}>Email each a setup link</button>
            <button disabled={!!busy} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100" onClick={() => { if (confirm(`Turn the shared password OFF for ${shared} login(s)? They'll need their setup link or “Forgot password?” to get in.`)) void act({ action: "retireShared" }, "retire", (d) => `Shared password turned off for ${d.total} login(s).`); }}>Turn the shared password off</button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" className="w-56 rounded-lg border border-line px-3 py-1.5 text-sm" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as "all" | "attention")} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">
          <option value="attention">Needs attention</option>
          <option value="all">Everyone</option>
        </select>
      </div>
      {msg ? <p className={`mt-2 text-sm ${msg.ok ? "text-brand-700" : "text-red-600"}`}>{msg.text}</p> : null}
      {copied ? (
        <div className="mt-2 rounded-lg border border-line bg-surface-2 p-3 text-xs">
          <p className="font-medium">One-time link for {copied.name} (copied — works once, for 72 hours):</p>
          <p className="mt-1 break-all font-mono">{copied.url}</p>
        </div>
      ) : null}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-2 py-2 font-medium">Person</th>
              <th className="px-2 py-2 font-medium">Access</th>
              <th className="px-2 py-2 font-medium">Password</th>
              <th className="px-2 py-2 font-medium">Last sign-in</th>
              <th className="px-2 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? <tr><td colSpan={5} className="px-2 py-4 text-center text-xs text-muted">Nobody needs attention.</td></tr> : null}
            {visible.map((r) => {
              const setup = r.status === "not_set" || r.status === "shared";
              return (
                <tr key={r.id} className={`border-b border-line last:border-0 ${r.active ? "" : "opacity-50"}`}>
                  <td className="px-2 py-2"><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.email}</div></td>
                  <td className="px-2 py-2 text-xs">{r.level}{r.branch ? ` · ${r.branch}` : ""}</td>
                  <td className="px-2 py-2 text-xs">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                    {r.locked ? <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">Locked</span> : null}
                    {r.linkExpiresAt ? <div className="mt-1 text-muted">Link out · expires {when(r.linkExpiresAt)}</div> : null}
                  </td>
                  <td className="px-2 py-2 text-xs">{when(r.lastLoginAt)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs">
                    {r.active ? (
                      <>
                        <button disabled={!!busy} className="font-medium text-brand-700 hover:underline" onClick={() => act({ action: "sendLink", id: r.id, purpose: setup ? "setup" : "reset" }, r.id, (d) => `${setup ? "Setup" : "Reset"} link emailed to ${d.email}.${emailNote(d.emailStatus)}`)}>{setup ? "Email setup link" : "Email reset link"}</button>
                        <span className="px-1 text-line">·</span>
                        <button disabled={!!busy} className="font-medium text-brand-700 hover:underline" onClick={async () => {
                          const d = await act({ action: "copyLink", id: r.id, purpose: setup ? "setup" : "reset" }, r.id, () => `Link created for ${r.name}.`);
                          if (d?.url) { setCopied({ name: r.name, url: String(d.url) }); navigator.clipboard?.writeText(String(d.url)).catch(() => {}); }
                        }}>Copy link</button>
                        {r.locked ? (<><span className="px-1 text-line">·</span><button disabled={!!busy} className="font-medium text-brand-700 hover:underline" onClick={() => act({ action: "unlock", id: r.id }, r.id, () => `${r.name} unlocked.`)}>Unlock</button></>) : null}
                        <span className="px-1 text-line">·</span>
                        <button disabled={!!busy} className="font-medium text-brand-700 hover:underline" onClick={() => { setEmailFor(r); setNewEmail(r.email); }}>Change email</button>
                        <span className="px-1 text-line">·</span>
                        <button disabled={!!busy} className="font-medium text-brand-700 hover:underline" onClick={() => act({ action: "signOut", id: r.id }, r.id, (d) => `${r.name} signed out of ${d.sessions} device(s).`)}>Sign out everywhere</button>
                      </>
                    ) : <span className="text-muted">Reactivate below to manage</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <details className="mt-3" open={noLogin.length > 0}>
        <summary className={`cursor-pointer text-xs font-medium ${noLogin.length ? "text-red-700" : "text-muted"}`}>People without a sign-in ({noLogin.length}){noLogin.length ? " — every current employee should have one. Most are missing a company email on their profile; add it here and their login is created." : " — everyone with a profile can sign in."}</summary>
        <input value={nlQ} onChange={(e) => setNlQ(e.target.value)} placeholder="Search name" className="mt-2 w-56 rounded-lg border border-line px-3 py-1.5 text-sm" />
        <ul className="mt-2 divide-y divide-line text-sm">
          {noLogin.filter((n) => !nlQ || n.name.toLowerCase().includes(nlQ.toLowerCase())).slice(0, 60).map((n) => (
            <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span><b>{n.name}</b> <span className="text-xs text-muted">{[n.title, n.branch, n.email ?? "no email on profile", n.status !== "active" ? `profile ${n.status}` : ""].filter(Boolean).join(" · ")}</span></span>
              <button disabled={!!busy} className="text-xs font-medium text-brand-700 hover:underline" onClick={() => setCreating({ id: n.id, name: n.name, email: n.email ?? n.suggested ?? "", level: guessLevel(n.title), suggested: !n.email && !!n.suggested })}>Create login</button>
            </li>
          ))}
        </ul>
      </details>

      {creating ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="surface-light w-full space-y-3 rounded-t-2xl p-5 sm:max-w-md sm:rounded-2xl">
            <h3 className="text-lg font-semibold">Create login for {creating.name}</h3>
            <label className="block text-sm font-medium">Company email{creating.suggested ? <span className="ml-1 font-normal text-amber-700">(suggested from their name — check it before saving)</span> : null}
              <input type="email" value={creating.email} onChange={(e) => setCreating({ ...creating, email: e.target.value })} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block text-sm font-medium">Access level
              <select value={creating.level} onChange={(e) => setCreating({ ...creating, level: e.target.value })} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                {LEVEL_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <p className="text-xs text-muted">Saves the email on their profile, creates the login, and emails them a one-time setup link (72 hours).</p>
            {msg && !msg.ok ? <p className="text-sm text-red-600">{msg.text}</p> : null}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setCreating(null)} className={btn.secondary}>Cancel</button>
              <button disabled={!!busy} className={`${btn.primary} flex-1`} onClick={async () => {
                const d = await act({ action: "createForEmployee", employeeId: creating.id, email: creating.email, level: creating.level }, creating.id, (x) => `Login created for ${creating.name}; setup link emailed to ${x.email}.${emailNote(x.emailStatus)}`);
                if (d) setCreating(null);
              }}>{busy ? "Creating…" : "Create login + email setup link"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {events.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-muted">Recent sign-in activity</summary>
          <ul className="mt-2 space-y-1 text-xs">
            {events.map((e, i) => (
              <li key={i}><span className="text-muted">{when(e.at)}</span> · {ACTION_LABEL[e.action] ?? e.action}{e.who ? ` — ${e.who}` : ""}{e.by ? ` (by ${e.by})` : ""}{e.detail ? ` · ${e.detail}` : ""}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {emailFor ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="surface-light w-full space-y-3 rounded-t-2xl p-5 sm:max-w-md sm:rounded-2xl">
            <h3 className="text-lg font-semibold">Change sign-in email</h3>
            <p className="text-sm text-muted">{emailFor.name} will sign in with the new address. Any link already sent stops working.</p>
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            <div className="flex gap-2 pt-1">
              <button onClick={() => setEmailFor(null)} className={btn.secondary}>Cancel</button>
              <button disabled={!!busy} className={`${btn.primary} flex-1`} onClick={async () => { const d = await act({ action: "setEmail", id: emailFor.id, email: newEmail }, emailFor.id, () => `${emailFor.name} now signs in with ${newEmail}.`); if (d) setEmailFor(null); }}>Save</button>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
