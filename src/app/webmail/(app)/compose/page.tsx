import { redirect } from "next/navigation";
import { Suspense } from "react";
import { startCompose, type ComposeStart } from "@/lib/webmail/compose";
import { MailAuthError } from "@/lib/webmail/mailbox";
import { mailBase, requireMailSession } from "@/lib/webmail/session";
import { Icon, ICON, listHref, messageHref } from "../../ui";
import { ComposeForm } from "./compose-form";

export const metadata = { title: "New email" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ComposePage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<div className="m-6 h-96 flex-1 animate-pulse rounded-xl bg-zinc-100" />}>
      <Compose searchParams={searchParams} />
    </Suspense>
  );
}

/** Opened directly (a bookmark, a new tab or an email link): the full screen. In the app it opens as a window. */
async function Compose({ searchParams }: { searchParams: Params }) {
  const session = await requireMailSession();
  const base = await mailBase();
  const params = await searchParams;
  let start: ComposeStart;
  try {
    start = await startCompose(session, { mode: one(params.mode), f: one(params.f), u: one(params.u), draft: one(params.draft), to: one(params.to) });
  } catch (err) {
    if (err instanceof MailAuthError) redirect(`${base}/login?error=expired`);
    throw err;
  }
  const { title, defaults, folder: folderPath, uid, editingDraft } = start;
  const cancelHref = uid && !editingDraft ? messageHref(base, folderPath, uid) : listHref(base, editingDraft ? folderPath : "INBOX");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-50/60 md:p-6">
      {/* A fixed frame: title at the top, Send bar at the bottom, only the email in between scrolls. */}
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col bg-white md:rounded-lg md:border md:border-zinc-200 md:shadow-sm">
          <div
            className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 px-2 md:px-4"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
          >
            <a href={cancelHref} aria-label="Back" className="grid size-9 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 md:hidden">
              <Icon d={ICON.back} className="size-5" />
            </a>
            <h1 className="text-sm font-semibold">{title}</h1>
          </div>
          <ComposeForm defaults={defaults} cancelHref={cancelHref} doneHref={`${listHref(base, "INBOX")}?sent=1`} />
      </div>
    </div>
  );
}
