import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { messageAction } from "@/actions/webmail";
import { cn } from "@/components/ui";
import { getMessage, listFolders, MailAuthError, MailUnavailableError, type Address } from "@/lib/webmail/mailbox";
import { messageDocument, plainTextHtml, safeMessageHtml } from "@/lib/webmail/render";
import { endMailSession, mailBase, requireMailSession } from "@/lib/webmail/session";
import { folderHref, Icon, ICON, longDate, MailShell, Notice } from "../ui";
import { MessageFrame } from "./message-frame";

export const metadata = { title: "Email" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ReadPage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<div className="m-6 h-64 animate-pulse rounded-xl bg-zinc-100" />}>
      <ReadMessage searchParams={searchParams} />
    </Suspense>
  );
}

function who(a: Address) {
  return a.name ? `${a.name} <${a.address}>` : a.address;
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function ReadMessage({ searchParams }: { searchParams: Params }) {
  const session = await requireMailSession();
  const base = await mailBase();
  const params = await searchParams;
  const folderPath = one(params.f) || "INBOX";
  const uid = Number(one(params.u));
  const showImages = one(params.img) === "1";
  if (!Number.isInteger(uid) || uid <= 0) redirect(folderHref(base, folderPath));

  let folders, msg;
  try {
    [folders, msg] = await Promise.all([listFolders(session), getMessage(session, folderPath, uid)]);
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
  const folder = folders.find((f) => f.path === folderPath);
  const back = folderHref(base, folderPath);
  if (!msg) {
    return (
      <MailShell base={base} email={session.email} folders={folders} current={folderPath} title={folder?.name ?? "Mail"}>
        <div className="p-6">
          <Notice>This email is no longer here. It may have been moved or deleted.</Notice>
          <Link href={back} className="mt-4 inline-block text-sm underline">
            Back to {folder?.name ?? "Inbox"}
          </Link>
        </div>
      </MailShell>
    );
  }

  const q = `f=${encodeURIComponent(folderPath)}&u=${uid}`;
  const attachmentUrl = (extra: string) => `/api/webmail/attachment?${q}&${extra}`;
  let body: string;
  let blocked = 0;
  if (msg.html) {
    const safe = safeMessageHtml(msg.html, { allowRemoteImages: showImages, cidUrl: (cid) => attachmentUrl(`c=${encodeURIComponent(cid)}`) });
    body = safe.html;
    blocked = safe.blockedImages;
  } else {
    body = plainTextHtml(msg.text);
  }
  const doc = messageDocument(body, showImages);
  const files = msg.attachments.filter((a) => !a.inline);
  const role = folder?.role;

  const actions: { op: string; label: string; icon: string }[] = [
    role === "junk"
      ? { op: "inbox", label: "Not spam", icon: ICON.inbox }
      : role === "trash"
        ? { op: "inbox", label: "Move to Inbox", icon: ICON.inbox }
        : { op: "junk", label: "Spam", icon: ICON.junk },
    { op: "unread", label: "Mark unread", icon: ICON.unread },
    { op: msg.flagged ? "unflag" : "flag", label: msg.flagged ? "Unstar" : "Star", icon: ICON.star },
    { op: "trash", label: role === "trash" ? "Delete forever" : "Delete", icon: ICON.trash },
  ];

  return (
    <MailShell base={base} email={session.email} folders={folders} current={folderPath} title={folder?.name ?? "Mail"}>
      <article className="mx-auto max-w-4xl">
        <div className="flex items-center gap-1 border-b border-zinc-200 px-2 py-2 md:px-4">
          <Link href={back} className="grid size-10 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100" aria-label={`Back to ${folder?.name ?? "Inbox"}`}>
            <Icon d={ICON.back} />
          </Link>
          <div className="ms-auto flex items-center gap-1">
            {actions.map((a) => (
              <form key={a.op} action={messageAction}>
                <input type="hidden" name="f" value={folderPath} />
                <input type="hidden" name="u" value={uid} />
                <input type="hidden" name="op" value={a.op} />
                <button
                  type="submit"
                  title={a.label}
                  aria-label={a.label}
                  className={cn(
                    "grid size-10 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100",
                    a.op === "unflag" && "text-amber-500",
                    a.op === "trash" && "hover:text-rose-700",
                  )}
                >
                  <Icon d={a.icon} />
                </button>
              </form>
            ))}
          </div>
        </div>

        <header className="px-4 pt-5 md:px-6">
          <h1 className="text-xl font-semibold leading-snug text-zinc-900">{msg.subject || "(no subject)"}</h1>
          <div className="mt-4 flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-900 text-sm font-semibold text-white" aria-hidden>
              {(msg.from[0]?.name || msg.from[0]?.address || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-zinc-900">{msg.from[0]?.name || msg.from[0]?.address || "(unknown sender)"}</span>
                {msg.from[0]?.name ? <span className="truncate text-zinc-500">{msg.from[0].address}</span> : null}
              </div>
              <div className="mt-0.5 text-zinc-500">{longDate(msg.date)}</div>
              <details className="mt-1 text-zinc-600">
                <summary className="cursor-pointer select-none text-xs text-zinc-500 hover:text-zinc-800">
                  To {msg.to.map((a) => a.name || a.address).join(", ") || "—"}
                  {msg.cc.length ? `, cc ${msg.cc.length}` : ""}
                </summary>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-zinc-500">From</dt>
                  <dd className="break-all">{msg.from.map(who).join(", ")}</dd>
                  <dt className="text-zinc-500">To</dt>
                  <dd className="break-all">{msg.to.map(who).join(", ") || "—"}</dd>
                  {msg.cc.length ? (
                    <>
                      <dt className="text-zinc-500">Cc</dt>
                      <dd className="break-all">{msg.cc.map(who).join(", ")}</dd>
                    </>
                  ) : null}
                  {msg.replyTo.length ? (
                    <>
                      <dt className="text-zinc-500">Reply to</dt>
                      <dd className="break-all">{msg.replyTo.map(who).join(", ")}</dd>
                    </>
                  ) : null}
                </dl>
              </details>
            </div>
          </div>
        </header>

        {blocked > 0 ? (
          <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700 md:mx-6">
            <span>Pictures from the internet are hidden to protect your privacy.</span>
            <Link href={`${base}/read?${q}&img=1`} className="font-medium text-zinc-900 underline">
              Show pictures
            </Link>
          </div>
        ) : null}

        <div className="px-4 py-5 md:px-6">
          <MessageFrame doc={doc} title={msg.subject || "Email"} />
        </div>

        {files.length ? (
          <section className="px-4 pb-4 md:px-6" aria-label="Attachments">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium text-zinc-700">
              <Icon d={ICON.clip} className="size-4" /> {files.length} attachment{files.length === 1 ? "" : "s"}
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {files.map((a) => (
                <li key={a.index}>
                  <a
                    href={attachmentUrl(`i=${a.index}`)}
                    className="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50"
                    download={a.filename}
                  >
                    <Icon d={ICON.download} className="size-4 shrink-0 text-zinc-500" />
                    <span className="min-w-0 flex-1 truncate">{a.filename}</span>
                    <span className="shrink-0 text-xs text-zinc-500">{sizeLabel(a.size)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-zinc-200 px-4 py-4 md:px-6">
          {[
            { mode: "reply", label: "Reply", icon: ICON.reply },
            { mode: "all", label: "Reply all", icon: ICON.replyAll },
            { mode: "forward", label: "Forward", icon: ICON.forward },
          ].map((b) => (
            <Link
              key={b.mode}
              href={`${base}/compose?mode=${b.mode}&${q}`}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-300 px-4 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Icon d={b.icon} className="size-4" /> {b.label}
            </Link>
          ))}
        </div>
        <div className="h-24 md:hidden" />
      </article>
    </MailShell>
  );
}
