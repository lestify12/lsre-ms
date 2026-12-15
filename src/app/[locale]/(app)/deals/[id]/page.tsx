import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addCommissionAction,
  addDealAgentAction,
  addDealFormAction,
  addDealPartyAction,
  addPaymentAction,
  commissionReceivedAction,
  commissionStatusAction,
  generateScheduleAction,
  moveDealStageAction,
  recordPaymentAction,
  removeDealAgentAction,
  removeDealPartyAction,
  replaceSplitsAction,
  toggleChecklistAction,
  updateDealTermsAction,
} from "@/actions/deals";
import { ContactPicker } from "@/components/contact-picker";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, DateField, FieldGrid, NumberField, SelectField, TextField } from "@/components/form";
import { ActivityCard } from "@/components/records/activity-card";
import { DocumentsCard } from "@/components/records/documents-card";
import { Alert, Badge, Card, DescriptionList, Empty, PageHeader, Table, Td, Th, cn } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { canAccessDeal } from "@/lib/services/access";
import { pendingApprovalsFor } from "@/lib/services/approvals";
import { can, decidesDirectly } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { DealStage } from "@/lib/db-types";
import { allowedNextStages, EXIT_STAGE, KYC_GATED_STAGES, STAGE_FLOW, TERMINAL_STAGES } from "@/lib/domain/deal-stages";
import { formatAed, formatDateTime, formatDay, formatPct, todayInDubai } from "@/lib/format";
import {
  dealAgents,
  dealAmlReports,
  dealChecklist,
  dealCommissions,
  dealForms,
  dealPaidPercent,
  dealParties,
  dealPayments,
  dealStageHistory,
  getDeal,
  suggestedCommission,
} from "@/lib/services/deals";
import { listPaymentPlans } from "@/lib/services/projects";
import { listAssignableUsers } from "@/lib/services/users";
import { commissionTone, dealTone, kycTone, paymentTone } from "@/lib/tones";

