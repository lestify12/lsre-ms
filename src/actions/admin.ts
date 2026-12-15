"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { formAction } from "@/lib/actions";
import { createUser, saveCompany, saveTeam, saveTier, setFeeRule, setUserActive, updateUser } from "@/lib/services/admin";
import { checkbox, date, email, id, num, oneOf, optDate, optId, optText, pct, text } from "@/lib/validation";

const roles = ["admin", "management", "sales_manager", "agent", "listing_coordinator", "finance", "compliance", "marketing_manager", "marketing_agent"] as const;

const userFields = {
  email: email(),
  fullName: text(),
  fullNameAr: optText(),
  phone: optText(),
  role: oneOf(roles),
  teamId: optId(),
  commissionTierId: optId(),
  brn: optText(),
  brnExpiry: optDate(),
  languages: optText(),
};

export const createUserAction = formAction(
  { permission: "manageUsers", schema: z.object({ locale: optText(), ...userFields }) },
  async ({ locale, ...input }, user) => {
    const userId = await createUser(user, input);
    redirect(`/${isLocale(locale) ? locale : "en"}/admin/users/${userId}`);
  },
);

export const updateUserAction = formAction(
  { permission: "manageUsers", schema: z.object({ userId: id(), ...userFields }) },
  async ({ userId, ...input }, user) => {
    await updateUser(user, userId, input);
  },
);

export const setUserActiveAction = formAction(
  { permission: "manageUsers", schema: z.object({ userId: id(), isActive: checkbox() }) },
  async (input, user) => {
    await setUserActive(user, input.userId, input.isActive);
  },
);

export const saveTeamAction = formAction(
  { permission: "manageUsers", schema: z.object({ id: optId(), name: text(), managerId: optId() }) },
  async (input, user) => {
    await saveTeam(user, input);
  },
);

export const saveTierAction = formAction(
  { permission: "manageUsers", schema: z.object({ id: optId(), name: text(), agentSharePct: pct() }) },
  async (input, user) => {
    await saveTier(user, input);
  },
);

export const setFeeRuleAction = formAction(
  { permission: "manageSettings", schema: z.object({ key: text(), value: num(), effectiveFrom: date() }) },
  async (input, user) => {
    await setFeeRule(user, input);
  },
);

export const saveCompanyAction = formAction(
  {
    permission: "manageSettings",
    schema: z.object({ legalName: text(), legalNameAr: optText(), orn: text(), tradeLicenceNo: text(), trn: optText(), address: optText() }),
  },
  async (input, user) => {
    await saveCompany(user, input);
  },
);
