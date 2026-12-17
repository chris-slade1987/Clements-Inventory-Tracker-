"use client";

import { IMAGE_MAX_DIM, MAX_IMAGE_BYTES, SUPPORTED_IMAGE_LABEL, isHeic, looksLikeImage } from "@/lib/image-upload";

// Read a chosen/captured image File and return a downscaled JPEG data URL, so the
// payload we POST to the AI/storage stays small on phones. Falls back to the raw
// data URL if canvas isn't available (older browsers / SSR edge cases).
export async function fileToJpegDataUrl(file: File, maxDim = 1280, quality = 0.8): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return dataUrl;
  }
}

// ---- Bulletin / event photos ------------------------------------------------
// Turn whatever the person picked (camera, photo library, Finder/Explorer, drag &
// drop) into an upload-ready JPEG: decoded by the browser, downscaled so the long
// edge is ≤ IMAGE_MAX_DIM, and re-encoded. Decoding in the browser is what makes
// iPhone HEIC photos work wherever the browser can read them (Safari / iOS), and
// the downscale keeps a whole post under the hosting platform's request cap.
// Animated GIFs that are already small are passed through untouched.

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("decode failed"));
      i.src = url;
    });
  } finally {
    // The decoded <img> keeps its pixels; the object URL is no longer needed.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
}

/** Prepare one photo for upload. Throws an Error with a plain-English message
 *  (naming the supported types) when the file can't be used. */
export async function prepareImageForUpload(file: File, maxDim = IMAGE_MAX_DIM): Promise<File> {
  const name = file.name || "photo";
  if (!looksLikeImage(name, file.type)) {
    throw new Error(`"${name}" isn't a photo. Supported: ${SUPPORTED_IMAGE_LABEL}.`);
  }
  if (file.type === "image/gif" && file.size <= MAX_IMAGE_BYTES) return file;

  let img: CanvasImageSource & { width: number; height: number };
  try {
    img = await decode(file);
  } catch {
    if (isHeic(name, file.type)) {
      throw new Error(`"${name}" is an iPhone HEIC photo this browser can't convert. Upload it from Safari on the iPhone (it converts automatically), or save it as JPG first.`);
    }
    throw new Error(`"${name}" couldn't be read as an image. Supported: ${SUPPORTED_IMAGE_LABEL}.`);
  }

  const w0 = img.width || 1, h0 = img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't prepare photos. Try another browser.");
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white (not black) background
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  if ("close" in img && typeof img.close === "function") img.close();

  let blob: Blob | null = null;
  for (const q of [0.85, 0.72, 0.6]) {
    blob = await toBlob(canvas, q);
    if (blob && blob.size <= MAX_IMAGE_BYTES / 2) break;
  }
  if (!blob) throw new Error(`"${name}" couldn't be converted. Supported: ${SUPPORTED_IMAGE_LABEL}.`);
  const base = name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}
