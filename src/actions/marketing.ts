"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import { cancelMarketingApproval, decideMarketingApproval } from "@/lib/services/marketing/approvals";
import {
  CAMPAIGN_OBJECTIVES,
  CAMPAIGN_PLATFORMS,
  createCampaign,
  deleteCampaign,
  requestBudgetChange,
  setCampaignState,
  submitCampaign,
  updateCampaign,
} from "@/lib/services/marketing/campaigns";
import {
  createPost,
  deletePost,
  duplicatePost,
  POST_PLATFORMS,
  publishPostNow,
  removePostMedia,
  schedulePost,
  submitPost,
  unschedulePost,
  updatePost,
} from "@/lib/services/marketing/content";
import {
  addConversationNote,
  assignConversation,
  createLeadFromConversation,
  linkConversationToLead,
  removeConversationNote,
  sendReply,
  setConversationRead,
  setConversationStatus,
  simulateInbound,
  tagConversation,
} from "@/lib/services/marketing/inbox";
import {
  addLeadNote,
  archiveMarketingLead,
  assignMarketingLead,
  changeMarketingLeadStatus,
  convertMarketingLead,
  createMarketingLead,
  logLeadContact,
  MARKETING_LEAD_SOURCES,
  MARKETING_PRIORITIES,
  PURCHASE_TIMELINES,
  removeLeadNote,
  setFollowUp,
  simulateLeadAd,
  tagLead,
  updateMarketingLead,
} from "@/lib/services/marketing/leads";
import {
  addAgentAssignment,
  checkIntegration,
  removeAgentAssignment,
  saveMarketingSettings,
  setAgentAssignmentActive,
  updateIntegrationLabel,
} from "@/lib/services/marketing/settings";
import { PROVIDERS } from "@/lib/marketing/providers";
import { checkbox, date, id, list, money, oneOf, optEmail, optId, optInt, optMoney, optOneOf, optText, text } from "@/lib/validation";

const platforms = ["instagram", "facebook", "whatsapp"] as const;
const leadStatuses = ["new", "contacted", "qualified", "follow_up", "viewing_scheduled", "negotiation", "lost"] as const;
const leadTypes = ["secondary_buyer", "secondary_seller", "offplan_buyer", "investor"] as const;
/** "2026-12-14T09:30" from <input type="datetime-local">, read as Dubai time. */
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const optDateTime = () =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined),
    z.string().regex(DATETIME_RE, { error: "date" }).transform((v) => `${v}:00+04:00`).optional(),
  );

const to = (locale: string | undefined, path: string) => `/${isLocale(locale) ? locale : "en"}${path}`;

// ---- Inbox ----

export const sendReplyAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), body: text() }) },
  async (input, user) => {
    await sendReply(user, input.conversationId, input.body);
  },
);

export const assignConversationAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), assigneeId: optText() }) },
  async (input, user) => {
    await assignConversation(user, input.conversationId, input.assigneeId && input.assigneeId !== "none" ? z.guid().parse(input.assigneeId) : null);
  },
);

export const conversationReadAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), read: oneOf(["yes", "no"] as const) }) },
  async (input, user) => {
    await setConversationRead(user, input.conversationId, input.read === "yes");
  },
);

export const conversationStatusAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), status: oneOf(["open", "closed"] as const) }) },
  async (input, user) => {
    await setConversationStatus(user, input.conversationId, input.status);
  },
);

export const conversationNoteAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), body: text() }) },
  async (input, user) => {
    await addConversationNote(user, input.conversationId, input.body);
  },
);

export const removeConversationNoteAction = formAction(
  { permission: "viewMarketing", schema: z.object({ noteId: id() }) },
  async (input, user) => {
    await removeConversationNote(user, input.noteId);
  },
);

export const conversationTagAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), tag: optText(), removeTagId: optId() }) },
  async (input, user) => {
    await tagConversation(user, input.conversationId, { add: input.tag, removeId: input.removeTagId });
  },
);

export const leadFromConversationAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), locale: optText() }) },
  async (input, user) => {
    const leadId = await createLeadFromConversation(user, input.conversationId);
    redirect(to(input.locale, `/marketing/leads/${leadId}`));
  },
);

