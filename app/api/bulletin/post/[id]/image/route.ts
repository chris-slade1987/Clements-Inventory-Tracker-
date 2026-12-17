import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { postPhotoPaths } from "@/lib/bulletin";
import { servePhoto } from "@/lib/bulletin-photo";

export const runtime = "nodejs";
export const maxDuration = 20;

// Bulletin post photo `?n=` (0 = hero, then the gallery in order). Culture
// imagery isn't sensitive, but we still gate it to signed-in users so the storage
// URL stays server-side (same pattern as other uploads). Removed posts 404.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const n = Math.max(0, Math.floor(Number(new URL(req.url).searchParams.get("n") ?? "0")) || 0);
  const post = await prisma.bulletinPost.findUnique({ where: { id }, select: { imagePath: true, galleryPaths: true, removedAt: true } });
  if (!post || post.removedAt) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const path = postPhotoPaths(post)[n];
  if (!path) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return servePhoto(path);
}
