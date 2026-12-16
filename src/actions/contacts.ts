"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import {
  addBeneficialOwner,
  addIdentityDocument,
  createContact,
  reassignContact,
  updateContact,
} from "@/lib/services/contacts";
import {
  checkbox,
  id,
  oneOf,
  optDate,
  optEmail,
  optFile,
  optOneOf,
  optText,
  pct,
  text,
} from "@/lib/validation";

const kinds = ["individual", "company"] as const;
const sources = [
  "property_finder", "bayut", "dubizzle", "website", "meta_ads", "facebook", "instagram", "google_ads",
  "whatsapp", "walk_in", "referral", "developer_event", "existing_client", "other",
] as const;

const contactSchema = z
  .object({
    kind: oneOf(kinds),
    fullName: text(),
    fullNameAr: optText(),
    nationality: optText(),
    dateOfBirth: optDate(),
    primaryPhone: optText(),
    whatsappPhone: optText(),
    email: optEmail(),
    preferredLanguage: optText(),
    isUaeResident: checkbox(),
    trn: optText(),
    source: optOneOf(sources),
    notes: optText(),
  })
  // At least one way to reach the client.
  .refine((v) => v.primaryPhone || v.email, { path: ["primaryPhone"], error: "required" });

export const createContactAction = formAction(
  {
    permission: "manageContacts",
    schema: contactSchema.and(z.object({ confirmDuplicate: checkbox(), locale: optText() })),
  },
  async (input, user) => {
    const contactId = await createContact(user, input);
    redirect(`/${isLocale(input.locale) ? input.locale : "en"}/contacts/${contactId}`);
  },
);

export const updateContactAction = formAction(
  { permission: "manageContacts", schema: contactSchema.and(z.object({ contactId: id() })) },
  async (input, user) => {
    await updateContact(user, input.contactId, input);
  },
);

export const reassignContactAction = formAction(
  { permission: "assignLeads", schema: z.object({ contactId: id(), ownerUserId: id() }) },
  async (input, user) => {
    const outcome = await reassignContact(user, input.contactId, input.ownerUserId);
    return { status: "success", notice: outcome === "pending_approval" ? "pending_approval" : undefined };
  },
);

export const addIdentityDocumentAction = formAction(
  {
    permission: "manageContacts",
    schema: z.object({
      contactId: id(),
      docType: oneOf(["emirates_id", "passport", "residence_visa", "trade_licence", "other"] as const),
      docNumber: text(),
      issuingCountry: optText(),
      issueDate: optDate(),
      expiryDate: optDate(),
      file: optFile(),
    }),
  },
  async (input, user) => {
    await addIdentityDocument(user, input.contactId, input);
  },
);

export const addBeneficialOwnerAction = formAction(
  {
    permission: "manageContacts",
    schema: z.object({ contactId: id(), ownerContactId: id(), ownershipPct: pct(), isSignatory: checkbox() }),
  },
  async (input, user) => {
    await addBeneficialOwner(user, input.contactId, input);
  },
);
