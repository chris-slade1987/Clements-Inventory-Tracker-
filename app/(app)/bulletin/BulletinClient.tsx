"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui";
import DateInput from "@/components/DateInput";
import Glyph from "@/components/Glyph";
import { prepareImageForUpload } from "@/lib/client-image";
import { IMAGE_ACCEPT, MAX_POST_PHOTOS, MAX_REQUEST_IMAGE_BYTES, SUPPORTED_IMAGE_LABEL } from "@/lib/image-upload";

const inp = "mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm bg-surface";

const BRANCHES = [
  { key: "", label: "Company-wide" },
  { key: "vero", label: "Vero Beach" },
  { key: "stuart", label: "Stuart" },
  { key: "orlando", label: "Orlando" },
  { key: "naples", label: "Naples" },
];
const POST_TYPES = [
  { key: "story", label: "Story" },
  { key: "announcement", label: "Announcement" },
  { key: "shoutout", label: "Shoutout" },
  { key: "event", label: "Event" },
];
const EVENT_KINDS = [
  { key: "holiday", label: "Holiday" },
  { key: "closure", label: "Office closure" },
  { key: "early_release", label: "Early release" },
  { key: "event", label: "Event" },
];

export type PostSeed = {
  id?: string; type: string; title: string; excerpt: string | null; body: string | null;
  linkUrl: string | null; location: string | null; honoreeName: string | null; branch: string | null; eventDate: string | null;
  requireAck?: boolean; hasImage?: boolean;
  /** Auth-gated URLs of the post's current photos, hero first. */
  photoUrls?: string[];
};

export type EventSeed = {
  id: string; title: string; kind: string; date: string; endDate: string | null; timeLabel: string | null;
  branch: string | null; notes: string | null; imageUrl: string | null;
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <Card className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-5 space-y-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-light tracking-tight text-ink">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="-m-2 grid h-10 w-10 place-items-center rounded-lg text-muted hover:text-ink"><Glyph name="close" className="h-5 w-5" /></button>
        </div>
        {children}
      </Card>
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-sm font-medium text-ink">{label}{children}</label>;
}
function Actions({ busy, onClose, onSave, label, disabled }: { busy: boolean; onClose: () => void; onSave: () => void; label: string; disabled?: boolean }) {
  return (
    <div className="flex gap-2 pt-1">
      <button onClick={onClose} className={btn.secondary}>Cancel</button>
      <button onClick={onSave} disabled={busy || disabled} className={`${btn.primary} flex-1`}>{busy ? "Saving…" : label}</button>
    </div>
  );
}

// ---- Photo picker -----------------------------------------------------------
// One easy control for bulletin posts and calendar events: "Add photos" opens the
// phone's photo library / camera sheet (or the desktop file dialog), "Take photo"
// goes straight to the camera on phones, and desktop users can drag photos onto
// the box. Every pick is converted in the browser to a downscaled JPEG (iPhone
// HEIC included, where the browser can read it) and previewed before posting.

export type PhotoItem =
  | { key: string; kind: "existing"; idx: number; url: string }
  | { key: string; kind: "new"; file: File; url: string };

let photoKey = 0;
const nextKey = () => `p${++photoKey}`;

export function existingPhotos(urls: string[] | undefined | null): PhotoItem[] {
  return (urls ?? []).map((url, idx) => ({ key: nextKey(), kind: "existing" as const, idx, url }));
}

