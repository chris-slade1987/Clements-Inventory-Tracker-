import "server-only";
import { NextResponse } from "next/server";
import { readUpload } from "@/lib/storage";
import { sniffImageType } from "@/lib/image-upload";

/** Stream a stored bulletin/calendar photo back to the browser. Resolves every
 *  storage tier through readUpload — Vercel Blob URL, the database tier
 *  (`/api/file/<id>`, the production default when Blob isn't configured) and
 *  legacy `/uploads/…` files. (The old route only handled Blob URLs and local
 *  files, so database-stored photos came back as a broken image.) The content
 *  type comes from the bytes themselves. */
export async function servePhoto(path: string): Promise<NextResponse> {
  const bytes = await readUpload(path);
  if (!bytes) return NextResponse.json({ error: "Unavailable" }, { status: 502 });
  const sniffed = sniffImageType(bytes);
  const type = sniffed && sniffed !== "heic" ? sniffed : "image/jpeg";
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "content-type": type, "content-length": String(bytes.length), "cache-control": "private, max-age=3600" },
  });
}
