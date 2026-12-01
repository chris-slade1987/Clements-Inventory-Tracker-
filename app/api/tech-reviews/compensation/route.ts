import { NextResponse } from "next/server";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { parseCompCsv } from "@/lib/tech-review-comp";
import { uploadCompensation } from "@/lib/tech-review";

export const runtime = "nodejs";

// Super admins / HR upload the technicians' year-to-date pay (from the Paychex
// stubs) for the annual reviews. Stored per technician and shown only on that
// person's own review — never in the repo, never on a shared or grouped view.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !(isSuperAdmin(user) || user.hrAccess)) return NextResponse.json({ error: "Super admins and HR only." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const text = typeof body?.csv === "string" ? body.csv : "";
  if (!text.trim()) return NextResponse.json({ error: "Choose the compensation CSV." }, { status: 400 });
  let rows;
  try { rows = parseCompCsv(text); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  if (!rows.length) return NextResponse.json({ error: "No rows found in that file." }, { status: 400 });
  const res = await uploadCompensation(user, rows);
  return NextResponse.json({ ok: true, ...res });
}
