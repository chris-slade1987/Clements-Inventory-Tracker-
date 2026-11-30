import { NextResponse } from "next/server";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { importExpenseFiles, setPayrollOverride } from "@/lib/expenses/store";

export const runtime = "nodejs";
export const maxDuration = 60;

// Expenses (super admins only — COO 2026-11-30). multipart POST: files[] +
// mode=preview|apply → parse, reconcile, (apply) store. JSON POST:
// {action:"override", name, branch} assigns a Paychex employee to a branch.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user)) return NextResponse.json({ error: "Super admins only." }, { status: 403 });
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      const files = await Promise.all(
        form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f)
          .map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      );
      if (files.some((f) => f.bytes.length > 15 * 1024 * 1024)) return NextResponse.json({ error: "Each file must be under 15 MB." }, { status: 400 });
      const apply = form.get("mode") === "apply";
      const r = await importExpenseFiles(files, { apply, uploadedBy: user.name ?? user.email ?? "Super admin" });
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    const body = await req.json().catch(() => ({}));
    if (body?.action === "override" && typeof body.name === "string") {
      await setPayrollOverride(body.name, typeof body.branch === "string" ? body.branch : null);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown request." }, { status: 400 });
  } catch (e) {
    console.error("expenses import:", e);
    return NextResponse.json({ error: "Couldn't process the files — check they're the QuickBooks Excel exports and the Paychex PDF." }, { status: 500 });
  }
}
