import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { SL_SELLER_MAP_KEY, slNameKey, reattributeSeller, etMonthKey } from "@/lib/smarterlaunch";
import { rollupSmarterLaunch } from "@/lib/smarterlaunch-rollup";

export const runtime = "nodejs";
export const maxDuration = 60;

// Super admins link a SmarterLaunch seller name (as SmarterLaunch prints `created_by`)
// to an employee profile, so their sales count for the right person — on the
// advisor boards if that person is a service advisor, otherwise under the
// restricted "Other sales". Then the affected months are rebuilt.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !isSuperAdmin(user)) return NextResponse.json({ error: "Super admins only." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const employeeId = typeof body?.employeeId === "string" && body.employeeId ? body.employeeId : null;
  if (!name) return NextResponse.json({ error: "Missing seller name." }, { status: 400 });
  if (employeeId && !(await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true } }))) {
    return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  }
  const s = await prisma.setting.findUnique({ where: { key: SL_SELLER_MAP_KEY } });
  let map: Record<string, string> = {};
  try { map = s?.value ? JSON.parse(s.value) : {}; } catch { map = {}; }
  if (employeeId) map[slNameKey(name)] = employeeId; else delete map[slNameKey(name)];
  await prisma.setting.upsert({ where: { key: SL_SELLER_MAP_KEY }, update: { value: JSON.stringify(map) }, create: { key: SL_SELLER_MAP_KEY, value: JSON.stringify(map) } });

  const updated = await reattributeSeller(name);
  const rows = await prisma.salesLead.findMany({ where: { origin: { in: ["smarterlaunch", "salescenter"] }, sellerName: name }, select: { createdAt: true, sentAt: true, wonAt: true, sourceUpdatedAt: true } });
  const months = new Set<string>();
  for (const r of rows) for (const d of [r.createdAt, r.sentAt, r.wonAt, r.sourceUpdatedAt]) if (d) months.add(etMonthKey(d));
  await rollupSmarterLaunch([...months]);
  return NextResponse.json({ ok: true, updated });
}
