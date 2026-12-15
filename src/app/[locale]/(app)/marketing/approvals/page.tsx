import Link from "next/link";
import { cancelMarketingApprovalAction, decideMarketingApprovalAction } from "@/actions/marketing";
import { ActionForm } from "@/components/form";
import { Badge, Card, Empty, NoAccess, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import type { MarketingApprovalKind } from "@/lib/db-types";
import { formatAed, formatDateTime } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { approvalHistoryFor, canDecideMarketing, listMarketingApprovals, type MarketingApprovalView } from "@/lib/services/marketing/approvals";
import { marketingSettings } from "@/lib/services/marketing/common";
import { canViewContent } from "@/lib/services/marketing/content";
import { marketingApprovalTone } from "@/lib/tones";
import { DecisionForm, PlatformTag, Tabs } from "../_ui";

const VIEWS: MarketingApprovalView[] = ["to_decide", "mine", "all"];
const KINDS: MarketingApprovalKind[] = ["post", "campaign", "budget_change"];

export default async function MarketingApprovalsPage({ searchParams }: PageProps<"/[locale]/marketing/approvals">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!canViewContent(user)) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.approvals;
  const sp = await searchParams;
  const vRaw = searchParam(sp, "view");
  const view = VIEWS.includes(vRaw as MarketingApprovalView) ? (vRaw as MarketingApprovalView) : "to_decide";
  const kRaw = searchParam(sp, "kind");
  const kind = KINDS.includes(kRaw as MarketingApprovalKind) ? (kRaw as MarketingApprovalKind) : undefined;
  const [rows, settings] = await Promise.all([listMarketingApprovals(user, { view, kind }), marketingSettings()]);
  const history = await approvalHistoryFor(rows.map((r) => r.id));
  const base = `/${locale}/marketing/approvals`;
  const href = (v: string, k?: string) => `${base}?view=${v}${k ? `&kind=${k}` : ""}`;
  const allowManagers = settings?.managersApprovePosts ?? true;
  const aed = (v: unknown) => formatAed(Number(v), locale, 0);

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs label={t.title} items={VIEWS.map((v) => ({ href: href(v, kind), label: t.views[v], active: v === view }))} />
        <Tabs label={t.anyKind} items={[{ href: href(view), label: t.anyKind, active: !kind }, ...KINDS.map((k) => ({ href: href(view, k), label: mk.enums.approvalKind[k], active: k === kind }))]} />
      </div>
      {user.role === "marketing_manager" && !allowManagers ? <p className="mb-3 text-sm text-amber-700">{t.managersOff}</p> : null}

      {rows.length === 0 ? (
        <Card>
          <Empty>{t.empty}</Empty>
        </Card>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const itemHref = r.postId ? `/${locale}/marketing/posts/${r.postId}` : r.campaignId ? `/${locale}/marketing/campaigns/${r.campaignId}` : null;
            const payload = (r.payload ?? {}) as { old?: { dailyBudget: number; totalBudget: number }; new?: { dailyBudget: number; totalBudget: number } };
            const decidable = r.status === "pending" && r.requestedBy !== user.id && canDecideMarketing(user, r.kind, allowManagers);
            const trail = history.filter((h) => h.approvalId === r.id);
            return (
              <li key={r.id} className="rounded-xl border border-zinc-200 bg-white">
                <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={marketingApprovalTone(r.status)}>{mk.enums.approvalStatus[r.status]}</Badge>
                      <span className="text-xs font-medium text-zinc-500">{mk.enums.approvalKind[r.kind]}</span>
                      {r.postPlatforms?.map((p) => (
                        <PlatformTag key={p} platform={p} m={m} iconOnly />
                      ))}
                    </div>
                    <h2 className="mt-1.5 text-[0.9375rem] font-semibold text-zinc-900">
                      {itemHref ? (
                        <Link href={itemHref} className="hover:underline">{r.postTitle ?? r.campaignName ?? r.summary}</Link>
                      ) : (
                        r.summary
                      )}
                    </h2>
                    <div className="mt-1 space-y-0.5 text-sm text-zinc-600">
                      {r.kind === "budget_change" && payload.old && payload.new ? (
                        <p>{fmt(t.budgetFrom, { oldDaily: aed(payload.old.dailyBudget), newDaily: aed(payload.new.dailyBudget), oldTotal: aed(payload.old.totalBudget), newTotal: aed(payload.new.totalBudget) })}</p>
                      ) : r.kind === "campaign" && r.dailyBudget ? (
                        <p>{fmt(t.campaignBudget, { daily: aed(r.dailyBudget), total: aed(r.totalBudget) })}</p>
                      ) : r.kind === "post" && r.postScheduledAt ? (
                        <p>{fmt(t.scheduled, { date: formatDateTime(r.postScheduledAt, locale) })}</p>
                      ) : null}
                      {r.requestNote ? <p dir="auto" className="text-zinc-800">“{r.requestNote}”</p> : null}
                      <p className="text-xs text-zinc-500">{fmt(t.requestedBy, { name: r.requesterName, date: formatDateTime(r.requestedAt, locale) })}</p>
                      {r.decidedAt ? (
                        <p className="text-xs text-zinc-500">{fmt(t.decidedBy, { status: mk.enums.approvalStatus[r.status], name: r.deciderName ?? mk.system, date: formatDateTime(r.decidedAt, locale) })}</p>
                      ) : null}
                    </div>
                    {trail.length ? (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-xs font-medium text-zinc-600">{t.trail} ({trail.length})</summary>
                        <ol className="mt-2 space-y-1.5 border-s border-zinc-200 ps-3">
                          {trail.map((h) => (
                            <li key={h.id} className="text-xs text-zinc-600">
                              <span className="font-medium text-zinc-800">{t.trailAction[h.action] ?? h.action}</span> · {h.actorName} · {formatDateTime(h.createdAt, locale)}
                              {h.comment ? <p dir="auto" className="mt-0.5 text-zinc-700">“{h.comment}”</p> : null}
                            </li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    {decidable ? (
                      <div className="flex lg:justify-end">
                        <DecisionForm approvalId={r.id} m={m} action={decideMarketingApprovalAction} title={r.postTitle ?? r.campaignName ?? r.summary ?? undefined} />
                      </div>
                    ) : null}
                    {r.status === "pending" && r.requestedBy === user.id ? (
                      <div className="space-y-2">
                        <p className="text-xs text-zinc-500">{t.notYou}</p>
                        <ActionForm action={cancelMarketingApprovalAction} submitLabel={t.withdraw} submitVariant="secondary" confirm={t.withdrawConfirm}>
                          <input type="hidden" name="approvalId" value={r.id} />
                        </ActionForm>
                      </div>
                    ) : null}
                    {r.decisionComment && r.status !== "pending" ? <p dir="auto" className="rounded-md bg-zinc-50 p-2 text-sm text-zinc-700">“{r.decisionComment}”</p> : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
