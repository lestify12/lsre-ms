"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { requireActionUser } from "@/lib/auth/session";
import { isLocale } from "@/i18n/config";
import { fmt } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import {
  setProjectCover,
  addCommissionRule,
  createDeveloper,
  createPaymentPlan,
  createProject,
  deleteDeveloper,
  deleteProject,
  setProjectCoverFocus,
  updateDeveloperRegistration,
  parseUnitRows,
  setPaymentPlanActive,
  setUnitStatus,
  updateDeveloper,
  updateProject,
  upsertUnits,
  type MilestoneInput,
} from "@/lib/services/projects";
import { DomainError, toErrorCode } from "@/lib/errors";
import { importDldProjects } from "@/lib/services/dld-projects";
import { checkbox, date, id, money, oneOf, optDate, optEmail, optId, optInt, optMoney, optNum, optPct, optText, pct, text } from "@/lib/validation";

const propertyTypes = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail", "warehouse", "other"] as const;
const projectStatuses = ["pre_launch", "launched", "under_construction", "completed", "on_hold", "cancelled"] as const;
const triggers = ["on_booking", "fixed_date", "months_after_booking", "construction_percent", "on_handover", "months_after_handover"] as const;
const localeOf = (l?: string) => (isLocale(l) ? l : "en");

const developerFields = {
  name: text(),
  nameAr: optText(),
  trn: optText(),
  defaultCommissionPct: optPct(),
  defaultEligibilityPct: optPct(),
  paymentTermsDays: optInt(),
  notes: optText(),
};

export const createDeveloperAction = formAction(
  { permission: "manageProjects", schema: z.object({ locale: optText(), ...developerFields }) },
  async ({ locale, ...input }, user) => {
    const id = await createDeveloper(user, input);
    redirect(`/${localeOf(locale)}/developers/${id}`);
  },
);

export const updateDeveloperAction = formAction(
  { permission: "manageProjects", schema: z.object({ developerId: id(), ...developerFields }) },
  async ({ developerId, ...input }, user) => {
    await updateDeveloper(user, developerId, input);
  },
);

const projectFields = {
  developerId: id(),
  communityId: optId(),
  name: text(),
  nameAr: optText(),
  reraProjectNumber: optText(),
  escrowAccountNumber: optText(),
  escrowBank: optText(),
  status: oneOf(projectStatuses),
  launchDate: optDate(),
  expectedHandover: optDate(),
  constructionPct: optPct(),
  startingPrice: optMoney(),
};

export const createProjectAction = formAction(
  { permission: "manageProjects", schema: z.object({ locale: optText(), ...projectFields }) },
  async ({ locale, ...input }, user) => {
    const id = await createProject(user, input);
    redirect(`/${localeOf(locale)}/projects/${id}`);
  },
);

export const updateProjectAction = formAction(
  { permission: "manageProjects", schema: z.object({ projectId: id(), ...projectFields }) },
  async ({ projectId, ...input }, user) => {
    await updateProject(user, projectId, input);
  },
);

export const addUnitAction = formAction(
  {
    permission: "manageProjects",
    schema: z.object({
      projectId: id(),
      unitNumber: text(),
      propertyType: oneOf(propertyTypes),
      bedrooms: optInt(),
      sizeSqft: optNum(),
      floor: optText(),
      view: optText(),
      price: money(),
    }),
  },
  async ({ projectId, ...unit }, user) => {
    await upsertUnits(user, projectId, [unit]);
  },
);

export const importUnitsAction = formAction(
  { permission: "manageProjects", schema: z.object({ projectId: id(), locale: optText(), rows: text() }) },
  async ({ projectId, locale, rows }, user) => {
    const { units, badLines } = parseUnitRows(rows);
    if (badLines.length > 0) throw new DomainError("invalid_input", `${getMessages(localeOf(locale)).projects.badLines} ${badLines.join(", ")}`);
    const count = await upsertUnits(user, projectId, units);
    return { status: "success", message: fmt(getMessages(localeOf(locale)).projects.imported, { count }) };
  },
);

export const unitStatusAction = formAction(
  { schema: z.object({ unitId: id(), action: oneOf(["hold", "release", "withdraw"] as const) }) },
  async (input, user) => {
    await setUnitStatus(user, input.unitId, input.action);
  },
);

const asArray = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

