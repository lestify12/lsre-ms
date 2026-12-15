import Link from "next/link";
import { cancelApprovalAction, decideApprovalAction } from "@/actions/approvals";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, TextField } from "@/components/form";
import { Badge, Card, Empty, PageHeader, cn } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { canDecideKind, listApprovals, type ApprovalView } from "@/lib/services/approvals";
import { approvalTone } from "@/lib/tones";

export default async function ApprovalsPage({ searchParams }: PageProps<"/[locale]/approvals">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const raw = searchParam(sp, "view");
  const view: ApprovalView = raw === "mine" || raw === "all" ? raw : "to_decide";
  const rows = await listApprovals(user, { view });
  const base = `/${locale}/approvals`;
  const views: [ApprovalView, string][] = [["to_decide", m.approvals.toDecide], ["mine", m.approvals.mine], ["all", m.approvals.all]];

  return (
    <>
      <PageHeader title={m.approvals.title} subtitle={m.approvals.subtitle} />
      <Card>
        <nav className="mb-4 flex w-fit gap-1 rounded-lg bg-zinc-100 p-1 text-sm">
          {views.map(([v, label]) => (
            <Link key={v} href={`${base}?view=${v}`} className={cn("rounded-md px-3 py-1.5 font-medium", v === view ? "bg-white text-brand-800 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}>
              {label}
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <Empty>{view === "to_decide" ? m.approvals.nothingToDecide : m.common.noResults}</Empty>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {rows.map((a) => {
              const canDecide = a.status === "pending" && a.requestedBy !== user.id && canDecideKind(user, a.kind, a.payload.teamId);
              return (
                <li key={a.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{m.enums.approvalKind[a.kind]}</Badge>
                        <Badge tone={approvalTone(a.status)}>{m.enums.approvalStatus[a.status]}</Badge>
                      </div>
                      <div className="mt-1 font-medium text-zinc-900">
                        {a.payload.link ? (
                          <Link href={`/${locale}${a.payload.link}`} className="text-brand-700 hover:underline">{a.payload.summary}</Link>
                        ) : (
                          a.payload.summary
                        )}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {a.requesterName} · {formatDateTime(a.requestedAt, locale)}
                        {a.approverName ? ` · ${m.approvals.decidedBy} ${a.approverName}, ${formatDateTime(a.decidedAt, locale)}` : ""}
                      </div>
                      <ApprovalDetail payload={a.payload} kind={a.kind} m={m} />
                      {a.requestNote ? <p className="mt-1 text-sm text-zinc-700">“{a.requestNote}”</p> : null}
                      {a.decisionNote ? <p className="mt-1 text-sm text-zinc-700">{m.approvals.decisionNote}: {a.decisionNote}</p> : null}
                    </div>
                    {a.status === "pending" && a.requestedBy === user.id ? (
                      <ActionForm action={cancelApprovalAction} inline submitLabel={m.approvals.withdraw} submitVariant="ghost" confirm={m.approvals.withdrawConfirm}>
                        <input type="hidden" name="approvalId" value={a.id} />
                      </ActionForm>
                    ) : null}
                  </div>
                  {canDecide ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <FormDrawer label={m.approvals.approve} variant="primary" description={a.payload.summary} size="md">
                        <ActionForm action={decideApprovalAction} submitLabel={m.approvals.approve}>
                          <input type="hidden" name="approvalId" value={a.id} />
                          <input type="hidden" name="decision" value="approved" />
                          <TextField name="note" label={m.approvals.note} />
                        </ActionForm>
                      </FormDrawer>
                      <FormDrawer label={m.approvals.reject} variant="danger" description={a.payload.summary} size="md">
                        <ActionForm action={decideApprovalAction} submitLabel={m.approvals.reject} submitVariant="danger">
                          <input type="hidden" name="approvalId" value={a.id} />
                          <input type="hidden" name="decision" value="rejected" />
                          <TextField name="note" label={m.approvals.reason} />
                        </ActionForm>
                      </FormDrawer>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

type Messages = Awaited<ReturnType<typeof getI18n>>["m"];

/** The proposed change, in a line or two. */
function ApprovalDetail({ payload, kind, m }: { payload: Record<string, unknown>; kind: string; m: Messages }) {
  if (kind === "split_change" && Array.isArray(payload.lines)) {
    return (
      <ul className="mt-1 text-sm text-zinc-700">
        {(payload.lines as { beneficiary: string; sharePct: number; label?: string }[]).map((l, i) => (
          <li key={i}>
            {l.label ?? m.enums.splitBeneficiary[l.beneficiary as keyof typeof m.enums.splitBeneficiary]}: {l.sharePct}%
          </li>
        ))}
      </ul>
    );
  }
  if (kind === "commission_discount") {
    const input = payload.input as { ratePct?: number; amount?: number } | undefined;
    return (
      <p className="mt-1 text-sm text-zinc-700">
        {input?.ratePct !== undefined ? `${input.ratePct}%` : `AED ${input?.amount}`} · {m.approvals.defaultRate} {String(payload.defaultRatePct)}%
      </p>
    );
  }
  return null;
}
