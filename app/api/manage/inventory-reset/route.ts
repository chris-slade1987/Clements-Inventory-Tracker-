import { NextResponse } from "next/server";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { RESET_SNAPSHOT_KEY, reverseInventoryReset, runInventoryReset1223 } from "@/lib/inventory-reset";

export const runtime = "nodejs";
export const maxDuration = 300;

// 12/23/2026 inventory reset (super admins). GET → the pre-reset balance snapshot CSV.
// POST { action: "run" } → run the one-time reset now (same checks as the hourly cron;
// does nothing if already posted). POST { action: "reverse", confirm: "REVERSE" } →
// equal-and-opposite entries for the whole batch.
export async function GET() {
  const user = await getSessionUser();
  if (!user || !isSuperAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const s = await prisma.setting.findUnique({ where: { key: RESET_SNAPSHOT_KEY } });
  if (!s) return NextResponse.json({ error: "No snapshot saved yet." }, { status: 404 });
  return new NextResponse(s.value, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="balances-before-12-23-2026-reset.csv"' } });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !isSuperAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "run") return NextResponse.json({ ok: true, ...(await runInventoryReset1223()) });
    if (body?.action === "reverse") {
      if (body?.confirm !== "REVERSE") return NextResponse.json({ error: "Type REVERSE to confirm." }, { status: 400 });
      return NextResponse.json({ ok: true, state: await reverseInventoryReset({ id: user.id, name: user.name }) });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
