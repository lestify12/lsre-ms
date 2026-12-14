import Link from "next/link";
import { markReadAction } from "@/actions/notifications";
import { ActionForm } from "@/components/form";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listNotifications, renderNotification } from "@/lib/notifications";

export default async function NotificationsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const items = await listNotifications(user.id);
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title={m.notifications.title}
        subtitle={m.notifications.subtitle}
        actions={<LinkButton href={`/${locale}/notifications/settings`} variant="secondary">{m.notifications.settings}</LinkButton>}
      />
      <Card
        title={unread > 0 ? `${m.notifications.unread} (${unread})` : m.notifications.all}
        actions={
          unread > 0 ? (
            <ActionForm action={markReadAction} submitLabel={m.notifications.markAllRead} submitVariant="ghost" inline />
          ) : null
        }
      >
        {items.length === 0 ? (
          <Empty>{m.notifications.empty}</Empty>
        ) : (
          <ul className="-my-2 divide-y divide-slate-100">
            {items.map((n) => {
              const { title, body } = renderNotification(n.kind, n.params, locale);
              return (
                <li key={n.id}>
                  <Link
                    href={`/${locale}/notifications/${n.id}`}
                    prefetch={false}
                    className="flex gap-3 rounded-md px-1 py-3 hover:bg-slate-50"
                  >
                    <span
                      aria-hidden
                      className={n.readAt ? "mt-1.5 size-2 shrink-0" : "mt-1.5 size-2 shrink-0 rounded-full bg-teal-600"}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={n.readAt ? "block text-sm text-slate-700" : "block text-sm font-semibold text-slate-900"}>
                        {!n.readAt ? <span className="sr-only">{m.notifications.unreadLabel}: </span> : null}
                        {title}
                      </span>
                      {body ? <span className="block truncate text-sm text-slate-600">{body}</span> : null}
                      <span className="block text-xs text-slate-500">
                        {m.notifications.kinds[n.kind]} · {formatDateTime(n.createdAt, locale)}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
