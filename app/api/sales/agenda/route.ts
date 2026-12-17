import { NextResponse } from "next/server";
import { getSessionUser, canManageSales, isSuperAdmin, isBoardObserver } from "@/lib/auth";
import {
  generateAgenda, saveTeamNote, saveRepNotes, addCommitment, updateCommitment, submitAgenda, reopenAgenda, markReviewed, AgendaError,
} from "@/lib/sales-agenda";

export const runtime = "nodejs";
export const maxDuration = 60;

// Weekly Sales Director agenda actions. Viewing is canManageSales (admins + the
// Sales Director); Howard (or an admin on his behalf) edits, submits and refreshes;
// super admins (Chris, Julie) mark it reviewed. See lib/sales-agenda.ts.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isBoardObserver(user) || !canManageSales(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");
  const weekKey = String(body?.weekKey ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey)) return NextResponse.json({ error: "Missing week." }, { status: 400 });
  const canEdit = user.accessLevel === "sales_director" || user.role === "admin";
  const name = user.name ?? user.email ?? "Sales Director";
  try {
    switch (action) {
      case "teamNote": if (!canEdit) break; await saveTeamNote(weekKey, body.note); return NextResponse.json({ ok: true });
      case "repNotes": if (!canEdit) break; await saveRepNotes(weekKey, String(body.repId ?? ""), { explanation: body.explanation, decisionNeeded: body.decisionNeeded }); return NextResponse.json({ ok: true });
      case "addCommitment": if (!canEdit) break; { const c = await addCommitment(weekKey, { advisorEmployeeId: body.advisorEmployeeId, action: body.text, owner: body.owner, dueDate: body.dueDate }, name); return NextResponse.json({ ok: true, id: c.id }); }
      case "updateCommitment": if (!canEdit) break; await updateCommitment(weekKey, String(body.id ?? ""), { status: body.status, closeNote: body.closeNote, action: body.text, owner: body.owner, dueDate: body.dueDate }); return NextResponse.json({ ok: true });
      case "refresh": if (!canEdit) break; { const r = await generateAgenda(weekKey, { refresh: true }); return r.skipped ? NextResponse.json({ error: r.skipped }, { status: 409 }) : NextResponse.json({ ok: true }); }
      case "submit": if (!canEdit) break; { const notified = await submitAgenda(weekKey, { id: user.id, name }); return NextResponse.json({ ok: true, notified, savedTo: [{ label: `Weekly sales agenda · ${weekKey}`, href: `/sales/agenda/${weekKey}` }] }); }
      case "reopen": if (!(user.accessLevel === "sales_director" || isSuperAdmin(user))) break; await reopenAgenda(weekKey); return NextResponse.json({ ok: true });
      case "review": if (!isSuperAdmin(user)) break; { const notified = await markReviewed(weekKey, { name }, body.note); return NextResponse.json({ ok: true, notified, savedTo: [{ label: `Weekly sales agenda · ${weekKey}`, href: `/sales/agenda/${weekKey}` }] }); }
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
    return NextResponse.json({ error: "You don't have permission to do that." }, { status: 403 });
  } catch (e) {
    if (e instanceof AgendaError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("sales agenda:", e);
    return NextResponse.json({ error: "Couldn't save — try again." }, { status: 500 });
  }
}
