import Link from "next/link";
import { Suspense } from "react";
import { cn } from "@/components/ui";
import { listMessages, MailAuthError, MailUnavailableError, type MessageSummary } from "@/lib/webmail/mailbox";
import { endMailSession, mailBase, requireMailSession } from "@/lib/webmail/session";
import { redirect } from "next/navigation";
import { folderHref, Icon, ICON, MailShell, Notice, shortDate } from "./ui";

export const metadata = { title: "Inbox" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function MailListPage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <MailList searchParams={searchParams} />
    </Suspense>
  );
}

function ListSkeleton() {
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-60 border-e border-zinc-200 bg-zinc-50/60 md:block" />
      <div className="flex-1 space-y-3 p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-zinc-100" />
        ))}
      </div>
    </div>
  );
}

async function MailList({ searchParams }: { searchParams: Params }) {
  const session = await requireMailSession();
  const base = await mailBase();
  const params = await searchParams;
  const folderPath = one(params.f) || "INBOX";
  const query = one(params.q).slice(0, 200);
  const page = Math.max(1, Number(one(params.p)) || 1);

  let data;
  try {
    data = await listMessages(session, folderPath, { page, query });
  } catch (err) {
    if (err instanceof MailAuthError) {
      await endMailSession();
      redirect(`${base}/login?error=expired`);
    }
    if (err instanceof MailUnavailableError) {
      return (
        <div className="p-6">
          <Notice tone="red">The mail server didn&apos;t answer. Reload the page in a minute.</Notice>
        </div>
      );
    }
    throw err;
  }
  const { folders, folder, messages, total, pages } = data;
  const title = folder?.name ?? "Mail";
  const showTo = folder?.role === "sent" || folder?.role === "drafts";

  return (
    <MailShell base={base} email={session.email} folders={folders} current={folder?.path} title={title}>
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3 md:px-6 md:py-4">
          <h1 className="hidden text-xl font-semibold md:block">{title}</h1>
          <form action={`${base}/`} className="relative ms-auto w-full md:w-80" role="search">
            {folderPath !== "INBOX" ? <input type="hidden" name="f" value={folderPath} /> : null}
            <Icon d={ICON.search} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              name="q"
              defaultValue={query}
              placeholder={`Search ${title}`}
              aria-label="Search"
              className="h-10 w-full rounded-lg border border-zinc-200 bg-zinc-50 ps-9 pe-3 text-sm outline-none focus:border-zinc-400 focus:bg-white"
            />
          </form>
        </div>

        {one(params.sent) ? (
          <div className="px-4 pt-3 md:px-6">
            <Notice tone="green">Your email was sent.</Notice>
          </div>
        ) : null}
        {query ? (
          <div className="flex items-center justify-between px-4 pt-3 text-sm text-zinc-600 md:px-6">
            <span>
              {total} result{total === 1 ? "" : "s"} for “{query}”
            </span>
            <Link href={folderHref(base, folderPath)} className="underline hover:text-zinc-900">
              Clear search
            </Link>
          </div>
        ) : null}

        {messages.length === 0 ? (
          <div className="px-6 py-20 text-center text-sm text-zinc-500">{query ? "Nothing matches your search." : "No emails here."}</div>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {messages.map((msg) => (
              <MessageRow key={msg.uid} base={base} folder={folderPath} msg={msg} showTo={showTo} />
            ))}
          </ul>
        )}

        {pages > 1 ? (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-3 text-sm md:px-6">
            {data.page > 1 ? (
              <Link href={folderHref(base, folderPath, { q: query, p: data.page - 1 })} className="rounded-lg px-3 py-1.5 hover:bg-zinc-100">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-zinc-500">
              Page {data.page} of {pages}
            </span>
            {data.page < pages ? (
              <Link href={folderHref(base, folderPath, { q: query, p: data.page + 1 })} className="rounded-lg px-3 py-1.5 hover:bg-zinc-100">
                Older →
              </Link>
            ) : (
              <span />
            )}
          </div>
        ) : null}
        <div className="h-24 md:hidden" />
      </div>
    </MailShell>
  );
}

function MessageRow({ base, folder, msg, showTo }: { base: string; folder: string; msg: MessageSummary; showTo: boolean }) {
  const who = showTo ? (msg.to[0] ? `To: ${msg.to[0].name || msg.to[0].address}` : "To: —") : msg.from?.name || msg.from?.address || "(unknown sender)";
  return (
    <li>
      <Link
        href={`${base}/read?f=${encodeURIComponent(folder)}&u=${msg.uid}`}
        className={cn("flex items-start gap-3 px-4 py-3 hover:bg-zinc-50 md:px-6", !msg.seen && "bg-white")}
      >
        <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", msg.seen ? "bg-transparent" : "bg-zinc-900")} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-3">
            <span className={cn("min-w-0 flex-1 truncate text-sm", msg.seen ? "text-zinc-700" : "font-semibold text-zinc-900")}>{who}</span>
            <span className={cn("shrink-0 text-xs tabular-nums", msg.seen ? "text-zinc-500" : "font-semibold text-zinc-900")}>{shortDate(msg.date)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-sm", msg.seen ? "text-zinc-600" : "font-medium text-zinc-900")}>
              {msg.subject || "(no subject)"}
            </span>
            {msg.hasAttachments ? <Icon d={ICON.clip} className="size-3.5 text-zinc-400" /> : null}
            {msg.flagged ? <Icon d={ICON.star} className="size-3.5 text-amber-500" /> : null}
            {!msg.seen ? <span className="sr-only">Unread</span> : null}
          </div>
        </div>
      </Link>
    </li>
  );
}