export const linkConversationAction = formAction(
  { permission: "viewMarketing", schema: z.object({ conversationId: id(), reference: text() }) },
  async (input, user) => {
    await linkConversationToLead(user, input.conversationId, input.reference);
  },
);

export const simulateInboundAction = formAction(
  {
    permission: "simulateSocialEvents",
    schema: z.object({ conversationId: optId(), platform: optOneOf(platforms), name: optText(), body: text(), locale: optText() }),
  },
  async (input, user) => {
    const conversationId = await simulateInbound(user, input);
    if (!input.conversationId) redirect(to(input.locale, `/marketing/inbox?c=${conversationId}`));
  },
);

// ---- Leads ----

const leadFields = {
  fullName: text(),
  phone: optText(),
  email: optEmail(),
  instagramUsername: optText(),
  facebookProfile: optText(),
  campaignId: optId(),
  listingId: optId(),
  projectId: optId(),
  interestedProperty: optText(),
  propertyLocation: optText(),
  budgetMin: optMoney(),
  budgetMax: optMoney(),
  bedrooms: optInt().pipe(z.number().min(0, { error: "invalid" }).max(10, { error: "invalid" }).optional()),
  timeline: optOneOf(PURCHASE_TIMELINES),
  priority: optOneOf(MARKETING_PRIORITIES),
  nextFollowUpAt: optDateTime(),
  followUpNote: optText(),
};

export const createMarketingLeadAction = formAction(
  {
    permission: "viewMarketing",
    schema: z.object({
      ...leadFields,
      source: oneOf(MARKETING_LEAD_SOURCES),
      assignedUserId: optId(),
      note: optText(),
      confirmDuplicate: checkbox(),
      locale: optText(),
    }),
  },
  async (input, user) => {
    const leadId = await createMarketingLead(user, input);
    redirect(to(input.locale, `/marketing/leads/${leadId}`));
  },
);

export const updateMarketingLeadAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), ...leadFields }) },
  async (input, user) => {
    await updateMarketingLead(user, input.leadId, input);
  },
);

export const assignMarketingLeadAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), assigneeId: optText() }) },
  async (input, user) => {
    await assignMarketingLead(user, input.leadId, input.assigneeId && input.assigneeId !== "none" ? z.guid().parse(input.assigneeId) : null);
  },
);

export const marketingLeadStatusAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), status: oneOf(leadStatuses), lostReason: optText() }) },
  async (input, user) => {
    await changeMarketingLeadStatus(user, input.leadId, input.status, input.lostReason);
  },
);

export const followUpAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), at: optDateTime(), note: optText(), clear: checkbox() }) },
  async (input, user) => {
    if (!input.clear && !input.at) return { status: "error", code: "invalid_input", fieldErrors: { at: "required" } };
    await setFollowUp(user, input.leadId, input.clear ? null : input.at!, input.note);
  },
);

export const logLeadContactAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), note: optText() }) },
  async (input, user) => {
    await logLeadContact(user, input.leadId, input.note);
  },
);

export const leadNoteAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), body: text() }) },
  async (input, user) => {
    await addLeadNote(user, input.leadId, input.body);
  },
);

export const removeLeadNoteAction = formAction(
  { permission: "viewMarketing", schema: z.object({ noteId: id() }) },
  async (input, user) => {
    await removeLeadNote(user, input.noteId);
  },
);

export const leadTagAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), tag: optText(), removeTagId: optId() }) },
  async (input, user) => {
    await tagLead(user, input.leadId, { add: input.tag, removeId: input.removeTagId });
  },
);

export const convertMarketingLeadAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), leadType: oneOf(leadTypes), teamId: optId(), locale: optText() }) },
  async (input, user) => {
    const crmLeadId = await convertMarketingLead(user, input.leadId, { leadType: input.leadType, teamId: input.teamId });
    redirect(to(input.locale, `/leads/${crmLeadId}`));
  },
);

