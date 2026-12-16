"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Card, btn, UnitSelect } from "@/components/ui";
import ReceiptCheckout, { type ReceivedItem, type TechOption } from "./ReceiptCheckout";
import DateInput from "@/components/DateInput";
import { uomCode, uomLabel } from "@/lib/uom";
import { packWord } from "@/lib/pack-units";
import { money } from "@/lib/format";
import { matchProduct } from "@/lib/invoice/match";
import type { ParsedLine } from "@/lib/invoice/types";

type Warehouse = { id: string; name: string };
type Product = { id: string; name: string; unit: string; distributorSku: string | null; unitsPerCase?: number | null };

// A draft staged by the Document Intake inventory hand-off, loaded via ?draft=.
export type InitialDraft = {
  warehouseId: string | null;
  distributor: string;
  invoiceNumber: string;
  invoiceDate: string;
  subtotal: number | null;
  total: number | null;
  filePath: string | null;
  lines: ParsedLine[];
};

// A line shape returned by the chat assistant (the full revised line set).
type ChatDraftLine = {
  descriptionRaw?: string;
  description?: string;
  quantity?: number;
  unit?: string | null;
  unitPrice?: number | null;
  lineTotal?: number | null;
  productId?: string | null;
};
type ChatDraft = {
  warehouseId?: string | null;
  distributor?: string | null;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  lines: ChatDraftLine[];
};
type ChatMsg = { role: "user" | "assistant"; content: string };

type ReviewLine = {
  key: string;
  descriptionRaw: string;
  quantity: number;
  unit: string;
  unitPrice: number | null;
  lineTotal: number | null;
  // productId, or "__new__" to create, or "" for unmatched (skipped)
  productId: string;
  newName: string;
  newUnit: string;
};

type Receipt = {
  warehouse: string;
  warehouseId?: string;
  received?: ReceivedItem[];
  distributor: string;
  invoiceNumber: string;
  itemCount: number;
  lineCount: number;
  skippedLines?: number;
  pendingApproval?: string[];
};

type DuplicateInfo = {
  id: string;
  distributor: string;
  invoiceNumber: string;
  warehouse: string;
  postedAt: string;
  total: number | null;
};

let keySeq = 0;

// Distributors used for manual check-in (no invoice to read the name from).
const DISTRIBUTORS = ["Site One", "Helena", "Howards", "Other"];

