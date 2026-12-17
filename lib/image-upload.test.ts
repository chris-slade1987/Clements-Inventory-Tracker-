// Photo-upload rules for the bulletin / calendar (COO 2026-12-17: "no file was
// supported"). Run: npx tsx --test lib/image-upload.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_ACCEPT, MAX_IMAGE_BYTES, isHeic, looksLikeImage, parsePathList, sniffImageType, validateImageBytes } from "./image-upload";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF = bytes("GIF89a", [1, 0]);
const WEBP = bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ");
const HEIC = bytes([0, 0, 0, 0x18], "ftypheic", [0, 0, 0, 0]);

test("the picker offers every image type, including iPhone HEIC", () => {
  for (const t of ["image/*", ".heic", ".heif", ".gif", ".jpg", ".png", ".webp"]) assert.ok(IMAGE_ACCEPT.includes(t), t);
});

test("images are recognised by MIME or extension (any case)", () => {
  assert.equal(looksLikeImage("IMG_0001.HEIC", ""), true);
  assert.equal(looksLikeImage("photo.JPG", ""), true);
  assert.equal(looksLikeImage("blob", "image/png"), true);
  assert.equal(looksLikeImage("notes.pdf", "application/pdf"), false);
  assert.equal(isHeic("IMG_0001.heic", ""), true);
  assert.equal(isHeic("x", "image/heif"), true);
  assert.equal(isHeic("x.jpg", "image/jpeg"), false);
});

test("the server trusts the bytes, not the name", () => {
  assert.equal(sniffImageType(JPEG), "image/jpeg");
  assert.equal(sniffImageType(PNG), "image/png");
  assert.equal(sniffImageType(GIF), "image/gif");
  assert.equal(sniffImageType(WEBP), "image/webp");
  assert.equal(sniffImageType(HEIC), "heic");
  assert.equal(sniffImageType(bytes("%PDF-1.7")), null);
});

test("validation accepts the stored types and explains every rejection", () => {
  assert.deepEqual(validateImageBytes(JPEG, "a.jpg"), { ok: true, type: "image/jpeg" });
  assert.deepEqual(validateImageBytes(WEBP, "a.webp"), { ok: true, type: "image/webp" });

  const heic = validateImageBytes(HEIC, "IMG_1.HEIC");
  assert.equal(heic.ok, false);
  assert.match(!heic.ok ? heic.error : "", /HEIC/);

  const pdf = validateImageBytes(bytes("%PDF-1.7"), "flyer.pdf");
  assert.equal(pdf.ok, false);
  assert.match(!pdf.ok ? pdf.error : "", /Supported: JPG, PNG, WebP, GIF/);

  const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
  big.set(JPEG);
  const tooBig = validateImageBytes(big, "huge.jpg");
  assert.equal(tooBig.ok, false);
  assert.match(!tooBig.ok ? tooBig.error : "", /too large/);

  assert.equal(validateImageBytes(new Uint8Array(0), "empty.jpg").ok, false);
});

test("stored photo lists parse tolerantly", () => {
  assert.deepEqual(parsePathList(null), []);
  assert.deepEqual(parsePathList("not json"), []);
  assert.deepEqual(parsePathList('["/api/file/a", 3, "", "/api/file/b"]'), ["/api/file/a", "/api/file/b"]);
});
