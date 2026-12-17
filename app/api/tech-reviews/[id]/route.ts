import { NextResponse } from "next/server";
import { getSessionUser, isBoardObserver } from "@/lib/auth";
import { saveReview, approveReview, acknowledgeReview, reopenReview, type SavePatch } from "@/lib/tech-review";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

// Annual technician review actions. The KPI numbers are never accepted here —
// only the manager's inputs (targets, exclusions, speeding check, ratings,
// comments), approval, the technician's acknowledgment, and a super-admin reopen.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || isBoardObserver(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "";
  const res =
    action === "save" ? await saveReview(id, user, (body?.patch ?? {}) as SavePatch)
    : action === "approve" ? await approveReview(id, user, String(body?.signedName ?? ""))
    : action === "acknowledge" ? await acknowledgeReview(id, user, String(body?.signedName ?? ""))
    : action === "reopen" ? await reopenReview(id, user, String(body?.reason ?? ""))
    : { ok: false as const, error: "Unknown action" };
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
  // Approve / acknowledge return a submit receipt for the confirmation dialog:
  // who the lib actually notified, and where the signed review is filed.
  if (action === "approve" || action === "acknowledge") {
    const r = await prisma.techReview.findUnique({ where: { id }, select: { year: true, technicianName: true } });
    const notified = "notified" in res ? res.notified : [];
    const savedTo = r ? [{ label: `Annual technician reviews · ${r.year} · ${r.technicianName}`, href: `/reviews/technician/${id}` }] : [];
    return NextResponse.json({ ok: true, notified, savedTo });
  }
  return NextResponse.json({ ok: true });
}
