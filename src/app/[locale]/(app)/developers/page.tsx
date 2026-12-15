import Link from "next/link";
import { createDeveloperAction } from "@/actions/projects";
import { FormDrawer } from "@/components/drawer";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { Card, Empty, ExpiryBadge, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatPct, todayInDubai } from "@/lib/format";
import { listDevelopers } from "@/lib/services/projects";
import { DeveloperFields } from "./developer-fields";

export default async function DevelopersPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const developers = await listDevelopers();
  const today = todayInDubai();
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };

  return (
    <>
      <PageHeader
        title={m.developers.title}
        actions={
          can(user, "manageProjects") ? (
            <FormDrawer label={m.developers.new} icon={<Icon name="plus" />} variant="primary" buttonSize="md" size="xl">
              <ActionForm action={createDeveloperAction} submitLabel={m.common.create}>
                <input type="hidden" name="locale" value={locale} />
                <DeveloperFields m={m} />
              </ActionForm>
            </FormDrawer>
          ) : null
        }
      />
      <div className="space-y-6">
        <Card>
          {developers.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{m.common.name}</Th>
                  <Th>{m.developers.projects}</Th>
                  <Th>{m.developers.defaultCommissionPct}</Th>
                  <Th>{m.developers.agencyAgreementExpiry}</Th>
                </tr>
              </thead>
              <tbody>
                {developers.map((d) => (
                  <tr key={d.id} className="hover:bg-zinc-50">
                    <Td>
                      <Link href={`/${locale}/developers/${d.id}`} className="font-medium text-brand-700 hover:underline">
                        {locale === "ar" && d.nameAr ? d.nameAr : d.name}
                      </Link>
                    </Td>
                    <Td>{d.projectCount}</Td>
                    <Td>{d.defaultCommissionPct ? formatPct(d.defaultCommissionPct, locale) : "—"}</Td>
                    <Td><ExpiryBadge expiry={d.agencyAgreementExpiry} today={today} labels={expiryLabels} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