export const archiveMarketingLeadAction = formAction(
  { permission: "viewMarketing", schema: z.object({ leadId: id(), locale: optText() }) },
  async (input, user) => {
    await archiveMarketingLead(user, input.leadId);
    redirect(to(input.locale, "/marketing/leads"));
  },
);

export const simulateLeadAdAction = formAction(
  {
    permission: "simulateSocialEvents",
    schema: z.object({
      platform: oneOf(["instagram", "facebook"] as const),
      campaignId: optId(),
      fullName: text(),
      email: optEmail(),
      interestedProperty: optText(),
      locale: optText(),
    }),
  },
  async (input, user) => {
    const leadId = await simulateLeadAd(user, input);
    redirect(to(input.locale, `/marketing/leads/${leadId}`));
  },
);

// ---- Posts ----

const imageList = z.preprocess(
  (v) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).filter((f) => f instanceof File && f.size > 0)),
  z.array(z.instanceof(File)),
);

const postFields = {
  title: text().pipe(z.string().max(200, { error: "invalid" })),
  caption: optText().transform((v) => v ?? ""),
  hashtags: optText(),
  platforms: list(z.enum(POST_PLATFORMS)).refine((v) => v.length > 0, { error: "required" }),
  campaignId: optId(),
  scheduledAt: optDateTime(),
  placeholders: list(z.string()).transform((v) => v.map((s) => s.trim()).filter(Boolean)),
  images: imageList,
};

export const createPostAction = formAction(
  { permission: "manageMarketingContent", schema: z.object({ ...postFields, intent: oneOf(["draft", "submit"] as const), note: optText(), locale: optText() }) },
  async (input, user) => {
    const postId = await createPost(user, { ...input, submit: input.intent === "submit" });
    redirect(to(input.locale, `/marketing/posts/${postId}`));
  },
);

export const updatePostAction = formAction(
  { permission: "manageMarketingContent", schema: z.object({ postId: id(), ...postFields }) },
  async (input, user) => {
    await updatePost(user, input.postId, input);
  },
);

export const postStepAction = formAction(
  {
    permission: "manageMarketingContent",
    schema: z.object({
      postId: id(),
      step: oneOf(["submit", "schedule", "unschedule", "publish", "duplicate", "delete"] as const),
      at: optDateTime(),
      note: optText(),
      locale: optText(),
    }),
  },
  async (input, user) => {
    switch (input.step) {
      case "submit":
        await submitPost(user, input.postId, input.note);
        return;
      case "schedule":
        if (!input.at) return { status: "error", code: "invalid_input", fieldErrors: { at: "required" } };
        await schedulePost(user, input.postId, input.at);
        return;
      case "unschedule":
        await unschedulePost(user, input.postId);
        return;
      case "publish": {
        const ok = await publishPostNow(user, input.postId);
        return ok ? { status: "success" } : { status: "error", code: "marketing_invalid_transition", detail: "publish_failed" };
      }
      case "duplicate": {
        const copyId = await duplicatePost(user, input.postId);
        redirect(to(input.locale, `/marketing/posts/${copyId}`));
      }
      case "delete":
        await deletePost(user, input.postId);
        redirect(to(input.locale, "/marketing/planner"));
    }
  },
);

export const removePostMediaAction = formAction(
  { permission: "manageMarketingContent", schema: z.object({ mediaId: id() }) },
  async (input, user) => {
    await removePostMedia(user, input.mediaId);
  },
);

// ---- Campaigns ----

const campaignFields = {
  name: text().pipe(z.string().max(200, { error: "invalid" })),
  objective: oneOf(CAMPAIGN_OBJECTIVES),
  platform: oneOf(CAMPAIGN_PLATFORMS),
  listingId: optId(),
  projectId: optId(),
  targetProperty: optText(),
  audience: optText(),
  dailyBudget: money(),
  totalBudget: money(),
  startDate: date(),
  endDate: date(),
};

const campaignSchema = z
  .object(campaignFields)
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], error: "invalid" })
  .refine((v) => v.totalBudget >= v.dailyBudget, { path: ["totalBudget"], error: "invalid" });

