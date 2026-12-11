"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import {
  assignLead,
  changeLeadStatus,
  createLead,
  takeLeadFromPool,
  updateLeadRequirements,
} from "@/lib/services/leads";
import {
  checkbox,
  id,
  list,
  oneOf,
  optEmail,
  optId,
  optInt,
  optMoney,
  optOneOf,
  optText,
} from "@/lib/validation";

const propertyTypes = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail", "warehouse", "other"] as const;
const leadTypes = ["secondary_buyer", "secondary_seller", "offplan_buyer", "investor"] as const;
const sources = [
  "property_finder", "bayut", "dubizzle", "website", "meta_ads", "google_ads",
  "whatsapp", "walk_in", "referral", "developer_event", "existing_client", "other",
] as const;
const statuses = ["new", "contacted", "qualified", "viewing", "negotiating", "converted", "lost"] as const;

const requirements = {
  budgetMin: optMoney(),
  budgetMax: optMoney(),
  propertyTypes: list(z.enum(propertyTypes)),
  bedroomsMin: optInt(),
  bedroomsMax: optInt(),
  communityIds: list(z.guid()),
  wantsReady: checkbox(),
  wantsOffplan: checkbox(),
  finance: optOneOf(["cash", "mortgage", "developer_plan"] as const),
  purpose: optText(),
};

export const createLeadAction = formAction(
  {
    permission: "manageLeads",
    schema: z
      .object({
        locale: optText(),
        contactId: optId(),
        newFullName: optText(),
        newPhone: optText(),
        newEmail: optEmail(),
        confirmDuplicate: checkbox(),
        leadType: oneOf(leadTypes),
        source: oneOf(sources),
        sourceReference: optText(),
        assignTo: optText(),
        ...requirements,
      })
      .refine((v) => v.contactId || v.newFullName, { path: ["contactId"], error: "required" })
      .refine((v) => v.contactId || v.newPhone || v.newEmail, { path: ["newPhone"], error: "required" }),
  },
  async (input, user) => {
    const leadId = await createLead(user, {
      ...input,
      newContact: input.contactId
        ? undefined
        : {
            kind: "individual",
            fullName: input.newFullName!,
            primaryPhone: input.newPhone,
            email: input.newEmail,
            source: input.source,
            confirmDuplicate: input.confirmDuplicate,
          },
    });
    redirect(`/${isLocale(input.locale) ? input.locale : "en"}/leads/${leadId}`);
  },
);

export const updateLeadRequirementsAction = formAction(
  { permission: "manageLeads", schema: z.object({ leadId: id(), ...requirements }) },
  async (input, user) => {
    await updateLeadRequirements(user, input.leadId, input);
  },
);

export const changeLeadStatusAction = formAction(
  {
    permission: "manageLeads",
    schema: z.object({ leadId: id(), status: oneOf(statuses), lostReason: optText() }),
  },
  async (input, user) => {
    await changeLeadStatus(user, input.leadId, input.status, input.lostReason);
  },
);

export const assignLeadAction = formAction(
  { permission: "assignLeads", schema: z.object({ leadId: id(), assignTo: z.string().min(1, { error: "required" }) }) },
  async (input, user) => {
    await assignLead(user, input.leadId, input.assignTo);
  },
);

export const takeLeadAction = formAction(
  { permission: "manageLeads", schema: z.object({ leadId: id() }) },
  async (input, user) => {
    await takeLeadFromPool(user, input.leadId);
  },
);
