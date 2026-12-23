import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDay, formatPct } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listProjects } from "@/lib/services/projects";

export default async function ProjectsPage({ searchParams }: PageProps<"/[locale]/projects">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const q = searchParam(await searchParams, "q");
  const projects = await listProjects({ q });
  const base = `/${locale}/projects`;

  return (
    <>
      <PageHeader
        title={m.projects.title}
        actions={
          <>
            {can(user, "manageSettings") ? (
              <LinkButton href={`${base}/import-dld`} variant="secondary">
                {m.projects.dldImport}
              </LinkButton>
            ) : null}
            {can(user, "manageProjects") ? <LinkButton href={`${base}/new`}>{m.projects.new}</LinkButton> : null}
          </>
        }
      />
      <Card>
        <form action={base} className="mb-4 flex gap-2">
          <input name="q" defaultValue={q ?? ""} placeholder={m.common.search} aria-label={m.common.search} className="h-9 w-64 rounded-md border border-zinc-300 px-3 text-sm" />
          <button className="h-9 rounded-md border border-zinc-300 bg-white px-3 text-sm">{m.common.filter}</button>
        </form>
        {projects.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.common.name}</Th>
                <Th>{m.projects.developer}</Th>
                <Th>{m.common.status}</Th>
                <Th>{m.projects.available}</Th>
                <Th>{m.projects.fromPrice}</Th>
                <Th>{m.projects.expectedHandover}</Th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-zinc-50">
                  <Td>
                    <Link href={`${base}/${p.id}`} className="font-medium text-brand-700 hover:underline">
                      {locale === "ar" && p.nameAr ? p.nameAr : p.name}
                    </Link>
                    <div className="text-xs text-zinc-500">{locale === "ar" && p.communityNameAr ? p.communityNameAr : p.communityName}</div>
                  </Td>
                  <Td>{p.developerName}</Td>
                  <Td>
                    <Badge>{m.enums.projectStatus[p.status]}</Badge>
                    {p.constructionPct ? <span className="ms-2 text-xs text-zinc-500">{formatPct(p.constructionPct, locale)}</span> : null}
                  </Td>
                  <Td>{p.availableCount} / {p.unitCount}</Td>
                  <Td>{p.fromPrice ? formatAed(p.fromPrice, locale) : "—"}</Td>
                  <Td>{p.expectedHandover ? formatDay(p.expectedHandover, locale) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
