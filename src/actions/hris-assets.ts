"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import {
  assetSchema,
  assignAsset,
  assignSchema,
  changeAssetStatus,
  createAsset,
  deleteAsset,
  deleteLetter,
  reissueHandover,
  returnAsset,
  returnSchema,
  signLetter,
  signSchema,
  statusSchema,
  updateAsset,
  uploadSignedLetter,
  uploadSignedSchema,
} from "@/lib/services/hris-assets";

export const createAssetAction = hrFormAction({ schema: assetSchema, permission: "manageAssets" }, async (input, viewer) => {
  const id = await createAsset(viewer, input);
  redirect(`/assets/${id}`);
});

export const updateAssetAction = hrFormAction({ schema: assetSchema.extend({ id: z.uuid() }), permission: "manageAssets" }, async ({ id, ...input }, viewer) => {
  await updateAsset(viewer, id, input);
});

export const deleteAssetAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "manageAssets" }, async ({ id }, viewer) => {
  await deleteAsset(viewer, id);
  redirect("/assets");
});

export const assignAssetAction = hrFormAction({ schema: assignSchema, permission: "manageAssets" }, async (input, viewer) => {
  await assignAsset(viewer, input);
  return { status: "success", message: "Given. The handover letter is waiting for their signature." };
});

export const returnAssetAction = hrFormAction({ schema: returnSchema, permission: "manageAssets" }, async (input, viewer) => {
  await returnAsset(viewer, input);
  return { status: "success", message: "Taken back. The return acknowledgment is waiting for their signature." };
});

export const assetStatusAction = hrFormAction({ schema: statusSchema, permission: "manageAssets" }, async (input, viewer) => {
  await changeAssetStatus(viewer, input);
});

export const reissueHandoverAction = hrFormAction(
  { schema: z.object({ assetId: z.uuid(), terms: z.enum(["general", "sim"]) }), permission: "manageAssets" },
  async ({ assetId, terms }, viewer) => {
    await reissueHandover(viewer, assetId, terms);
  },
);

export const signLetterAction = hrFormAction({ schema: signSchema }, async (input, viewer) => {
  await signLetter(viewer, input);
  return { status: "success", message: "Signed. Thank you." };
});

export const uploadSignedLetterAction = hrFormAction({ schema: uploadSignedSchema, permission: "manageAssets" }, async (input, viewer) => {
  await uploadSignedLetter(viewer, input);
});

export const deleteLetterAction = hrFormAction({ schema: z.object({ id: z.uuid(), assetId: z.uuid().optional() }), permission: "manageAssets" }, async ({ id }, viewer) => {
  await deleteLetter(viewer, id);
});
