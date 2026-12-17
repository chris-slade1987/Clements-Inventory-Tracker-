import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAuthorBulletin, removeCalendarEvent, storeBulletinPhotos } from "@/lib/bulletin";
import { deleteUpload } from "@/lib/storage";

export const runtime = "nodejs";
export const maxDuration = 20;

const s = (v: unknown) => { const t = typeof v === "string" ? v.trim() : ""; return t === "" ? null : t; };
const dateOf = (v: unknown) => { const t = s(v); if (!t) return null; const d = new Date(t.length <= 10 ? `${t}T00:00:00Z` : t); return isNaN(d.getTime()) ? null : d; };
const KINDS = new Set(["holiday", "closure", "early_release", "event"]);

// Company calendar entries (holidays, closures, early releases, events).
// Author-gated (canAuthorBulletin: super admins, admins, granted authors) create /
// update / remove. JSON or multipart (multipart carries an optional `photo`;
// `removePhoto=true` drops the current one). Remove is a SOFT remove — the row
// is stamped removedAt/removedBy and hidden from the calendar and Copilot.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !(await canAuthorBulletin(user))) return NextResponse.json({ error: "Only bulletin authors can do that." }, { status: 403 });

  const ct = req.headers.get("content-type") || "";
  let body: Record<string, unknown> | null = null;
  let photo: File | null = null;
  if (ct.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "The upload didn't come through — the photo may be too large." }, { status: 413 });
    }
    body = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
    const f = form.get("photo");
    photo = f instanceof File && f.size > 0 ? f : null;
  } else {
    body = await req.json().catch(() => null);
  }
  const action = s(body?.action) ?? "create";

  if (action === "remove" || action === "delete") {
    const id = s(body?.id);
    if (!id) return NextResponse.json({ error: "Missing event." }, { status: 400 });
    if (!(await removeCalendarEvent(id, user.name))) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  const title = s(body?.title);
  const date = dateOf(body?.date);
  if (!title || !date) return NextResponse.json({ error: "Title and date are required." }, { status: 400 });
  const kind = KINDS.has(String(body?.kind)) ? String(body?.kind) : "event";

  let newPath: string | null = null;
  if (photo) {
    const stored = await storeBulletinPhotos([photo]);
    if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
    newPath = stored.paths[0] ?? null;
  }
  const data = { title, kind, date, endDate: dateOf(body?.endDate), timeLabel: s(body?.timeLabel), branch: s(body?.branch), notes: s(body?.notes) };

  if (action === "update") {
    const id = s(body?.id);
    const existing = id ? await prisma.calendarEvent.findUnique({ where: { id } }) : null;
    if (!existing || existing.removedAt) {
      if (newPath) await deleteUpload(newPath);
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    let imagePath = existing.imagePath;
    if (newPath || s(body?.removePhoto) === "true") {
      if (existing.imagePath) await deleteUpload(existing.imagePath);
      imagePath = newPath;
    }
    await prisma.calendarEvent.update({ where: { id: existing.id }, data: { ...data, imagePath } });
    return NextResponse.json({ ok: true, id: existing.id });
  }

  const event = await prisma.calendarEvent.create({ data: { ...data, imagePath: newPath, createdByName: user.name } });
  return NextResponse.json({ ok: true, id: event.id });
}
