import Link from "next/link";
import { PageHeader, Card, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { listThreadsForUser, participantSummary } from "@/lib/threads";
import ComposeThread from "@/components/ComposeThread";
import ThreadRowActions from "./ThreadRowActions";
import type { ThreadListItem } from "@/lib/threads";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages — CanopyOS" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const showArchived = sp.view === "archived";
  const all = await listThreadsForUser(user.id);
  const archivedCount = all.filter((t) => t.archived).length;
  const threads = all.filter((t) => t.archived === showArchived);
  const unread = threads.filter((t) => t.unread && !t.archived).length;

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Internal discussions with your team, HR, and management — kept inside the portal."
        actions={<ComposeThread variant="primary" label="+ New message" />}
      />

      <div className="mb-3 flex items-center gap-2 text-sm">
        <Link href="/inbox" className={`rounded-full px-3 py-1.5 ${!showArchived ? "bg-brand-700 text-white" : "text-muted hover:text-ink"}`}>Messages</Link>
        <Link href="/inbox?view=archived" className={`rounded-full px-3 py-1.5 ${showArchived ? "bg-brand-700 text-white" : "text-muted hover:text-ink"}`}>Cleared{archivedCount ? ` (${archivedCount})` : ""}</Link>
      </div>

      {unread > 0 ? (
        <p className="mb-4 text-sm text-brand-700">
          {unread} unread {unread === 1 ? "discussion" : "discussions"}.
        </p>
      ) : null}

      {threads.length === 0 ? (
        showArchived ? (
          <EmptyState title="Nothing cleared" hint="Messages you clear land here. A cleared message comes back to your list if someone replies." />
        ) : (
          <EmptyState
            title={archivedCount ? "You're all caught up" : "No messages yet"}
            hint="Start a discussion from here, or use the “Discuss” button next to a reminder or alert to loop in the right people."
          />
        )
      ) : (
        <Card className="p-0 overflow-hidden">
          <ul className="divide-y divide-line">
            {threads.map((t: ThreadListItem) => (
              <li key={t.id} className="flex items-center hover:bg-black/[0.02]">
                <Link href={`/inbox/${t.id}`} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.unread ? "bg-red-500" : "bg-transparent"}`} />
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2">
                      <span className={`block text-sm truncate ${t.unread ? "font-semibold text-ink" : "font-medium text-ink"}`}>{t.subject}</span>
                      {t.status === "resolved" ? <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">Resolved</span> : null}
                    </span>
                    {t.contextLabel ? <span className="block text-[11px] text-brand-700">Re: {t.contextLabel}</span> : null}
                    <span className="block text-xs text-muted truncate">
                      <span className="text-slate-500">{t.lastAuthor}:</span> {t.lastMessage}
                    </span>
                    <span className="block text-[11px] text-muted mt-0.5">{participantSummary(t.participantNames)}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted mt-0.5">{t.updatedAt.toLocaleDateString()}</span>
                </Link>
                <span className="pr-2"><ThreadRowActions id={t.id} archived={t.archived} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