export default function CheckInClient({
  mode,
  defaultWarehouseId,
  warehouses,
  products,
  technicians = [],
  initialDraft = null,
}: {
  mode: "mock" | "claude";
  defaultWarehouseId: string;
  warehouses: Warehouse[];
  products: Product[];
  /** Active technicians, for checking a receipt straight out to one. */
  technicians?: TechOption[];
  initialDraft?: InitialDraft | null;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // When a hand-off draft is present it preloads the review state directly (no
  // effect needed) — same editable list the user would see after reading an
  // invoice. Confirm remains the only path that posts stock.
  const [warehouseId, setWarehouseId] = useState(() =>
    initialDraft?.warehouseId && warehouses.some((w) => w.id === initialDraft.warehouseId)
      ? initialDraft.warehouseId
      : defaultWarehouseId
  );
  const [distributor, setDistributor] = useState(initialDraft?.distributor ?? "");
  // Manual mode: dropdown selection ("Other" reveals the free-text `distributor`).
  const [distributorChoice, setDistributorChoice] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState(initialDraft?.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(() =>
    initialDraft ? initialDraft.invoiceDate || new Date().toISOString().slice(0, 10) : ""
  );
  const [subtotal, setSubtotal] = useState<number | null>(initialDraft?.subtotal ?? null);
  const [total, setTotal] = useState<number | null>(initialDraft?.total ?? null);
  // Tax & freight from the invoice footer (reader), saved on the invoice so the
  // Purchases report can include or exclude them.
  const [salesTax, setSalesTax] = useState<number | null>(null);
  const [freight, setFreight] = useState<number | null>(null);
  // Where the warehouse came from (the invoice's local branch / ship-to), shown
  // under the selector; and the local branch as printed, saved on the invoice.
  const [warehouseNote, setWarehouseNote] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  const [storeLocation, setStoreLocation] = useState<string | null>(null);
  const [filePath, setFilePath] = useState<string | null>(initialDraft?.filePath ?? null);
  const [lines, setLines] = useState<ReviewLine[] | null>(() =>
    initialDraft ? (initialDraft.lines.length ? initialDraft.lines.map((l) => toReviewLine(l)) : [blankLine()]) : null
  );
  const [manualMode, setManualMode] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptInvoiceId, setReceiptInvoiceId] = useState<string | null>(null);
  // Receipt-level undo of the just-posted check-in (reverses its movements).
  const [undoBusy, setUndoBusy] = useState(false);
  const [undone, setUndone] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  // Unmatched-line guard: the manager must acknowledge that lines with no product
  // won't be received before Confirm posts anything.
  // Duplicate-invoice guard (distributor + invoice # + warehouse already posted).
  const [duplicate, setDuplicate] = useState<DuplicateInfo | null>(null);

  // ---- Check-In assistant (chat) --------------------------------------
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatOpen, setChatOpen] = useState(!!initialDraft);

  // Fuzzy-match a description to a catalog product id for client-side re-matching
  // after a chat revision (candidates computed inline so lazy state init is safe).
  function matchFor(description: string): string {
    return matchProduct(
      description ?? "",
      null,
      products.map((p) => ({ id: p.id, name: p.name, distributorSku: p.distributorSku }))
    ) ?? "";
  }

  // Build a review line from a parsed/chat line, running product matching (an
  // explicit, still-valid productId wins; otherwise fuzzy-match the description).
  function toReviewLine(l: { descriptionRaw?: string; description?: string; quantity?: number; unit?: string | null; unitPrice?: number | null; lineTotal?: number | null; productId?: string | null }): ReviewLine {
    const desc = (l.descriptionRaw ?? l.description ?? "").trim();
    const unit = uomCode(l.unit) ?? "EA";
    const explicit = l.productId && products.some((p) => p.id === l.productId) ? l.productId : null;
    return {
      key: `l${keySeq++}`,
      descriptionRaw: desc,
      quantity: Number(l.quantity) || 0,
      unit,
      unitPrice: l.unitPrice ?? null,
      lineTotal: l.lineTotal ?? null,
      productId: explicit ?? matchFor(desc),
      newName: desc,
      newUnit: unit,
    };
  }

  function blankLine(preferNew = false): ReviewLine {
    return {
      key: `l${keySeq++}`,
      descriptionRaw: "",
      quantity: 1,
      unit: "EA",
      unitPrice: null,
      lineTotal: null,
      productId: preferNew ? "__new__" : "",
      newName: "",
      newUnit: "EA",
    };
  }

  // Start a manual check-in — no invoice, one blank line ready to add a product.
  function startManual() {
    setManualMode(true);
    setDistributor("");
    setDistributorChoice("");
    setInvoiceNumber("");
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setSubtotal(null);
    setTotal(null);
    setSalesTax(null);
    setFreight(null);
    setWarehouseNote(null);
    setStoreLocation(null);
    setFilePath(null);
    setError(null);
    setLines([blankLine()]);
  }
  function addLine() {
    setLines((prev) => [...(prev ?? []), blankLine()]);
  }

  // Apply a chat-revised draft to the editable state, re-running product matching.
  function applyChatDraft(d: ChatDraft) {
    if (d.warehouseId && warehouses.some((w) => w.id === d.warehouseId)) setWarehouseId(d.warehouseId);
    if (typeof d.distributor === "string") setDistributor(d.distributor);
    if (typeof d.invoiceNumber === "string") setInvoiceNumber(d.invoiceNumber);
    if (typeof d.invoiceDate === "string" && d.invoiceDate) setInvoiceDate(d.invoiceDate);
    if (Array.isArray(d.lines)) {
      setLines(d.lines.map((l) => toReviewLine(l)));
    }
  }

  // Current editable state as a chat draft payload for the assistant.
  function currentDraftPayload(): ChatDraft {
    return {
      warehouseId,
      distributor,
      invoiceNumber,
      invoiceDate,
      lines: (lines ?? []).map((l) => ({
        descriptionRaw: l.productId === "__new__" ? l.newName : l.descriptionRaw,
        quantity: l.quantity,
        unit: l.unit,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
        productId: l.productId && l.productId !== "__new__" ? l.productId : null,
      })),
    };
  }

  async function sendChat() {
    const text = chatInput.trim();
    if (!text || chatSending) return;
    const history = chatMessages;
    setChatMessages((m) => [...m, { role: "user", content: text }]);
    setChatInput("");
    setChatSending(true);
    try {
      const res = await fetch("/api/check-in/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: currentDraftPayload(), history, message: text }),
      });
      const data = await res.json().catch(() => ({}));
      setChatSending(false);
      if (!res.ok) {
        setChatMessages((m) => [...m, { role: "assistant", content: data.error ?? "Something went wrong — try again." }]);
        return;
      }
      setChatMessages((m) => [...m, { role: "assistant", content: data.reply }]);
      if (data.draft) applyChatDraft(data.draft as ChatDraft);
    } catch {
      setChatSending(false);
      setChatMessages((m) => [...m, { role: "assistant", content: "Network error — try again." }]);
    }
  }

  async function readInvoice() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/check-in/parse", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not read the invoice.");
        setBusy(false);
        return;
      }
      const inv = data.invoice;
      setDistributor(inv.distributor ?? "");
      setInvoiceNumber(inv.invoiceNumber ?? "");
      setInvoiceDate(inv.invoiceDate ?? new Date().toISOString().slice(0, 10));
      setSubtotal(inv.subtotal ?? null);
      setTotal(inv.total ?? null);
      setSalesTax(inv.salesTax ?? null);
      setFreight(inv.freight ?? null);
      setStoreLocation(inv.localBranch ?? null);
      if (data.warehouse?.warehouseId && warehouses.some((w) => w.id === data.warehouse.warehouseId)) {
        setWarehouseId(data.warehouse.warehouseId);
        setWarehouseNote({ text: `Set from the ${data.warehouse.reason}.`, tone: "ok" });
      } else {
        setWarehouseId(defaultWarehouseId);
        setWarehouseNote({
          text: defaultWarehouseId
            ? "No branch found on the invoice, so this is your warehouse. Check it before confirming."
            : "No branch found on the invoice. Pick the warehouse these products go into.",
          tone: "warn",
        });
      }
      setFilePath(data.filePath ?? null);
      setLines(
        inv.lines.map((l: ReviewLine & { description: string }, i: number) => ({
          key: `l${keySeq++}`,
          descriptionRaw: l.description,
          quantity: l.quantity ?? 0,
          unit: uomCode(l.unit) ?? "EA",
          unitPrice: l.unitPrice ?? null,
          lineTotal: l.lineTotal ?? null,
          productId: data.matches[i] ?? "",
          newName: l.description,
          newUnit: uomCode(l.unit) ?? "EA",
        }))
      );
      setBusy(false);
    } catch {
      setError("Network error while reading the invoice.");
      setBusy(false);
    }
  }

  function updateLine(key: string, patch: Partial<ReviewLine>) {
    setLines((prev) =>
      prev ? prev.map((l) => (l.key === key ? { ...l, ...patch } : l)) : prev
    );
  }
  function removeLine(key: string) {
    setLines((prev) => (prev ? prev.filter((l) => l.key !== key) : prev));
  }
  // Selecting a product auto-fills the unit from that product's approved unit
  // (its unit of measure) and labels the line with the product name.
  function pickProduct(key: string, productId: string) {
    const patch: Partial<ReviewLine> = { productId };
    if (productId && productId !== "__new__") {
      const prod = products.find((p) => p.id === productId);
      if (prod) {
        patch.unit = uomCode(prod.unit) ?? "EA";
        patch.descriptionRaw = prod.name;
      }
    }
    updateLine(key, patch);
  }

  // Lines the manager gave a quantity but never matched to a product — these are
  // silently dropped at post, so we block/confirm before Confirm.
  const unmatchedCount = (lines ?? []).filter(
    (l) =>
      Number(l.quantity) > 0 &&
      (l.productId === "" || (l.productId === "__new__" && !l.newName.trim()))
  ).length;

  async function confirm(opts?: { allowDuplicate?: boolean }) {
    if (!lines) return;
    if (!warehouseId) {
      setError("Pick the warehouse these products go into.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // In manual mode the distributor comes from the dropdown (or the free-text
      // box when "Other" is chosen); invoice mode keeps the AI-read name.
      const effectiveDistributor = manualMode
        ? distributorChoice === "Other"
          ? distributor.trim()
          : distributorChoice
        : distributor;
      const payload = {
        warehouseId,
        filePath,
        distributor: effectiveDistributor,
        invoiceNumber,
        invoiceDate,
        subtotal,
        total,
        salesTax,
        freight,
        storeLocation,
        allowDuplicate: opts?.allowDuplicate ?? false,
        lines: lines.map((l) => ({
          productId: l.productId && l.productId !== "__new__" ? l.productId : null,
          newProduct:
            l.productId === "__new__"
              ? { name: l.newName, unitOfMeasure: l.newUnit }
              : null,
          descriptionRaw: l.descriptionRaw,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice,
          lineTotal: l.lineTotal,
        })),
      };
      const res = await fetch("/api/check-in/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.error === "duplicate_invoice") {
        setDuplicate(data.duplicate as DuplicateInfo);
        setBusy(false);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "Confirm failed.");
        setBusy(false);
        return;
      }
      setReceipt(data.receipt as Receipt);
      setReceiptInvoiceId(data.invoiceId ?? null);
      setDuplicate(null);
      setBusy(false);
    } catch {
      setError("Network error. Try again.");
      setBusy(false);
    }
  }

  async function undoCheckIn() {
    if (!receiptInvoiceId) return;
    setUndoBusy(true);
    setUndoError(null);
    try {
      const res = await fetch("/api/check-in/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: receiptInvoiceId }),
      });
      const data = await res.json().catch(() => ({}));
      setUndoBusy(false);
      if (!res.ok) {
        setUndoError(data.error ?? "Could not undo this check-in.");
        return;
      }
      setUndone(true);
    } catch {
      setUndoBusy(false);
      setUndoError("Network error during undo.");
    }
  }

  function reset() {
    setReceipt(null);
    setReceiptInvoiceId(null);
    setUndone(false);
    setUndoError(null);
    setDuplicate(null);
    setLines(null);
    setManualMode(false);
    setFile(null);
    setFilePath(null);
    setDistributor("");
    setDistributorChoice("");
    setInvoiceNumber("");
    setInvoiceDate("");
    setSubtotal(null);
    setTotal(null);
    setSalesTax(null);
    setFreight(null);
    setWarehouseNote(null);
    setStoreLocation(null);
    setError(null);
    setChatMessages([]);
    setChatInput("");
    setChatOpen(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  // ---- Receipt --------------------------------------------------------
  if (receipt) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-brand-700">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 className="text-lg font-semibold">{undone ? "Check-in undone" : "Invoice checked in"}</h2>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-muted">Warehouse</dt>
          <dd className="text-right font-medium">{receipt.warehouse}</dd>
          <dt className="text-muted">Distributor</dt>
          <dd className="text-right font-medium">{receipt.distributor}</dd>
          <dt className="text-muted">Invoice #</dt>
          <dd className="text-right font-medium">{receipt.invoiceNumber}</dd>
          <dt className="text-muted">Lines received</dt>
          <dd className="text-right font-medium">{receipt.lineCount}</dd>
          <dt className="text-muted">Items added</dt>
          <dd className="text-right font-medium">{receipt.itemCount}</dd>
          {receipt.skippedLines ? (
            <>
              <dt className="text-amber-600">Lines skipped (no product)</dt>
              <dd className="text-right font-medium text-amber-600">{receipt.skippedLines}</dd>
            </>
          ) : null}
        </dl>
        {!undone && receipt.pendingApproval && receipt.pendingApproval.length > 0 ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">
              Approval required — {receipt.pendingApproval.length} new product{receipt.pendingApproval.length === 1 ? "" : "s"} sent for review
            </p>
            <p className="mt-1 text-amber-800">
              {receipt.pendingApproval.join(", ")} {receipt.pendingApproval.length === 1 ? "isn't" : "aren't"} on the approved
              catalog yet. The stock is recorded, but a super admin (Julie, April, or Chris) must approve or merge
              {receipt.pendingApproval.length === 1 ? " it" : " them"} before {receipt.pendingApproval.length === 1 ? "it" : "they"} can be checked out.
            </p>
          </div>
        ) : null}
        {undone ? (
          <p className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-sm text-muted">
            This check-in&rsquo;s movements were reversed with offsetting adjustments. On-hand is back to where it was; the audit trail is kept in Reconcile.
          </p>
        ) : (
          <>
            {receipt.warehouseId && receipt.received?.length ? (
              <ReceiptCheckout invoiceId={receiptInvoiceId} warehouseId={receipt.warehouseId} warehouseName={receipt.warehouse} received={receipt.received} technicians={technicians} />
            ) : null}
            {undoError ? <p className="mt-3 text-sm text-red-600">{undoError}</p> : null}
            {receiptInvoiceId ? (
              <button onClick={undoCheckIn} disabled={undoBusy} className={`${btn.secondary} w-full mt-4`}>
                {undoBusy ? "Undoing…" : "Undo this check-in"}
              </button>
            ) : null}
          </>
        )}
        <button onClick={reset} className={`${btn.primary} w-full mt-3`}>
          Check in another
        </button>
        <Link href="/reconcile" className="mt-3 block text-center text-sm font-medium text-brand-700 hover:underline">
          View in Reconcile
        </Link>
      </Card>
    );
  }

  // ---- Review ---------------------------------------------------------
  if (lines) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-ink">{manualMode ? "Manual check-in" : "Review invoice"}</h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{manualMode ? "no invoice" : "from invoice"}</span>
        </div>
        <Card className="p-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium mb-1">Warehouse</label>
            <select
              value={warehouseId}
              onChange={(e) => { setWarehouseId(e.target.value); setWarehouseNote(null); }}
              className={`w-full rounded-lg border px-3 py-2.5 text-sm bg-surface ${warehouseId ? "border-line" : "border-amber-400"}`}
            >
              <option value="" disabled>Select a warehouse…</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            {warehouseNote ? (
              <p className={`mt-1 text-xs ${warehouseNote.tone === "ok" ? "text-muted" : "text-amber-700"}`}>{warehouseNote.text}</p>
            ) : null}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Distributor</label>
            {manualMode ? (
              <>
                <select
                  value={distributorChoice}
                  onChange={(e) => setDistributorChoice(e.target.value)}
                  className="w-full rounded-lg border border-line px-3 py-2.5 text-sm bg-surface"
                >
                  <option value="">— Select distributor —</option>
                  {DISTRIBUTORS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                {distributorChoice === "Other" ? (
                  <input
                    value={distributor}
                    onChange={(e) => setDistributor(e.target.value)}
                    placeholder="Distributor name"
                    className="mt-2 w-full rounded-lg border border-line px-3 py-2.5 text-sm"
                  />
                ) : null}
              </>
            ) : (
              <input
                value={distributor}
                onChange={(e) => setDistributor(e.target.value)}
                className="w-full rounded-lg border border-line px-3 py-2.5 text-sm"
              />
            )}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Invoice #</label>
            <input
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              className="w-full rounded-lg border border-line px-3 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Invoice date</label>
            <DateInput value={invoiceDate} onChange={setInvoiceDate} />
          </div>
        </Card>

        <div className="space-y-2">
          {lines.map((l) => {
            const unmatched = l.productId === "";
            return (
              <Card key={l.key} className="p-3">
                {/* Product first — the identity of the line. */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="text-xs text-muted">Product</label>
                    <ProductPicker
                      value={l.productId}
                      products={products}
                      unmatched={unmatched}
                      onPick={(id) => pickProduct(l.key, id)}
                    />
                  </div>
                  <button
                    onClick={() => removeLine(l.key)}
                    className="mt-5 text-muted hover:text-red-600 p-1"
                    aria-label="Remove line"
                  >
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8}>
                      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>

                {l.productId === "__new__" ? (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <input
                      value={l.newName}
                      onChange={(e) => updateLine(l.key, { newName: e.target.value, descriptionRaw: e.target.value })}
                      placeholder="New product name"
                      className="col-span-2 rounded-lg border border-line px-2 py-1.5 text-sm"
                    />
                    <UnitSelect
                      value={l.newUnit}
                      onChange={(code) => updateLine(l.key, { newUnit: code, unit: code })}
                      className="w-full rounded-lg border border-line px-2 py-1.5 text-sm bg-surface"
                    />
                  </div>
                ) : null}
                {unmatched ? (
                  <p className="mt-1 text-xs text-amber-600">Pick a product or create one — otherwise this line is skipped.</p>
                ) : null}

                {(() => {
                  // Case items (set on the product profile → Packaging): the quantity
                  // here is CASES; the server adds cases × units-per-case to on-hand.
                  // Nothing is assumed to come in a case unless the profile says so.
                  const prod = products.find((p) => p.id === l.productId);
                  const per = prod?.unitsPerCase && prod.unitsPerCase >= 2 ? prod.unitsPerCase : null;
                  const q = Number(l.quantity) || 0;
                  // Pack-sold items (gel-bait 4-packs etc.) say "pack"; everything else "case".
                  const word = packWord(prod?.name);
                  const Word = word.charAt(0).toUpperCase() + word.slice(1);
                  return (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      <label className="text-xs text-muted">
                        {per ? `${word === "box" ? "Boxes" : `${Word}s`} received` : "Qty"}
                        <input
                          type="number"
                          inputMode="decimal"
                          value={l.quantity}
                          onChange={(e) =>
                            updateLine(l.key, { quantity: Number(e.target.value) })
                          }
                          className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                        />
                        {per ? (
                          <span className="mt-0.5 block text-[10px] text-muted">
                            {q} {word}{q === 1 ? "" : word === "box" ? "es" : "s"} × {per} = {q * per} {uomLabel(prod?.unit).toLowerCase()} to on-hand
                          </span>
                        ) : null}
                      </label>
                      {per ? (
                        <div className="text-xs text-muted">
                          Unit
                          <div className="mt-0.5 rounded-lg border border-line bg-black/[0.02] px-2 py-1.5 text-sm text-ink">{Word} of {per}</div>
                          <span className="mt-0.5 block text-[10px] text-muted/80">set on the product profile</span>
                        </div>
                      ) : (
                        <label className="text-xs text-muted">
                          Unit
                          <UnitSelect
                            value={l.unit}
                            onChange={(code) => updateLine(l.key, { unit: code })}
                            className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5 text-sm bg-surface"
                          />
                          <span className="mt-0.5 block text-[10px] text-muted/80">defaults to the product&rsquo;s approved unit</span>
                        </label>
                      )}
                      <label className="text-xs text-muted">
                    {per ? `Price per ${word}` : "Unit price"}
                    <input
                      type="number"
                      inputMode="decimal"
                      value={l.unitPrice ?? ""}
                      onChange={(e) =>
                        updateLine(l.key, {
                          unitPrice: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                    />
                  </label>
                    </div>
                  );
                })()}

                {/* Invoice mode keeps the raw line text visible/editable. */}
                {!manualMode ? (
                  <label className="mt-2 block text-xs text-muted">
                    Invoice line text
                    <input
                      value={l.descriptionRaw}
                      onChange={(e) => updateLine(l.key, { descriptionRaw: e.target.value })}
                      className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                    />
                  </label>
                ) : null}
              </Card>
            );
          })}
        </div>

        <button
          onClick={addLine}
          className="w-full rounded-xl border border-brand-300 bg-surface py-3 text-sm font-semibold text-brand-700 shadow-sm hover:bg-brand-50 transition-colors flex items-center justify-center gap-2"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
          Add {manualMode ? "another product" : "line"}
        </button>

        {/* ---- Check-In assistant ---------------------------------------- */}
        <Card className="p-0 overflow-hidden">
          <button
            onClick={() => setChatOpen((o) => !o)}
            className="flex w-full items-center gap-2 px-4 py-3 text-left"
            aria-expanded={chatOpen}
          >
            <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-emerald-grad text-white">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                <path d="M12 3l1.7 5.6L19 10l-5.3 1.4L12 17l-1.7-5.6L5 10l5.3-1.4L12 3z" />
              </svg>
            </span>
            <span className="text-sm font-medium text-ink">Ask the assistant to fix this invoice</span>
            <span className="ml-auto text-xs text-muted">
              {mode === "claude" ? "AI live" : "AI off"}
            </span>
            <svg viewBox="0 0 24 24" className={`h-4 w-4 text-muted transition-transform ${chatOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {chatOpen ? (
            <div className="border-t border-line">
              <div className="max-h-72 space-y-3 overflow-y-auto p-4">
                {chatMessages.length === 0 ? (
                  <p className="text-[13px] leading-relaxed text-muted">
                    Tell me what to change in plain words and I&rsquo;ll revise the lines below for you to review &mdash; e.g. &ldquo;the 3rd line is Termidor SC, qty is 4 cases not 48 units,&rdquo; &ldquo;drop the freight line,&rdquo; or &ldquo;put this in the Stuart warehouse.&rdquo; I never check anything in &mdash; you still press Confirm.
                  </p>
                ) : null}
                {chatMessages.map((m, i) => (
                  <div key={i} className={`flex gap-2.5 ${m.role === "user" ? "flex-row-reverse" : ""}`}>
                    <span className={`grid h-7 w-7 flex-none place-items-center rounded-full ${m.role === "user" ? "bg-brand-100 text-brand-700 text-[11px] font-semibold" : "bg-emerald-grad text-white"}`}>
                      {m.role === "user" ? "You" : (
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true"><path d="M12 3l1.7 5.6L19 10l-5.3 1.4L12 17l-1.7-5.6L5 10l5.3-1.4L12 3z" /></svg>
                      )}
                    </span>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px] leading-relaxed ${m.role === "user" ? "bg-brand-700 text-white rounded-tr-sm" : "bg-canvas border border-line text-ink rounded-tl-sm"}`}>{m.content}</div>
                  </div>
                ))}
                {chatSending ? <div className="pl-10 text-xs text-muted">Thinking&hellip;</div> : null}
              </div>
              <div className="flex items-center gap-2 border-t border-line p-3">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendChat()}
                  disabled={chatSending}
                  placeholder="Describe a correction…"
                  className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm disabled:opacity-60"
                />
                <button
                  onClick={sendChat}
                  disabled={chatSending || !chatInput.trim()}
                  aria-label="Send"
                  className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-emerald-grad text-white disabled:opacity-50"
                >
                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 19V5" /><path d="M6 11l6-6 6 6" />
                  </svg>
                </button>
              </div>
            </div>
          ) : null}
        </Card>

        {unmatchedCount > 0 ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
            <p className="text-sm font-medium text-amber-800">
              {unmatchedCount} line{unmatchedCount === 1 ? " has" : "s have"} no product picked.
            </p>
            <p className="mt-0.5 text-xs text-amber-700">
              {unmatchedCount === 1 ? "It" : "They"} will still be received and counted on hand here, as a new product named from the invoice line, and sent to a super admin to approve or merge into the right catalog item. To avoid a duplicate, pick the matching product above if it&rsquo;s on the catalog.
            </p>
          </div>
        ) : null}

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        <div className="flex gap-2">
          <button onClick={reset} className={btn.secondary}>
            {manualMode ? "Cancel" : "Start over"}
          </button>
          <button
            onClick={() => confirm()}
            disabled={busy}
            className={`${btn.primary} flex-1`}
          >
            {busy ? "Posting…" : "Confirm check-in"}
          </button>
        </div>

        {/* Duplicate-invoice guard */}
        {duplicate ? (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setDuplicate(null)}>
            <div className="surface-light w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-semibold text-amber-700">Possible duplicate invoice</h3>
              <p className="text-sm text-muted">
                Invoice <span className="font-medium text-ink">{duplicate.invoiceNumber}</span> from{" "}
                <span className="font-medium text-ink">{duplicate.distributor}</span> was already checked in to{" "}
                <span className="font-medium text-ink">{duplicate.warehouse}</span> on{" "}
                {new Date(duplicate.postedAt).toLocaleString()}
                {duplicate.total != null ? ` (${money(duplicate.total)})` : ""}. Posting it again would double on-hand.
              </p>
              <div className="flex flex-col gap-2 pt-1">
                <button onClick={() => setDuplicate(null)} className={btn.secondary}>
                  Cancel — this is the same invoice
                </button>
                <button
                  onClick={() => { setDuplicate(null); confirm({ allowDuplicate: true }); }}
                  disabled={busy}
                  className={btn.primary}
                >
                  {busy ? "Posting…" : "Post anyway — this is a separate receipt"}
                </button>
                <Link href="/reconcile" className="text-center text-sm font-medium text-brand-700 hover:underline">
                  Review the existing invoice in Reconcile
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // ---- Upload ---------------------------------------------------------
  return (
    <div className="space-y-4">
      <div
        className={`rounded-xl border-2 border-dashed p-6 text-center bg-surface ${
          file ? "border-brand-400" : "border-line"
        }`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) setFile(f);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/*"
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
            <path d="M12 16V4m0 0L8 8m4-4l4 4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {file ? (
          <p className="text-sm font-medium">{file.name}</p>
        ) : (
          <p className="text-sm text-muted">
            Drag a PDF or photo here, or choose a file below.
          </p>
        )}
        <div className="mt-3 flex justify-center gap-2">
          <button onClick={() => fileRef.current?.click()} className={btn.secondary}>
            Choose file
          </button>
        </div>
      </div>

      <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-muted">
        Invoice reader:{" "}
        <span className="font-medium">
          {mode === "claude" ? "Claude vision (live)" : "Mock parser (no API key set)"}
        </span>
        . Nothing is posted until you review and confirm.
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <button
        onClick={readInvoice}
        disabled={!file || busy}
        className={`${btn.primary} w-full`}
      >
        {busy ? "Reading invoice…" : "Read invoice"}
      </button>

      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <button onClick={startManual} disabled={busy} className={`${btn.secondary} w-full`}>
        Manual check-in (enter products by hand)
      </button>
      <p className="text-center text-xs text-muted">
        No invoice on hand? Add products and quantities manually — pick existing products or create new ones.
      </p>
    </div>
  );
}

// Searchable product picker for a check-in line — replaces the giant unsearchable
// <select>. Type to filter the catalog; pick a product, or "Create new product".
function ProductPicker({
  value,
  products,
  unmatched,
  onPick,
}: {
  value: string;
  products: Product[];
  unmatched: boolean;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = value && value !== "__new__" ? products.find((p) => p.id === value) ?? null : null;
  const label = value === "__new__" ? "Create new product…" : selected ? selected.name : "";

  const results = (() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? products.filter((p) => [p.name, p.distributorSku].filter(Boolean).some((x) => x!.toLowerCase().includes(q)))
      : products;
    return list.slice(0, 50);
  })();

  function choose(id: string) {
    onPick(id);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="relative mt-0.5">
      <input
        value={open ? query : label}
        placeholder="Search products…"
        onFocus={() => { setOpen(true); setQuery(""); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className={`w-full rounded-lg border px-2 py-2 text-sm bg-surface ${unmatched ? "border-amber-400" : "border-line"}`}
      />
      {open ? (
        <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg">
          <li>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); choose("__new__"); }}
              className="flex w-full items-center gap-1 px-3 py-2 text-left text-sm font-medium text-brand-700 hover:bg-brand-50"
            >
              + Create new product…
            </button>
          </li>
          {results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">No products match &ldquo;{query}&rdquo;.</li>
          ) : (
            results.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); choose(p.id); }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50 ${p.id === value ? "bg-brand-50/60" : ""}`}
                >
                  <span className="min-w-0 truncate">{p.name}</span>
                  {p.distributorSku ? <span className="shrink-0 text-xs text-muted">{p.distributorSku}</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