export function PhotoPicker({ items, onChange, max, label = "Photos" }: { items: PhotoItem[]; onChange: (next: PhotoItem[]) => void; max: number; label?: string }) {
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);

  // Free the preview URLs of new photos when the picker goes away.
  const live = useRef(items);
  useEffect(() => { live.current = items; }, [items]);
  useEffect(() => () => { live.current.forEach((i) => { if (i.kind === "new") URL.revokeObjectURL(i.url); }); }, []);

  const room = max - items.length;
  const full = room <= 0;

  async function add(list: FileList | File[] | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    setErrors([]);
    if (full) { setErrors([max === 1 ? "Remove the current photo first." : `Up to ${max} photos.`]); return; }
    setBusy(true);
    const added: PhotoItem[] = [];
    const errs: string[] = [];
    for (const f of files.slice(0, room)) {
      try {
        const ready = await prepareImageForUpload(f);
        added.push({ key: nextKey(), kind: "new", file: ready, url: URL.createObjectURL(ready) });
      } catch (e) {
        errs.push((e as Error).message);
      }
    }
    if (files.length > room) errs.push(`Only ${max} photo${max === 1 ? "" : "s"} fit — the extra ${files.length - room === 1 ? "one was" : "ones were"} skipped.`);
    setBusy(false);
    setErrors(errs);
    if (added.length) onChange(max === 1 ? added.slice(0, 1) : [...items, ...added]);
  }

  function remove(key: string) {
    const it = items.find((i) => i.key === key);
    if (it?.kind === "new") URL.revokeObjectURL(it.url);
    onChange(items.filter((i) => i.key !== key));
  }
  function makeCover(key: string) {
    const it = items.find((i) => i.key === key);
    if (it) onChange([it, ...items.filter((i) => i.key !== key)]);
  }

  return (
    <div>
      <div className="text-sm font-medium text-ink">{label} <span className="font-normal text-muted">(optional)</span></div>
      <div
        onDragOver={(e) => { e.preventDefault(); if (!full) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }}
        className={`mt-1 rounded-xl border border-dashed p-3 transition-colors ${over ? "border-brand-500 bg-brand-50" : "border-[#cfe0d6] bg-white"}`}
      >
        {items.length > 0 ? (
          <ul className="mb-3 grid grid-cols-3 gap-2">
            {items.map((it, i) => (
              <li key={it.key} className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={it.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
                <button type="button" onClick={() => remove(it.key)} aria-label="Remove photo" className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white hover:bg-red-600">
                  <Glyph name="close" className="h-4 w-4" />
                </button>
                {max > 1 ? (
                  i === 0 ? (
                    <span className="absolute bottom-1 left-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink">Cover</span>
                  ) : (
                    <button type="button" onClick={() => makeCover(it.key)} className="absolute bottom-1 left-1 rounded-full bg-black/55 px-2 py-1 text-[10px] font-medium text-white hover:bg-black/75">Make cover</button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {!full ? (
          <div className="flex flex-col items-center gap-2 py-2 text-center">
            {items.length === 0 ? <Glyph name="image" className="h-7 w-7 text-brand-600" /> : null}
            <div className="flex w-full flex-wrap justify-center gap-2">
              <button type="button" onClick={() => pickRef.current?.click()} disabled={busy} className={`${btn.secondary} min-h-11`}>
                <Glyph name="image" className="h-4 w-4" /> {busy ? "Preparing…" : items.length ? "Add more" : max === 1 ? "Add photo" : "Add photos"}
              </button>
              <button type="button" onClick={() => cameraRef.current?.click()} disabled={busy} className={`${btn.secondary} min-h-11 sm:hidden`}>
                <Glyph name="camera" className="h-4 w-4" /> Take photo
              </button>
            </div>
            <p className="text-[11px] text-muted">
              <span className="hidden sm:inline">Or drag photos here. </span>
              {SUPPORTED_IMAGE_LABEL}{max > 1 ? ` · up to ${max}, first is the cover` : ""}
            </p>
          </div>
        ) : (
          <p className="text-center text-[11px] text-muted">{max === 1 ? "Remove the photo to pick a different one." : `That's the maximum of ${max} photos.`}</p>
        )}
        <input ref={pickRef} type="file" accept={IMAGE_ACCEPT} multiple={max > 1} className="hidden" onChange={(e) => { void add(e.target.files); e.currentTarget.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void add(e.target.files); e.currentTarget.value = ""; }} />
      </div>
      {errors.length ? (
        <ul className="mt-1.5 space-y-0.5 text-xs text-red-600">{errors.map((m, i) => <li key={i}>{m}</li>)}</ul>
      ) : null}
    </div>
  );
}

/** Append new photo files + the final order tokens ("e<i>" existing, "n<i>" new). */
function appendPhotos(fd: FormData, items: PhotoItem[], field: string): string | null {
  const total = items.reduce((n, i) => n + (i.kind === "new" ? i.file.size : 0), 0);
  if (total > MAX_REQUEST_IMAGE_BYTES) return `Those photos are too large together (${(total / 1048576).toFixed(1)} MB). Save with fewer, then add the rest.`;
  let n = 0;
  const order = items.map((i) => {
    if (i.kind === "existing") return `e${i.idx}`;
    fd.append(field, i.file, i.file.name);
    return `n${n++}`;
  });
  fd.set("photoOrder", JSON.stringify(order));
  return null;
}

async function readError(res: Response): Promise<string> {
  const data = await res.json().catch(() => null);
  if (data?.error) return data.error;
  if (res.status === 413) return "The photos were too large to upload. Try fewer at a time.";
  return `Could not save (error ${res.status}).`;
}

// ---- Post editor ------------------------------------------------------------

function PostModal({ seed, onClose, onDone }: { seed?: PostSeed; onClose: () => void; onDone: () => void }) {
  const editing = !!seed?.id;
  const [f, setF] = useState<PostSeed & { pinned: boolean; publishMode: string; publishAt: string; requireAck: boolean }>({
    type: seed?.type ?? "story", title: seed?.title ?? "", excerpt: seed?.excerpt ?? "", body: seed?.body ?? "",
    linkUrl: seed?.linkUrl ?? "", location: seed?.location ?? "", honoreeName: seed?.honoreeName ?? "",
    branch: seed?.branch ?? "", eventDate: seed?.eventDate ?? "", pinned: false, publishMode: "now", publishAt: "", requireAck: seed?.requireAck ?? false,
  });
  const [photos, setPhotos] = useState<PhotoItem[]>(() => existingPhotos(seed?.photoUrls));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    if (!f.title.trim()) return setError("Give the post a title.");
    setBusy(true); setError(null);
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => { if (k !== "photoUrls" && k !== "hasImage" && v !== "" && v != null && v !== false) fd.append(k, String(v)); });
    if (editing) fd.set("id", seed!.id!);
    const tooBig = appendPhotos(fd, photos, "photos");
    if (tooBig) { setBusy(false); return setError(tooBig); }
    try {
      const res = await fetch("/api/bulletin/post", { method: "POST", body: fd });
      if (!res.ok) { setBusy(false); return setError(await readError(res)); }
    } catch {
      setBusy(false);
      return setError("Network error — check the connection and try again.");
    }
    setBusy(false);
    onDone();
  }

  return (
    <Modal title={editing ? "Edit post" : "New post"} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type"><select value={f.type} onChange={(e) => set("type", e.target.value)} className={inp}>{POST_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></Field>
        <Field label="Branch"><select value={f.branch ?? ""} onChange={(e) => set("branch", e.target.value)} className={inp}>{BRANCHES.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></Field>
      </div>
      <Field label="Title"><input value={f.title} onChange={(e) => set("title", e.target.value)} className={inp} placeholder="Headline shown on the tile" /></Field>

      <PhotoPicker items={photos} onChange={setPhotos} max={MAX_POST_PHOTOS} />

      <Field label="Excerpt (tile teaser)"><input value={f.excerpt ?? ""} onChange={(e) => set("excerpt", e.target.value)} className={inp} placeholder="One line under the title" /></Field>
      <Field label="Body (full story)"><textarea value={f.body ?? ""} onChange={(e) => set("body", e.target.value)} rows={5} className={inp} placeholder="The full post — shown on the detail page." /></Field>

      {f.type === "event" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Event date"><DateInput value={f.eventDate ?? ""} onChange={(v) => set("eventDate", v)} /></Field>
          <Field label="Location"><input value={f.location ?? ""} onChange={(e) => set("location", e.target.value)} className={inp} /></Field>
        </div>
      ) : null}
      {f.type === "shoutout" ? (
        <Field label="Person celebrated (optional)"><input value={f.honoreeName ?? ""} onChange={(e) => set("honoreeName", e.target.value)} className={inp} placeholder="e.g. Tim Slade" /></Field>
      ) : null}

      <Field label="External link (optional)"><input value={f.linkUrl ?? ""} onChange={(e) => set("linkUrl", e.target.value)} className={inp} placeholder="https://… — tile opens this instead of a detail page" /></Field>

      <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" className="mt-0.5" checked={f.requireAck} onChange={(e) => set("requireAck", e.target.checked)} /> <span>Require acknowledgment <span className="text-muted">— readers must confirm they&rsquo;ve read it (for policies, safety notices). Leave off for regular posts.</span></span></label>

      {!editing ? (
        <>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={f.pinned} onChange={(e) => set("pinned", e.target.checked)} /> Feature at the top</label>

          <div className="rounded-lg border border-line p-3">
            <div className="text-sm font-medium text-ink mb-1.5">When to publish</div>
            <div className="flex flex-wrap gap-3 text-sm">
              {[["now", "Publish now"], ["draft", "Save as draft"], ["schedule", "Schedule"]].map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5"><input type="radio" name="publishMode" checked={f.publishMode === k} onChange={() => set("publishMode", k)} /> {label}</label>
              ))}
            </div>
            {f.publishMode === "schedule" ? (
              <div className="mt-2"><Field label="Publish on"><DateInput value={f.publishAt} onChange={(v) => set("publishAt", v)} /></Field></div>
            ) : null}
          </div>
        </>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <Actions busy={busy} onClose={onClose} onSave={save} label={editing ? "Save changes" : f.publishMode === "draft" ? "Save draft" : f.publishMode === "schedule" ? "Schedule post" : "Publish post"} />
    </Modal>
  );
}

// ---- Calendar event editor --------------------------------------------------

function EventModal({ seed, onClose, onDone }: { seed?: EventSeed; onClose: () => void; onDone: () => void }) {
  const editing = !!seed?.id;
  const [f, setF] = useState({
    title: seed?.title ?? "", kind: seed?.kind ?? "event", date: seed?.date ?? "", endDate: seed?.endDate ?? "",
    timeLabel: seed?.timeLabel ?? "", branch: seed?.branch ?? "", notes: seed?.notes ?? "",
  });
  const [photos, setPhotos] = useState<PhotoItem[]>(() => (seed?.imageUrl ? existingPhotos([seed.imageUrl]) : []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    if (!f.title.trim() || !f.date) return setError("Title and date are required.");
    setBusy(true); setError(null);
    const fd = new FormData();
    fd.set("action", editing ? "update" : "create");
    if (editing) fd.set("id", seed!.id);
    Object.entries(f).forEach(([k, v]) => { if (v) fd.set(k, v); });
    const fresh = photos.find((p) => p.kind === "new");
    if (fresh && fresh.kind === "new") fd.set("photo", fresh.file, fresh.file.name);
    else if (editing && seed?.imageUrl && photos.length === 0) fd.set("removePhoto", "true");
    try {
      const res = await fetch("/api/bulletin/event", { method: "POST", body: fd });
      if (!res.ok) { setBusy(false); return setError(await readError(res)); }
    } catch {
      setBusy(false);
      return setError("Network error — check the connection and try again.");
    }
    setBusy(false);
    onDone();
  }

  return (
    <Modal title={editing ? "Edit calendar event" : "Add calendar event"} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type"><select value={f.kind} onChange={(e) => set("kind", e.target.value)} className={inp}>{EVENT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></Field>
        <Field label="Branch"><select value={f.branch} onChange={(e) => set("branch", e.target.value)} className={inp}>{BRANCHES.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></Field>
      </div>
      <Field label="Title"><input value={f.title} onChange={(e) => set("title", e.target.value)} className={inp} placeholder="e.g. Thanksgiving — Closed" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><DateInput value={f.date} onChange={(v) => set("date", v)} /></Field>
        <Field label="End date (optional)"><DateInput value={f.endDate} onChange={(v) => set("endDate", v)} /></Field>
      </div>
      <Field label="Time note (optional)"><input value={f.timeLabel} onChange={(e) => set("timeLabel", e.target.value)} className={inp} placeholder="e.g. Closing 1:00 PM" /></Field>
      <Field label="Details (optional)"><textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={inp} placeholder="Where, what to bring, who to ask" /></Field>
      <PhotoPicker items={photos} onChange={setPhotos} max={1} label="Photo or flyer" />
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <Actions busy={busy} onClose={onClose} onSave={save} label={editing ? "Save changes" : "Add to calendar"} />
    </Modal>
  );
}

// ---- Remove (soft) with an inline confirm step -------------------------------
// Removing hides the item for everyone; the record and any acknowledgments are
// kept for the audit trail. The first tap asks, the second removes.

function useRemove(kind: "post" | "event", id: string, after?: () => void) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    setBusy(true); setError(null);
    try {
      const res = await fetch(kind === "post" ? "/api/bulletin/post" : "/api/bulletin/event", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", id }),
      });
      if (!res.ok) { setBusy(false); setError(await readError(res)); return; }
    } catch {
      setBusy(false); setError("Network error."); return;
    }
    setBusy(false); setAsking(false);
    if (after) after(); else router.refresh();
  }
  return { asking, setAsking, busy, error, confirm };
}

/** Remove control. `overlay` = round icon on a photo tile; `text` = small link in
 *  a list row; `button` = full secondary button (detail page). */
export function RemoveItem({ kind, id, variant = "text", redirectTo }: { kind: "post" | "event"; id: string; variant?: "overlay" | "text" | "button"; redirectTo?: string }) {
  const router = useRouter();
  const r = useRemove(kind, id, redirectTo ? () => { router.push(redirectTo); router.refresh(); } : undefined);
  const noun = kind === "post" ? "post" : "event";

  if (variant === "overlay") {
    return r.asking ? (
      <div className="absolute right-0 top-0 z-30 w-56 rounded-xl border border-line bg-white p-3 text-left shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="text-sm font-medium text-ink">Remove this {noun}?</div>
        <p className="mt-0.5 text-[11px] leading-snug text-muted">It disappears for everyone. Acknowledgments are kept.</p>
        {r.error ? <p className="mt-1 text-[11px] text-red-600">{r.error}</p> : null}
        <div className="mt-2 flex gap-2">
          <button onClick={() => r.setAsking(false)} className={`${btn.secondary} flex-1 px-2 py-1.5`}>Keep</button>
          <button onClick={r.confirm} disabled={r.busy} className={`${btn.danger} flex-1 px-2 py-1.5`}>{r.busy ? "Removing…" : "Remove"}</button>
        </div>
      </div>
    ) : (
      <button onClick={() => r.setAsking(true)} title={`Remove ${noun}`} aria-label={`Remove ${noun}`} className="grid h-9 w-9 place-items-center rounded-lg bg-black/45 text-white hover:bg-red-600"><Glyph name="trash" className="h-4 w-4" /></button>
    );
  }

  if (variant === "button") {
    return r.asking ? (
      <div className="w-full rounded-xl border border-red-200 bg-red-50 p-3">
        <div className="text-sm font-medium text-ink">Remove this {noun} for everyone?</div>
        <p className="mt-0.5 text-xs text-muted">It comes off the board, the calendar and the dashboard banner. The record and any acknowledgments are kept for the audit trail.</p>
        {r.error ? <p className="mt-1 text-xs text-red-600">{r.error}</p> : null}
        <div className="mt-2 flex gap-2">
          <button onClick={() => r.setAsking(false)} className={btn.secondary}>Keep it</button>
          <button onClick={r.confirm} disabled={r.busy} className={btn.danger}>{r.busy ? "Removing…" : `Remove ${noun}`}</button>
        </div>
      </div>
    ) : (
      <button onClick={() => r.setAsking(true)} className={btn.secondary}><Glyph name="trash" className="h-4 w-4" /> Remove</button>
    );
  }

  return r.asking ? (
    <span className="inline-flex items-center gap-2 text-xs">
      <span className="text-ink">Remove?</span>
      <button onClick={r.confirm} disabled={r.busy} className="min-h-8 rounded-lg bg-red-600 px-2.5 font-medium text-white hover:bg-red-700 disabled:opacity-50">{r.busy ? "…" : "Remove"}</button>
      <button onClick={() => r.setAsking(false)} className="min-h-8 px-1 font-medium text-muted hover:text-ink">Keep</button>
      {r.error ? <span className="text-red-600">{r.error}</span> : null}
    </span>
  ) : (
    <button onClick={() => r.setAsking(true)} className="min-h-8 text-xs font-medium text-muted hover:text-red-600">Remove</button>
  );
}

// ---- Buttons used by the server pages ----
export function NewPostButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={btn.primary}>New post</button>
      {open ? <PostModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} /> : null}
    </>
  );
}
export function EditPostButton({ post, variant = "text" }: { post: PostSeed; variant?: "text" | "button" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={variant === "button" ? btn.secondary : "min-h-8 text-xs font-medium text-brand-700 hover:underline"}>
        {variant === "button" ? <Glyph name="pencil" className="h-4 w-4" /> : null} Edit
      </button>
      {open ? <PostModal seed={post} onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} /> : null}
    </>
  );
}
export function NewEventButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={btn.secondary}>New event</button>
      {open ? <EventModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} /> : null}
    </>
  );
}
export function EditEventButton({ event }: { event: EventSeed }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="min-h-8 text-xs font-medium text-brand-700 hover:underline">Edit</button>
      {open ? <EventModal seed={event} onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} /> : null}
    </>
  );
}
export function PinPost({ id, pinned }: { id: string; pinned: boolean }) {
  const router = useRouter();
  async function toggle() {
    await fetch("/api/bulletin/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "pin", id }) });
    router.refresh();
  }
  return <button onClick={toggle} title={pinned ? "Unfeature" : "Feature"} aria-label={pinned ? "Unfeature" : "Feature"} className="grid h-9 w-9 place-items-center rounded-lg bg-black/45 text-white hover:bg-black/65"><Glyph name="star" filled={pinned} className="h-4 w-4" /></button>;
}
export function AckButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function ack() {
    setBusy(true);
    await fetch("/api/bulletin/ack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postId: id }) });
    router.refresh();
  }
  return <button onClick={ack} disabled={busy} className={btn.primary}>{busy ? "Confirming…" : "I've read this — Acknowledge"}</button>;
}
export function PublishNow({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    await fetch("/api/bulletin/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "publish", id }) });
    router.refresh();
  }
  return <button onClick={go} disabled={busy} className="min-h-8 text-xs font-medium text-brand-700 hover:underline disabled:opacity-50">{busy ? "Publishing…" : "Publish now"}</button>;
}
