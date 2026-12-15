import Link from "next/link";
import { simulateLeadAdAction } from "@/actions/marketing";
import { ActionForm, FieldGrid, SelectField, TextField } from "@/components/form";
import { Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Stat, StatGroup, Table, Td, Th, cn } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can, socialScope } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { MarketingLeadStatus, MarketingPriority } from "@/lib/db-types";
import { formatAedCompact, formatDateTime, formatDay } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { campaignOptions } from "@/lib/services/marketing/content";
import { assignableUsers } from "@/lib/services/marketing/common";
import {
  listMarketingLeads,
  MARKETING_LEAD_SOURCES,
  MARKETING_LEAD_STATUSES,
  MARKETING_PRIORITIES,
  marketingLeadCounts,
  type LeadListFilters,
  type MarketingLeadSource,
} from "@/lib/services/marketing/leads";
import { marketingLeadTone, priorityTone } from "@/lib/tones";
import { DemoBadge, PlatformTag, Tabs } from "../_ui";

const SOURCE_PLATFORM: Record<MarketingLeadSource, "instagram" | "facebook" | "whatsapp" | "manual"> = {
  instagram_dm: "instagram",
  instagram_lead_ads: "instagram",
  facebook_messenger: "facebook",
  facebook_lead_ads: "facebook",
  whatsapp: "whatsapp",
  manual: "manual",
};

const VIEWS = ["open", "due", "unassigned", "mine", "all"] as const;
type View = (typeof VIEWS)[number];

