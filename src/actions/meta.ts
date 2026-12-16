"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { LEAD_TYPES } from "@/lib/services/lead-intake";
import { disconnectPage, refreshForms, retryMetaLead, saveMetaApp, setPageLeads, updateMetaForm } from "@/lib/services/meta-leads";
import { checkbox, oneOf, optId, optText, text } from "@/lib/validation";

const metaId = () => z.string().trim().regex(/^\d{1,30}$/, { error: "invalid" });

export const saveMetaAppAction = formAction(
  { permission: "manageSettings", schema: z.object({ appId: text(), appSecret: optText() }) },
  async ({ appId, appSecret }, user) => {
    await saveMetaApp(user, { appId: appId.trim(), appSecret: appSecret?.trim() });
  },
);

export const setPageLeadsAction = formAction(
  { permission: "manageSettings", schema: z.object({ pageId: metaId(), on: checkbox() }) },
  async ({ pageId, on }, user) => {
    await setPageLeads(user, pageId, on);
  },
);

export const refreshFormsAction = formAction(
  { permission: "manageSettings", schema: z.object({ pageId: metaId() }) },
  async ({ pageId }, user) => {
    await refreshForms(user, pageId);
  },
);

export const disconnectPageAction = formAction(
  { permission: "manageSettings", schema: z.object({ pageId: metaId() }) },
  async ({ pageId }, user) => {
    await disconnectPage(user, pageId);
  },
);

export const updateMetaFormAction = formAction(
  { permission: "manageSettings", schema: z.object({ formId: metaId(), enabled: checkbox(), leadType: oneOf(LEAD_TYPES), teamId: optId() }) },
  async ({ formId, enabled, leadType, teamId }, user) => {
    await updateMetaForm(user, formId, { enabled, leadType, teamId: teamId ?? null });
  },
);

export const retryMetaLeadAction = formAction(
  { permission: "manageSettings", schema: z.object({ leadgenId: metaId() }) },
  async ({ leadgenId }, user) => {
    await retryMetaLead(user, leadgenId);
  },
);
