import Link from "next/link";
import { notFound } from "next/navigation";
import { updateDeveloperAction } from "@/actions/projects";
import { FormDrawer } from "@/components/drawer";
import { ActionForm } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, Card, DescriptionList, Empty, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDay, formatPct } from "@/lib/format";
import { getDeveloper, listProjects } from "@/lib/services/projects";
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

  return (
    <>
      <PageHeader
        title={name}
        actions={canManage ? <LinkButton href={`/${locale}/projects/new?developerId=${id}`}>{m.projects.new}</LinkButton> : null}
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
                    <Link href={`/${locale}/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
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
                { label: m.developers.agencyRegistrationId, value: developer.agencyRegistrationId ?? "—" },
                { label: m.developers.agencyAgreementExpiry, value: developer.agencyAgreementExpiry ? formatDay(developer.agencyAgreementExpiry, locale) : "—" },
                { label: m.developers.defaultCommissionPct, value: developer.defaultCommissionPct ? formatPct(developer.defaultCommissionPct, locale) : "—" },
                { label: m.developers.defaultEligibilityPct, value: developer.defaultEligibilityPct ? formatPct(developer.defaultEligibilityPct, locale) : "—" },
                { label: m.developers.paymentTermsDays, value: developer.paymentTermsDays ?? "—" },
              ]}
            />
            {developer.notes ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm whitespace-pre-line text-zinc-700">{developer.notes}</p> : null}
          </Card>
          <DocumentsCard ownerType="developer" ownerId={id} m={m} locale={locale} canUpload={canManage} types={["broker_agreement", "noc", "trade_licence", "other"]} />
        </div>
      </div>
    </>
  );
}
