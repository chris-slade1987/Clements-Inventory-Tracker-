import { fail } from "@/lib/http";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAuthorBulletin, postPhotoPaths, removePost, storeBulletinPhotos } from "@/lib/bulletin";
import { deleteUpload } from "@/lib/storage";
import { MAX_POST_PHOTOS } from "@/lib/image-upload";

export const runtime = "nodejs";
export const maxDuration = 20;

const s = (v: unknown) => { const t = typeof v === "string" ? v.trim() : ""; return t === "" ? null : t; };
const dateOf = (v: unknown) => { const t = s(v); if (!t) return null; const d = new Date(t.length <= 10 ? `${t}T00:00:00Z` : t); return isNaN(d.getTime()) ? null : d; };
const TYPES = new Set(["story", "announcement", "shoutout", "event"]);

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !(await canAuthorBulletin(user))) return NextResponse.json({ error: "Only bulletin authors can do that." }, { status: 403 });

  const ct = req.headers.get("content-type") || "";

  // Multipart = create, or update (when an `id` is present), with photos.
  // Photos: new files arrive as `photos` (legacy single `image` still works);
  // `photoOrder` is the final order as tokens — "e<i>" = existing photo i (hero
  // first), "n<i>" = new file i. Anything left out is removed. The first photo is
  // the hero (imagePath); the rest go to the gallery. No `photoOrder` = keep the
  // existing photos and append the new ones (or drop all with removeImage=true).
  if (ct.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "The upload didn't come through — the photos may be too large. Try fewer photos at a time." }, { status: 413 });
    }
    const g = (k: string) => s(form.get(k));
    const title = g("title");
    if (!title) return NextResponse.json({ error: "Give the post a title." }, { status: 400 });
    const type = TYPES.has(String(g("type"))) ? String(g("type")) : "story";

    const id = g("id");
    const existing = id ? await prisma.bulletinPost.findUnique({ where: { id } }) : null;
    if (id && (!existing || existing.removedAt)) return NextResponse.json({ error: "Not found." }, { status: 404 });

    // Validate + store any new photos first (all-or-nothing, clear errors).
    const files = [...form.getAll("photos"), ...form.getAll("image")].filter((f): f is File => f instanceof File && f.size > 0);
    const stored = await storeBulletinPhotos(files);
    if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
    const newPaths = stored.paths;
    const oldPaths = existing ? postPhotoPaths(existing) : [];

    let order: string[] | null = null;
    try { const o = JSON.parse(g("photoOrder") ?? "null"); if (Array.isArray(o)) order = o.map(String); } catch { order = null; }
    let finalPaths: string[];
    if (order) {
      finalPaths = order.map((t) => (t[0] === "e" ? oldPaths[Number(t.slice(1))] : t[0] === "n" ? newPaths[Number(t.slice(1))] : undefined)).filter((x): x is string => !!x);
    } else {
      finalPaths = [...(g("removeImage") === "true" ? [] : oldPaths), ...newPaths];
    }
    finalPaths = [...new Set(finalPaths)].slice(0, MAX_POST_PHOTOS);
    // Clean up photos the author dropped (and any new ones past the cap).
    await Promise.all([...oldPaths, ...newPaths].filter((x) => !finalPaths.includes(x)).map((x) => deleteUpload(x)));
    const photos = { imagePath: finalPaths[0] ?? null, galleryPaths: finalPaths.length > 1 ? JSON.stringify(finalPaths.slice(1)) : null };

    const common = {
      type, title, excerpt: g("excerpt"), body: g("body"), imageAlt: g("imageAlt"),
      linkUrl: g("linkUrl"), eventDate: dateOf(g("eventDate")), eventEnd: dateOf(g("eventEnd")),
      location: g("location"), honoreeName: g("honoreeName"), branch: g("branch"),
      requireAck: g("requireAck") === "true",
    };

    if (existing) {
      await prisma.bulletinPost.update({ where: { id: existing.id }, data: { ...common, ...photos } });
      return NextResponse.json({ ok: true, id: existing.id });
    }

    // Create. Publish mode: "now" (default), "draft", or "schedule" (with
    // publishAt). A schedule time already in the past just publishes now.
    const mode = g("publishMode") ?? "now";
    const schedAt = dateOf(g("publishAt"));
    let published = true, publishAt: Date | null = null;
    if (mode === "draft") { published = false; }
    else if (mode === "schedule" && schedAt && schedAt.getTime() > Date.now()) { published = false; publishAt = schedAt; }

    const post = await prisma.bulletinPost.create({
      data: { ...common, ...photos, honoreeId: g("honoreeId"), pinned: g("pinned") === "true", published, publishAt, authorId: user.id, authorName: user.name },
    });
    return NextResponse.json({ ok: true, id: post.id });
  }

  // JSON = update / remove / pin / publish toggles.
  const body = await req.json().catch(() => null);
  const action = s(body?.action);
  const id = s(body?.id);
  if (!id) return NextResponse.json({ error: "Missing post." }, { status: 400 });
  const existing = await prisma.bulletinPost.findUnique({ where: { id } });
  if (!existing || existing.removedAt) return NextResponse.json({ error: "Not found." }, { status: 404 });

  try {
    // Remove = SOFT remove (never a hard delete): the post vanishes from the
    // board, banner, past bulletin, ack counts and Copilot, but the row, its
    // acknowledgments and photos stay for the audit trail. "delete" is kept as an
    // alias for older clients.
    if (action === "remove" || action === "delete") {
      await removePost(id, user.name);
      return NextResponse.json({ ok: true });
    }
    if (action === "pin") { await prisma.bulletinPost.update({ where: { id }, data: { pinned: !existing.pinned } }); return NextResponse.json({ ok: true }); }
    // Publish a draft / scheduled post immediately (clears any scheduled time).
    if (action === "publish") { await prisma.bulletinPost.update({ where: { id }, data: { published: true, publishAt: null } }); return NextResponse.json({ ok: true }); }
    // Send a published post back to drafts.
    if (action === "unpublish") { await prisma.bulletinPost.update({ where: { id }, data: { published: false, publishAt: null } }); return NextResponse.json({ ok: true }); }
    if (action === "update") {
      await prisma.bulletinPost.update({
        where: { id },
        data: {
          type: TYPES.has(String(body?.type)) ? String(body?.type) : existing.type,
          title: s(body?.title) ?? existing.title, excerpt: s(body?.excerpt), body: s(body?.body),
          linkUrl: s(body?.linkUrl), eventDate: dateOf(body?.eventDate), eventEnd: dateOf(body?.eventEnd),
          location: s(body?.location), honoreeName: s(body?.honoreeName), branch: s(body?.branch),
        },
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
