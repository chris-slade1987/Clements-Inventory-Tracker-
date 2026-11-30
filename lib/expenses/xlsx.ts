import { inflateRawSync } from "node:zlib";

// Minimal .xlsx reader (no dependency): an .xlsx is a ZIP of XML parts. We read
// the central directory, inflate the first worksheet + shared strings, and return
// the sheet as rows of cell values (string | number | null), column-aligned by
// the cell references. Enough for QuickBooks Online report exports, which are a
// single plain sheet of text and numbers.

type Entry = { name: string; method: number; compSize: number; localOffset: number };

function zipEntries(buf: Buffer): Entry[] {
  // End of central directory record: signature 0x06054b50, within the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not an .xlsx file (zip directory not found).");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    out.push({ name: buf.toString("utf8", p + 46, p + 46 + nameLen), method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readEntry(buf: Buffer, e: Entry): string {
  const p = e.localOffset;
  const nameLen = buf.readUInt16LE(p + 26);
  const extraLen = buf.readUInt16LE(p + 28);
  const start = p + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return data.toString("utf8");
  if (e.method === 8) return inflateRawSync(data).toString("utf8");
  throw new Error(`Unsupported zip compression (${e.method}).`);
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, "&");

function textOf(xml: string): string {
  // Concatenate every <t>…</t> run (rich text has several).
  let out = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decode(m[1]);
  return out;
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export type Cell = string | number | null;

/** Rows of the first worksheet. Empty cells are null; trailing nulls kept to row width. */
export function readXlsxRows(input: Buffer | Uint8Array): Cell[][] {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const entries = zipEntries(buf);
  const find = (re: RegExp) => entries.find((e) => re.test(e.name));
  const sheetEntry = find(/^xl\/worksheets\/sheet1\.xml$/) ?? find(/^xl\/worksheets\/[^/]+\.xml$/);
  if (!sheetEntry) throw new Error("No worksheet found in the .xlsx file.");
  const ssEntry = find(/^xl\/sharedStrings\.xml$/);
  const shared: string[] = [];
  if (ssEntry) for (const m of readEntry(buf, ssEntry).matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]));

  const xml = readEntry(buf, sheetEntry);
  const rows: Cell[][] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    const attrs = rm[1] ?? rm[3] ?? "";
    const rIdx = Number(attrs.match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1;
    const row: Cell[] = [];
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1];
      const ref = a.match(/\br="([A-Z]+\d+)"/)?.[1];
      const t = a.match(/\bt="([^"]+)"/)?.[1];
      const body = cm[2] ?? "";
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let val: Cell = null;
      if (t === "s" && v != null) val = shared[Number(v)] ?? null;
      else if (t === "inlineStr") val = textOf(body);
      else if (t === "str" || t === "e") val = v != null ? decode(v) : null;
      else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
      else if (v != null && v !== "") { const n = Number(v); val = Number.isFinite(n) ? n : decode(v); }
      const ci = ref ? colIndex(ref) : row.length;
      while (row.length < ci) row.push(null);
      row[ci] = typeof val === "string" && val.trim() === "" ? null : val;
    }
    while (rows.length < rIdx) rows.push([]);
    rows[rIdx] = row;
  }
  return rows;
}
