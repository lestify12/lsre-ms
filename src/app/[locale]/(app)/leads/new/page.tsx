import { PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { searchParam } from "@/lib/search-params";
import { NewLeadForm } from "./new-lead-form";

export default async function NewLeadPage({ searchParams }: PageProps<"/[locale]/leads/new">) {
  const { m } = await getI18n();
  const sp = await searchParams;
  const contactId = searchParam(sp, "contactId");
  // "Save as lead" on a call fills in the caller's number.
  const phone = searchParam(sp, "phone")?.replace(/[^\d+ ]/g, "").slice(0, 20);
  return (
    <>
      <PageHeader title={m.leads.new} />
      <NewLeadForm contactId={contactId} phone={phone} />
    </>
  );
}
