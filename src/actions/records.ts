"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { DomainError } from "@/lib/errors";
import { canActOnOwner, canWriteOwner } from "@/lib/services/access";
import { completeActivity, logActivity } from "@/lib/services/activities";
import { DOCUMENT_TYPES, deleteDocument, documentOwner, uploadDocument } from "@/lib/services/documents";
import { canAccessLead } from "@/lib/services/leads";
import { checkbox, file, id, oneOf, optDate, optId, optText } from "@/lib/validation";

const ownerTypes = ["contact", "listing", "property", "project", "developer", "deal", "user", "company"] as const;

export const uploadDocumentAction = formAction(
  {
    schema: z.object({
      ownerType: oneOf(ownerTypes),
      ownerId: id(),
      docType: oneOf(DOCUMENT_TYPES),
      file: file(),
      expiryDate: optDate(),
      isSensitive: checkbox(),
    }),
  },
  async (input, user) => {
    if (!(await canWriteOwner(user, input.ownerType, input.ownerId))) throw new DomainError("forbidden");
    await uploadDocument(user, input);
  },
);

export const deleteDocumentAction = formAction({ schema: z.object({ documentId: id() }) }, async ({ documentId }, user) => {
  const owner = await documentOwner(documentId);
  if (!owner) throw new DomainError("not_found");
  if (!(await canWriteOwner(user, owner.ownerType, owner.ownerId))) throw new DomainError("forbidden");
  await deleteDocument(user, documentId);
});

const activityTypes = ["call", "whatsapp", "email", "meeting", "viewing", "note", "task"] as const;

export const logActivityAction = formAction(
  {
    schema: z.object({
      type: oneOf(activityTypes),
      subject: optText(),
      body: optText(),
      dueAt: optText(),
      contactId: optId(),
      leadId: optId(),
      dealId: optId(),
      listingId: optId(),
      viewingListingId: optId(),
    }),
  },
  async ({ viewingListingId, ...input }, user) => {
    const checks: [string, string | undefined][] = [
      ["contact", input.contactId],
      ["deal", input.dealId],
      ["listing", input.listingId],
    ];
    for (const [type, ownerId] of checks) {
      if (ownerId && !(await canActOnOwner(user, type, ownerId))) throw new DomainError("forbidden");
    }
    if (input.leadId) {
      if (!(await canAccessLead(user, input.leadId, "write"))) throw new DomainError("forbidden");
    }
    // A viewing can name the property shown (any listing: agents show each other's), to check the visit by location.
    await logActivity(user, input.type === "viewing" && !input.listingId && viewingListingId ? { ...input, listingId: viewingListingId } : input);
  },
);

export const completeActivityAction = formAction({ schema: z.object({ activityId: id() }) }, async (input, user) => {
  await completeActivity(user, input.activityId);
});