export default async function SocialLeadsPage({ searchParams }: PageProps<"/[locale]/marketing/leads">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketing")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.leads;
  const sp = await searchParams;
  const pick = <T extends string>(key: string, allowed: readonly T[]) => {
    const v = searchParam(sp, key);
    return allowed.includes(v as T) ? (v as T) : undefined;
  };
  const view: View = pick("view", VIEWS) ?? "open";
  const status = pick<MarketingLeadStatus>("status", MARKETING_LEAD_STATUSES);
  const source = pick<MarketingLeadSource>("source", MARKETING_LEAD_SOURCES);
  const priority = pick<MarketingPriority>("priority", MARKETING_PRIORITIES);
  const agentRaw = searchParam(sp, "agent");
  const agentId = agentRaw && /^[0-9a-f-]{36}$/i.test(agentRaw) ? agentRaw : undefined;
  const q = searchParam(sp, "q")?.trim() || undefined;
  const filters: LeadListFilters = {
    q,
    status,
    source,
    priority,
    agentId,
    view: view === "due" || view === "unassigned" || view === "mine" ? view : undefined,
    includeClosed: view === "all",
  };
  const canSimulate = can(user, "simulateSocialEvents");
  const [rows, counts, agents, campaigns] = await Promise.all([
    listMarketingLeads(user, filters),
    marketingLeadCounts(user),
    assignableUsers(user),
    canSimulate ? campaignOptions() : Promise.resolve([]),
  ]);
  const base = `/${locale}/marketing/leads`;
  const now = new Date().getTime();
  const showUnassigned = socialScope(user) !== "own";

  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={<LinkButton href={`${base}/new`}>{t.new}</LinkButton>}
      />
      <StatGroup title={mk.nav.leads} className="mb-4">
        <Stat label={t.counts.open} value={counts.open} href={base} />
        <Stat label={t.counts.new} value={counts.new} href={`${base}?status=new`} />
        {showUnassigned ? <Stat label={t.counts.unassigned} value={counts.unassigned} tone={counts.unassigned > 0 ? "amber" : undefined} href={`${base}?view=unassigned`} /> : null}
        <Stat label={t.counts.due} value={counts.due} tone={counts.due > 0 ? "amber" : undefined} href={`${base}?view=due`} />
        <Stat label={t.counts.converted} value={counts.converted} href={`${base}?status=converted`} />
      </StatGroup>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label={mk.filter}
          items={VIEWS.filter((v) => v !== "unassigned" || showUnassigned).map((v) => ({ href: v === "open" ? base : `${base}?view=${v}`, label: t.views[v], active: v === view && !status }))}
        />
      </div>
      <form action={base} className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-white p-3 text-sm">
        {view !== "open" ? <input type="hidden" name="view" value={view} /> : null}
        <label className="grid gap-1 text-xs font-medium text-zinc-600">
          {mk.search}
          <input name="q" defaultValue={q ?? ""} placeholder={t.searchPlaceholder} className="h-9 w-72 max-w-full rounded-md border border-zinc-300 px-2 text-sm font-normal" />
        </label>
        <FilterSelect name="status" label={t.status} value={status} any={t.anyStatus} options={MARKETING_LEAD_STATUSES.map((s) => [s, mk.enums.leadStatus[s]])} />
        <FilterSelect name="source" label={t.source} value={source} any={t.anySource} options={MARKETING_LEAD_SOURCES.map((s) => [s, mk.enums.source[s]])} />
        <FilterSelect name="priority" label={t.priority} value={priority} any={t.anyPriority} options={MARKETING_PRIORITIES.map((s) => [s, mk.enums.priority[s]])} />
        {agents.length > 1 ? <FilterSelect name="agent" label={t.assigned} value={agentId} any={t.anyAgent} options={agents.map((a) => [a.id, a.fullName])} /> : null}
        <button type="submit" className="h-9 rounded-md bg-zinc-900 px-3 font-medium text-white">{mk.filter}</button>
        {q || status || source || priority || agentId ? (
          <Link href={view === "open" ? base : `${base}?view=${view}`} className="flex h-9 items-center rounded-md px-3 text-zinc-600 hover:bg-zinc-100">{mk.clear}</Link>
        ) : null}
      </form>

      <Card>
        {rows.length === 0 ? (
          <Empty>{t.empty}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.reference}</Th>
                <Th>{t.name}</Th>
                <Th>{t.source}</Th>
                <Th>{t.interest}</Th>
                <Th className="text-end">{t.budget}</Th>
                <Th>{t.status}</Th>
                <Th>{t.priority}</Th>
                <Th>{t.assigned}</Th>
                <Th>{t.followUp}</Th>
                <Th>{t.created}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const overdue = r.nextFollowUpAt && new Date(r.nextFollowUpAt).getTime() <= now && r.status !== "converted" && r.status !== "lost";
                return (
                  <tr key={r.id} className="hover:bg-zinc-50">
                    <Td className="whitespace-nowrap">
                      <Link href={`${base}/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.reference}</Link>
                    </Td>
                    <Td>
                      <Link href={`${base}/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.fullName}</Link>
                      <div className="text-xs text-zinc-500" dir="ltr">{r.instagramUsername ? `@${r.instagramUsername}` : (r.email ?? "")}</div>
                      {r.isDemo ? <div className="mt-0.5"><DemoBadge m={m} /></div> : null}
                    </Td>
                    <Td>
                      <PlatformTag platform={SOURCE_PLATFORM[r.source as MarketingLeadSource] ?? "manual"} m={m} iconOnly />{" "}
                      <span className="text-xs text-zinc-700">{mk.enums.source[r.source as MarketingLeadSource] ?? r.source}</span>
                      {r.campaignName ? <div className="max-w-48 truncate text-xs text-zinc-500">{r.campaignName}</div> : null}
                    </Td>
                    <Td className="max-w-56">
                      <div className="truncate text-sm">{r.interestedProperty ?? "—"}</div>
                      {r.propertyLocation ? <div className="truncate text-xs text-zinc-500">{r.propertyLocation}</div> : null}
                    </Td>
                    <Td className="text-end whitespace-nowrap tabular-nums">{r.budgetMax ? formatAedCompact(r.budgetMax, locale) : "—"}</Td>
                    <Td>
                      <Badge tone={marketingLeadTone(r.status)}>{mk.enums.leadStatus[r.status]}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={priorityTone(r.priority)}>{mk.enums.priority[r.priority]}</Badge>
                    </Td>
                    <Td className="whitespace-nowrap">{r.assigneeName ?? <span className="text-zinc-400">{mk.unassigned}</span>}</Td>
                    <Td className={cn("whitespace-nowrap text-xs", overdue ? "font-medium text-rose-700" : "text-zinc-600")}>
                      {r.nextFollowUpAt ? (
                        <>
                          {formatDateTime(r.nextFollowUpAt, locale)}
                          {overdue ? <div>{t.overdue}</div> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td className="text-xs whitespace-nowrap text-zinc-600">
                      {formatDay(String(r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt).slice(0, 10), locale)}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {rows.length >= 300 ? <p className="mt-3 text-xs text-zinc-500">{t.truncated}</p> : null}
      </Card>

      {canSimulate ? (
        <details className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium text-zinc-700">{t.simulateTitle}</summary>
          <p className="mt-2 text-xs text-zinc-500">{t.simulateHint}</p>
          <ActionForm action={simulateLeadAdAction} submitLabel={t.simulate} submitVariant="secondary" className="mt-3 space-y-3">
            <input type="hidden" name="locale" value={locale} />
            <FieldGrid cols={3}>
              <SelectField name="platform" label={mk.campaigns.platform} options={[{ value: "instagram", label: mk.platform.instagram }, { value: "facebook", label: mk.platform.facebook }]} />
              <SelectField name="campaignId" label={t.campaign} placeholder={t.noCampaign} options={campaigns.map((c) => ({ value: c.id, label: `${c.reference} · ${c.name}` }))} />
              <TextField name="fullName" label={t.fullName} required />
              <TextField name="email" label={t.email} type="email" dir="ltr" />
              <TextField name="interestedProperty" label={t.interestedProperty} />
            </FieldGrid>
          </ActionForm>
        </details>
      ) : null}
    </>
  );
}

function FilterSelect({ name, label, value, any, options }: { name: string; label: string; value?: string; any: string; options: [string, string][] }) {
  return (
    <label className="grid gap-1 text-xs font-medium text-zinc-600">
      {label}
      <select name={name} defaultValue={value ?? ""} className="h-9 rounded-md border border-zinc-300 px-2 text-sm font-normal">
        <option value="">{any}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