export const createPaymentPlanAction = formAction(
  {
    permission: "manageProjects",
    schema: z.object({
      projectId: id(),
      name: text(),
      mLabel: z.preprocess(asArray, z.array(z.string())),
      mPercent: z.preprocess(asArray, z.array(z.string())),
      mTrigger: z.preprocess(asArray, z.array(z.string())),
      mDate: z.preprocess(asArray, z.array(z.string())),
      mMonths: z.preprocess(asArray, z.array(z.string())),
      mConstruction: z.preprocess(asArray, z.array(z.string())),
    }),
  },
  async (input, user) => {
    const row = z.object({
      label: text(),
      percent: pct(),
      trigger: oneOf(triggers),
      triggerDate: optDate(),
      triggerMonths: optInt(),
      triggerConstructionPct: optPct(),
    });
    const milestones: MilestoneInput[] = [];
    input.mLabel.forEach((label, i) => {
      if (!label.trim() && !input.mPercent[i]?.trim()) return;
      const parsed = row.safeParse({
        label,
        percent: input.mPercent[i],
        trigger: input.mTrigger[i],
        triggerDate: input.mDate[i],
        triggerMonths: input.mMonths[i],
        triggerConstructionPct: input.mConstruction[i],
      });
      if (!parsed.success) throw new DomainError("invalid_input", `#${i + 1} ${label}`);
      milestones.push(parsed.data);
    });
    await createPaymentPlan(user, input.projectId, input.name, milestones);
  },
);

export const togglePaymentPlanAction = formAction(
  { permission: "manageProjects", schema: z.object({ planId: id(), isActive: checkbox() }) },
  async (input, user) => {
    await setPaymentPlanActive(user, input.planId, input.isActive);
  },
);

export const addCommissionRuleAction = formAction(
  {
    permission: "manageProjects",
    schema: z.object({
      projectId: id(),
      commissionPct: pct(),
      extraIncentiveAmount: optMoney(),
      eligibilityPct: pct(),
      validFrom: date(),
      validTo: optDate(),
      notes: optText(),
    }),
  },
  async ({ projectId, ...input }, user) => {
    await addCommissionRule(user, projectId, input);
  },
);


/** Admins: the DLD projects register (columns trimmed in the browser) → developers and off-plan projects. */
export const importDldProjectsAction = formAction(
  {
    permission: "manageSettings",
    schema: z.object({ locale: optText(), csv: z.string().min(1, { error: "required" }).max(4_000_000), mode: oneOf(["check", "import"] as const) }),
  },
  async (input, user) => {
    const report = await importDldProjects(user, input.csv, input.mode === "import");
    const t = getMessages(input.locale && isLocale(input.locale) ? input.locale : "en").projects;
    const lines = [
      fmt(report.committed ? t.dldDone : t.dldPreview, {
        rows: report.rows,
        offPlan: report.offPlan,
        finished: report.skippedFinished,
        newProjects: report.newProjects,
        updated: report.updatedProjects,
        newDevelopers: report.newDevelopers,
      }),
      ...report.errors.slice(0, 10).map((e) => `Row ${e.row}: ${e.message}`),
    ];
    return { status: "success", message: lines.join("\n") };
  },
);

/** One photo from the bulk photo upload: sets it as the project's cover. Called once per file by the browser. */
export async function uploadProjectPhotoAction(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireActionUser("manageProjects");
    const projectId = id().safeParse(formData.get("projectId"));
    const photo = formData.get("photo");
    if (!projectId.success || !(photo instanceof File)) return { ok: false, error: "invalid_input" };
    await setProjectCover(user, projectId.data, photo);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: toErrorCode(err)?.code ?? "unexpected" };
  }
}

export const updateDeveloperRegistrationAction = formAction(
  {
    permission: "manageProjects",
    schema: z.object({
      developerId: id(),
      isRegistered: checkbox(),
      agencyRegistrationId: optText(),
      agencyAgreementExpiry: optDate(),
      registeredOn: optDate(),
      registeredEmail: optEmail(),
      registeredContactName: optText(),
      registeredPhone: optText(),
      developerContactName: optText(),
      developerContactEmail: optEmail(),
      developerContactPhone: optText(),
      registrationNotes: optText(),
    }),
  },
  async ({ developerId, ...input }, user) => {
    await updateDeveloperRegistration(user, developerId, input);
  },
);

export const deleteProjectAction = formAction(
  { permission: "manageSettings", schema: z.object({ locale: optText(), projectId: id() }) },
  async ({ locale, projectId }, user) => {
    await deleteProject(user, projectId);
    redirect(`/${localeOf(locale)}/projects`);
  },
);

export const deleteDeveloperAction = formAction(
  { permission: "manageSettings", schema: z.object({ locale: optText(), developerId: id() }) },
  async ({ locale, developerId }, user) => {
    await deleteDeveloper(user, developerId);
    redirect(`/${localeOf(locale)}/developers`);
  },
);

export const setProjectCoverFocusAction = formAction(
  { permission: "manageProjects", schema: z.object({ projectId: id(), x: z.coerce.number().min(0).max(100), y: z.coerce.number().min(0).max(100) }) },
  async ({ projectId, x, y }, user) => {
    await setProjectCoverFocus(user, projectId, x, y);
  },
);

export const setProjectCoverAction = formAction(
  { permission: "manageProjects", schema: z.object({ projectId: id(), photo: z.instanceof(File) }) },
  async (input, user) => {
    await setProjectCover(user, input.projectId, input.photo);
  },
);
