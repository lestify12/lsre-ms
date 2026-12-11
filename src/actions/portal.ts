"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { locales } from "@/i18n/config";
import { clearClientSession, setClientCookie } from "@/lib/auth/client-session";
import { formAction, publicFormAction } from "@/lib/actions";
import { sendPendingMail } from "@/lib/mail";
import { consumeLoginToken, inviteClient, requestLoginLink, revokeClient, setDocumentShared } from "@/lib/services/client-portal";
import { appBaseUrl } from "@/lib/tokens";
import { checkbox, email, id, oneOf, text } from "@/lib/validation";

// ---- Staff ----

export const inviteClientAction = formAction(
  { permission: "manageClientPortal", schema: z.object({ contactId: id(), email: email(), locale: oneOf(locales) }) },
  async (input, user) => {
    await inviteClient(user, input.contactId, { email: input.email, locale: input.locale }, await appBaseUrl());
    await sendPendingMail();
  },
);

export const revokeClientAction = formAction(
  { permission: "manageClientPortal", schema: z.object({ contactId: id() }) },
  async (input, user) => {
    await revokeClient(user, input.contactId);
  },
);

export const shareDocumentAction = formAction(
  { permission: "manageClientPortal", schema: z.object({ documentId: id(), shared: checkbox() }) },
  async (input, user) => {
    await setDocumentShared(user, input.documentId, input.shared);
  },
);

// ---- Clients ----

/** Always reports success, whether or not the address has access, so the form can't be used to find clients. */
export const requestLoginLinkAction = publicFormAction(
  { schema: z.object({ email: email(), locale: oneOf(locales) }) },
  async (input) => {
    await requestLoginLink(input.email, input.locale, await appBaseUrl());
    await sendPendingMail();
    return { status: "success" };
  },
);

export const portalSignInAction = publicFormAction(
  { schema: z.object({ token: text(), locale: oneOf(locales) }) },
  async (input) => {
    const session = await consumeLoginToken(input.token);
    if (!session) return { status: "error", code: "portal_link_invalid" };
    await setClientCookie(session.sessionToken, session.expiresAt);
    redirect(`/${input.locale}/portal`);
  },
);

export async function portalSignOutAction(formData: FormData) {
  const locale = formData.get("locale") === "ar" ? "ar" : "en";
  await clearClientSession();
  redirect(`/${locale}/portal/login`);
}
