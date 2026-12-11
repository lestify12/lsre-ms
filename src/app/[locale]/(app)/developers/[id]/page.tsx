import Link from "next/link";
import { notFound } from "next/navigation";
import { updateDeveloperAction } from "@/actions/projects";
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

  return (
    <>
      <PageHeader
        title={locale === "ar" && developer.nameAr ? developer.nameAr : developer.name}
        actions={canManage ? <LinkButton href={`/${locale}/projects/new?developerId=${id}`}>{m.projects.new}</LinkButton> : null}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.developers.projects}>
            {projects.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {projects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2">
                    <Link href={`/${locale}/projects/${p.id}`} className="font-medium text-teal-700 hover:underline">
                      {locale === "ar" && p.nameAr ? p.nameAr : p.name}
                    </Link>
                    <Badge>{m.enums.projectStatus[p.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {canManage ? (
            <Card title={m.common.edit}>
              <ActionForm action={updateDeveloperAction} submitLabel={m.common.save} successMessage={m.common.saved}>
                <input type="hidden" name="developerId" value={id} />
                <DeveloperFields m={m} d={developer} />
              </ActionForm>
            </Card>
          ) : null}
        </div>
        <div className="space-y-6">
          <Card title={m.common.details}>
            <DescriptionList
              items={[
                { label: m.developers.agencyRegistrationId, value: developer.agencyRegistrationId ?? "—" },
                { label: m.developers.agencyAgreementExpiry, value: developer.agencyAgreementExpiry ? formatDay(developer.agencyAgreementExpiry, locale) : "—" },
                { label: m.developers.defaultCommissionPct, value: developer.defaultCommissionPct ? formatPct(developer.defaultCommissionPct, locale) : "—" },
                { label: m.developers.defaultEligibilityPct, value: developer.defaultEligibilityPct ? formatPct(developer.defaultEligibilityPct, locale) : "—" },
                { label: m.developers.paymentTermsDays, value: developer.paymentTermsDays ?? "—" },
              ]}
            />
          </Card>
          <DocumentsCard ownerType="developer" ownerId={id} m={m} locale={locale} canUpload={canManage} types={["trade_licence", "other"]} />
        </div>
      </div>
    </>
  );
}
