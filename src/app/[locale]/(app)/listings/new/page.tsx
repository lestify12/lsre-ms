import { createListingAction } from "@/actions/listings";
import { ContactPicker } from "@/components/contact-picker";
import { ActionForm } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { listBuildings, listCommunities } from "@/lib/services/locations";
import { listAssignableUsers } from "@/lib/services/users";
import { ListingFields } from "../listing-fields";

export default async function NewListingPage() {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageListings");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const canChooseAgent = can(user, "manageAnyListing");
  const [communities, buildings, agents] = await Promise.all([
    listCommunities(),
    listBuildings(),
    canChooseAgent ? listAssignableUsers(user) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title={m.listings.new} subtitle={m.listings.newHint} />
      <ActionForm action={createListingAction} submitLabel={m.common.create} className="space-y-6">
        <input type="hidden" name="locale" value={locale} />
        <Card title={m.listings.seller}>
          <ContactPicker name="sellerContactId" label={m.listings.seller} initial={null} />
        </Card>
        <ListingFields
          m={m}
          locale={locale}
          communities={communities}
          buildings={buildings}
          agents={agents}
          canChooseAgent={canChooseAgent}
          currentUserId={user.id}
        />
      </ActionForm>
    </>
  );
}
