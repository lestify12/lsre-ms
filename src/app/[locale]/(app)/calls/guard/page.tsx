import Link from "next/link";
import { markReviewedAction } from "@/actions/guard";
import { ActionForm } from "@/components/form";
import { CallsTextsSwitch, flagLabel } from "@/components/sms-thread";
import { Badge, cn, Empty, NoAccess } from "@/components/ui";
import type { Messages } from "@/i18n/en";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { searchParam } from "@/lib/search-params";
import { canSeeGuard, guardItems, type GuardItem } from "@/lib/services/guard";

// Per-user data: render on request.
export const instant = false;

const TZ = "Asia/Dubai";

function sourceLabel(s: GuardItem["source"], t: Messages["calls"]) {
  return { call: t.sourceCall, sms: t.sourceSms, whatsapp: t.sourceWhatsapp, viewing: t.sourceViewing, location: t.sourceLocation }[s];
}

function issueLabel(i: NonNullable<GuardItem["issue"]>, t: Messages["calls"]) {
  return { not_visited: t.viewingNotVisited, no_location: t.viewingNoLocation, mock_location: t.mockLocation }[i];
}

export default async function GuardPage({ searchParams }: PageProps<"/[locale]/calls/guard">) {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  if (!canSeeGuard(user)) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const view = searchParam(sp, "view") === "reviewed" ? "reviewed" : "open";
  const all = await guardItems(user, locale);
  const items = all.filter((i) => (view === "reviewed" ? i.reviewed : !i.reviewed));
  const openCount = all.filter((i) => !i.reviewed).length;
  const loc = locale === "ar" ? "ar-AE" : "en-GB";
  const when = (iso: string, source: GuardItem["source"]) =>
    source === "location"
      ? new Date(iso).toLocaleDateString(loc, { timeZone: TZ, day: "numeric", month: "short" })
      : new Date(iso).toLocaleString(loc, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const base = `/${locale}/calls/guard`;

  return (
    <>
      <div className="mb-5">
        <CallsTextsSwitch current="guard" locale={locale} m={m} guard />
        <h1 className="font-display text-2xl font-medium text-zinc-900">{t.guardTitle}</h1>
        <p className="mt-0.5 text-sm text-zinc-500">{t.guardHelp}</p>
      </div>

      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-100 p-3">
          <nav className="flex w-fit gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
            {(
              [
                ["open", `${t.guardOpen}${openCount ? ` ${openCount}` : ""}`],
                ["reviewed", t.guardReviewed],
              ] as const
            ).map(([key, label]) => (
              <Link
                key={key}
                href={key === "open" ? base : `${base}?view=reviewed`}
                aria-current={key === view ? "page" : undefined}
                className={cn("rounded-md px-3 py-1.5 font-medium", key === view ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        {items.length === 0 ? (
          <div className="p-4">
            <Empty>{t.guardNone}</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {items.map((i) => (
              <li key={`${i.source}:${i.id}`} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <Badge tone="gray">{sourceLabel(i.source, t)}</Badge>
                    <span className="font-medium text-zinc-900">{i.agentName ?? "—"}</span>
                    {i.clientName ? <bdi className="text-zinc-500">· {i.clientName}</bdi> : null}
                    <span className="text-xs text-zinc-400 tabular-nums">{when(i.at, i.source)}</span>
                  </div>
                  {i.issue ? (
                    <div className="text-sm text-rose-800">
                      <span className="font-medium">{issueLabel(i.issue, t)}</span>
                      {i.detail ? (
                        <span className="text-rose-700/80">
                          {" · "}
                          {i.issue === "mock_location" ? t.mockLocationDetail.replace("{n}", i.detail) : i.detail}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {i.flags.length > 0 ? (
                    <ul className="space-y-1 text-sm text-rose-900">
                      {i.flags.map((f, n) => (
                        <li key={n}>
                          <span className="font-medium">{flagLabel(f.kind, m)}:</span> {f.note}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link href={i.href} className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50">
                    {t.open}
                  </Link>
                  {!i.reviewed ? (
                    <ActionForm action={markReviewedAction} inline submitLabel={t.markReviewed} submitVariant="secondary">
                      <input type="hidden" name="source" value={i.source} />
                      <input type="hidden" name="id" value={i.id} />
                    </ActionForm>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
