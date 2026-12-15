import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addBeneficialOwnerAction,
  addIdentityDocumentAction,
  reassignContactAction,
  requestKycAction,
  reviewKycAction,
  updateContactAction,
} from "@/actions/contacts";
import { ContactPicker } from "@/components/contact-picker";
import { FormDrawer } from "@/components/drawer";
import {
  ActionForm,
  CheckboxField,
  DateField,
  FieldGrid,
  FileField,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/form";
import { ActivityCard } from "@/components/records/activity-card";
import { DocumentsCard } from "@/components/records/documents-card";
import { Alert, Badge, Card, DescriptionList, Empty, ExpiryBadge, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import type { Messages } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { can, canSeeOwnedRecord, type CurrentUser } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { countryName, countryOptions } from "@/lib/countries";
import { formatAed, formatDateTime, formatDay, formatPct, todayInDubai } from "@/lib/format";
import { getDb } from "@/lib/db";
import {
  getContact,
  listBeneficialOwners,
  listIdentityDocuments,
  listKycChecks,
} from "@/lib/services/contacts";
import { pendingApprovalsFor } from "@/lib/services/approvals";
import { listAssignableUsers } from "@/lib/services/users";
import { dealTone, kycTone, leadTone, riskTone } from "@/lib/tones";
import { PortalAccessCard } from "@/components/records/portal-access-card";
import { ContactFields } from "../contact-fields";

/** KYC checks of this client waiting for senior management sign-off. */
async function pendingSignOffs(contactId: string) {
  const checks = await getDb().selectFrom("kycChecks").select("id").where("contactId", "=", contactId).where("status", "=", "pending").execute();
  return pendingApprovalsFor("kyc_check", checks.map((c) => c.id));
}

export default async function ContactPage({ params }: PageProps<"/[locale]/contacts/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const contact = await getContact(user, id);
  if (!contact) notFound();
  const today = todayInDubai();
  // Agents can open teammates' clients but change only their own. ID documents and KYC details
  // are shown only to people who can change the client; others see just the KYC status badge.
  const canWrite = canSeeOwnedRecord(user, contact.ownerUserId, contact.ownerTeamId, "write");
  const [idDocs, kycChecks, signOffs, owners, leads, deals, assignable] = await Promise.all([
    canWrite ? listIdentityDocuments(id) : Promise.resolve([]),
    canWrite ? listKycChecks(id) : Promise.resolve([]),
    canWrite ? pendingSignOffs(id) : Promise.resolve([]),
    contact.kind === "company" ? listBeneficialOwners(id) : Promise.resolve([]),
    getDb()
      .selectFrom("leads")
      .select(["id", "leadType", "status", "createdAt"])
      .where("contactId", "=", id)
      .orderBy("createdAt", "desc")
      .execute(),
    getDb()
      .selectFrom("dealParties")
      .innerJoin("deals", "deals.id", "dealParties.dealId")
      .select(["deals.id", "deals.reference", "deals.dealType", "deals.stage", "deals.agreedPrice", "dealParties.role"])
      .where("dealParties.contactId", "=", id)
      .orderBy("deals.createdAt", "desc")
      .execute(),
    can(user, "assignLeads") ? listAssignableUsers(user, { anyTeam: true }) : Promise.resolve([]),
  ]);
  const canEdit = can(user, "manageContacts") && canWrite;
  const hasPending = kycChecks.some((k) => k.status === "pending");
  const displayName = locale === "ar" && contact.fullNameAr ? contact.fullNameAr : contact.fullName;
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };

  return (
    <>
      <PageHeader
        title={displayName}
        badges={
          <>
            <Badge>{m.enums.contactKind[contact.kind]}</Badge>
            <Badge tone={kycTone(contact.kycStatus)}>
              {m.contacts.kycStatus}: {contact.kycStatus ? m.enums.kycStatus[contact.kycStatus] : m.contacts.noKyc}
            </Badge>
          </>
        }
        subtitle={`${m.common.owner}: ${contact.ownerName ?? m.common.unassigned}`}
        actions={can(user, "manageLeads") && canWrite ? <LinkButton href={`/${locale}/leads/new?contactId=${contact.id}`}>{m.leads.new}</LinkButton> : null}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card
            title={m.common.details}
            actions={
              canEdit ? (
                <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${displayName}`} size="xl">
                  <ActionForm action={updateContactAction} submitLabel={m.common.save}>
                    <input type="hidden" name="contactId" value={contact.id} />
                    <ContactFields m={m} locale={locale} c={contact} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.common.phone, value: <span dir="ltr">{contact.primaryPhone}</span> },
                { label: m.common.whatsapp, value: contact.whatsappPhone ? <span dir="ltr">{contact.whatsappPhone}</span> : "—" },
                { label: m.common.email, value: contact.email ?? "—" },
                { label: m.contacts.nationality, value: countryName(contact.nationality, locale) || "—" },
                ...(canWrite
                  ? [
                      { label: m.contacts.dateOfBirth, value: contact.dateOfBirth ? formatDay(contact.dateOfBirth, locale) : "—" },
                      { label: m.contacts.isUaeResident, value: contact.isUaeResident ? m.common.yes : m.common.no },
                      { label: m.contacts.trn, value: contact.trn ? <span dir="ltr">{contact.trn}</span> : "—" },
                    ]
                  : []),
                { label: m.contacts.source, value: contact.source ? m.enums.leadSource[contact.source] : "—" },
              ]}
            />
            {contact.notes && canWrite ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm whitespace-pre-line text-zinc-700">{contact.notes}</p> : null}
          </Card>

          <Card
            title={m.contacts.identityDocs}
            actions={
              canEdit ? (
                <FormDrawer label={m.contacts.addIdentityDoc}>
                  <ActionForm action={addIdentityDocumentAction} submitLabel={m.common.add}>
                    <input type="hidden" name="contactId" value={contact.id} />
                    <FieldGrid>
                      <SelectField name="docType" label={m.contacts.docType} required options={Object.entries(m.enums.idDocType).map(([value, label]) => ({ value, label }))} />
                      <TextField name="docNumber" label={m.contacts.docNumber} required dir="ltr" />
                      <SelectField name="issuingCountry" label={m.contacts.issuingCountry} placeholder={m.common.select} options={countryOptions(locale)} />
                      <DateField name="issueDate" label={m.contacts.issueDate} />
                      <DateField name="expiryDate" label={m.contacts.expiryDate} />
                    </FieldGrid>
                    <FileField name="file" label={m.contacts.scan} accept="image/*,application/pdf" />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            {!canWrite ? (
              <Empty>{m.contacts.identityDocsHidden}</Empty>
            ) : idDocs.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.contacts.docType}</Th>
                    <Th>{m.contacts.docNumber}</Th>
                    <Th>{m.contacts.issuingCountry}</Th>
                    <Th>{m.contacts.expiryDate}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {idDocs.map((d) => (
                    <tr key={d.id}>
                      <Td>{m.enums.idDocType[d.docType]}</Td>
                      <Td><span dir="ltr">{d.docNumber}</span></Td>
                      <Td>{countryName(d.issuingCountry, locale)}</Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          {formatDay(d.expiryDate, locale)}
                          <ExpiryBadge expiry={d.expiryDate} today={today} labels={expiryLabels} />
                        </div>
                      </Td>
                      <Td>{d.documentId ? <a className="text-brand-700 hover:underline" href={`/api/documents/${d.documentId}`}>{m.common.download}</a> : null}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <KycCard m={m} locale={locale} user={user} canSeeDetails={canWrite} awaitingSignOff={signOffs.map((s) => s.entityId)} contactId={contact.id} checks={kycChecks} hasPending={hasPending} />

          {contact.kind === "company" ? (
            <Card
              title={m.contacts.beneficialOwners}
              actions={
                canEdit ? (
                  <FormDrawer label={m.contacts.addBeneficialOwner}>
                    <ActionForm action={addBeneficialOwnerAction} submitLabel={m.common.add}>
                      <input type="hidden" name="contactId" value={contact.id} />
                      <ContactPicker name="ownerContactId" label={m.common.name} required />
                      <NumberField name="ownershipPct" label={m.contacts.ownershipPct} required />
                      <CheckboxField name="isSignatory" label={m.contacts.isSignatory} />
                    </ActionForm>
                  </FormDrawer>
                ) : null
              }
            >
              {owners.length === 0 ? (
                <Empty>{m.common.noResults}</Empty>
              ) : (
                <ul className="divide-y divide-zinc-100 text-sm">
                  {owners.map((o) => (
                    <li key={o.id} className="flex justify-between py-2">
                      <Link href={`/${locale}/contacts/${o.contactId}`} className="text-brand-700 hover:underline">{o.fullName}</Link>
                      <span>
                        {formatPct(o.ownershipPct, locale)} {o.isSignatory ? <Badge tone="blue">{m.contacts.isSignatory}</Badge> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <Card title={`${m.contacts.leads} · ${m.contacts.deals}`}>
            {leads.length === 0 && deals.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {leads.map((l) => (
                  <li key={l.id} className="flex items-center justify-between py-2">
                    <Link href={`/${locale}/leads/${l.id}`} className="text-brand-700 hover:underline">{m.enums.leadType[l.leadType]}</Link>
                    <Badge tone={leadTone(l.status)}>{m.enums.leadStatus[l.status]}</Badge>
                  </li>
                ))}
                {deals.map((d) => (
                  <li key={`${d.id}-${d.role}`} className="flex items-center justify-between py-2">
                    <Link href={`/${locale}/deals/${d.id}`} className="text-brand-700 hover:underline">
                      {d.reference} · {m.enums.dealPartyRole[d.role]} · {formatAed(d.agreedPrice, locale)}
                    </Link>
                    <Badge tone={dealTone(d.stage)}>{m.enums.dealStage[d.stage]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {can(user, "assignLeads") ? (
            <Card
              title={m.common.owner}
              actions={
                <FormDrawer label={m.contacts.reassign} size="md">
                  <ActionForm action={reassignContactAction} submitLabel={m.common.save}>
                    <input type="hidden" name="contactId" value={contact.id} />
                    <SelectField
                      name="ownerUserId"
                      label={m.common.owner}
                      defaultValue={contact.ownerUserId ?? ""}
                      placeholder={m.common.select}
                      options={assignable.map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} (${u.teamName})` : u.fullName }))}
                    />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <p className="text-sm text-zinc-800">{contact.ownerName ?? m.common.unassigned}</p>
            </Card>
          ) : null}
          <ActivityCard target={{ contactId: contact.id }} m={m} locale={locale} canLog={canEdit} whatsappPhone={contact.whatsappPhone ?? contact.primaryPhone} />
          {deals.length > 0 || can(user, "manageClientPortal") ? (
            <PortalAccessCard
              contactId={contact.id}
              defaultEmail={contact.email}
              hasDeal={deals.some((d) => d.role === "buyer" || d.role === "seller")}
              canManage={can(user, "manageClientPortal") && canWrite}
              m={m}
              locale={locale}
            />
          ) : null}
          <DocumentsCard
            ownerType="contact"
            ownerId={contact.id}
            m={m}
            locale={locale}
            canUpload={canEdit}
            showSensitive={canWrite}
            canShare={can(user, "manageClientPortal") && canWrite}
            types={["emirates_id", "passport", "visa", "trade_licence", "title_deed", "other"]}
          />
        </div>
      </div>
    </>
  );
}

