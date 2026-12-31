import { fail } from "@/lib/http";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canSuperviseEmployee } from "@/lib/supervision";
import { signatureRoles } from "@/lib/personnel";

export const runtime = "nodejs";
export const maxDuration = 20;

const str = (v: unknown) => { const s = typeof v === "string" ? v.trim() : ""; return s === "" ? null : s; };

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const recordId = str(body?.recordId);
  const role = str(body?.role);
  const signerName = str(body?.signerName);
  if (!recordId || !role || !signerName)
    return NextResponse.json({ error: "Name is required to sign." }, { status: 400 });

  const record = await prisma.personnelRecord.findUnique({ where: { id: recordId }, include: { employee: { select: { id: true, branch: true } } } });
  if (!record) return NextResponse.json({ error: "Record not found." }, { status: 404 });
  if (!(await canSuperviseEmployee(user, record.employee)))
    return NextResponse.json({ error: "Not on your team." }, { status: 403 });

  const roleDef = signatureRoles(record.type).find((r) => r.key === role);
  if (!roleDef) return NextResponse.json({ error: "Invalid signature role." }, { status: 400 });

  try {
    // One signature per role (except witness, which allows multiple).
    if (role !== "witness") await prisma.personnelSignature.deleteMany({ where: { recordId, role } });
    await prisma.personnelSignature.create({
      data: { recordId, role, signerName, statement: roleDef.statement, signedByUserId: user.id },
    });
    // If a remote link was out for this role, mark it done so reminders stop.
    await prisma.signatureRequest.updateMany({ where: { recordId, role, signedAt: null }, data: { signedAt: new Date(), signerName } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
