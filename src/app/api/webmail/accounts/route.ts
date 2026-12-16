import { inboxUnseen, MailAuthError } from "@/lib/webmail/mailbox";
import { getMailSession, getOtherMailSessions } from "@/lib/webmail/session";

/**
 * Unread Inbox counts for the other mailboxes signed in on this browser, for the account switcher.
 * A count is null when that mailbox couldn't be reached; "expired" when its password no longer works.
 */
export async function GET() {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const others = await getOtherMailSessions();
  const results = await Promise.all(
    others.map(async (account) => {
      try {
        return [account.email, await inboxUnseen(account)] as const;
      } catch (err) {
        return [account.email, err instanceof MailAuthError ? "expired" : null] as const;
      }
    }),
  );
  return Response.json({ counts: Object.fromEntries(results) }, { headers: { "Cache-Control": "private, no-store" } });
}
