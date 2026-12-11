import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { analyticsScope, closedBySource, developerCommissionForecast, leadFunnel, monthlyTrend } from "@/lib/services/analytics";
import {
  clientDeal,
  clientDeals,
  clientDocument,
  clientForSession,
  consumeLoginToken,
  endClientSession,
  inviteClient,
  loginTokenIsValid,
  requestLoginLink,
  revokeClient,
  setDocumentShared,
  type PortalClient,
} from "@/lib/services/client-portal";
import { createDeal } from "@/lib/services/deals";
import { uploadDocument } from "@/lib/services/documents";
import { agentToday } from "@/lib/services/today";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

const BASE = "http://portal.test";

async function lastLinkTo(email: string) {
  const mail = await db
    .selectFrom("mailOutbox")
    .select(["bodyText", "subject", "purpose"])
    .where("toEmail", "=", email)
    .orderBy("createdAt", "desc")
    .orderBy("id", "desc")
    .executeTakeFirstOrThrow();
  const token = /signin\?token=([A-Za-z0-9_-]+)/.exec(mail.bodyText)?.[1];
  expect(token, "mail carries a sign-in link").toBeTruthy();
  return { ...mail, token: token! };
}

async function signIn(email: string): Promise<{ client: PortalClient; session: string }> {
  const { token } = await lastLinkTo(email);
  const opened = await consumeLoginToken(token);
  expect(opened).not.toBeNull();
  const client = await clientForSession(opened!.sessionToken);
  expect(client).not.toBeNull();
  return { client: client!, session: opened!.sessionToken };
}

/** A fresh secondary deal on Alex's listing: Hannah buys, the listing's owner sells. */
async function dealWithSeller() {
  const alex = await userByEmail("agent.alex@lsre.example");
  const hannah = await contactByName("Hannah Becker");
  const listing = await db
    .selectFrom("listings")
    .select("id")
    .where("status", "=", "active")
    .where("listingAgentId", "=", alex.id)
    .executeTakeFirstOrThrow();
  const dealId = await createDeal(alex, { type: "secondary", listingId: listing.id, buyerContactId: hannah.id });
  const seller = await db
    .selectFrom("dealParties")
    .select("contactId")
    .where("dealId", "=", dealId)
    .where("role", "=", "seller")
    .executeTakeFirstOrThrow();
  return { alex, hannah, dealId, sellerId: seller.contactId };
}

function file(name: string) {
  return new File([Buffer.from(`%PDF-1.4 ${name}`)], name, { type: "application/pdf" });
}

