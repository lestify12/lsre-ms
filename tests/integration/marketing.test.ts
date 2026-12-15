import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { configurationStatus } from "@/lib/marketing/providers";
import { decideMarketingApproval, listMarketingApprovals } from "@/lib/services/marketing/approvals";
import { createCampaign, setCampaignState } from "@/lib/services/marketing/campaigns";
import { createPost, getPost, publishPostNow, schedulePost } from "@/lib/services/marketing/content";
import { assignConversation, getConversation, receiveInboundMessage, sendReply } from "@/lib/services/marketing/inbox";
import { changeMarketingLeadStatus, convertMarketingLead, createMarketingLead, getMarketingLead, listMarketingLeads } from "@/lib/services/marketing/leads";
import { checkIntegration, integrationList } from "@/lib/services/marketing/settings";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

describe("marketing: who sees what", () => {
  it("a sales agent sees only their own social leads; a marketing agent also sees unassigned ones", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const daniel = await userByEmail("marketing.daniel@lsre.example");
    const alexLeads = await listMarketingLeads(alex, { includeClosed: true });
    expect(alexLeads.length).toBeGreaterThan(0);
    expect(alexLeads.every((l) => l.assignedUserId === alex.id)).toBe(true);
    const danielLeads = await listMarketingLeads(daniel, { includeClosed: true });
    expect(danielLeads.every((l) => l.assignedUserId === daniel.id || l.assignedUserId === null)).toBe(true);
    expect(danielLeads.some((l) => l.assignedUserId === null)).toBe(true);

    // Alex cannot open a lead that belongs to someone else.
    const other = await db.selectFrom("marketingLeads").select("id").where("assignedUserId", "=", daniel.id).executeTakeFirstOrThrow();
    expect(await errorCode(getMarketingLead(alex, other.id))).toBe("forbidden");
  });

  it("roles outside sales and marketing see no social records", async () => {
    const finance = await userByEmail("finance@lsre.example");
    expect(await listMarketingLeads(finance, { includeClosed: true })).toEqual([]);
  });
});

