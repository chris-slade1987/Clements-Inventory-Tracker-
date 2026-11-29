import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { generateAgenda } from "@/lib/sales-agenda";
import { currentWeekKey } from "@/lib/sales-agenda-calc";

export const runtime = "nodejs";
export const maxDuration = 60;

// Thursday 7:00 AM ET weekly Sales Director agenda (Vercel Cron, UTC). Scheduled at
// 11:00 AND 12:00 UTC on Thursdays so one of them lands at 7:00 AM Eastern in both
// EDT and EST; generation only runs once the week's 7:00 AM ET cutoff has passed
// and is idempotent (an existing agenda is left untouched), so the second run —
// and any manual retry — is a safe no-op. Admins can trigger it by hand.
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authed = secret && req.headers.get("authorization") === `Bearer ${secret}`;
  if (!authed) {
    const user = await getSessionUser();
    if (!user || user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const weekKey = currentWeekKey();
  try {
    const r = await generateAgenda(weekKey);
    return NextResponse.json({ ok: true, weekKey, ...r });
  } catch (e) {
    console.error("cron sales-agenda:", e);
    return NextResponse.json({ ok: false, weekKey, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
export async function GET(req: Request) { return run(req); }
export async function POST(req: Request) { return run(req); }
