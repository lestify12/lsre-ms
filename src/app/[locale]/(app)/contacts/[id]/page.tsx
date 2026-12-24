import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addBeneficialOwnerAction,
  addIdentityDocumentAction,
  reassignContactAction,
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
  TextField,
} from "@/components/form";
import { ActivityCard } from "@/components/records/activity-card";
import { DocumentsCard } from "@/components/records/documents-card";
import { Avatar, Badge, Card, Empty, ExpiryBadge, LinkButton, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can, canSeeOwnedRecord } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { countryName, countryOptions } from "@/lib/countries";
import { formatAed, formatDay, formatPct, todayInDubai } from "@/lib/format";
import { portalAccessFor } from "@/lib/services/client-portal";
import { dialDigits } from "@/lib/services/today";
import { getDb } from "@/lib/db";
import {
  getContact,
  listBeneficialOwners,
  listIdentityDocuments,
} from "@/lib/services/contacts";
import { listAssignableUsers } from "@/lib/services/users";
import { dealTone, leadTone } from "@/lib/tones";
import { PortalAccessCard } from "@/components/records/portal-access-card";
import { ContactFields } from "../contact-fields";

export default async function ContactPage({ params }: PageProps<"/[locale]/contacts/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const contact = await getContact(user, id);
  if (!contact) notFound();
  const today = todayInDubai();
  // Agents can open teammates' clients but change only their own. ID documents are shown only to
  // people who can change the client.
  const canWrite = canSeeOwnedRecord(user, contact.ownerUserId, contact.ownerTeamId, "write");
  const [idDocs, owners, leads, deals, assignable] = await Promise.all([
    canWrite ? listIdentityDocuments(id) : Promise.resolve([]),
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
  const portal = canWrite ? await portalAccessFor(id) : null;
  const canEdit = can(user, "manageContacts") && canWrite;
  const displayName = locale === "ar" && contact.fullNameAr ? contact.fullNameAr : contact.fullName;
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };

  const hasDeal = deals.some((d) => d.role === "buyer" || d.role === "seller");
  const phone = dialDigits(contact.primaryPhone);
  const wa = dialDigits(contact.whatsappPhone ?? contact.primaryPhone);
  const validId = idDocs.find((d) => !d.expiryDate || d.expiryDate >= today);
  const expiredId = !validId && idDocs.length > 0;
  // What a client still needs before a deal can go ahead. Shown only to people who can fix it.
  const checks: { label: string; state: "ok" | "missing" | "expired" | "pending"; strong?: boolean }[] = [
    { label: m.contacts.checkId, state: validId ? "ok" : expiredId ? "expired" : "missing", strong: true },
    { label: m.common.email, state: contact.email ? "ok" : "missing" },
    { label: m.contacts.nationality, state: contact.nationality ? "ok" : "missing" },
    ...(contact.kind === "individual" ? [{ label: m.contacts.dateOfBirth, state: contact.dateOfBirth ? ("ok" as const) : ("missing" as const) }] : []),
    ...(contact.kind === "company" ? [{ label: m.contacts.beneficialOwners, state: owners.length ? ("ok" as const) : ("missing" as const) }] : []),
    ...(hasDeal ? [{ label: m.portal.staffTitle, state: portal && !portal.revokedAt ? ("ok" as const) : ("pending" as const) }] : []),
  ];
  const done = checks.filter((c) => c.state === "ok").length;
  const checkTag = (c: (typeof checks)[number]) =>
    c.state === "ok" ? (
      <Badge tone="green">✓ {m.contacts.checkDone}</Badge>
    ) : c.state === "expired" ? (
      <Badge tone="red">{m.common.expired}</Badge>
    ) : c.state === "pending" ? (
      <Badge tone="gray">{m.contacts.checkNotInvited}</Badge>
    ) : (
      <Badge tone={c.strong ? "red" : "amber"}>{m.common.missing}</Badge>
    );
  const details = [
    { label: m.common.phone, value: contact.primaryPhone ? <span dir="ltr">{contact.primaryPhone}</span> : "—" },
    { label: m.common.whatsapp, value: contact.whatsappPhone ? <span dir="ltr">{contact.whatsappPhone}</span> : contact.primaryPhone ? m.contacts.sameAsPhone : "—" },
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
  ];
  const btn = "inline-flex h-8 items-center justify-center rounded-lg border px-3 text-xs font-medium";

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-5">
          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-center">
              <Avatar name={contact.fullName} size="lg" className="size-20! text-2xl!" />
              <h1 className="mt-3 font-display text-2xl font-medium break-words text-zinc-900">
                <bdi>{displayName}</bdi>
              </h1>
              <div className="mt-1 text-xs text-zinc-500">
                {m.enums.contactKind[contact.kind]} · {m.contacts.clientSince} {formatDay(todayInDubai(new Date(contact.createdAt)), locale)}
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {phone ? (
                  <a href={`tel:+${phone}`} className={`${btn} border-brand-700 bg-brand-700 text-white hover:bg-brand-800`}>
                    {m.contacts.call}
                  </a>
                ) : null}
                {wa ? (
                  <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={`${btn} border-zinc-200 bg-white text-zinc-800 hover:border-zinc-300`}>
                    {m.common.whatsapp}
                  </a>
                ) : null}
                {contact.email ? (
                  <a href={`mailto:${contact.email}`} className={`${btn} border-zinc-200 bg-white text-zinc-800 hover:border-zinc-300`}>
                    {m.common.email}
                  </a>
                ) : null}
              </div>
            </div>
            <dl className="mt-5 space-y-2.5 border-t border-zinc-100 pt-4 text-sm">
              {details.map((d) => (
                <div key={d.label} className="flex items-baseline justify-between gap-3">
                  <dt className="shrink-0 text-zinc-500">{d.label}</dt>
                  <dd className="min-w-0 text-end font-medium break-words text-zinc-900">{d.value}</dd>
                </div>
              ))}
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-zinc-500">{m.common.owner}</dt>
                <dd className="flex min-w-0 items-center gap-2 text-end font-medium text-zinc-900">
                  {contact.ownerName ?? m.common.unassigned}
                  {can(user, "assignLeads") ? (
                    <FormDrawer label={m.contacts.reassign} size="md" variant="bare" className="text-xs font-normal text-brand-700 hover:underline">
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
                  ) : null}
                </dd>
              </div>
            </dl>
            {contact.notes && canWrite ? <p className="mt-4 border-t border-zinc-100 pt-3 text-sm whitespace-pre-line text-zinc-700">{contact.notes}</p> : null}
            {canEdit || (can(user, "manageLeads") && canWrite) ? (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-100 pt-4">
                {canEdit ? (
                  <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${displayName}`} size="xl" variant="secondary">
                    <ActionForm action={updateContactAction} submitLabel={m.common.save}>
                      <input type="hidden" name="contactId" value={contact.id} />
                      <ContactFields m={m} locale={locale} c={contact} />
                    </ActionForm>
                  </FormDrawer>
                ) : null}
                {can(user, "manageLeads") && canWrite ? (
                  <LinkButton href={`/${locale}/leads/new?contactId=${contact.id}`} variant="secondary" size="sm">
                    + {m.leads.new}
                  </LinkButton>
                ) : null}
              </div>
            ) : null}
          </section>

          {canWrite ? (
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-semibold text-zinc-900">{m.contacts.beforeDeal}</h2>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {done}/{checks.length}
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-zinc-100">
                <div
                  className={done === checks.length ? "h-1.5 rounded-full bg-emerald-500" : "h-1.5 rounded-full bg-amber-400"}
                  style={{ width: `${Math.round((done / checks.length) * 100)}%` }}
                />
              </div>
              <ul className="mt-2 divide-y divide-zinc-100 text-sm">
                {checks.map((c) => (
                  <li key={c.label} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-zinc-800">{c.label}</span>
                    {checkTag(c)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="space-y-5">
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
          <ActivityCard target={{ contactId: contact.id }} m={m} locale={locale} canLog={canEdit} whatsappPhone={contact.whatsappPhone ?? contact.primaryPhone} />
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

          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          {deals.length > 0 || can(user, "manageClientPortal") ? (
            <PortalAccessCard
              contactId={contact.id}
              defaultEmail={contact.email}
              hasDeal={hasDeal}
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
      </div>
    </>
  );
}
