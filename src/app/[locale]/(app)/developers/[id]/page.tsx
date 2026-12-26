import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteDeveloperAction, updateDeveloperAction, updateDeveloperRegistrationAction } from "@/actions/projects";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, DateField, FieldGrid, TextAreaField, TextField } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, Card, DescriptionList, Empty, LinkButton, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDay, formatPct, todayInDubai } from "@/lib/format";
import { getDeveloper, listProjects, registrationStatus } from "@/lib/services/projects";
import { DeveloperFields } from "../developer-fields";

export default async function DeveloperPage({ params }: PageProps<"/[locale]/developers/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const developer = await getDeveloper(id);
  if (!developer) notFound();
  const projects = await listProjects({ developerId: id });
  const canManage = can(user, "manageProjects");
  const name = locale === "ar" && developer.nameAr ? developer.nameAr : developer.name;
  const t = m.developers;
  const status = registrationStatus(developer, todayInDubai());

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: m.developers.title, href: `/${locale}/developers` }, { label: name }]}
        title={name}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user, "manageSettings") ? (
              <ActionForm
                action={deleteDeveloperAction}
                inline
                submitLabel={m.developers.delete}
                submitVariant="danger"
                confirm={fmt(projects.length ? m.developers.deleteConfirmProjects : m.developers.deleteConfirm, { name: developer.name, n: String(projects.length) })}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="developerId" value={id} />
              </ActionForm>
            ) : null}
            {canManage ? <LinkButton href={`/${locale}/projects/new?developerId=${id}`}>{m.projects.new}</LinkButton> : null}
          </div>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.developers.projects}>
            {projects.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {projects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2">
                    <Link href={`/${locale}/projects/${p.id}?from=developer`} className="font-medium text-brand-700 hover:underline">
                      {locale === "ar" && p.nameAr ? p.nameAr : p.name}
                    </Link>
                    <Badge>{m.enums.projectStatus[p.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card
            title={m.common.details}
            actions={
              canManage ? (
                <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${name}`} size="xl">
                  <ActionForm action={updateDeveloperAction} submitLabel={m.common.save}>
                    <input type="hidden" name="developerId" value={id} />
                    <DeveloperFields m={m} d={developer} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.developers.trn, value: <span dir="ltr">{developer.trn ?? "—"}</span> },
                { label: m.developers.defaultCommissionPct, value: developer.defaultCommissionPct ? formatPct(developer.defaultCommissionPct, locale) : "—" },
                { label: m.developers.defaultEligibilityPct, value: developer.defaultEligibilityPct ? formatPct(developer.defaultEligibilityPct, locale) : "—" },
                { label: m.developers.paymentTermsDays, value: developer.paymentTermsDays ?? "—" },
              ]}
            />
            {developer.notes ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm whitespace-pre-line text-zinc-700">{developer.notes}</p> : null}
          </Card>
          <Card
            title={t.registrationTitle}
            actions={
              canManage ? (
                <FormDrawer label={m.common.edit} title={`${t.registrationTitle} · ${name}`} size="xl">
                  <ActionForm action={updateDeveloperRegistrationAction} submitLabel={m.common.save}>
                    <input type="hidden" name="developerId" value={id} />
                    <CheckboxField name="isRegistered" label={t.isRegistered} description={t.isRegisteredHint} defaultChecked={developer.isRegistered} />
                    <FieldGrid cols={3}>
                      <TextField name="agencyRegistrationId" label={t.agencyRegistrationId} dir="ltr" defaultValue={developer.agencyRegistrationId ?? ""} />
                      <DateField name="registeredOn" label={t.registeredOn} defaultValue={developer.registeredOn ?? ""} />
                      <DateField name="agencyAgreementExpiry" label={t.agencyAgreementExpiry} defaultValue={developer.agencyAgreementExpiry ?? ""} />
                    </FieldGrid>
                    <p className="text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{t.ourDetails}</p>
                    <FieldGrid cols={3}>
                      <TextField name="registeredEmail" type="email" label={t.registeredEmail} dir="ltr" defaultValue={developer.registeredEmail ?? ""} />
                      <TextField name="registeredContactName" label={t.registeredContactName} defaultValue={developer.registeredContactName ?? ""} />
                      <TextField name="registeredPhone" type="tel" label={t.registeredPhone} dir="ltr" defaultValue={developer.registeredPhone ?? ""} />
                    </FieldGrid>
                    <p className="text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{t.developerContact}</p>
                    <FieldGrid cols={3}>
                      <TextField name="developerContactName" label={t.contactName} defaultValue={developer.developerContactName ?? ""} />
                      <TextField name="developerContactEmail" type="email" label={t.contactEmail} dir="ltr" defaultValue={developer.developerContactEmail ?? ""} />
                      <TextField name="developerContactPhone" type="tel" label={t.contactPhone} dir="ltr" defaultValue={developer.developerContactPhone ?? ""} />
                    </FieldGrid>
                    <TextAreaField name="registrationNotes" label={t.registrationNotes} hint={t.registrationNotesHint} defaultValue={developer.registrationNotes ?? ""} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <div className="mb-3">
              {status === "registered" ? (
                <Badge tone="green">{t.registered}</Badge>
              ) : status === "expired" ? (
                <Badge tone="red">{t.registrationExpired}</Badge>
              ) : (
                <Badge>{t.notRegistered}</Badge>
              )}
            </div>
            {status === "none" && !developer.registeredEmail && !developer.developerContactName ? (
              <p className="text-sm text-zinc-500">{t.registrationEmpty}</p>
            ) : (
              <>
                <DescriptionList
                  items={[
                    { label: t.agencyRegistrationId, value: <span dir="ltr">{developer.agencyRegistrationId ?? "—"}</span> },
                    { label: t.registeredOn, value: developer.registeredOn ? formatDay(developer.registeredOn, locale) : "—" },
                    { label: t.agencyAgreementExpiry, value: developer.agencyAgreementExpiry ? formatDay(developer.agencyAgreementExpiry, locale) : "—" },
                    { label: t.registeredEmail, value: developer.registeredEmail ? <a href={`mailto:${developer.registeredEmail}`} dir="ltr" className="text-brand-700 hover:underline">{developer.registeredEmail}</a> : "—" },
                    { label: t.registeredContactName, value: developer.registeredContactName ?? "—" },
                    { label: t.registeredPhone, value: <span dir="ltr">{developer.registeredPhone ?? "—"}</span> },
                  ]}
                />
                {developer.developerContactName || developer.developerContactEmail || developer.developerContactPhone ? (
                  <div className="mt-3 border-t border-zinc-100 pt-3">
                    <div className="text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{t.developerContact}</div>
                    <div className="mt-1.5 text-sm text-zinc-800">{developer.developerContactName ?? "—"}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm" dir="ltr">
                      {developer.developerContactEmail ? <a href={`mailto:${developer.developerContactEmail}`} className="text-brand-700 hover:underline">{developer.developerContactEmail}</a> : null}
                      {developer.developerContactPhone ? <a href={`tel:${developer.developerContactPhone.replace(/[^+\d]/g, "")}`} className="text-brand-700 hover:underline">{developer.developerContactPhone}</a> : null}
                    </div>
                  </div>
                ) : null}
                {developer.registrationNotes ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm whitespace-pre-line text-zinc-700">{developer.registrationNotes}</p> : null}
              </>
            )}
          </Card>
          <DocumentsCard ownerType="developer" ownerId={id} m={m} locale={locale} canUpload={canManage} types={["broker_agreement", "noc", "trade_licence", "other"]} />
        </div>
      </div>
    </>
  );
}
