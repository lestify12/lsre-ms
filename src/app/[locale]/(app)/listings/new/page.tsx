import { PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { NewListingForm } from "./new-listing-form";

export default async function NewListingPage() {
  const { m } = await getI18n();
  return (
    <>
      <PageHeader title={m.listings.new} subtitle={m.listings.newHint} />
      <NewListingForm />
    </>
  );
}
