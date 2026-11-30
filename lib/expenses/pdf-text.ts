import "server-only";
import { getDocumentProxy } from "unpdf";

/**
 * PDF → layout-ish text: one line per y-position, items ordered by x, with two or
 * more spaces wherever there's a visible column gap (mirrors `pdftotext -layout`
 * closely enough for the Paychex Payroll Journal parser). Server-only.
 */
export async function pdfToLines(buf: Uint8Array): Promise<string[]> {
  // pdf.js takes ownership of (detaches) the buffer it is given — always pass a copy.
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    // Map PDF space → on-screen space (handles rotated/landscape pages): display
    // y grows downward, so rows are read top to bottom.
    const vt = page.getViewport({ scale: 1 }).transform as number[];
    const rows = new Map<number, { x: number; w: number; s: string }[]>();
    for (const it of tc.items as { str: string; transform: number[]; width: number }[]) {
      if (!it.str) continue;
      const tx = it.transform[4], ty = it.transform[5];
      const dx = vt[0] * tx + vt[2] * ty + vt[4];
      const dy = vt[1] * tx + vt[3] * ty + vt[5];
      const y = Math.round(dy);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key)!.push({ x: dx, w: it.width, s: it.str });
    }
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const items = rows.get(y)!.sort((a, b) => a.x - b.x);
      let line = "";
      let end = 0;
      for (const it of items) {
        const gap = it.x - end;
        if (line) line += gap > 6 ? "    " : gap > 0.8 ? " " : "";
        line += it.s;
        end = it.x + it.w;
      }
      out.push(line);
    }
    out.push("");
  }
  return out;
}
