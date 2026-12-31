import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isBoardObserver } from "@/lib/auth";
import { readReorderFeedback, REORDER_FEEDBACK_KEY } from "@/lib/reorder";

export const runtime = "nodejs";

// POST { productId, warehouseId, action: "not_needed" | "undo", note? } — a manager or
// admin marks a reorder suggestion "Not needed here" (hidden 90 days at that warehouse,
// and fed to the nightly Claude review so it learns the branch's patterns), or undoes it.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isBoardObserver(user)) return NextResponse.json({ error: "Read-only access." }, { status: 403 });
  if (user.role !== "admin" && user.role !== "manager") return NextResponse.json({ error: "Managers and admins only." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const productId = String(body?.productId ?? ""), warehouseId = String(body?.warehouseId ?? "");
  if (!productId || !warehouseId) return NextResponse.json({ error: "Missing item." }, { status: 400 });
  const key = `${productId}:${warehouseId}`;
  const fb = await readReorderFeedback();
  if (body?.action === "undo") delete fb[key];
  else {
    fb[key] = { by: user.name, at: new Date().toISOString(), ...(body?.note ? { note: String(body.note).slice(0, 140) } : {}) };
    await prisma.alert.updateMany({ where: { dedupeKey: `low_stock:${productId}:${warehouseId}`, status: "open" }, data: { status: "dismissed" } });
  }
  const value = JSON.stringify(fb);
  await prisma.setting.upsert({ where: { key: REORDER_FEEDBACK_KEY }, update: { value }, create: { key: REORDER_FEEDBACK_KEY, value } });
  return NextResponse.json({ ok: true });
}
