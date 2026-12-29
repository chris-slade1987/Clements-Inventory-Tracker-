"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui";
import { ACCESS_LEVELS } from "@/lib/access-levels";

const BRANCH_NAMES: Record<string, string> = { vero: "Vero Beach", stuart: "Stuart", orlando: "Orlando", naples: "Naples" };
// Branch shown for a login: its branch first (what branch-locking uses), then its default
// warehouse; "All branches" only for logins with neither (admins / company-wide roles).
const branchOf = (m: { branch?: string | null; warehouseName: string | null }) =>
  (m.branch && (BRANCH_NAMES[m.branch.toLowerCase()] ?? m.branch)) || m.warehouseName || "All branches";
const levelOf = (m: { role: string; accessLevel?: string | null }) =>
  ACCESS_LEVELS.find((l) => l.key === m.accessLevel)?.label ?? m.role;

type Option = { id: string; name: string };
type Manager = {
  id: string;
  name: string;
  email: string;
  role: string;
  warehouseName: string | null;
  branch?: string | null;
  accessLevel?: string | null;
  active: boolean;
  boardObserver: boolean;
};

export default function ManageManagers({
  managers,
  warehouses,
  currentUserId,
  canSetPasswords = false,
}: {
  managers: Manager[];
  warehouses: Option[];
  currentUserId: string;
  canSetPasswords?: boolean;
}) {
  const router = useRouter();
  const [showInactive, setShowInactive] = useState(false);
  const [addForm, setAddForm] = useState<{ name: string; email: string; password: string; role: string; warehouseId: string; boardObserver: boolean } | null>(null);
  const [pwFor, setPwFor] = useState<Manager | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const visible = managers.filter((m) => showInactive || m.active);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/manage/managers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  async function createManager() {
    if (!addForm) return;
    setBusy(true); setError(null);
    const { ok, data } = await post({ action: "create", ...addForm });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Create failed.");
    setAddForm(null);
    setNote(addForm.password ? `Added ${addForm.name} with a temporary password; they'll choose their own at first sign-in.` : `Added ${addForm.name}. A one-time setup link was emailed to ${addForm.email}${data.setupEmail && data.setupEmail !== "sent" ? ` (email status: ${data.setupEmail} — use Copy link above)` : ""}.`);
    router.refresh();
  }

  async function setActive(id: string, active: boolean) {
    const { ok, data } = await post({ action: "setActive", id, active });
    if (!ok) { setNote(null); setError(data.error ?? "Failed."); return; }
    router.refresh();
  }

  async function setBoardObserver(id: string, boardObserver: boolean) {
    const { ok, data } = await post({ action: "setBoardObserver", id, boardObserver });
    if (!ok) { setNote(null); setError(data.error ?? "Failed."); return; }
    setError(null);
    setNote(boardObserver ? "Granted read-only board access." : "Removed board access.");
    router.refresh();
  }

  async function resetPw() {
    if (!pwFor) return;
    setBusy(true); setError(null);
    const { ok, data } = await post({ action: "resetPassword", id: pwFor.id, password });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Failed.");
    setPwFor(null); setPassword("");
    setNote(`Temporary password set for ${pwFor.name}. They're signed out everywhere and must choose their own at next sign-in.`);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button onClick={() => setAddForm({ name: "", email: "", password: "", role: "manager", warehouseId: "", boardObserver: false })} className={btn.primary}>
          + Add manager
        </button>
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
      </div>

      <p className="text-xs text-muted mb-3">
        Managers sign in to the app. Branch controls their default warehouse; choose &ldquo;All branches&rdquo; for someone who works across locations. Admins can manage catalog and people.
      </p>

      {note ? <p className="mb-3 text-sm text-brand-200">{note}</p> : null}
      {error && !addForm && !pwFor ? <p className="mb-3 text-sm text-red-600">{error}</p> : null}

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Access</th>
                <th className="px-3 py-2 font-medium">Branch</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id} className={`border-b border-line last:border-0 ${!m.active ? "opacity-50" : ""}`}>
                  <td className="px-3 py-2 font-medium">
                    {m.name}{m.id === currentUserId ? <span className="ml-1 text-xs text-muted">(you)</span> : null}
                  </td>
                  <td className="px-3 py-2 text-xs">{m.email}</td>
                  <td className="px-3 py-2">
                    {levelOf(m)}
                    {m.boardObserver && m.role !== "admin" ? (
                      <span className="ml-1 inline-block rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700 align-middle">Board observer</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{branchOf(m)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {canSetPasswords ? <button onClick={() => { setPwFor(m); setPassword(""); setError(null); }} className="text-xs font-medium text-brand-700 hover:underline">Set temporary password</button> : null}
                    {m.role !== "admin" ? (
                      <>
                        <span className="text-line px-1">·</span>
                        {m.boardObserver ? (
                          <button onClick={() => setBoardObserver(m.id, false)} className="text-xs font-medium text-red-600 hover:underline">Remove board access</button>
                        ) : (
                          <button onClick={() => setBoardObserver(m.id, true)} className="text-xs font-medium text-brand-700 hover:underline">Make board observer</button>
                        )}
                      </>
                    ) : null}
                    {m.id !== currentUserId ? (
                      <>
                        <span className="text-line px-1">·</span>
                        {m.active ? (
                          <button onClick={() => setActive(m.id, false)} className="text-xs font-medium text-red-600 hover:underline">Deactivate</button>
                        ) : (
                          <button onClick={() => setActive(m.id, true)} className="text-xs font-medium text-brand-700 hover:underline">Reactivate</button>
                        )}
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add manager modal */}
      {addForm ? (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="surface-light w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3">
            <h3 className="text-lg font-semibold">{addForm.boardObserver ? "Add board observer" : "Add manager"}</h3>
            <label className="block text-sm font-medium">Name
              <input value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block text-sm font-medium">Email
              <input type="email" value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            {canSetPasswords ? (
              <label className="block text-sm font-medium">Temporary password <span className="font-normal text-muted">(optional)</span>
                <input value={addForm.password} onChange={(e) => setAddForm({ ...addForm, password: e.target.value })} placeholder="Leave blank to email a setup link" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
            ) : null}
            <p className="text-xs text-muted">Leave the password blank and we&apos;ll email them a one-time link to set their own.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium">Role
                <select value={addForm.role} disabled={addForm.boardObserver} onChange={(e) => setAddForm({ ...addForm, role: e.target.value })} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm bg-surface disabled:opacity-50">
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label className="block text-sm font-medium">Branch
                <select value={addForm.warehouseId} disabled={addForm.boardObserver} onChange={(e) => setAddForm({ ...addForm, warehouseId: e.target.value })} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm bg-surface disabled:opacity-50">
                  <option value="">All branches</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={addForm.boardObserver} onChange={(e) => setAddForm({ ...addForm, boardObserver: e.target.checked })} />
              <span>
                <span className="font-medium">Board observer (read-only)</span>
                <span className="block text-xs text-muted">Sees only the executive views — Board, Management, Sales &amp; Attrition, Compliance. Cannot change anything. Role and branch don&rsquo;t apply.</span>
              </span>
            </label>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <div className="flex gap-2 pt-1">
              <button onClick={() => { setAddForm(null); setError(null); }} className={btn.secondary}>Cancel</button>
              <button onClick={createManager} disabled={busy} className={`${btn.primary} flex-1`}>{busy ? "Saving…" : addForm.boardObserver ? "Add board observer" : "Add manager"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Reset password modal */}
      {pwFor ? (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="surface-light w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3">
            <h3 className="text-lg font-semibold">Set a temporary password</h3>
            <p className="text-sm text-muted">For <span className="font-medium text-ink">{pwFor.name}</span>. They&apos;re signed out everywhere and must choose their own at next sign-in. Usually “Email reset link” above is better — then nobody but them knows it.</p>
            <label className="block text-sm font-medium">Temporary password
              <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="at least 10 characters" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <div className="flex gap-2 pt-1">
              <button onClick={() => { setPwFor(null); setError(null); }} className={btn.secondary}>Cancel</button>
              <button onClick={resetPw} disabled={busy} className={`${btn.primary} flex-1`}>{busy ? "Saving…" : "Set temporary password"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
