"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { deleteChat, deleteChatMessage, removeWhatsApp, saveFunnelSettings, saveWhatsApp, sendChatTemplate, sendChatText } from "@/lib/services/social-funnel";
import { checkbox, id, optId, optText, text } from "@/lib/validation";

const metaId = () => z.string().trim().regex(/^\d{5,25}$/, { error: "invalid" });

export const saveFunnelSettingsAction = formAction(
  {
    permission: "manageSettings",
    schema: z.object({ salesDirectorId: optId(), dmAutoReply: checkbox(), dmAskText: optText(), dmThanksText: optText() }),
  },
  async (input, user) => {
    await saveFunnelSettings(user, {
      salesDirectorId: input.salesDirectorId ?? null,
      dmAutoReply: input.dmAutoReply,
      dmAskText: input.dmAskText ?? null,
      dmThanksText: input.dmThanksText ?? null,
    });
  },
);

export const saveWhatsAppAction = formAction(
  { permission: "manageSettings", schema: z.object({ phoneNumberId: metaId(), businessId: metaId(), accessToken: optText() }) },
  async (input, user) => {
    await saveWhatsApp(user, { phoneNumberId: input.phoneNumberId, businessId: input.businessId, accessToken: input.accessToken });
  },
);

export const removeWhatsAppAction = formAction({ permission: "manageSettings", schema: z.object({}) }, async (_input, user) => {
  await removeWhatsApp(user);
});

export const sendChatTextAction = formAction(
  { permission: "manageLeads", schema: z.object({ conversationId: id(), body: text() }) },
  async (input, user) => {
    await sendChatText(user, input.conversationId, input.body);
  },
);

export const deleteChatMessageAction = formAction(
  { permission: "manageSettings", schema: z.object({ messageId: id() }) },
  async (input, user) => {
    await deleteChatMessage(user, input.messageId);
  },
);

export const deleteChatAction = formAction(
  { permission: "manageSettings", schema: z.object({ conversationId: id() }) },
  async (input, user) => {
    await deleteChat(user, input.conversationId);
  },
);

export const sendChatTemplateAction = formAction(
  {
    permission: "manageLeads",
    schema: z.object({
      conversationId: id(),
      template: text(),
      p1: optText(),
      p2: optText(),
      p3: optText(),
      p4: optText(),
      p5: optText(),
    }),
  },
  async (input, user) => {
    const [name, language] = input.template.split("|");
    await sendChatTemplate(user, input.conversationId, name ?? "", language ?? "", [input.p1, input.p2, input.p3, input.p4, input.p5].map((v) => v ?? ""));
  },
);
