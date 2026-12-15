import { PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { searchParam } from "@/lib/search-params";
import { NewLeadForm } from "./new-lead-form";

export default async function NewLeadPage({ searchParams }: PageProps<"/[locale]/leads/new">) {
  const { m } = await getI18n();
  const contactId = searchParam(await searchParams, "contactId");
  return (
    <>
      <PageHeader title={m.leads.new} />
      <NewLeadForm contactId={contactId} />
    </>
  );
}
