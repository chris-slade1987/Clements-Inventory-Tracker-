import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { servePhoto } from "@/lib/bulletin-photo";

export const runtime = "nodejs";
export const maxDuration = 20;

// Company-calendar event photo. Any signed-in user may view it (same as bulletin
// photos); removed events 404.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const event = await prisma.calendarEvent.findUnique({ where: { id }, select: { imagePath: true, removedAt: true } });
  if (!event || event.removedAt || !event.imagePath) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return servePhoto(event.imagePath);
}