describe("marketing: leads", () => {
  it("flags a possible duplicate and creates it only when confirmed", async () => {
    const manager = await userByEmail("marketing.manager@lsre.example");
    const existing = await db.selectFrom("marketingLeads").select(["email"]).where("email", "is not", null).executeTakeFirstOrThrow();
    const input = { fullName: "Duplicate Test", email: existing.email!.toUpperCase(), source: "manual" as const };
    expect(await errorCode(createMarketingLead(manager, input))).toBe("possible_duplicate_lead");
    const id = await createMarketingLead(manager, { ...input, confirmDuplicate: true });
    const lead = await getMarketingLead(manager, id);
    expect(lead?.duplicates.length).toBeGreaterThan(0);
  });

  it("allows a lead without a phone number, and converts only qualified leads into a CRM lead", async () => {
    const manager = await userByEmail("marketing.manager@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const id = await createMarketingLead(manager, { fullName: "No Phone Buyer", email: "no.phone.buyer@example.com", source: "instagram_dm", assignedUserId: alex.id });
    expect(await errorCode(convertMarketingLead(manager, id, { leadType: "secondary_buyer" }))).toBe("lead_not_qualified");
    expect(await errorCode(changeMarketingLeadStatus(manager, id, "lost"))).toBe("exit_reason_required");

    await changeMarketingLeadStatus(manager, id, "qualified");
    const crmLeadId = await convertMarketingLead(manager, id, { leadType: "secondary_buyer" });
    const crm = await db.selectFrom("leads").select(["ownerUserId", "source"]).where("id", "=", crmLeadId).executeTakeFirstOrThrow();
    expect(crm.ownerUserId).toBe(alex.id);
    const mapping = await db.selectFrom("leadSources").select("crmSource").where("code", "=", "instagram_dm").executeTakeFirstOrThrow();
    expect(crm.source).toBe(mapping.crmSource);
    const after = await db.selectFrom("marketingLeads").select(["status", "convertedLeadId"]).where("id", "=", id).executeTakeFirstOrThrow();
    expect(after).toEqual({ status: "converted", convertedLeadId: crmLeadId });
    expect(await errorCode(convertMarketingLead(manager, id, { leadType: "secondary_buyer" }))).toBe("lead_already_converted");
  });
});

describe("marketing: inbox", () => {
  it("stores an inbound message once, keeps platform phone numbers unverified, and only simulates replies", async () => {
    const event = {
      platform: "whatsapp" as const,
      externalUserId: "wa-test-1",
      displayName: "Webhook Tester",
      phone: "+971500009999",
      body: "Is the Marina flat still available?",
      externalMessageId: "wamid.TEST.1",
    };
    const first = await db.transaction().execute((trx) => receiveInboundMessage(trx, event));
    const second = await db.transaction().execute((trx) => receiveInboundMessage(trx, event));
    expect(first.duplicate).toBe(false);
    expect(second).toEqual({ conversationId: first.conversationId, duplicate: true });
    const contact = await db
      .selectFrom("socialContacts")
      .select(["phone", "phoneVerified"])
      .where("platform", "=", "whatsapp")
      .where("externalUserId", "=", "wa-test-1")
      .executeTakeFirstOrThrow();
    expect(contact).toEqual({ phone: "+971500009999", phoneVerified: false });

    const daniel = await userByEmail("marketing.daniel@lsre.example");
    await sendReply(daniel, first.conversationId, "Yes, it is. When would you like to view it?");
    const convo = await getConversation(daniel, first.conversationId);
    expect(convo?.assignedUserId).toBe(daniel.id); // replying takes an unassigned conversation
    const reply = convo?.messages.at(-1);
    expect(reply?.direction).toBe("outbound");
    expect(reply?.delivery).toBe("simulated");

    // Another marketing agent cannot take it over; a manager can reassign it.
    const mariam = await userByEmail("marketing.mariam@lsre.example");
    expect(await errorCode(assignConversation(mariam, first.conversationId, mariam.id))).toBe("forbidden");
    const manager = await userByEmail("marketing.manager@lsre.example");
    await assignConversation(manager, first.conversationId, mariam.id);
  });
});

describe("marketing: content approval and publishing", () => {
  it("runs a post through approval, scheduling and a simulated publish, with Instagram needing an image", async () => {
    const daniel = await userByEmail("marketing.daniel@lsre.example");
    const manager = await userByEmail("marketing.manager@lsre.example");
    const postId = await createPost(daniel, { title: "Test post", caption: "Hello Dubai", platforms: ["instagram", "facebook"], submit: true });
    expect((await getPost(daniel, postId))?.status).toBe("pending_approval");

    const approval = (await listMarketingApprovals(manager, { view: "to_decide", kind: "post" })).find((a) => a.postId === postId)!;
    expect(approval).toBeTruthy();
    expect(await errorCode(decideMarketingApproval(daniel, approval.id, "approved"))).toBe("approval_not_self");
    expect(await errorCode(decideMarketingApproval(manager, approval.id, "rejected"))).toBe("decision_comment_required");
    await decideMarketingApproval(manager, approval.id, "approved");

    expect(await errorCode(schedulePost(daniel, postId, inDays(-1)))).toBe("schedule_in_past");
    await schedulePost(daniel, postId, inDays(2));
    expect((await getPost(daniel, postId))?.status).toBe("scheduled");

    expect(await publishPostNow(daniel, postId)).toBe(false);
    const post = await getPost(daniel, postId);
    expect(post?.status).toBe("failed");
    expect(post?.failureReason).toBe("instagram: instagram_needs_media");
    const results = Object.fromEntries(post!.schedules.map((s) => [s.platform, s.status]));
    expect(results).toEqual({ facebook: "published", instagram: "failed" });
    expect(post!.schedules.every((s) => s.simulated)).toBe(true);

    // Retrying does not post to Facebook a second time.
    const fbBefore = post!.schedules.find((s) => s.platform === "facebook")!.attemptedAt;
    expect(await publishPostNow(daniel, postId)).toBe(false);
    const retried = await getPost(daniel, postId);
    expect(retried!.schedules.find((s) => s.platform === "facebook")!.attemptedAt).toEqual(fbBefore);

    const history = await db.selectFrom("approvalHistory").select("action").where("approvalId", "=", approval.id).orderBy("createdAt").execute();
    expect(history.map((h) => h.action)).toEqual(["submitted", "approved"]);
  });

  it("only directors and admins approve campaigns; activation is simulated", async () => {
    const daniel = await userByEmail("marketing.daniel@lsre.example");
    const manager = await userByEmail("marketing.manager@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const start = new Date().toISOString().slice(0, 10);
    const campaignId = await createCampaign(daniel, {
      name: "Test campaign",
      objective: "lead_generation",
      platform: "instagram_facebook",
      dailyBudget: 100,
      totalBudget: 1000,
      startDate: start,
      endDate: start,
      submit: true,
    });
    const approval = await db.selectFrom("marketingApprovals").select("id").where("campaignId", "=", campaignId).where("status", "=", "pending").executeTakeFirstOrThrow();
    expect(await errorCode(decideMarketingApproval(manager, approval.id, "approved"))).toBe("forbidden");
    expect(await errorCode(setCampaignState(daniel, campaignId, "active"))).toBe("marketing_invalid_transition");
    await decideMarketingApproval(ceo, approval.id, "approved");
    await setCampaignState(daniel, campaignId, "active");
    const c = await db.selectFrom("marketingCampaigns").select(["status", "externalCampaignId"]).where("id", "=", campaignId).executeTakeFirstOrThrow();
    expect(c.status).toBe("active");
    expect(c.externalCampaignId).toMatch(/^mock_/);
  });
});

describe("marketing: integrations", () => {
  it("never reports an integration as connected without configuration, and never exposes values", async () => {
    expect(configurationStatus("whatsapp_cloud", {} as NodeJS.ProcessEnv).status).toBe("not_connected");
    expect(configurationStatus("whatsapp_cloud", { WHATSAPP_PHONE_NUMBER_ID: "1" } as unknown as NodeJS.ProcessEnv).status).toBe("pending_configuration");
    const admin = await userByEmail("admin@lsre.example");
    await checkIntegration(admin, "instagram_graph");
    const list = await integrationList(admin);
    expect(list.every((i) => i.effectiveStatus !== "connected")).toBe(true);
    const manager = await userByEmail("marketing.manager@lsre.example");
    expect(await errorCode(integrationList(manager))).toBe("forbidden");
  });
});
