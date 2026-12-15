import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMessage, MailAuthError, type Address, type FullMessage } from "@/lib/webmail/mailbox";
import { mailBase, requireMailSession } from "@/lib/webmail/session";
import { Icon, ICON, listHref, longDate, messageHref } from "../../ui";
import { ComposeForm, type ComposeDefaults } from "./compose-form";

export const metadata = { title: "New email" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ComposePage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<div className="m-6 h-96 animate-pulse rounded-xl bg-zinc-100" />}>
      <Compose searchParams={searchParams} />
    </Suspense>
  );
}

const fmt = (a: Address) => (a.name ? `${a.name.replace(/[",<>]/g, "")} <${a.address}>` : a.address);

function sizeLabel(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function prefix(subject: string, tag: "Re" | "Fwd") {
  const re = tag === "Re" ? /^\s*re\s*:/i : /^\s*(fwd?|fw)\s*:/i;
  return re.test(subject) ? subject : `${tag}: ${subject}`;
}

function quoted(msg: FullMessage) {
  const from = msg.from.map(fmt).join(", ") || "someone";
  const lines = msg.text.replace(/\r\n/g, "\n").trimEnd().split("\n");
  return `\n\nOn ${longDate(msg.date)}, ${from} wrote:\n${lines.map((l) => `> ${l}`).join("\n")}`;
}

function forwarded(msg: FullMessage) {
  return [
    "",
    "",
    "---------- Forwarded message ----------",
    `From: ${msg.from.map(fmt).join(", ")}`,
    `Date: ${longDate(msg.date)}`,
    `Subject: ${msg.subject}`,
    `To: ${msg.to.map(fmt).join(", ")}`,
    ...(msg.cc.length ? [`Cc: ${msg.cc.map(fmt).join(", ")}`] : []),
    "",
    msg.text.replace(/\r\n/g, "\n").trimEnd(),
  ].join("\n");
}

async function Compose({ searchParams }: { searchParams: Params }) {
  const session = await requireMailSession();
  const base = await mailBase();
  const params = await searchParams;
  const mode = one(params.mode);
  const folderPath = one(params.f) || "INBOX";
  const uid = Number(one(params.u));
  const replying = (mode === "reply" || mode === "all" || mode === "forward") && Number.isInteger(uid) && uid > 0;

  let original: FullMessage | null = null;
  try {
    original = replying ? await getMessage(session, folderPath, uid, false) : null;
  } catch (err) {
    if (err instanceof MailAuthError) redirect(`${base}/login?error=expired`);
    throw err;
  }

  const defaults: ComposeDefaults = {
    to: one(params.to).slice(0, 500),
    cc: "",
    subject: "",
    text: "",
    inReplyTo: "",
    references: "",
    answeredFolder: "",
    answeredUid: "",
    forwardFolder: "",
    forwardUid: "",
    forwardFiles: [],
  };
  let title = "New email";
  if (original) {
    const me = session.email.toLowerCase();
    if (mode === "forward") {
      title = "Forward";
      defaults.subject = prefix(original.subject, "Fwd");
      defaults.text = forwarded(original);
      defaults.forwardFolder = folderPath;
      defaults.forwardUid = String(uid);
      defaults.forwardFiles = original.attachments.filter((a) => !a.inline).map((a) => ({ name: a.filename, size: sizeLabel(a.size) }));
    } else {
      title = mode === "all" ? "Reply all" : "Reply";
      const sentByMe = original.from.some((a) => a.address.toLowerCase() === me);
      // Replying to your own sent email goes to the people it was sent to.
      const primary = sentByMe ? original.to : original.replyTo.length ? original.replyTo : original.from;
      const seen = new Set<string>([me]);
      const pick = (list: Address[]) =>
        list.filter((a) => {
          const key = a.address.toLowerCase();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      const to = pick(primary);
      defaults.to = to.map(fmt).join(", ");
      if (mode === "all") defaults.cc = pick([...(sentByMe ? [] : original.to), ...original.cc]).map(fmt).join(", ");
      defaults.subject = prefix(original.subject, "Re");
      defaults.text = quoted(original);
      defaults.inReplyTo = original.messageId ?? "";
      defaults.references = [...original.references, ...(original.messageId ? [original.messageId] : [])].join(" ");
      defaults.answeredFolder = folderPath;
      defaults.answeredUid = String(uid);
    }
  }
  const cancelHref = original ? messageHref(base, folderPath, uid) : listHref(base, "INBOX");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-zinc-50/60">
      <div className="mx-auto max-w-4xl md:p-6">
        <div className="overflow-hidden bg-white md:rounded-lg md:border md:border-zinc-200 md:shadow-sm">
          <div
            className="flex h-12 items-center gap-2 border-b border-zinc-200 px-2 md:px-4"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
          >
            <a href={cancelHref} aria-label="Back" className="grid size-9 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 md:hidden">
              <Icon d={ICON.back} className="size-5" />
            </a>
            <h1 className="text-sm font-semibold">{title}</h1>
          </div>
          <ComposeForm defaults={defaults} cancelHref={cancelHref} />
        </div>
      </div>
    </div>
  );
}