export default async function DealPage({ params }: PageProps<"/[locale]/deals/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const deal = await getDeal(user, id);
  if (!deal) notFound();

  const [canWrite, parties, agents, checklist, history, forms, payments, commissions, aml, plans, assignable, suggestion] = await Promise.all([
    // Agents can open teammates' deals but change only deals they work on.
    canAccessDeal(user, id, "write"),
    dealParties(id),
    dealAgents(id),
    dealChecklist(id),
    dealStageHistory(id),
    dealForms(id),
    dealPayments(id),
    dealCommissions(id),
    dealAmlReports(id),
    deal.projectId ? listPaymentPlans(deal.projectId) : Promise.resolve([]),
    can(user, "manageDeals") ? listAssignableUsers(user) : Promise.resolve([]),
    suggestedCommission(deal),
  ]);

  const isClosed = TERMINAL_STAGES.includes(deal.stage);
  const canEdit = can(user, "manageDeals") && canWrite && !isClosed;
  const canPay = can(user, "recordPayments") && canWrite;
  const [pendingSplits, pendingDiscounts] = await Promise.all([
    pendingApprovalsFor("commission", commissions.map((c) => c.id)),
    pendingApprovalsFor("deal", [deal.id]),
  ]);
  const canChangeSplits = decidesDirectly(user) || (can(user, "manageDeals") && canWrite);
  const canFinance = can(user, "manageCommissions") && canWrite;
  const flow = STAGE_FLOW[deal.dealType];
  const currentIndex = flow.indexOf(deal.stage);
  const nextStages = allowedNextStages(deal.dealType, deal.stage);
  const exitStage = EXIT_STAGE[deal.dealType];
  const kycMissing = parties.filter((p) => (p.role === "buyer" || p.role === "seller") && p.kycStatus !== "approved");
  const hasBuyer = parties.some((p) => p.role === "buyer");
  const paidPct = dealPaidPercent(deal.agreedPrice, payments);
  const hasSchedule = payments.some((p) => p.kind === "booking_payment" || p.kind === "installment");
  const today = todayInDubai();
  const stageLabel = (s: DealStage) => m.enums.dealStage[s];
  const kindOptions = Object.entries(m.enums.paymentKind).map(([value, label]) => ({ value, label }));
  const methodOptions = Object.entries(m.enums.paymentMethod).map(([value, label]) => ({ value, label }));
  const partyOptions = parties.map((p) => ({ value: p.contactId, label: `${p.fullName} (${m.enums.dealPartyRole[p.role]})` }));

  const payerLabel = (c: (typeof commissions)[number]) =>
    `${m.enums.commissionPayer[c.payer]}: ${c.payerContactName ?? c.payerDeveloperName ?? c.payerCoBrokerName ?? "—"}`;
  const splitWho = (s: (typeof commissions)[number]["splits"][number]) =>
    s.userName ?? s.coBrokerName ?? (s.beneficiary === "company" ? m.deals.company : m.enums.splitBeneficiary[s.beneficiary]);

  return (
    <>
      <PageHeader
        title={`${deal.reference} · ${deal.subject}`}
        subtitle={[m.enums.dealType[deal.dealType], deal.teamName, deal.agreedPrice ? formatAed(deal.agreedPrice, locale) : null].filter(Boolean).join(" · ")}
        badges={<Badge tone={dealTone(deal.stage)}>{stageLabel(deal.stage)}</Badge>}
      />
      {deal.exitReason && (deal.stage === "fallen_through" || deal.stage === "cancelled") ? (
        <div className="mb-4">
          <Alert tone="red">{m.deals.exitReason}: {deal.exitReason}</Alert>
        </div>
      ) : null}
      {aml.filter((a) => a.status === "to_submit").map((a) => (
        <div key={a.id} className="mb-4">
          <Alert tone="amber">{m.deals.amlRaised} {a.reason}</Alert>
        </div>
      ))}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {/* Stage */}
          <Card
            title={m.deals.stage}
            actions={
              canEdit && nextStages.length > 0 ? (
                <FormDrawer label={m.deals.moveStage} variant="primary">
                  <ActionForm action={moveDealStageAction} submitLabel={m.deals.moveStage}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    {kycMissing.length > 0 || !hasBuyer ? (
                      <Alert tone="amber">
                        {!hasBuyer ? m.errors.buyer_required : `${m.deals.gated}: ${kycMissing.map((p) => p.fullName).join(", ")}`}
                      </Alert>
                    ) : null}
                    <SelectField
                      name="stage"
                      label={m.deals.moveTo}
                      defaultValue={nextStages[0]}
                      options={nextStages.map((s) => ({
                        value: s,
                        label: `${stageLabel(s)}${KYC_GATED_STAGES.includes(s) && kycMissing.length > 0 ? " 🔒" : ""}`,
                      }))}
                    />
                    <TextField name="exitReason" label={m.deals.exitReason} hint={fmt(m.deals.exitReasonHint, { stage: stageLabel(exitStage) })} />
                    <TextField name="note" label={m.common.notes} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <ol className="flex flex-wrap gap-1 text-xs">
              {flow.map((s, i) => (
                <li
                  key={s}
                  className={cn(
                    "rounded-full px-2.5 py-1",
                    i < currentIndex && "bg-brand-50 text-brand-800",
                    i === currentIndex && "bg-brand-700 font-semibold text-white",
                    (i > currentIndex || currentIndex === -1) && "bg-zinc-100 text-zinc-500",
                  )}
                >
                  {stageLabel(s)}
                </li>
              ))}
            </ol>
            {canEdit && nextStages.length > 0 && (kycMissing.length > 0 || !hasBuyer) ? (
              <div className="mt-4">
                <Alert tone="amber">
                  {!hasBuyer ? m.errors.buyer_required : `${m.deals.gated}: ${kycMissing.map((p) => p.fullName).join(", ")}`}
                </Alert>
              </div>
            ) : null}
          </Card>

          {/* Checklist */}
          <Card title={m.deals.checklist}>
            {checklist.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <div className="space-y-4">
                {flow
                  .filter((s) => checklist.some((c) => c.stage === s))
                  .map((s) => (
                    <div key={s}>
                      <h3 className={cn("mb-1 text-xs font-semibold uppercase", s === deal.stage ? "text-brand-700" : "text-zinc-500")}>{stageLabel(s)}</h3>
                      <ul className="space-y-1">
                        {checklist
                          .filter((c) => c.stage === s)
                          .map((c) => (
                            <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                              <span className={cn(c.doneAt && "text-zinc-400 line-through")}>
                                {c.doneAt ? "✓ " : "○ "}
                                {m.deals.checklistItems[c.label as keyof typeof m.deals.checklistItems] ?? c.label}
                                {c.doneAt ? <span className="ms-2 text-xs no-underline">{c.doneByName} · {formatDay(c.doneAt.toISOString().slice(0, 10), locale)}</span> : null}
                              </span>
                              {canEdit ? (
                                <ActionForm action={toggleChecklistAction} submitLabel={c.doneAt ? m.deals.undo : m.deals.markDone} submitVariant="ghost" inline>
                                  <input type="hidden" name="itemId" value={c.id} />
                                  {!c.doneAt ? <input type="hidden" name="done" value="on" /> : null}
                                </ActionForm>
                              ) : null}
                            </li>
                          ))}
                      </ul>
                    </div>
                  ))}
              </div>
            )}
          </Card>

          {/* Payments */}
          <Card
            title={m.deals.payments}
            actions={
              <div className="flex flex-wrap items-center gap-3">
                {deal.agreedPrice ? <span className="text-sm text-zinc-600">{fmt(m.deals.paidPct, { pct: formatPct(paidPct, locale) })}</span> : null}
                {canPay && !isClosed ? (
                  <FormDrawer label={m.deals.addPayment} size="xl">
                    <ActionForm action={addPaymentAction} submitLabel={m.common.add}>
                      <input type="hidden" name="dealId" value={deal.id} />
                      <FieldGrid cols={3}>
                        <SelectField name="kind" label={m.deals.kind} defaultValue={deal.dealType === "secondary" ? "security_deposit" : "eoi_deposit"} options={kindOptions} />
                        <SelectField name="payerContactId" label={m.deals.payer} placeholder={m.common.select} options={partyOptions} />
                        <SelectField
                          name="payee"
                          label={m.deals.payee}
                          placeholder={m.common.select}
                          options={Object.entries(m.deals.payees).map(([value, label]) => ({ value, label }))}
                        />
                        <NumberField name="amountDue" label={m.deals.amountDue} required />
                        <DateField name="dueDate" label={m.deals.dueDate} />
                        <NumberField name="amountPaid" label={m.deals.amountPaid} />
                        <SelectField name="method" label={m.deals.method} placeholder={m.common.select} options={methodOptions} />
                        <TextField name="chequeNumber" label={m.deals.chequeNumber} />
                        <TextField name="bank" label={m.deals.bank} />
                      </FieldGrid>
                      <CheckboxField name="heldByCompany" label={m.deals.heldByCompany} />
                      <p className="text-xs text-zinc-500">{m.deals.amlFlag}</p>
                    </ActionForm>
                  </FormDrawer>
                ) : null}
              </div>
            }
          >
            {payments.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.deals.kind}</Th>
                    <Th>{m.deals.amountDue}</Th>
                    <Th>{m.deals.amountPaid}</Th>
                    <Th>{m.deals.dueDate}</Th>
                    <Th>{m.common.status}</Th>
                    {canPay ? <Th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="align-top">
                      <Td>
                        {m.enums.paymentKind[p.kind]}
                        <div className="text-xs text-zinc-500">
                          {[p.payerName, p.payee ? (m.deals.payees[p.payee as keyof typeof m.deals.payees] ?? p.payee) : null, p.method ? m.enums.paymentMethod[p.method] : null, p.chequeNumber]
                            .filter(Boolean)
                            .join(" · ")}
                          {p.heldByCompany ? ` · ${m.deals.heldShort}` : ""}
                        </div>
                      </Td>
                      <Td>{formatAed(p.amountDue, locale)}</Td>
                      <Td>{Number(p.amountPaid) > 0 ? formatAed(p.amountPaid, locale) : "—"}{p.paidDate ? <div className="text-xs text-zinc-500">{formatDay(p.paidDate, locale)}</div> : null}</Td>
                      <Td>
                        <span className={cn(p.dueDate && p.dueDate < today && p.status !== "paid" && "font-medium text-red-700")}>{p.dueDate ? formatDay(p.dueDate, locale) : "—"}</span>
                      </Td>
                      <Td><Badge tone={paymentTone(p.status)}>{m.enums.paymentStatus[p.status]}</Badge></Td>
                      {canPay ? (
                        <Td>
                          {p.status !== "paid" && p.status !== "cancelled" && p.status !== "refunded" ? (
                            <FormDrawer
                              label={m.deals.recordPayment}
                              title={`${m.deals.recordPayment} · ${m.enums.paymentKind[p.kind]}`}
                              description={`${m.deals.amountDue}: ${formatAed(p.amountDue, locale)}`}
                              size="md"
                              className="whitespace-nowrap"
                            >
                              <ActionForm action={recordPaymentAction} submitLabel={m.common.save}>
                                <input type="hidden" name="paymentId" value={p.id} />
                                <NumberField name="amountPaid" label={m.deals.amountPaid} required defaultValue={p.amountDue} />
                                <DateField name="paidDate" label={m.deals.paidDate} defaultValue={today} />
                                <SelectField name="method" label={m.deals.method} placeholder={m.common.select} defaultValue={p.method ?? ""} options={methodOptions} />
                                <TextField name="chequeNumber" label={m.deals.chequeNumber} defaultValue={p.chequeNumber ?? ""} />
                                <CheckboxField name="bounced" label={m.deals.bounced} />
                              </ActionForm>
                            </FormDrawer>
                          ) : null}
                        </Td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {canPay && !isClosed && deal.dealType === "offplan" && deal.paymentPlanId && !hasSchedule ? (
              <div className="mt-4">
                <ActionForm action={generateScheduleAction} submitLabel={m.deals.generateSchedule} submitVariant="secondary" successMessage={m.deals.scheduleGenerated} inline>
                  <input type="hidden" name="dealId" value={deal.id} />
                </ActionForm>
              </div>
            ) : null}
          </Card>

          {/* Commission */}
          <Card
            title={m.deals.commissions}
            actions={
              canEdit && pendingDiscounts.length === 0 ? (
                <FormDrawer label={m.deals.addCommission} variant={commissions.length === 0 ? "primary" : "secondary"}>
                  <ActionForm action={addCommissionAction} submitLabel={m.common.add}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    <FieldGrid>
                      <SelectField
                        name="payer"
                        label={m.deals.payer}
                        defaultValue={suggestion.payer}
                        options={(deal.dealType === "offplan" ? (["developer", "buyer"] as const) : (["buyer", "seller", ...(deal.coBrokerAgencyId ? (["co_broker"] as const) : [])] as const)).map((p) => ({
                          value: p,
                          label: m.enums.commissionPayer[p],
                        }))}
                      />
                      <NumberField name="ratePct" label={m.deals.ratePct} defaultValue={suggestion.ratePct || ""} />
                      <NumberField name="amount" label={m.deals.fixedAmount} hint={m.deals.fixedAmountHint} />
                      {deal.coBrokerAgencyId ? <NumberField name="coBrokerSharePct" label={m.deals.coBrokerShare} defaultValue="50" /> : null}
                    </FieldGrid>
                    <p className="text-xs text-zinc-500">{fmt(m.deals.commissionHint, { vat: formatPct(suggestion.vatPct, locale) })}</p>
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            {commissions.length === 0 ? (
              <Empty>{m.deals.noCommission}</Empty>
            ) : (
              <div className="space-y-4">
                {commissions.map((c) => {
                  const total = Number(c.amount) + Number(c.vatAmount);
                  return (
                    <div key={c.id} className="rounded-md border border-zinc-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-medium text-zinc-900">
                            {formatAed(c.amount, locale)} <span className="text-sm font-normal text-zinc-500">+ {m.deals.vat} {formatAed(c.vatAmount, locale)}</span>
                          </div>
                          <div className="text-xs text-zinc-500">
                            {payerLabel(c)}
                            {c.ratePct ? ` · ${formatPct(c.ratePct, locale)}` : ""}
                            {c.eligibleOn ? ` · ${m.deals.eligibleOn} ${formatDay(c.eligibleOn, locale)}` : ""}
                            {Number(c.receivedAmount) > 0 ? ` · ${m.deals.received} ${formatAed(c.receivedAmount, locale)}` : ""}
                          </div>
                        </div>
                        <Badge tone={commissionTone(c.status)}>{m.enums.commissionStatus[c.status]}</Badge>
                      </div>
                      <table className="mt-3 w-full text-sm">
                        <tbody>
                          {c.splits.map((s) => (
                            <tr key={s.id} className="border-t border-zinc-100">
                              <td className="py-1">{splitWho(s)} <span className="text-xs text-zinc-500">({m.enums.splitBeneficiary[s.beneficiary]})</span></td>
                              <td className="py-1 text-end">{formatPct(s.sharePct, locale)}</td>
                              <td className="py-1 text-end">{formatAed(s.amount, locale)}</td>
                              <td className="py-1 text-end text-xs text-zinc-500">{m.enums.payoutStatus[s.payoutStatus]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {pendingSplits.some((p) => p.entityId === c.id) ? (
                          <div className="w-full">
                            <Alert tone="amber">{m.approvals.splitChangePending}</Alert>
                          </div>
                        ) : null}
                        {canChangeSplits && c.status !== "written_off" && !pendingSplits.some((p) => p.entityId === c.id) && !c.splits.some((s) => s.payoutStatus === "approved" || s.payoutStatus === "paid") ? (
                          <FormDrawer label={m.deals.editSplits} description={`${formatAed(c.amount, locale)} · ${payerLabel(c)}`} size="md">
                            <ActionForm action={replaceSplitsAction} submitLabel={m.common.save}>
                              <input type="hidden" name="commissionId" value={c.id} />
                              <div className="space-y-2">
                                {c.splits.map((s) => (
                                  <div key={s.id} className="flex items-center gap-2 text-sm">
                                    <input type="hidden" name="who" value={s.userId ? `user:${s.userId}` : s.coBrokerId ? `co_broker:${s.coBrokerId}` : "company"} />
                                    <input type="hidden" name="kind" value={s.beneficiary} />
                                    <span className="flex-1">{splitWho(s)}</span>
                                    <input name="share" defaultValue={s.sharePct} inputMode="decimal" dir="ltr" aria-label="%" className="h-8 w-20 rounded-md border border-zinc-300 px-2 text-sm" />
                                    <span>%</span>
                                  </div>
                                ))}
                                {agents
                                  .filter((a) => !c.splits.some((s) => s.userId === a.userId))
                                  .map((a) => (
                                    <div key={a.userId} className="flex items-center gap-2 text-sm">
                                      <input type="hidden" name="who" value={`user:${a.userId}`} />
                                      <input type="hidden" name="kind" value="agent" />
                                      <span className="flex-1">{a.fullName}</span>
                                      <input name="share" defaultValue="0" inputMode="decimal" dir="ltr" aria-label="%" className="h-8 w-20 rounded-md border border-zinc-300 px-2 text-sm" />
                                      <span>%</span>
                                    </div>
                                  ))}
                              </div>
                              <p className="text-xs text-zinc-500">{m.deals.splitsHint}</p>
                              {!decidesDirectly(user) ? <p className="text-xs text-amber-800">{m.approvals.needsApprovalHint}</p> : null}
                            </ActionForm>
                          </FormDrawer>
                        ) : null}
                        {canFinance && c.status !== "received" && c.status !== "written_off" ? (
                          <>
                            <FormDrawer label={m.deals.markReceived} variant="primary" description={`${formatAed(c.amount, locale)} + ${m.deals.vat} ${formatAed(c.vatAmount, locale)}`} size="md">
                              <ActionForm action={commissionReceivedAction} submitLabel={m.deals.markReceived}>
                                <input type="hidden" name="commissionId" value={c.id} />
                                <NumberField name="receivedAmount" label={m.deals.received} defaultValue={total.toFixed(2)} />
                                <DateField name="receivedOn" label={m.deals.receivedOn} defaultValue={today} />
                              </ActionForm>
                            </FormDrawer>
                            {c.status === "expected" || c.status === "eligible" ? (
                              <ActionForm action={commissionStatusAction} inline submitLabel={c.status === "expected" ? m.deals.markEligible : m.deals.markInvoiced} submitVariant="secondary">
                                <input type="hidden" name="commissionId" value={c.id} />
                                <input type="hidden" name="status" value={c.status === "expected" ? "eligible" : "invoiced"} />
                              </ActionForm>
                            ) : null}
                            <ActionForm action={commissionStatusAction} inline submitLabel={m.deals.writeOff} submitVariant="ghost" confirm={m.deals.writeOffConfirm}>
                              <input type="hidden" name="commissionId" value={c.id} />
                              <input type="hidden" name="status" value="written_off" />
                            </ActionForm>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {pendingDiscounts.length > 0 ? (
              <div className="mt-4">
                <Alert tone="amber">{m.approvals.discountPending}</Alert>
              </div>
            ) : null}
          </Card>

          <ActivityCard target={{ dealId: deal.id }} m={m} locale={locale} canLog={can(user, "manageDeals") && canWrite} />
        </div>

        <div className="space-y-6">
          {/* Terms */}
          <Card
            title={m.common.details}
            actions={
              canEdit ? (
                <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${deal.reference}`} size="md">
                  <ActionForm action={updateDealTermsAction} submitLabel={m.common.save}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    <NumberField name="agreedPrice" label={m.deals.agreedPrice} defaultValue={deal.agreedPrice ?? ""} />
                    <SelectField name="finance" label={m.deals.finance} placeholder={m.common.select} defaultValue={deal.finance ?? ""} options={Object.entries(m.enums.finance).map(([value, label]) => ({ value, label }))} />
                    <TextField name="mortgageBank" label={m.deals.mortgageBank} defaultValue={deal.mortgageBank ?? ""} />
                    <DateField name="expectedCloseDate" label={m.deals.expectedClose} defaultValue={deal.expectedCloseDate ?? ""} />
                    {deal.dealType === "offplan" ? (
                      <SelectField name="paymentPlanId" label={m.deals.paymentPlan} placeholder={m.common.select} defaultValue={deal.paymentPlanId ?? ""} options={plans.map((p) => ({ value: p.id, label: p.name }))} />
                    ) : null}
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                deal.dealType === "secondary"
                  ? { label: m.deals.listing, value: <Link href={`/${locale}/listings/${deal.listingId}`} className="text-brand-700 hover:underline">{deal.listingReference}</Link> }
                  : { label: m.deals.project, value: <Link href={`/${locale}/projects/${deal.projectId}`} className="text-brand-700 hover:underline">{deal.projectName}</Link> },
                deal.dealType === "secondary"
                  ? { label: m.listings.askingPrice, value: formatAed(deal.askingPrice, locale) }
                  : { label: m.projects.price, value: formatAed(deal.unitPrice, locale) },
                { label: m.deals.agreedPrice, value: formatAed(deal.agreedPrice, locale) },
                { label: m.deals.finance, value: deal.finance ? m.enums.finance[deal.finance] : "—" },
                ...(deal.mortgageBank ? [{ label: m.deals.mortgageBank, value: deal.mortgageBank }] : []),
                ...(deal.dealType === "offplan"
                  ? [
                      { label: m.deals.paymentPlan, value: deal.paymentPlanName ?? "—" },
                      { label: m.projects.escrowAccount, value: <span dir="ltr">{deal.escrowAccountNumber ?? "—"}</span> },
                    ]
                  : []),
                { label: m.deals.expectedClose, value: deal.expectedCloseDate ? formatDay(deal.expectedCloseDate, locale) : "—" },
                ...(deal.coBrokerName
                  ? [{ label: m.deals.coBroker, value: `${deal.coBrokerName}${deal.coBrokerOrn ? ` · ORN ${deal.coBrokerOrn}` : ""} (${deal.coBrokerSide === "buyer" ? m.deals.buyer : m.enums.dealPartyRole.seller})` }]
                  : []),
              ]}
            />
          </Card>

          {/* Parties */}
          <Card
            title={m.deals.parties}
            actions={
              canEdit ? (
                <FormDrawer label={m.deals.addParty} size="md">
                  <ActionForm action={addDealPartyAction} submitLabel={m.common.add}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    <ContactPicker name="contactId" label={m.leads.contact} initial={null} />
                    <SelectField
                      name="role"
                      label={m.deals.role}
                      defaultValue="buyer"
                      options={(["buyer", "seller", "buyer_representative", "seller_representative"] as const).map((r) => ({ value: r, label: m.enums.dealPartyRole[r] }))}
                    />
                    <NumberField name="sharePct" label={m.deals.sharePct} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <ul className="space-y-2 text-sm">
              {parties.map((p) => (
                <li key={`${p.contactId}-${p.role}`} className="flex items-start justify-between gap-2">
                  <div>
                    <Link href={`/${locale}/contacts/${p.contactId}`} className="font-medium text-brand-700 hover:underline">{p.fullName}</Link>
                    <div className="text-xs text-zinc-500">
                      {m.enums.dealPartyRole[p.role]}
                      {p.sharePct ? ` · ${formatPct(p.sharePct, locale)}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {p.role === "buyer" || p.role === "seller" ? <Badge tone={kycTone(p.kycStatus)}>{p.kycStatus ? m.enums.kycStatus[p.kycStatus] : m.deals.noKyc}</Badge> : null}
                    {canEdit ? (
                      <ActionForm action={removeDealPartyAction} inline submitLabel="×" submitVariant="ghost" confirm={m.deals.removeConfirm}>
                        <input type="hidden" name="dealId" value={deal.id} />
                        <input type="hidden" name="contactId" value={p.contactId} />
                        <input type="hidden" name="role" value={p.role} />
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {/* Agents */}
          <Card
            title={m.deals.agents}
            actions={
              canEdit && assignable.length > 0 ? (
                <FormDrawer label={m.deals.addAgent} size="md">
                  <ActionForm action={addDealAgentAction} submitLabel={m.deals.addAgent}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    <SelectField
                      name="userId"
                      label={m.deals.agents}
                      placeholder={m.common.select}
                      options={assignable.filter((u) => !agents.some((a) => a.userId === u.id)).map((u) => ({ value: u.id, label: u.fullName }))}
                    />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <ul className="space-y-2 text-sm">
              {agents.map((a) => (
                <li key={a.userId} className="flex items-center justify-between gap-2">
                  <span>
                    {a.fullName}
                    {a.isPrimary ? <span className="ms-1 text-xs text-zinc-500">({m.deals.primary})</span> : null}
                    <span className="block text-xs text-zinc-500" dir="ltr">BRN {a.brn ?? "—"}</span>
                  </span>
                  {canEdit && !a.isPrimary ? (
                    <ActionForm action={removeDealAgentAction} inline submitLabel="×" submitVariant="ghost">
                      <input type="hidden" name="dealId" value={deal.id} />
                      <input type="hidden" name="userId" value={a.userId} />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>

          {/* RERA forms */}
          <Card
            title={m.deals.forms}
            actions={
              canEdit ? (
                <FormDrawer label={m.deals.addForm} size="md">
                  <ActionForm action={addDealFormAction} submitLabel={m.common.add}>
                    <input type="hidden" name="dealId" value={deal.id} />
                    <SelectField name="form" label={m.deals.forms} options={(["form_b", "form_f", "form_i"] as const).map((f) => ({ value: f, label: m.enums.reraForm[f] }))} />
                    <TextField name="formReference" label={m.deals.formReference} dir="ltr" />
                    <DateField name="signedOn" label={m.deals.signedOn} />
                    <DateField name="expiry" label={m.common.expires} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            {forms.length === 0 ? (
              <p className="text-sm text-zinc-500">{m.common.noResults}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {forms.map((f) => (
                  <li key={f.id}>
                    {m.enums.reraForm[f.form]}
                    <span className="text-xs text-zinc-500">
                      {f.formReference ? ` · ${f.formReference}` : ""}
                      {f.signedOn ? ` · ${m.deals.signedOn} ${formatDay(f.signedOn, locale)}` : ""}
                      {f.expiry ? ` · ${m.common.expires} ${formatDay(f.expiry, locale)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* History */}
          <Card title={m.deals.stageHistory}>
            <ul className="space-y-1 text-xs text-zinc-600">
              {history.map((h) => (
                <li key={h.id}>
                  {formatDateTime(h.changedAt, locale)}: {h.fromStage ? `${stageLabel(h.fromStage)} → ` : ""}
                  <span className="font-medium text-zinc-800">{stageLabel(h.toStage)}</span>
                  {h.changedByName ? ` · ${h.changedByName}` : ""}
                  {h.note ? <span className="block ps-3 italic">{h.note}</span> : null}
                </li>
              ))}
            </ul>
          </Card>

          <DocumentsCard
            ownerType="deal"
            ownerId={deal.id}
            m={m}
            locale={locale}
            canUpload={(can(user, "manageDeals") && canWrite) || canPay}
            showSensitive={canWrite}
            canShare={can(user, "manageClientPortal") && canWrite}
            types={deal.dealType === "secondary" ? ["form_b", "form_f", "form_i", "title_deed", "noc", "receipt", "other"] : ["booking_form", "spa", "oqood", "receipt", "other"]}
          />
        </div>
      </div>
    </>
  );
}