export const createCampaignAction = formAction(
  {
    permission: "manageMarketingContent",
    schema: z.intersection(campaignSchema, z.object({ intent: oneOf(["draft", "submit"] as const), note: optText(), locale: optText() })),
  },
  async (input, user) => {
    const campaignId = await createCampaign(user, { ...input, submit: input.intent === "submit" });
    redirect(to(input.locale, `/marketing/campaigns/${campaignId}`));
  },
);

export const updateCampaignAction = formAction(
  { permission: "manageMarketingContent", schema: z.intersection(campaignSchema, z.object({ campaignId: id() })) },
  async (input, user) => {
    await updateCampaign(user, input.campaignId, input);
  },
);

export const campaignStepAction = formAction(
  {
    permission: "manageMarketingContent",
    schema: z.object({ campaignId: id(), step: oneOf(["submit", "activate", "pause", "complete", "delete"] as const), note: optText(), locale: optText() }),
  },
  async (input, user) => {
    switch (input.step) {
      case "submit":
        await submitCampaign(user, input.campaignId, input.note);
        return;
      case "activate":
        await setCampaignState(user, input.campaignId, "active");
        return;
      case "pause":
        await setCampaignState(user, input.campaignId, "paused");
        return;
      case "complete":
        await setCampaignState(user, input.campaignId, "completed");
        return;
      case "delete":
        await deleteCampaign(user, input.campaignId);
        redirect(to(input.locale, "/marketing/campaigns"));
    }
  },
);

export const budgetChangeAction = formAction(
  { permission: "manageMarketingContent", schema: z.object({ campaignId: id(), dailyBudget: money(), totalBudget: money(), note: optText() }) },
  async (input, user) => {
    await requestBudgetChange(user, input.campaignId, input);
    return { status: "success", notice: "pending_approval" };
  },
);

// ---- Approvals ----

export const decideMarketingApprovalAction = formAction(
  {
    permission: "viewMarketing",
    schema: z.object({ approvalId: id(), decision: oneOf(["approved", "rejected", "changes_requested"] as const), comment: optText() }),
  },
  async (input, user) => {
    if (input.decision !== "approved" && !input.comment) return { status: "error", code: "decision_comment_required", fieldErrors: { comment: "required" } };
    await decideMarketingApproval(user, input.approvalId, input.decision, input.comment);
  },
);

export const cancelMarketingApprovalAction = formAction(
  { permission: "viewMarketing", schema: z.object({ approvalId: id() }) },
  async (input, user) => {
    await cancelMarketingApproval(user, input.approvalId);
  },
);

// ---- Settings ----

export const saveMarketingSettingsAction = formAction(
  { permission: "manageMarketingSettings", schema: z.object({ managersApprovePosts: checkbox(), autoAssignConversations: checkbox() }) },
  async (input, user) => {
    await saveMarketingSettings(user, input);
  },
);

export const checkIntegrationAction = formAction(
  { permission: "manageMarketingSettings", schema: z.object({ provider: oneOf(PROVIDERS as [string, ...string[]]) }) },
  async (input, user) => {
    await checkIntegration(user, input.provider as (typeof PROVIDERS)[number]);
  },
);

export const integrationLabelAction = formAction(
  { permission: "manageMarketingSettings", schema: z.object({ provider: oneOf(PROVIDERS as [string, ...string[]]), displayName: optText() }) },
  async (input, user) => {
    await updateIntegrationLabel(user, input.provider as (typeof PROVIDERS)[number], input.displayName);
  },
);

export const addAgentAssignmentAction = formAction(
  { permission: "manageMarketingSettings", schema: z.object({ userId: id(), platform: oneOf(platforms) }) },
  async (input, user) => {
    await addAgentAssignment(user, input);
  },
);

export const agentAssignmentStepAction = formAction(
  { permission: "manageMarketingSettings", schema: z.object({ assignmentId: id(), step: oneOf(["pause", "resume", "remove"] as const) }) },
  async (input, user) => {
    if (input.step === "remove") await removeAgentAssignment(user, input.assignmentId);
    else await setAgentAssignmentActive(user, input.assignmentId, input.step === "resume");
  },
);

