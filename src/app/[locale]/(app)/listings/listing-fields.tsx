import { CheckboxField, DateField, FieldGrid, NumberField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { formatPin } from "@/lib/geo";
import type { Messages } from "@/i18n/messages";
import type { getListing } from "@/lib/services/listings";

type Listing = NonNullable<Awaited<ReturnType<typeof getListing>>>;

export function ListingFields({
  m,
  locale,
  communities,
  buildings,
  agents,
  canChooseAgent,
  currentUserId,
  l,
}: {
  m: Messages;
  locale: Locale;
  communities: { id: string; name: string; nameAr: string | null }[];
  buildings: { id: string; name: string; communityName: string }[];
  agents: { id: string; fullName: string }[];
  canChooseAgent: boolean;
  currentUserId: string;
  l?: Listing;
}) {
  const opts = <T extends string>(e: Record<T, string>) => Object.entries(e).map(([value, label]) => ({ value, label: label as string }));
  return (
    <>
      <Card title={m.listings.property}>
        <FieldGrid cols={3}>
          <SelectField
            name="communityId"
            label={m.listings.community}
            required
            placeholder={m.common.select}
            defaultValue={l?.communityId ?? ""}
            options={communities.map((c) => ({ value: c.id, label: locale === "ar" && c.nameAr ? c.nameAr : c.name }))}
          />
          <SelectField
            name="buildingId"
            label={m.listings.building}
            placeholder={m.common.none}
            defaultValue={l?.buildingId ?? ""}
            options={buildings.map((b) => ({ value: b.id, label: `${b.name} (${b.communityName})` }))}
          />
          <TextField name="newBuildingName" label={m.listings.newBuilding} hint={m.listings.newBuildingHint} />
          <TextField name="unitNumber" label={m.listings.unitNumber} defaultValue={l?.unitNumber ?? ""} />
          <SelectField name="propertyType" label={m.listings.propertyType} required defaultValue={l?.propertyType ?? "apartment"} options={opts(m.enums.propertyType)} />
          <SelectField name="tenure" label={m.listings.tenure} required defaultValue={l?.tenure ?? "freehold"} options={opts(m.enums.tenure)} />
          <NumberField name="bedrooms" label={m.listings.bedrooms} hint={m.listings.studioHint} defaultValue={l?.bedrooms ?? ""} />
          <NumberField name="bathrooms" label={m.listings.bathrooms} defaultValue={l?.bathrooms ?? ""} />
          <NumberField name="sizeSqft" label={m.listings.sizeSqft} defaultValue={l?.sizeSqft ?? ""} />
          <NumberField name="plotSqft" label={m.listings.plotSqft} defaultValue={l?.plotSqft ?? ""} />
          <TextField name="view" label={m.listings.view} defaultValue={l?.view ?? ""} />
          <NumberField name="parkingSpaces" label={m.listings.parking} defaultValue={l?.parkingSpaces ?? ""} />
          <SelectField name="occupancy" label={m.listings.occupancy} placeholder={m.common.select} defaultValue={l?.occupancy ?? ""} options={opts(m.enums.occupancy)} />
          <DateField name="leaseEndDate" label={m.listings.leaseEndDate} defaultValue={l?.leaseEndDate ?? ""} />
          <TextField name="dldPropertyNumber" label={m.listings.dldPropertyNumber} dir="ltr" defaultValue={l?.dldPropertyNumber ?? ""} />
          <TextField name="titleDeedNumber" label={m.listings.titleDeedNumber} dir="ltr" defaultValue={l?.titleDeedNumber ?? ""} />
          <TextField name="makaniNumber" label={m.listings.makaniNumber} dir="ltr" defaultValue={l?.makaniNumber ?? ""} />
        </FieldGrid>
      </Card>
      <Card title={m.listings.compliance}>
        <FieldGrid cols={3}>
          <SelectField name="purpose" label={m.listings.listingPurpose} required defaultValue={l?.purpose ?? "sale"} options={opts(m.enums.listingPurpose)} />
          <NumberField name="askingPrice" label={m.listings.askingPrice} hint={m.listings.askingPriceHint} required defaultValue={l?.askingPrice ?? ""} />
          <NumberField name="rentCheques" label={m.listings.rentCheques} hint={m.listings.rentChequesHint} defaultValue={l?.rentCheques ?? ""} />
          {canChooseAgent ? (
            <SelectField
              name="listingAgentId"
              label={m.listings.listingAgent}
              required
              defaultValue={l?.listingAgentId ?? currentUserId}
              options={agents.map((a) => ({ value: a.id, label: a.fullName }))}
            />
          ) : (
            <input type="hidden" name="listingAgentId" value={l?.listingAgentId ?? currentUserId} />
          )}
          <div className="flex items-end pb-2">
            <CheckboxField name="isExclusive" label={m.listings.isExclusive} defaultChecked={l?.isExclusive ?? false} />
          </div>
          <div className="flex items-end pb-2">
            <CheckboxField name="furnished" label={m.listings.furnished} defaultChecked={l?.furnished ?? false} />
          </div>
          <DateField name="sellerAgreementSignedOn" label={m.listings.formASignedOn} defaultValue={l?.sellerAgreementSignedOn ?? ""} />
          <DateField name="sellerAgreementExpiry" label={m.listings.formAExpiry} defaultValue={l?.sellerAgreementExpiry ?? ""} />
          <div />
          <TextField name="permitNumber" label={m.listings.permitNumber} dir="ltr" defaultValue={l?.permitNumber ?? ""} />
          <DateField name="permitExpiry" label={m.listings.permitExpiry} defaultValue={l?.permitExpiry ?? ""} />
          <TextField name="mapPin" label={m.listings.mapPin} hint={m.listings.mapPinHint} dir="ltr" defaultValue={formatPin(l?.latitude ?? null, l?.longitude ?? null)} />
        </FieldGrid>
      </Card>
      <Card title={m.listings.marketing}>
        <FieldGrid>
          <TextField name="titleEn" label={m.listings.titleEn} defaultValue={l?.titleEn ?? ""} />
          <TextField name="titleAr" label={m.listings.titleAr} dir="rtl" defaultValue={l?.titleAr ?? ""} />
          <TextAreaField name="descriptionEn" label={m.common.description} defaultValue={l?.descriptionEn ?? ""} />
          <TextAreaField name="descriptionAr" label={m.common.descriptionAr} dir="rtl" defaultValue={l?.descriptionAr ?? ""} />
        </FieldGrid>
      </Card>
    </>
  );
}
