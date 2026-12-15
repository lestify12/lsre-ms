import Link from "next/link";
import {
  assignConversationAction,
  conversationNoteAction,
  conversationReadAction,
  conversationStatusAction,
  conversationTagAction,
  leadFromConversationAction,
  linkConversationAction,
  removeConversationNoteAction,
  sendReplyAction,
  simulateInboundAction,
} from "@/actions/marketing";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField, TextAreaField, TextField } from "@/components/form";
import { Icon } from "@/components/icons";
import { Avatar, Badge, Card, cn, NoAccess, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can, socialScope, type CurrentUser } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { SocialPlatform } from "@/lib/db-types";
import { formatAed, formatDateTime } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { assignableUsers, handoverTargets } from "@/lib/services/marketing/common";
import { getConversation, INBOX_FILTERS, inboxCounts, listConversations, type InboxFilter } from "@/lib/services/marketing/inbox";
import { marketingLeadTone, priorityTone } from "@/lib/tones";
import { ActivityList, DemoBadge, NotesCard, PlatformTag, TagsCard, type Messages } from "../_ui";

const PLATFORMS: SocialPlatform[] = ["instagram", "facebook", "whatsapp"];

export default async function InboxPage({ searchParams }: PageProps<"/[locale]/marketing/inbox">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketing")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.inbox;
  const sp = await searchParams;
  const rawView = searchParam(sp, "view");
  const view: InboxFilter = INBOX_FILTERS.includes(rawView as InboxFilter) ? (rawView as InboxFilter) : "all";
  const rawPlatform = searchParam(sp, "platform");
  const platform = PLATFORMS.includes(rawPlatform as SocialPlatform) ? (rawPlatform as SocialPlatform) : undefined;
  const agentId = searchParam(sp, "agent");
  const q = searchParam(sp, "q")?.trim() || undefined;
  const selectedId = searchParam(sp, "c");
  const scopeAll = socialScope(user) === "all";
  const agentFilter = agentId && /^[0-9a-f-]{36}$/i.test(agentId) ? agentId : undefined;

  const [rows, counts, assignable, selected] = await Promise.all([
    listConversations(user, { filter: view, platform, agentId: agentFilter, q }),
    inboxCounts(user),
    assignableUsers(user),
    selectedId && /^[0-9a-f-]{36}$/i.test(selectedId) ? getConversation(user, selectedId).catch(() => null) : Promise.resolve(null),
  ]);
  const base = `/${locale}/marketing/inbox`;
  const query = (patch: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = { view: view === "all" ? undefined : view, platform, agent: agentFilter, q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const s = params.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="grid gap-4 lg:grid-cols-[13rem_minmax(18rem,22rem)_1fr]">
        {/* Filters */}
        <aside className={cn("space-y-4", selected && "hidden lg:block")}>
          <nav aria-label={mk.filter} className="space-y-0.5 text-sm">
            {INBOX_FILTERS.map((f) => (
              <FilterLink key={f} href={query({ view: f === "all" ? undefined : f, platform: undefined, c: undefined })} active={view === f && !platform} label={t.views[f]} count={counts[f === "all" ? "open" : f]} icon="inbox" />
            ))}
          </nav>
          <div>
            <h2 className="mb-1 px-2 text-xs font-medium text-zinc-500">{t.platforms}</h2>
            <nav aria-label={t.platforms} className="space-y-0.5 text-sm">
              {PLATFORMS.map((p) => (
                <FilterLink key={p} href={query({ platform: platform === p ? undefined : p, c: undefined })} active={platform === p} label={mk.platform[p]} count={counts[p]} icon={p} />
              ))}
            </nav>
          </div>
          <form action={base} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
            {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
            {platform ? <input type="hidden" name="platform" value={platform} /> : null}
            <label className="grid gap-1 text-xs font-medium text-zinc-600">
              {mk.search}
              <input name="q" defaultValue={q ?? ""} placeholder={t.searchPlaceholder} className="h-9 w-full min-w-0 rounded-md border border-zinc-300 px-2 text-sm font-normal" />
            </label>
            {scopeAll || assignable.length > 1 ? (
              <label className="grid gap-1 text-xs font-medium text-zinc-600">
                {t.agent}
                <select name="agent" defaultValue={agentFilter ?? ""} className="h-9 rounded-md border border-zinc-300 px-2 text-sm font-normal">
                  <option value="">{t.anyAgent}</option>
                  {assignable.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="flex gap-2">
              <button type="submit" className="h-8 rounded-md bg-zinc-900 px-3 text-sm font-medium text-white">{mk.filter}</button>
              {q || agentFilter ? <Link href={query({ q: undefined, agent: undefined })} className="flex h-8 items-center rounded-md px-3 text-sm text-zinc-600 hover:bg-zinc-100">{mk.clear}</Link> : null}
            </div>
          </form>
          {can(user, "simulateSocialEvents") ? <SimulateNew key={selected?.id ?? ""} m={m} locale={locale} /> : null}
        </aside>

        {/* Conversation list */}
        <section aria-label={t.title} className={cn("min-w-0 rounded-xl border border-zinc-200 bg-white", selected && "hidden lg:block")}>
          {rows.length === 0 ? (
            <div className="p-6 text-center text-sm text-zinc-500">
              <p className="font-medium text-zinc-700">{t.empty}</p>
              <p className="mt-1">{t.emptyHint}</p>
            </div>
          ) : (
            <ul className="max-h-[calc(100vh-14rem)] divide-y divide-zinc-100 overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link
                    href={query({ c: r.id })}
                    aria-current={r.id === selected?.id ? "true" : undefined}
                    className={cn("flex gap-3 px-3 py-3 hover:bg-zinc-50", r.id === selected?.id && "bg-zinc-100 hover:bg-zinc-100")}
                  >
                    <Avatar name={r.displayName} className="size-9 text-xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-sm", r.unreadCount > 0 ? "font-semibold text-zinc-900" : "font-medium text-zinc-800")}>{r.displayName}</span>
                        <span className="shrink-0 text-[0.6875rem] text-zinc-500">{r.lastMessageAt ? formatDateTime(r.lastMessageAt, locale) : ""}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <PlatformTag platform={r.platform} m={m} iconOnly />
                        <p dir="auto" className={cn("truncate text-sm", r.unreadCount > 0 ? "text-zinc-900" : "text-zinc-500")}>{r.lastMessagePreview}</p>
                        {r.unreadCount > 0 ? (
                          <span className="ms-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-orange-500 px-1.5 text-[0.6875rem] font-semibold text-white" aria-label={fmt(t.unreadCount, { n: r.unreadCount })}>
                            {r.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                        <span>{r.assigneeName ?? mk.unassigned}</span>
                        {r.leadReference ? <span>· {r.leadReference}</span> : null}
                        {r.status === "closed" ? <span>· {mk.enums.conversationStatus.closed}</span> : null}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Conversation */}
        <section className={cn("min-w-0", !selected && "hidden lg:block")}>
          {selected ? (
            <ConversationView conv={selected} user={user} m={m} locale={locale} backHref={query({ c: undefined })} assignable={assignable} handover={can(user, "assignSocial") ? [] : await handoverTargets()} />
          ) : (
            <div className="grid h-64 place-items-center rounded-xl border border-dashed border-zinc-300 text-sm text-zinc-500">{selectedId ? m.common.noAccess : t.pick}</div>
          )}
        </section>
      </div>
    </>
  );
}

function FilterLink({ href, active, label, count, icon }: { href: string; active: boolean; label: string; count: number; icon: "inbox" | SocialPlatform }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", active ? "bg-zinc-100 font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-50")}>
      <Icon name={icon} className="size-4 text-zinc-400" />
      <span className="flex-1 truncate">{label}</span>
      <span className="text-xs text-zinc-400 tabular-nums">{count}</span>
    </Link>
  );
}

type Conv = NonNullable<Awaited<ReturnType<typeof getConversation>>>;
type UserOption = { id: string; fullName: string };

function ConversationView({
  conv,
  user,
  m,
  locale,
  backHref,
  assignable,
  handover,
}: {
  conv: Conv;
  user: CurrentUser;
  m: Messages;
  locale: "en" | "ar";
  backHref: string;
  assignable: UserOption[];
  handover: UserOption[];
}) {
  const mk = m.marketing;
  const t = mk.inbox;
  const hidden = { conversationId: conv.id };
  const windowClosed = conv.platform === "whatsapp" && conv.lastInboundAt && new Date().getTime() - new Date(conv.lastInboundAt).getTime() > 24 * 3_600_000;
  const managers = can(user, "assignSocial");
  const options = (managers ? assignable : handover).map((u) => ({ value: u.id, label: u.id === user.id ? `${u.fullName} (${mk.you})` : u.fullName }));

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_18rem]">
      <div className="min-w-0 rounded-xl border border-zinc-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={backHref} className="text-sm text-zinc-500 hover:text-zinc-900 lg:hidden">
              ← {mk.back}
            </Link>
            <Avatar name={conv.displayName} className="size-9 text-xs" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-semibold text-zinc-900">{conv.displayName}</h2>
                <Badge tone={conv.status === "open" ? "green" : "gray"}>{mk.enums.conversationStatus[conv.status]}</Badge>
                {conv.isDemo ? <DemoBadge m={m} /> : null}
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <PlatformTag platform={conv.platform} m={m} />
                {conv.username ? <span dir="ltr">@{conv.username}</span> : null}
                <span>· {conv.assigneeName ?? mk.unassigned}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            <ActionForm action={conversationReadAction} inline submitLabel={conv.unreadCount > 0 ? t.markRead : t.markUnread} submitVariant="ghost">
              <input type="hidden" name="conversationId" value={conv.id} />
              <input type="hidden" name="read" value={conv.unreadCount > 0 ? "yes" : "no"} />
            </ActionForm>
            <ActionForm action={conversationStatusAction} inline submitLabel={conv.status === "open" ? t.close : t.reopen} submitVariant="secondary">
              <input type="hidden" name="conversationId" value={conv.id} />
              <input type="hidden" name="status" value={conv.status === "open" ? "closed" : "open"} />
            </ActionForm>
          </div>
        </header>

        <ol className="max-h-[calc(100vh-24rem)] min-h-48 space-y-3 overflow-y-auto bg-zinc-50/60 px-4 py-4" aria-label={mk.history}>
          {conv.messages.map((msg) => {
            const out = msg.direction === "outbound";
            return (
              <li key={msg.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-xs", out ? "rounded-ee-sm bg-zinc-900 text-white" : "rounded-es-sm border border-zinc-200 bg-white text-zinc-900")}>
                  <p dir="auto" className="whitespace-pre-line">{msg.body}</p>
                  <div className={cn("mt-1 flex flex-wrap items-center gap-1.5 text-[0.6875rem]", out ? "text-zinc-300" : "text-zinc-500")}>
                    {out ? <span>{msg.senderName ?? t.you}</span> : null}
                    <span>{formatDateTime(msg.sentAt, locale)}</span>
                    {msg.delivery === "simulated" ? <span title={mk.simulatedNote}>· {mk.simulated}</span> : null}
                    {msg.delivery === "failed" ? <span>· {fmt(t.failed, { error: msg.error ?? "" })}</span> : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="border-t border-zinc-100 p-4">
          {conv.status === "closed" ? (
            <p className="text-sm text-zinc-500">{t.closedNotice}</p>
          ) : (
            <>
              {windowClosed ? <p className="mb-2 text-xs text-amber-700">{t.whatsappWindow}</p> : null}
              <ActionForm action={sendReplyAction} submitLabel={t.send} resetOnSuccess>
                <input type="hidden" name="conversationId" value={conv.id} />
                <TextAreaField name="body" label={t.reply} placeholder={t.replyPlaceholder} rows={3} required maxLength={4096} />
              </ActionForm>
              <p className="mt-1 text-xs text-zinc-500">{mk.simulatedNote}</p>
            </>
          )}
          {can(user, "simulateSocialEvents") ? (
            <div className="mt-4 border-t border-dashed border-zinc-200 pt-3">
              <FormDrawer label={t.simulateReply} description={t.simulateHint} size="md" variant="ghost">
                <ActionForm action={simulateInboundAction} submitLabel={t.add}>
                  <input type="hidden" name="conversationId" value={conv.id} />
                  <TextAreaField name="body" label={t.message} rows={4} required />
                </ActionForm>
              </FormDrawer>
            </div>
          ) : null}
        </div>
      </div>

      <div className="space-y-4">
        <Card title={t.customer}>
          <dl className="space-y-2 text-sm">
            <Row label={m.common.name} value={conv.displayName} />
            {conv.username ? <Row label={t.username} value={<span dir="ltr">@{conv.username}</span>} /> : null}
            {conv.phone ? (
              <Row
                label={t.phone}
                value={
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span dir="ltr">{conv.phone}</span>
                    {!conv.phoneVerified ? <span title={mk.notVerifiedHint}><Badge tone="amber">{mk.notVerified}</Badge></span> : null}
                  </span>
                }
              />
            ) : null}
            <Row label={t.firstContact} value={formatDateTime(conv.createdAt, locale)} />
            {conv.otherAccounts.length > 0 ? (
              <Row
                label={t.otherAccounts}
                value={
                  <span className="flex flex-wrap gap-2">
                    {conv.otherAccounts.map((a) => (
                      <PlatformTag key={a.id} platform={a.platform} m={m} />
                    ))}
                  </span>
                }
              />
            ) : null}
          </dl>
        </Card>

        <Card title={t.lead}>
          {conv.lead ? (
            <div className="space-y-2 text-sm">
              <Link href={`/${locale}/marketing/leads/${conv.lead.id}`} className="font-medium text-zinc-900 hover:underline">
                {conv.lead.reference} · {conv.lead.fullName}
              </Link>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={marketingLeadTone(conv.lead.status)}>{mk.enums.leadStatus[conv.lead.status]}</Badge>
                <Badge tone={priorityTone(conv.lead.priority)}>{mk.enums.priority[conv.lead.priority]}</Badge>
              </div>
              <dl className="space-y-1.5">
                {conv.lead.interestedProperty ? <Row label={mk.leads.interest} value={conv.lead.interestedProperty} /> : null}
                {conv.lead.budgetMax ? <Row label={mk.leads.budget} value={formatAed(conv.lead.budgetMax, locale, 0)} /> : null}
                <Row label={mk.leads.assigned} value={conv.lead.assigneeName ?? mk.unassigned} />
                {conv.lead.nextFollowUpAt ? <Row label={mk.leads.followUp} value={formatDateTime(conv.lead.nextFollowUpAt, locale)} /> : null}
              </dl>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-zinc-500">{t.noLead}</p>
              <div className="flex flex-wrap items-center gap-2">
                <ActionForm action={leadFromConversationAction} inline submitLabel={t.createLead}>
                  <input type="hidden" name="conversationId" value={conv.id} />
                  <input type="hidden" name="locale" value={locale} />
                </ActionForm>
                <FormDrawer label={t.linkLead} size="md">
                  <ActionForm action={linkConversationAction} submitLabel={t.link}>
                    <input type="hidden" name="conversationId" value={conv.id} />
                    <TextField name="reference" label={t.leadReference} placeholder="ML-000001" dir="ltr" />
                  </ActionForm>
                </FormDrawer>
              </div>
            </div>
          )}
        </Card>

        <Card
          title={t.assignment}
          actions={
            managers || conv.assignedUserId === user.id ? (
              <FormDrawer label={mk.assignTo} size="md">
                <ActionForm action={assignConversationAction} submitLabel={mk.assign}>
                  <input type="hidden" name="conversationId" value={conv.id} />
                  <SelectField
                    name="assigneeId"
                    label={mk.assignTo}
                    defaultValue={conv.assignedUserId ?? "none"}
                    options={[{ value: "none", label: mk.unassigned }, ...options]}
                  />
                </ActionForm>
              </FormDrawer>
            ) : null
          }
        >
          <p className="text-sm text-zinc-700">{conv.assigneeName ?? mk.unassigned}</p>
          {managers || conv.assignedUserId === user.id ? null : conv.assignedUserId === null ? (
            <div className="mt-2">
              <ActionForm action={assignConversationAction} submitLabel={mk.takeIt}>
                <input type="hidden" name="conversationId" value={conv.id} />
                <input type="hidden" name="assigneeId" value={user.id} />
              </ActionForm>
            </div>
          ) : null}
        </Card>

        <TagsCard tags={conv.tags} m={m} action={conversationTagAction} hidden={hidden} />
        <NotesCard
          notes={conv.notes}
          m={m}
          locale={locale}
          addAction={conversationNoteAction}
          removeAction={removeConversationNoteAction}
          hidden={hidden}
          userId={user.id}
          canRemoveAny={socialScope(user) === "all"}
        />
        <Card title={mk.history}>
          <ActivityList items={conv.activity} m={m} locale={locale} />
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="min-w-0 break-words text-zinc-900">{value}</dd>
    </div>
  );
}

function SimulateNew({ m, locale }: { m: Messages; locale: "en" | "ar" }) {
  const t = m.marketing.inbox;
  return (
    <FormDrawer label={t.simulateNew} description={t.simulateHint} size="md" className="w-full">
      <ActionForm action={simulateInboundAction} submitLabel={t.add}>
        <input type="hidden" name="locale" value={locale} />
        <SelectField name="platform" label={m.marketing.campaigns.platform} options={PLATFORMS.map((p) => ({ value: p, label: m.marketing.platform[p] }))} />
        <TextField name="name" label={t.senderName} required />
        <TextAreaField name="body" label={t.message} rows={4} required />
      </ActionForm>
    </FormDrawer>
  );
}
