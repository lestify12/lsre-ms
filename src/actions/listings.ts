"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { parseMapPin } from "@/lib/geo";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import { changeListingStatus, createListing, updateListing } from "@/lib/services/listings";
import { addListingPhotos, makeCoverPhoto, PORTALS, removeListingPhoto, setPublication } from "@/lib/services/portals";
import { checkbox, id, list, money, oneOf, optDate, optId, optInt, optNum, optOneOf, optText } from "@/lib/validation";

const propertyTypes = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail", "warehouse", "other"] as const;
const statuses = ["draft", "active", "under_offer", "sold", "withdrawn", "expired"] as const;

const fields = {
  communityId: id(),
  buildingId: optId(),
  newBuildingName: optText(),
  unitNumber: optText(),
  dldPropertyNumber: optText(),
  titleDeedNumber: optText(),
  makaniNumber: optText(),
  propertyType: oneOf(propertyTypes),
  bedrooms: optInt(),
  bathrooms: optInt(),
  sizeSqft: optNum(),
  plotSqft: optNum(),
  view: optText(),
  parkingSpaces: optInt(),
  tenure: oneOf(["freehold", "leasehold"] as const),
  occupancy: optOneOf(["vacant", "owner_occupied", "tenanted"] as const),
  leaseEndDate: optDate(),
  purpose: oneOf(["sale", "rent"] as const),
  rentCheques: optInt(),
  furnished: checkbox(),
  askingPrice: money(),
  listingAgentId: id(),
  isExclusive: checkbox(),
  sellerAgreementSignedOn: optDate(),
  sellerAgreementExpiry: optDate(),
  permitNumber: optText(),
  permitExpiry: optDate(),
  mapPin: optText(),
  titleEn: optText(),
  titleAr: optText(),
  descriptionEn: optText(),
  descriptionAr: optText(),
};

type Fields = z.infer<z.ZodObject<typeof fields>>;

function split(input: Fields) {
  const {
    purpose, rentCheques, furnished, askingPrice, listingAgentId, isExclusive, sellerAgreementSignedOn, sellerAgreementExpiry,
    permitNumber, permitExpiry, mapPin, titleEn, titleAr, descriptionEn, descriptionAr, ...property
  } = input;
  const pin = mapPin ? parseMapPin(mapPin) : null;
  if (mapPin && !pin) throw new DomainError("invalid_input", "mapPin");
  return {
    property,
    listing: {
      purpose, rentCheques: rentCheques !== undefined && rentCheques >= 1 && rentCheques <= 12 ? rentCheques : undefined, furnished,
      askingPrice, listingAgentId, isExclusive, sellerAgreementSignedOn, sellerAgreementExpiry,
      permitNumber, permitExpiry, titleEn, titleAr, descriptionEn, descriptionAr,
      latitude: pin?.lat ?? null, longitude: pin?.lng ?? null,
    },
  };
}

export const createListingAction = formAction(
  {
    permission: "manageListings",
    schema: z.object({ locale: optText(), sellerContactId: id(), ...fields }),
  },
  async ({ locale, sellerContactId, ...input }, user) => {
    const listingId = await createListing(user, { ...split(input), sellerContactId });
    redirect(`/${isLocale(locale) ? locale : "en"}/listings/${listingId}`);
  },
);

export const updateListingAction = formAction(
  { permission: "manageListings", schema: z.object({ listingId: id(), ...fields }) },
  async ({ listingId, ...input }, user) => {
    await updateListing(user, listingId, split(input));
  },
);

export const changeListingStatusAction = formAction(
  { permission: "manageListings", schema: z.object({ listingId: id(), status: oneOf(statuses) }) },
  async (input, user) => {
    await changeListingStatus(user, input.listingId, input.status);
  },
);

export const setPublicationAction = formAction(
  { permission: "publishListings", schema: z.object({ listingId: id(), portal: oneOf(PORTALS), publish: checkbox() }) },
  async (input, user) => {
    await setPublication(user, input.listingId, input.portal, input.publish);
  },
);

export const addListingPhotosAction = formAction(
  { permission: "manageListings", schema: z.object({ listingId: id(), photos: list(z.instanceof(File)) }) },
  async (input, user) => {
    await addListingPhotos(user, input.listingId, input.photos);
  },
);

export const listingPhotoAction = formAction(
  { permission: "manageListings", schema: z.object({ photoId: id(), op: oneOf(["remove", "cover"] as const) }) },
  async (input, user) => {
    if (input.op === "remove") await removeListingPhoto(user, input.photoId);
    else await makeCoverPhoto(user, input.photoId);
  },
);