describe("investor portal", () => {
  it("invites only clients on a deal, and the link signs in once", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const marco = await contactByName("Marco Rossi");
    const noura = await userByEmail("agent.noura@lsre.example");
    // Marco has no deal; Noura owns him but there is nothing to show.
    expect(await errorCode(inviteClient(noura, marco.id, { email: "marco.rossi@example.com", locale: "en" }, BASE))).toBe("portal_needs_deal");

    const { sellerId } = await dealWithSeller();
    // Finance can't manage portal access.
    const finance = await userByEmail("finance@lsre.example");
    expect(await errorCode(inviteClient(finance, sellerId, { email: "seller@example.com", locale: "en" }, BASE))).toBe("forbidden");

    await inviteClient(alex, sellerId, { email: "Seller.Portal@Example.com", locale: "ar" }, BASE);
    const mail = await lastLinkTo("seller.portal@example.com");
    expect(mail.purpose).toBe("portal_invite");
    expect(mail.bodyText).toContain(`${BASE}/ar/portal/signin?token=`);

    // Checking the link (as a mail scanner would) does not use it up.
    expect(await loginTokenIsValid(mail.token)).toBe(true);
    expect(await loginTokenIsValid(mail.token)).toBe(true);
    const first = await consumeLoginToken(mail.token);
    expect(first).not.toBeNull();
    expect(await consumeLoginToken(mail.token)).toBeNull();
    expect(await loginTokenIsValid(mail.token)).toBe(false);
    expect(await loginTokenIsValid("not-a-token")).toBe(false);

    const client = await clientForSession(first!.sessionToken);
    expect(client?.contactId).toBe(sellerId);
    expect(client?.locale).toBe("ar");

    // Signing out ends the session.
    await endClientSession(first!.sessionToken);
    expect(await clientForSession(first!.sessionToken)).toBeNull();

    // Another contact can't take an address that is in use.
    const { hannah } = await dealWithSeller();
    expect(await errorCode(inviteClient(alex, hannah.id, { email: "seller.portal@example.com", locale: "en" }, BASE))).toBe("email_taken");
  });

  it("sends sign-in links only to active accounts, at most three per 15 minutes", async () => {
    const before = await db.selectFrom("mailOutbox").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
    await requestLoginLink("nobody@example.com", "en", BASE);
    const after = await db.selectFrom("mailOutbox").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
    expect(after.n).toBe(before.n);

    const alex = await userByEmail("agent.alex@lsre.example");
    const { sellerId } = await dealWithSeller();
    await inviteClient(alex, sellerId, { email: "ratelimit@example.com", locale: "en" }, BASE);
    for (let i = 0; i < 4; i++) await requestLoginLink(i % 2 ? "RateLimit@example.com" : "ratelimit@example.com", "en", BASE);
    // Access is per contact, so links sent to this contact by earlier tests count too: never more than three.
    const access = await db.selectFrom("clientPortalAccess").select("id").where("contactId", "=", sellerId).executeTakeFirstOrThrow();
    const recent = await db
      .selectFrom("clientLoginTokens")
      .select("id")
      .where("accessId", "=", access.id)
      .where("createdAt", ">", new Date(Date.now() - 15 * 60_000))
      .execute();
    expect(recent).toHaveLength(3);
    const sent = await db.selectFrom("mailOutbox").select("purpose").where("toEmail", "=", "ratelimit@example.com").execute();
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(sent.map((m) => m.purpose)).toContain("portal_invite");
  });

  it("revoking access blocks links and ends open sessions", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const { sellerId } = await dealWithSeller();
    await inviteClient(alex, sellerId, { email: "revoke@example.com", locale: "en" }, BASE);
    const { session } = await signIn("revoke@example.com");
    await requestLoginLink("revoke@example.com", "en", BASE);
    const pending = await lastLinkTo("revoke@example.com");

    await revokeClient(alex, sellerId);
    expect(await clientForSession(session)).toBeNull();
    expect(await consumeLoginToken(pending.token)).toBeNull();
    await requestLoginLink("revoke@example.com", "en", BASE);
    expect((await lastLinkTo("revoke@example.com")).token).toBe(pending.token);
  });

  it("shows the client only their deals, their payments and shared, non-sensitive documents", async () => {
    const { alex, hannah, dealId } = await dealWithSeller();
    await db
      .insertInto("dealPayments")
      .values([
        { dealId, kind: "booking_payment", payerContactId: hannah.id, amountDue: "50000", dueDate: "2027-01-10", status: "scheduled" },
        { dealId, kind: "other", payerContactId: null, amountDue: "4000", dueDate: "2027-01-10", status: "scheduled" },
      ])
      .execute();
    await inviteClient(alex, hannah.id, { email: "hannah.portal@example.com", locale: "en" }, BASE);
    const { client } = await signIn("hannah.portal@example.com");

    const deals = await clientDeals(client);
    expect(deals.map((d) => d.id)).toContain(dealId);
    const otherDeal = await db
      .selectFrom("deals")
      .select("id")
      .where("id", "not in", db.selectFrom("dealParties").select("dealId").where("contactId", "=", hannah.id))
      .executeTakeFirst();
    if (otherDeal) {
      expect(deals.map((d) => d.id)).not.toContain(otherDeal.id);
      expect(await clientDeal(client, otherDeal.id)).toBeNull();
    }

    const detail = await clientDeal(client, dealId);
    expect(detail).not.toBeNull();
    expect(detail!.payments.map((p) => p.kind)).toEqual(["booking_payment"]);

    const contract = await uploadDocument(alex, { ownerType: "deal", ownerId: dealId, docType: "spa", file: file("spa.pdf") });
    const passport = await uploadDocument(alex, { ownerType: "deal", ownerId: dealId, docType: "passport", file: file("passport.pdf") });
    const notShared = await uploadDocument(alex, { ownerType: "deal", ownerId: dealId, docType: "other", file: file("internal.pdf") });

    // Sensitive documents can't be shared, by anyone.
    expect(await errorCode(setDocumentShared(alex, passport, true))).toBe("sensitive_not_shared");
    const admin = await userByEmail("admin@lsre.example");
    expect(await errorCode(setDocumentShared(admin, passport, true))).toBe("sensitive_not_shared");
    // Someone who can't edit the deal can't share its files.
    const priya = await userByEmail("agent.priya@lsre.example");
    expect(await errorCode(setDocumentShared(priya, contract, true))).toBe("forbidden");

    await setDocumentShared(alex, contract, true);
    const shared = (await clientDeal(client, dealId))!.documents.map((d) => d.id);
    expect(shared).toEqual([contract]);
    expect(await clientDocument(client, contract)).not.toBeNull();
    expect(await clientDocument(client, passport)).toBeNull();
    expect(await clientDocument(client, notShared)).toBeNull();
    const downloads = await db
      .selectFrom("auditLog")
      .select("action")
      .where("entityType", "=", "document")
      .where("entityId", "=", contract)
      .where("action", "=", "export")
      .execute();
    expect(downloads).toHaveLength(1);

    await setDocumentShared(alex, contract, false);
    expect(await clientDocument(client, contract)).toBeNull();
  });
});

