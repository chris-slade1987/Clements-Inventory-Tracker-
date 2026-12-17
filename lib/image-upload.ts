// Photo-upload rules shared by the browser (pick + convert) and the server
// (validate + store). Pure + dependency-free, so it is safe on both sides.
//
// Why this exists (COO 2026-12-17, "Julie tried to upload a photo but no file was
// supported"): the bulletin picker only allowed .jpg/.jpeg/.png/.webp, so iPhone
// HEIC photos (and GIFs) were greyed out in the file dialog, and raw phone photos
// could exceed the hosting platform's ~4.5 MB request cap. The browser now accepts
// any image, converts it to a downscaled JPEG before upload (which also turns HEIC
// into JPEG wherever the browser can decode it, e.g. Safari / iPhone), and the
// server re-checks the real bytes and answers with a clear message naming the
// supported types.

/** Formats we store and serve. HEIC/HEIF are accepted at the picker but must be
 *  converted to JPEG in the browser first (the server can't decode them). */
export const STORED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type StoredImageType = (typeof STORED_IMAGE_TYPES)[number];

/** What the file picker offers: every image, plus explicit HEIC/HEIF extensions
 *  for desktop dialogs that don't map them to image/*. */
export const IMAGE_ACCEPT = "image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.gif";

export const SUPPORTED_IMAGE_LABEL = "JPG, PNG, WebP, GIF or HEIC (iPhone)";

/** Largest single photo the server stores (after browser conversion, a photo is
 *  typically 200–600 KB, so this only bites on unconverted uploads). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Whole-request budget for one save (the platform caps a request at ~4.5 MB). */
export const MAX_REQUEST_IMAGE_BYTES = 4 * 1024 * 1024;
/** Photos per bulletin post (hero + gallery). */
export const MAX_POST_PHOTOS = 6;
/** Longest edge after browser downscaling. */
export const IMAGE_MAX_DIM = 1600;

const EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
const HEIC_RE = /\.(heic|heif)$/i;

/** Does this look like an image the picker should take (by MIME or extension)? */
export function looksLikeImage(name: string, mime: string): boolean {
  return (mime || "").toLowerCase().startsWith("image/") || EXT_RE.test(name || "");
}

/** Is this an iPhone HEIC/HEIF photo (by MIME or extension)? */
export function isHeic(name: string, mime: string): boolean {
  return /image\/hei[cf]/i.test(mime || "") || HEIC_RE.test(name || "");
}

/** Identify an image from its first bytes (never trust the browser's MIME).
 *  Returns a stored type, "heic" for HEIC/HEIF/AVIF-family containers, or null. */
export function sniffImageType(bytes: Uint8Array): StoredImageType | "heic" | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 12 && ascii(b, 4, 8) === "ftyp") {
    const brand = ascii(b, 8, 12).toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  }
  return null;
}

function ascii(b: Uint8Array, from: number, to: number): string {
  let s = "";
  for (let i = from; i < to; i++) s += String.fromCharCode(b[i]);
  return s;
}

/** Server-side check of one uploaded photo. Returns the real content type, or a
 *  plain-English error naming what IS supported. */
export function validateImageBytes(bytes: Uint8Array, name: string): { ok: true; type: StoredImageType } | { ok: false; error: string } {
  const label = name ? `"${name}"` : "That file";
  if (bytes.length === 0) return { ok: false, error: `${label} is empty. Pick the photo again.` };
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: `${label} is too large (${(bytes.length / 1048576).toFixed(1)} MB). Photos must be under ${MAX_IMAGE_BYTES / 1048576} MB.` };
  }
  const t = sniffImageType(bytes);
  if (t === "heic") {
    return { ok: false, error: `${label} is an iPhone HEIC photo this browser couldn't convert. Open the portal in Safari on the iPhone (it converts automatically), or export the photo as JPG. Supported: ${SUPPORTED_IMAGE_LABEL}.` };
  }
  if (!t) return { ok: false, error: `${label} isn't a supported image. Supported: ${SUPPORTED_IMAGE_LABEL}.` };
  return { ok: true, type: t };
}

/** Parse a stored JSON list of photo paths (tolerant of null / junk). */
export function parsePathList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  } catch {
    return [];
  }
}
