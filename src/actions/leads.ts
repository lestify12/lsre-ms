"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { fmt, isLocale } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import { importLeadsCsv, LEAD_SOURCES } from "@/lib/services/lead-intake";
import {
  assignLead,
  changeLeadStatus,
  createLead,
  deleteLead,
  renameLeadContact,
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
  "property_finder", "bayut", "dubizzle", "website", "meta_ads", "facebook", "instagram", "google_ads",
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

export const deleteLeadAction = formAction(
  { permission: "manageSettings", schema: z.object({ leadId: id(), locale: optText() }) },
  async (input, user) => {
    await deleteLead(user, input.leadId);
    redirect(`/${isLocale(input.locale) ? input.locale : "en"}/leads`);
  },
);

export const assignLeadAction = formAction(
  { permission: "assignLeads", schema: z.object({ leadId: id(), assignTo: z.string().min(1, { error: "required" }) }) },
  async (input, user) => {
    const outcome = await assignLead(user, input.leadId, input.assignTo);
    return { status: "success", notice: outcome === "pending_approval" ? "pending_approval" : undefined };
  },
);

export const renameLeadContactAction = formAction(
  { permission: "manageLeads", schema: z.object({ leadId: id(), fullName: z.string().trim().min(2).max(120), fullNameAr: optText() }) },
  async (input, user) => {
    await renameLeadContact(user, input.leadId, { fullName: input.fullName, fullNameAr: input.fullNameAr?.slice(0, 120) });
  },
);

export const takeLeadAction = formAction(
  { permission: "manageLeads", schema: z.object({ leadId: id() }) },
  async (input, user) => {
    await takeLeadFromPool(user, input.leadId);
  },
);

export const importLeadsAction = formAction(
  {
    permission: "importLeads",
    schema: z.object({
      locale: optText(),
      file: z.instanceof(File, { error: "required" }).refine((f) => f.size > 0 && f.size <= 5 * 1024 * 1024, { error: "invalid" }),
      defaultSource: oneOf(LEAD_SOURCES),
      teamId: optId(),
      mode: oneOf(["auto", "pool"] as const),
    }),
  },
  async (input, user) => {
    const report = await importLeadsCsv(user, await input.file.text(), { defaultSource: input.defaultSource, teamId: input.teamId ?? null, mode: input.mode });
    const m = getMessages(input.locale && isLocale(input.locale) ? input.locale : "en");
    const lines = [
      fmt(m.leadImport.result, { created: report.created, reused: report.contactsReused, duplicates: report.duplicates, errors: report.errors.length }),
      ...report.errors.slice(0, 20).map((e) => fmt(m.leadImport.rowError, { row: e.row, message: e.message })),
    ];
    return { status: "success", message: lines.join("\n") };
  },
);