describe("agent today", () => {
  it("lists the agent's own new leads and tasks due today, nobody else's", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const today = await agentToday(alex);
    const ids = [...today.newLeads, ...today.followUps].map((l) => l.id);
    if (ids.length) {
      const owners = await db.selectFrom("leads").select("ownerUserId").where("id", "in", ids).execute();
      expect(new Set(owners.map((o) => o.ownerUserId))).toEqual(new Set([alex.id]));
    }
    expect(today.newLeads.every((l) => l.lastActivityAt === null)).toBe(true);
    expect(today.asOf).toBeTypeOf("number");
  });
});

describe("analytics", () => {
  it("is for management and managers, and a manager sees only their team", async () => {
    const agent = await userByEmail("agent.alex@lsre.example");
    expect(() => analyticsScope(agent)).toThrow();
    const marina = await userByEmail("marina.manager@lsre.example");
    const downtown = await userByEmail("downtown.manager@lsre.example");
    expect(analyticsScope(marina, downtown.teamId).teamId).toBe(marina.teamId);
    const ceo = await userByEmail("ceo@lsre.example");
    expect(analyticsScope(ceo).teamId).toBeNull();
  });

  it("returns 12 months of trend and a funnel that only narrows", async () => {
    const ceo = await userByEmail("ceo@lsre.example");
    const scope = analyticsScope(ceo);
    const trend = await monthlyTrend(scope, "2026-12-11");
    expect(trend).toHaveLength(12);
    expect(trend[0].month).toBe("2026-01");
    expect(trend[11].month).toBe("2026-12");

    const funnel = await leadFunnel(scope);
    expect(funnel.map((f) => f.step)).toEqual(["leads", "contacted", "viewing", "deal", "closed"]);
    for (let i = 1; i < funnel.length; i++) expect(funnel[i].count).toBeLessThanOrEqual(funnel[i - 1].count);

    expect(Array.isArray(await closedBySource(scope))).toBe(true);
    const forecast = await developerCommissionForecast(scope, "2026-12-11");
    expect(forecast.months).toHaveLength(12);
    expect(forecast.months[0].month).toBe("2026-12");
    for (const value of [forecast.dueNow, forecast.later, forecast.unscheduled]) expect(value).toBeGreaterThanOrEqual(0);
  });
});