type KycRow = Awaited<ReturnType<typeof listKycChecks>>[number];

function KycCard({
  m,
  locale,
  user,
  canSeeDetails,
  awaitingSignOff,
  contactId,
  checks,
  hasPending,
}: {
  m: Messages;
  locale: Locale;
  user: CurrentUser;
  canSeeDetails: boolean;
  awaitingSignOff: string[];
  contactId: string;
  checks: KycRow[];
  hasPending: boolean;
}) {
  const cddOptions = Object.entries(m.enums.cddLevel).map(([value, label]) => ({ value, label }));
  return (
    <Card
      title={m.kyc.title}
      actions={
        !hasPending && canSeeDetails && can(user, "requestKyc") ? (
          <FormDrawer label={m.kyc.request} description={m.kyc.requestHint}>
            <ActionForm action={requestKycAction} submitLabel={m.common.submit}>
              <input type="hidden" name="contactId" value={contactId} />
              <SelectField name="cddLevel" label={m.kyc.cddLevel} defaultValue="standard" options={cddOptions} />
              <TextAreaField name="sourceOfFunds" label={m.kyc.sourceOfFunds} />
              <TextAreaField name="sourceOfWealth" label={m.kyc.sourceOfWealth} />
              <TextAreaField name="notes" label={m.common.notes} />
            </ActionForm>
          </FormDrawer>
        ) : null
      }
    >
      {!canSeeDetails ? <Empty>{m.contacts.kycHidden}</Empty> : checks.length === 0 ? <Empty>{m.contacts.noKyc}</Empty> : null}
      <div className="space-y-4">
        {checks.map((k) => (
          <div key={k.id} className="rounded-md border border-zinc-200 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge tone={kycTone(k.status)}>{m.enums.kycStatus[k.status]}</Badge>
              <Badge>{m.kyc.cddLevel}: {m.enums.cddLevel[k.cddLevel]}</Badge>
              {k.risk ? <Badge tone={riskTone(k.risk)}>{m.kyc.risk}: {m.enums.riskRating[k.risk]}</Badge> : null}
              {k.isPep ? <Badge tone="red">PEP</Badge> : null}
              <span className="text-xs text-zinc-500">{formatDateTime(k.createdAt, locale)}</span>
            </div>
            <DescriptionList
              items={[
                { label: m.kyc.sanctionsResult, value: k.sanctionsResult ? m.enums.screeningResult[k.sanctionsResult] : "—" },
                { label: m.kyc.screeningProvider, value: [k.screeningProvider, k.screeningReference].filter(Boolean).join(" · ") || "—" },
                { label: m.kyc.validUntil, value: formatDay(k.validUntil, locale) },
                { label: m.kyc.sourceOfFunds, value: k.sourceOfFunds },
                { label: m.kyc.sourceOfWealth, value: k.sourceOfWealth },
                { label: m.kyc.reviewedBy, value: k.reviewerName ? `${k.reviewerName} · ${formatDateTime(k.reviewedAt, locale)}` : "—" },
              ]}
            />
            {k.notes ? <p className="mt-2 text-sm text-zinc-700">{k.notes}</p> : null}
            {awaitingSignOff.includes(k.id) ? <Alert tone="amber">{m.approvals.kycSignOffPending}</Alert> : null}
            {k.status === "pending" && can(user, "reviewKyc") && !awaitingSignOff.includes(k.id) ? (
              <div className="mt-3 border-t border-zinc-100 pt-3">
                <FormDrawer label={m.kyc.reviewTitle} variant="primary" size="xl">
                  <ActionForm action={reviewKycAction} submitLabel={m.common.save}>
                  <input type="hidden" name="kycId" value={k.id} />
                  <FieldGrid cols={3}>
                    <SelectField name="decision" label={m.kyc.decision} required options={[{ value: "approved", label: m.kyc.approve }, { value: "rejected", label: m.kyc.reject }]} />
                    <SelectField name="cddLevel" label={m.kyc.cddLevel} required defaultValue={k.cddLevel} options={cddOptions} />
                    <SelectField name="risk" label={m.kyc.risk} required placeholder={m.common.select} options={Object.entries(m.enums.riskRating).map(([value, label]) => ({ value, label }))} />
                    <SelectField name="sanctionsResult" label={m.kyc.sanctionsResult} required placeholder={m.common.select} options={Object.entries(m.enums.screeningResult).map(([value, label]) => ({ value, label }))} />
                    <TextField name="screeningProvider" label={m.kyc.screeningProvider} />
                    <TextField name="screeningReference" label={m.kyc.screeningReference} dir="ltr" />
                    <DateField name="validUntil" label={m.kyc.validUntil} />
                  </FieldGrid>
                  <CheckboxField name="isPep" label={m.kyc.isPep} />
                  <FieldGrid>
                    <TextAreaField name="sourceOfFunds" label={m.kyc.sourceOfFunds} defaultValue={k.sourceOfFunds ?? ""} />
                    <TextAreaField name="sourceOfWealth" label={m.kyc.sourceOfWealth} defaultValue={k.sourceOfWealth ?? ""} />
                  </FieldGrid>
                  <TextAreaField name="notes" label={m.common.notes} defaultValue={k.notes ?? ""} />
                  </ActionForm>
                </FormDrawer>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </Card>
  );
}
