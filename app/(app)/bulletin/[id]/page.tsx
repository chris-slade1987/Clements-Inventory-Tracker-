import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { branchLabel } from "@/lib/management";
import { postDetail, postTypeLabel, canAuthorBulletin, myAck, ackSummary, postPhotoPaths, postPhotoUrl } from "@/lib/bulletin";
import { EditPostButton, AckButton, RemoveItem } from "../BulletinClient";
import Glyph from "@/components/Glyph";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");

const CHIP: Record<string, string> = {
  story: "bg-emerald-100 text-emerald-800",
  announcement: "bg-teal-100 text-teal-800",
  shoutout: "bg-lime-100 text-lime-800",
  event: "bg-cyan-100 text-cyan-800",
};

export default async function BulletinDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const post = await postDetail(id);
  const author = await canAuthorBulletin(user);
  if (!post || (!post.published && !author)) notFound();
  const photoUrls = postPhotoPaths(post).map((_, i) => postPhotoUrl(post.id, i, post.updatedAt));
  const seed = { id: post.id, type: post.type, title: post.title, excerpt: post.excerpt, body: post.body, linkUrl: post.linkUrl, location: post.location, honoreeName: post.honoreeName, branch: post.branch, eventDate: post.eventDate ? post.eventDate.toISOString().slice(0, 10) : null, requireAck: post.requireAck, hasImage: !!post.imagePath, photoUrls };
  const [mine, summary] = await Promise.all([
    post.requireAck ? myAck(post.id, user.id) : Promise.resolve(null),
    post.requireAck && author ? ackSummary(post.id) : Promise.resolve(null),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/bulletin" className="text-sm text-brand-700 hover:underline">← Back to bulletin</Link>

      {!post.published ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {post.publishAt ? `Scheduled — goes live ${fmt(post.publishAt)}.` : "Draft — not published yet."} Only authors can see this preview.
        </div>
      ) : null}

      <Card className="mt-3 overflow-hidden">
        {photoUrls.length ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrls[0]} alt={post.imageAlt ?? ""} className="h-56 sm:h-72 w-full object-cover" />
        ) : (
          <div className="h-24 bg-emerald-grad" />
        )}
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${CHIP[post.type] ?? CHIP.story}`}>{postTypeLabel(post.type)}</span>
            {post.pinned ? <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-700">★ Featured</span> : null}
            {post.branch ? <span className="text-[11px] text-muted">{branchLabel(post.branch)}</span> : null}
            {author ? <span className="ml-auto"><EditPostButton post={seed} /></span> : null}
          </div>

          <h1 className="mt-3 text-2xl sm:text-3xl font-light tracking-tight text-ink text-balance">{post.title}</h1>

          {post.eventDate ? (
            <div className="mt-2 inline-flex items-center gap-2 rounded-lg bg-cyan-50 px-3 py-1.5 text-sm text-cyan-800">
              <Glyph name="calendar" className="h-4 w-4" /> {fmt(post.eventDate)}{post.location ? ` · ${post.location}` : ""}
            </div>
          ) : null}
          {post.honoreeName ? <div className="mt-2 inline-flex items-center gap-1.5 text-sm text-violet-700"><Glyph name="star" className="h-4 w-4" /> Celebrating {post.honoreeName}</div> : null}

          {post.body ? (
            <div className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed text-ink/90">{post.body}</div>
          ) : post.excerpt ? (
            <p className="mt-4 text-[15px] leading-relaxed text-ink/90">{post.excerpt}</p>
          ) : null}

          {photoUrls.length > 1 ? (
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {photoUrls.slice(1).map((u, i) => (
                <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border border-line" aria-label={`Open photo ${i + 2}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" className="aspect-[4/3] w-full object-cover transition-transform duration-200 hover:scale-[1.02]" />
                </a>
              ))}
            </div>
          ) : null}

          {post.linkUrl ? (
            <a href={post.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">Read more ↗</a>
          ) : null}

          {/* Acknowledgment */}
          {post.requireAck && post.published ? (
            <div className="mt-5">
              {mine ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  <Glyph name="shield" className="h-4 w-4" /> You acknowledged this on {fmt(mine.acknowledgedAt)}.
                </div>
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
                  <div className="mb-2 text-sm font-medium text-amber-900">This post requires your acknowledgment.</div>
                  <AckButton id={post.id} />
                </div>
              )}
              {author && summary ? (
                <div className="mt-3 rounded-lg border border-line p-3">
                  <div className="text-xs font-semibold text-ink">Acknowledgments · {summary.count} of {summary.total} staff</div>
                  {summary.who.length === 0 ? (
                    <p className="mt-1 text-xs text-muted">No one has acknowledged yet.</p>
                  ) : (
                    <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                      {summary.who.map((w, i) => (
                        <li key={i} className="tabular-nums"><span className="text-ink">{w.name}</span> · {fmt(w.at)}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-6 border-t border-line pt-3 text-xs text-muted">
            {post.authorName ? `Posted by ${post.authorName}` : "Posted"} · {fmt(post.createdAt)}
          </div>
          {author ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <EditPostButton post={seed} variant="button" />
              <RemoveItem kind="post" id={post.id} variant="button" redirectTo="/bulletin" />
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
