import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getConversation, getMessage, MailAuthError, MailUnavailableError, type Address, type FullMessage } from "@/lib/webmail/mailbox";
import { messageDocument, plainTextHtml, safeMessageHtml } from "@/lib/webmail/render";
import { mailBase, requireMailSession, type MailSession } from "@/lib/webmail/session";
import { decodeFolder, Icon, ICON, longDate, messageHref, Notice, shortDate } from "../../../ui";
import { MessageActions } from "./message-actions";
import { MessageFrame } from "./message-frame";
import LoadingMessage from "./loading";

export const metadata = { title: "Email" };

type Props = { params: Promise<{ folder: string; uid: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function ReadPage(props: Props) {
  return (
    <Suspense fallback={<LoadingMessage />}>
      <ReadMessage {...props} />
    </Suspense>
  );
}

const who = (a: Address) => (a.name ? `${a.name} <${a.address}>` : a.address);

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

async function ReadMessage({ params, searchParams }: Props) {
  const session = await requireMailSession();
  const base = await mailBase();
  const { folder: folderParam, uid: uidParam } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const folderPath = decodeFolder(folderParam);
  const uid = Number(uidParam);
  const showImages = one(sp.img) === "1";
  const q = one(sp.q);
  const p = Number(one(sp.p)) || 1;
  if (!Number.isInteger(uid) || uid <= 0) redirect(`${base}/${encodeURIComponent(folderPath)}`);

  let msg;
  try {
    msg = await getMessage(session, folderPath, uid);
  } catch (err) {
    if (err instanceof MailAuthError) redirect(`${base}/login?error=expired`);
    if (err instanceof MailUnavailableError) {
      return (
        <div className="p-6">
          <Notice tone="red">The mail server didn&apos;t answer. Try again in a minute.</Notice>
        </div>
      );
    }
    throw err;
  }
  if (!msg) {
    return (
      <div className="p-6">
        <Notice>This email is no longer here. It may have been moved or deleted.</Notice>
      </div>
    );
  }

  const q2 = `f=${encodeURIComponent(folderPath)}&u=${uid}`;
  const attachmentUrl = (extra: string) => `/api/webmail/attachment?${q2}&${extra}`;
  let body: string;
  let blocked = 0;
  if (msg.html) {
    const safe = safeMessageHtml(msg.html, { allowRemoteImages: showImages, cidUrl: (cid) => attachmentUrl(`c=${encodeURIComponent(cid)}`) });
    body = safe.html;
    blocked = safe.blockedImages;
  } else {
    body = plainTextHtml(msg.text);
  }
  const files = msg.attachments.filter((a) => !a.inline);
  const sender = msg.from[0];
  const senderName = sender?.name || sender?.address || "(unknown sender)";
  const showPictures = `${messageHref(base, folderPath, uid, { q, p })}${q || p > 1 ? "&" : "?"}img=1`;

  return (
    <article className="min-h-full">
      <MessageActions
        folder={folderPath}
        uid={uid}
        flagged={msg.flagged}
        print={{ subject: msg.subject || "(no subject)", from: msg.from.map(who).join(", "), to: [...msg.to, ...msg.cc].map(who).join(", "), date: longDate(msg.date) }}
      />
      <div className="mx-auto max-w-4xl px-4 pb-16 md:px-8">
        <h1 className="pt-5 text-xl font-semibold leading-snug text-zinc-950">{msg.subject || "(no subject)"}</h1>

        <Suspense fallback={null}>
          <Conversation session={session} base={base} msg={msg} />
        </Suspense>

        {msg.calendar ? <InviteCard event={msg.calendar} download={attachmentUrl(`i=${msg.calendar.attachment}`)} /> : null}

        <div className="mt-4 rounded-lg border border-zinc-200 bg-white">
          <header className="flex items-start gap-3 p-4">
            <div className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-900 text-sm font-semibold text-white" aria-hidden>
              {initials(senderName)}
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-900">{senderName}</span>
                  {sender?.name ? <span className="ms-1.5 text-zinc-500">&lt;{sender.address}&gt;</span> : null}
                </div>
                <span className="shrink-0 text-xs text-zinc-500">{longDate(msg.date)}</span>
              </div>
              <details className="mt-0.5 text-zinc-600">
                <summary className="cursor-pointer select-none text-xs text-zinc-500 hover:text-zinc-800">
                  To: {msg.to.map((a) => a.name || a.address).join("; ") || "—"}
                  {msg.cc.length ? `; Cc: ${msg.cc.map((a) => a.name || a.address).join("; ")}` : ""}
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
          </header>

          {blocked > 0 ? (
            <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-zinc-100 px-3 py-2 text-xs text-zinc-700">
              <span>Pictures from the internet are hidden to protect your privacy.</span>
              <Link href={showPictures} className="font-medium text-zinc-900 underline">
                Show pictures
              </Link>
            </div>
          ) : null}

          {files.length ? (
            <ul className="flex flex-wrap gap-2 px-4 pb-3" aria-label="Attachments">
              {files.map((a) => (
                <li key={a.index}>
                  <a
                    href={attachmentUrl(`i=${a.index}`)}
                    download={a.filename}
                    className="flex max-w-64 items-center gap-2.5 rounded-md border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50"
                  >
                    <Icon d={ICON.clip} className="size-4 text-zinc-500" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-zinc-800">{a.filename}</span>
                      <span className="block text-xs text-zinc-500">{sizeLabel(a.size)}</span>
                    </span>
                    <Icon d={ICON.download} className="size-4 text-zinc-400" />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="border-t border-zinc-100 px-4 py-5">
            <MessageFrame doc={messageDocument(body, showImages)} title={msg.subject || "Email"} />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { mode: "reply", label: "Reply", icon: ICON.reply },
            { mode: "all", label: "Reply all", icon: ICON.replyAll },
            { mode: "forward", label: "Forward", icon: ICON.forward },
          ].map((b) => (
            <Link
              key={b.mode}
              href={`${base}/compose?mode=${b.mode}&${q2}`}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Icon d={b.icon} className="size-4" /> {b.label}
            </Link>
          ))}
        </div>
      </div>
    </article>
  );
}

const TZ = "Asia/Dubai";

function when(event: NonNullable<FullMessage["calendar"]>) {
  if (!event.start) return "";
  if (event.allDay) {
    const d = new Date(`${event.start}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " · all day";
  }
  const start = new Date(event.start);
  const day = start.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  return `${day} · ${time(start)}${event.end ? `–${time(new Date(event.end))}` : ""} (Dubai time)`;
}

/** A meeting invite sent with the email, with a file to add it to the person's calendar. */
function InviteCard({ event, download }: { event: NonNullable<FullMessage["calendar"]>; download: string }) {
  const cancelled = event.method?.toUpperCase() === "CANCEL";
  return (
    <div className="mt-4 flex gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
      <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-zinc-700 shadow-sm">
        <Icon d={ICON.calendar} className="size-5" />
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold text-zinc-900">
          {cancelled ? <span className="me-1.5 text-rose-700">Cancelled:</span> : null}
          {event.summary || "Meeting"}
        </div>
        <div className="mt-0.5 text-zinc-700">{when(event)}</div>
        {event.location ? <div className="mt-0.5 break-words text-zinc-600">{event.location}</div> : null}
        {event.organizer ? <div className="mt-0.5 text-xs text-zinc-500">Organiser: {event.organizer}</div> : null}
        {!cancelled ? (
          <a href={download} download="invite.ics" className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-100">
            <Icon d={ICON.download} className="size-3.5" /> Add to calendar
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** The other emails of the same conversation (replies both ways), newest last. */
async function Conversation({ session, base, msg }: { session: MailSession; base: string; msg: FullMessage }) {
  const items = await getConversation(session, msg).catch(() => []);
  if (!items.length) return null;
  return (
    <details className="mt-4 rounded-lg border border-zinc-200 bg-white" open={items.length <= 4}>
      <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900">
        {items.length} more {items.length === 1 ? "email" : "emails"} in this conversation
      </summary>
      <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
        {items.map((m) => (
          <li key={`${m.folder}:${m.uid}`}>
            <Link href={messageHref(base, m.folder, m.uid)} className="flex items-baseline gap-3 px-4 py-2 text-sm hover:bg-zinc-50">
              <span className={`w-40 shrink-0 truncate ${m.seen ? "text-zinc-700" : "font-semibold text-zinc-950"}`}>
                {m.from?.name || m.from?.address || "(unknown)"}
              </span>
              <span className="min-w-0 flex-1 truncate text-zinc-500">{m.preview || m.subject}</span>
              <span className="shrink-0 text-xs tabular-nums text-zinc-500">{shortDate(m.date)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
