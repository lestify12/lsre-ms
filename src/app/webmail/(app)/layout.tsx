import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { listFolders, MailAuthError, type Folder } from "@/lib/webmail/mailbox";
import { getMailAccounts, mailBase, requireMailSession } from "@/lib/webmail/session";
import { MailProvider } from "../mail-context";
import { ComposeDock } from "./compose/compose-dock";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";

/**
 * The mail app's frame: folders | email list | reading pane. This part loads once; moving between emails and
 * folders then loads only the list or the email.
 */
export default function MailAppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<FrameSkeleton />}>
      <MailFrame>{children}</MailFrame>
    </Suspense>
  );
}

function FrameSkeleton() {
  return (
    <div className="flex h-dvh flex-col">
      <div className="hidden h-14 shrink-0 bg-brand-700 md:block" />
      <div className="flex min-h-0 flex-1">
      <div className="hidden w-56 border-e border-zinc-200 bg-zinc-50 lg:block" />
      <div className="w-full border-e border-zinc-200 p-3 md:w-80 lg:w-96">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="mb-2 h-14 animate-pulse rounded-lg bg-zinc-100" />
        ))}
      </div>
      <div className="hidden flex-1 md:block" />
      </div>
    </div>
  );
}

async function MailFrame({ children }: { children: ReactNode }) {
  const session = await requireMailSession();
  const base = await mailBase();
  let folders: Folder[] = [];
  try {
    folders = await listFolders(session);
  } catch (err) {
    if (err instanceof MailAuthError) redirect(`${base}/login?error=expired`);
    // Mail server not answering: the list pane shows the problem and retries.
  }
  return (
    <MailProvider base={base} email={session.email} accounts={await getMailAccounts()} folders={folders}>
      <ComposeDock>
        <div className="flex h-dvh flex-col overflow-hidden">
          <TopBar />
          <div className="flex min-h-0 flex-1">
            <Sidebar />
            <div className="flex min-w-0 flex-1">{children}</div>
          </div>
        </div>
      </ComposeDock>
    </MailProvider>
  );
}
