import Link from "next/link";
import { createDeveloperAction } from "@/actions/projects";
import { FormDrawer } from "@/components/drawer";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { Badge, Card, cn, Empty, ExpiryBadge, PageHeader, Table, Td, Th } from "@/components/ui";
import { LiveSearchInput } from "@/components/live-search";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatPct, todayInDubai } from "@/lib/format";
import { listDevelopers, registrationStatus } from "@/lib/services/projects";
import { DeveloperFields } from "./developer-fields";

export default async function DevelopersPage({ searchParams }: PageProps<"/[locale]/developers">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) || undefined : undefined;
  const registered = sp.registered === "yes" || sp.registered === "no" ? sp.registered : undefined;
  const developers = await listDevelopers({ q, registered });
  const t = m.developers;
  const base = `/${locale}/developers`;
  const href = (reg?: "yes" | "no") => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (reg) u.set("registered", reg);
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };
  const chip = (on: boolean) =>
    cn("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-700 bg-brand-700 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300");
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
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <form action={base} className="min-w-56 flex-1">
              {registered ? <input type="hidden" name="registered" value={registered} /> : null}
              <LiveSearchInput
                defaultValue={q ?? ""}
                placeholder={t.searchHint}
                aria-label={m.common.search}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
              />
            </form>
            <div className="flex gap-1.5">
              <Link href={href()} className={chip(!registered)}>
                {t.all}
              </Link>
              <Link href={href("yes")} className={chip(registered === "yes")}>
                {t.registered}
              </Link>
              <Link href={href("no")} className={chip(registered === "no")}>
                {t.notRegistered}
              </Link>
            </div>
          </div>
          {developers.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{m.common.name}</Th>
                  <Th>{t.registration}</Th>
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
                    <Td>
                      <RegistrationBadge status={registrationStatus(d, today)} t={t} />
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

function RegistrationBadge({ status, t }: { status: ReturnType<typeof registrationStatus>; t: { registered: string; registrationExpired: string; notRegistered: string } }) {
  if (status === "registered") return <Badge tone="green">{t.registered}</Badge>;
  if (status === "expired") return <Badge tone="red">{t.registrationExpired}</Badge>;
  return <Badge>{t.notRegistered}</Badge>;
}
