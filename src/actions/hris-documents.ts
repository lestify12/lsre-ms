"use server";

import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import {
  addDocument,
  deleteDocument,
  documentEditSchema,
  documentSchema,
  removeSignature,
  saveSignature,
  signatureSchema,
  updateDocument,
} from "@/lib/services/hris-documents";

export const addDocumentAction = hrFormAction({ schema: documentSchema }, async (input, viewer) => {
  await addDocument(viewer, input);
});

export const updateDocumentAction = hrFormAction({ schema: documentEditSchema, permission: "manageEmployees" }, async (input, viewer) => {
  await updateDocument(viewer, input);
});

export const deleteDocumentAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "manageEmployees" }, async ({ id }, viewer) => {
  await deleteDocument(viewer, id);
});

export const saveSignatureAction = hrFormAction({ schema: signatureSchema }, async (input, viewer) => {
  await saveSignature(viewer, input);
  return { status: "success", message: "Signature saved." };
});

export const removeSignatureAction = hrFormAction({ schema: z.object({}) }, async (_input, viewer) => {
  await removeSignature(viewer);
});
