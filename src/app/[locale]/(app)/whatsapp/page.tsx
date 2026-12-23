import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteChatAction, deleteChatMessageAction, sendChatTextAction } from "@/actions/social";
import { ActionForm, TextAreaField } from "@/components/form";
import { Alert, Badge, cn, Empty, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { chatForLead, getChat, listChats, waTemplates } from "@/lib/services/social-funnel";
import { ChatRefresher, TemplateForm } from "./chat-client";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f-]{36}$/i;

/** Agents' WhatsApp: their clients' chats on the company number, answered from the CRM. */
export default async function WhatsAppPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { locale, m } = await getI18n();
  const s = m.social;
  const user = await requirePermission("manageLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const leadId = one(sp.lead);
  if (leadId && UUID.test(leadId)) {
    const id = await chatForLead(user, leadId).catch(() => null);
    if (id) redirect(`/${locale}/whatsapp?c=${id}`);
  }
  const canDelete = can(user, "manageSettings");
  const q = one(sp.q) ?? "";
  const selected = one(sp.c);
  const [chats, chat] = await Promise.all([
    listChats(user, { q }),
    selected && UUID.test(selected) ? getChat(user, selected).catch(() => null) : Promise.resolve(null),
  ]);
  let templatesError: string | null = null;
  const templates =
    chat?.canWrite && chat.configured && !chat.windowOpen
      ? await waTemplates().catch((e: unknown) => {
          templatesError = e instanceof Error ? e.message : "unknown error";
          return [];
        })
      : [];
  const firstName = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] ?? "";
  const timeFmt = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone: "Asia/Dubai" });

  return (
    <>
      <div className={cn(chat && "hidden md:block")}>
        <PageHeader title={s.chatTitle} subtitle={s.chatHelp} />
      </div>
      <div className="grid min-h-[70vh] grid-cols-1 overflow-hidden rounded-xl border border-zinc-200 bg-white md:grid-cols-[20rem_1fr]">
        <aside className={cn("border-zinc-200 md:border-e", chat && "hidden md:block")}>
          <form className="border-b border-zinc-200 p-3">
            <input
              name="q"
              defaultValue={q}
              placeholder={s.searchChats}
              className="block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
              aria-label={s.searchChats}
            />
          </form>
          {chats.length === 0 ? (
            <div className="p-4">
              <Empty>{s.noChats}</Empty>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-zinc-100 overflow-y-auto">
              {chats.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/${locale}/whatsapp?c=${c.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
                    className={cn("block px-4 py-3 hover:bg-zinc-50", c.id === chat?.id && "bg-zinc-100")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-zinc-900">{c.fullName ?? c.profileName ?? c.phone}</span>
                      {c.unread > 0 ? <span className="rounded-full bg-green-600 px-1.5 text-xs font-semibold text-white">{c.unread}</span> : null}
                    </div>
                    <div className="truncate text-xs text-zinc-500">{c.lastPreview ?? c.phone}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                      {c.lastMessageAt ? <span>{timeFmt.format(new Date(c.lastMessageAt))}</span> : null}
                      {c.awaitingDirector ? <span>· {s.awaitingDirector}</span> : c.ownerName && c.ownerUserId !== user.id ? <span>· {c.ownerName}</span> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className={cn("flex min-w-0 flex-col", !chat && "hidden md:flex")}>
          {!chat ? (
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-zinc-500">{s.pickChat}</div>
          ) : (
            <>
              <ChatRefresher />
              <header className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3">
                <Link href={`/${locale}/whatsapp${q ? `?q=${encodeURIComponent(q)}` : ""}`} className="text-sm text-brand-700 md:hidden">
                  ← {s.back}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-900">{chat.fullName ?? chat.profileName ?? chat.phone}</div>
                  <div dir="ltr" className="text-xs text-zinc-500 rtl:text-end">
                    {chat.phone}
                  </div>
                </div>
                {chat.awaitingDirector ? <Badge tone="amber">{s.awaitingDirector}</Badge> : null}
                {chat.leadId ? (
                  <Link href={`/${locale}/leads/${chat.leadId}`} className="text-sm font-medium text-brand-700 hover:underline">
                    {s.openLead}
                  </Link>
                ) : null}
                {canDelete ? (
                  <ActionForm action={deleteChatAction} inline submitLabel={s.deleteChat} submitVariant="ghost" confirm={s.deleteChatConfirm}>
                    <input type="hidden" name="conversationId" value={chat.id} />
                  </ActionForm>
                ) : null}
              </header>

              <div className="flex max-h-[55vh] min-h-64 flex-1 flex-col-reverse overflow-y-auto bg-zinc-50 px-4 py-4">
                <div className="space-y-2">
                  {chat.messages.map((msg) => {
                    const out = msg.direction === "outbound";
                    return (
                      <div key={msg.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
                        <div
                          className={cn(
                            "max-w-[80%] rounded-lg px-3 py-2 text-sm shadow-sm",
                            out ? "bg-green-100 text-zinc-900" : "bg-white text-zinc-900",
                            msg.status === "failed" && "ring-1 ring-red-300",
                          )}
                        >
                          <p className="whitespace-pre-line break-words">{msg.body}</p>
                          <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-zinc-500">
                            {out ? <span>{msg.sentByName === user.fullName ? s.you : msg.sentByName}</span> : null}
                            <span>{timeFmt.format(new Date(msg.createdAt))}</span>
                            {out && s.statuses[msg.status] ? <span>· {s.statuses[msg.status]}</span> : null}
                            {canDelete ? (
                              <ActionForm
                                action={deleteChatMessageAction}
                                inline
                                submitLabel={s.deleteMessage}
                                submitVariant="ghost"
                                confirm={s.deleteMessageConfirm}
                                className="[&_button]:h-auto [&_button]:px-1 [&_button]:py-0 [&_button]:text-[11px] [&_button]:text-zinc-400 [&_button:hover]:text-red-700"
                              >
                                <input type="hidden" name="messageId" value={msg.id} />
                              </ActionForm>
                            ) : null}
                          </div>
                          {msg.error ? <p className="mt-1 text-xs text-red-700">{msg.error}</p> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <footer className="space-y-3 border-t border-zinc-200 p-4">
                {!chat.configured ? (
                  <Alert tone="amber">{s.notConfigured}</Alert>
                ) : !chat.canWrite ? (
                  <p className="text-sm text-zinc-500">{s.readOnly}</p>
                ) : chat.windowOpen ? (
                  <>
                    <p className="text-xs text-zinc-500">{s.windowOpen.replace("{time}", formatDateTime(chat.windowEndsAt, locale))}</p>
                    <ActionForm action={sendChatTextAction} submitLabel={s.send} resetOnSuccess>
                      <input type="hidden" name="conversationId" value={chat.id} />
                      <TextAreaField name="body" label={s.message} rows={3} fieldClassName="[&_label]:sr-only" />
                    </ActionForm>
                  </>
                ) : (
                  <>
                    <Alert tone="blue">{s.windowClosed}</Alert>
                    {templatesError ? (
                      <Alert tone="red">{s.templatesError.replace("{error}", templatesError)}</Alert>
                    ) : templates.length === 0 ? (
                      <p className="text-sm text-zinc-500">{s.noTemplates}</p>
                    ) : (
                      <TemplateForm
                        conversationId={chat.id}
                        templates={templates}
                        defaults={[firstName(chat.fullName ?? chat.profileName), firstName(user.fullName)]}
                        labels={{ template: s.template, choose: s.chooseTemplate, field: s.field, send: s.sendTemplate }}
                      />
                    )}
                  </>
                )}
              </footer>
            </>
          )}
        </section>
      </div>
    </>
  );
}
