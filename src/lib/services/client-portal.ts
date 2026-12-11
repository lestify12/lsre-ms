import "server-only";
import { sql } from "kysely";
import type { Locale } from "@/i18n/config";
import { fmt } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { paidPercent } from "../domain/payment-schedule";
import { DomainError } from "../errors";
import { enqueueMail } from "../mail";
import { hashToken, newToken } from "../tokens";
import { canAccessContact } from "./contacts";
import { canAccessDeal } from "./access";
import { subjectSelect } from "./deals";

/**
 * Investor portal (SPEC phase 3). Staff invite a client by email; the client signs in with a single-use link
 * sent to that address. A client sees only the deals they are a buyer or seller on, the payments they make,
 * and documents staff have shared with them. Nothing in the portal changes data.
 */

export const LOGIN_LINK_MINUTES = 20;
export const INVITE_LINK_HOURS = 72;
export const SESSION_DAYS = 30;
export const SESSION_IDLE_DAYS = 7;
const LINKS_PER_15_MIN = 3;

// ---------------------------------------------------------------------------
// Staff side
// ---------------------------------------------------------------------------

export async function portalAccessFor(contactId: string) {
  return getDb()
    .selectFrom("clientPortalAccess")
    .leftJoin("users as inviter", "inviter.id", "clientPortalAccess.invitedBy")
    .select([
      "clientPortalAccess.id",
      "clientPortalAccess.email",
      "clientPortalAccess.locale",
      "clientPortalAccess.invitedAt",
      "clientPortalAccess.revokedAt",
      "clientPortalAccess.lastLoginAt",
      "inviter.fullName as invitedByName",
    ])
    .where("clientPortalAccess.contactId", "=", contactId)
    .executeTakeFirst();
}

async function requirePortalManager(user: CurrentUser, contactId: string) {
  if (!can(user, "manageClientPortal")) throw new DomainError("forbidden");
  if (!(await canAccessContact(user, contactId, "write"))) throw new DomainError("forbidden");
}

/** Gives a client portal access (or renews it) and emails them a sign-in link. */
export async function inviteClient(user: CurrentUser, contactId: string, input: { email: string; locale: Locale }, baseUrl: string) {
  await requirePortalManager(user, contactId);
  const email = input.email.trim().toLowerCase();
  await withActor(user, async (trx) => {
    const contact = await trx.selectFrom("contacts").select(["id", "fullName"]).where("id", "=", contactId).executeTakeFirst();
    if (!contact) throw new DomainError("not_found");
    const deals = await trx
      .selectFrom("dealParties")
      .select("dealId")
      .where("contactId", "=", contactId)
      .where("role", "in", ["buyer", "seller"])
      .limit(1)
      .execute();
    if (deals.length === 0) throw new DomainError("portal_needs_deal");
    const taken = await trx
      .selectFrom("clientPortalAccess")
      .select("id")
      .where("email", "=", email)
      .where("revokedAt", "is", null)
      .where("contactId", "<>", contactId)
      .executeTakeFirst();
    if (taken) throw new DomainError("email_taken");
    const access = await trx
      .insertInto("clientPortalAccess")
      .values({ contactId, email, locale: input.locale, invitedBy: user.id })
      .onConflict((oc) =>
        oc.column("contactId").doUpdateSet({ email, locale: input.locale, invitedBy: user.id, invitedAt: sql`now()`, revokedAt: null, revokedBy: null }),
      )
      .returning("id")
      .executeTakeFirstOrThrow();
    const link = await createLoginLink(trx, access.id, baseUrl, input.locale, INVITE_LINK_HOURS * 60);
    const m = getMessages(input.locale).portalMail;
    await enqueueMail(trx, {
      to: email,
      subject: m.inviteSubject,
      text: fmt(m.inviteBody, { name: contact.fullName, link, hours: INVITE_LINK_HOURS }),
      purpose: "portal_invite",
    });
    await audit(trx, user, "update", "client_portal_access", access.id, { new: { contactId, email, invited: true } });
  });
}

/** Ends a client's portal access and signs them out everywhere. */
export async function revokeClient(user: CurrentUser, contactId: string) {
  await requirePortalManager(user, contactId);
  await withActor(user, async (trx) => {
    const access = await trx
      .updateTable("clientPortalAccess")
      .set({ revokedAt: sql`now()`, revokedBy: user.id })
      .where("contactId", "=", contactId)
      .where("revokedAt", "is", null)
      .returning("id")
      .executeTakeFirst();
    if (!access) throw new DomainError("not_found");
    await trx.updateTable("clientSessions").set({ endedAt: sql`now()` }).where("accessId", "=", access.id).where("endedAt", "is", null).execute();
    await audit(trx, user, "update", "client_portal_access", access.id, { new: { revoked: true } });
  });
}

/** Shares a deal or contact document with the client in the portal, or stops sharing it. Never ID scans. */
export async function setDocumentShared(user: CurrentUser, documentId: string, shared: boolean) {
  if (!can(user, "manageClientPortal")) throw new DomainError("forbidden");
  const doc = await getDb().selectFrom("documents").select(["id", "ownerType", "ownerId", "isSensitive"]).where("id", "=", documentId).executeTakeFirst();
  if (!doc) throw new DomainError("not_found");
  if (doc.isSensitive) throw new DomainError("sensitive_not_shared");
  const allowed =
    doc.ownerType === "deal" ? await canAccessDeal(user, doc.ownerId, "write") : doc.ownerType === "contact" ? await canAccessContact(user, doc.ownerId, "write") : false;
  if (!allowed) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    await trx
      .updateTable("documents")
      .set(shared ? { sharedWithClient: true, sharedBy: user.id, sharedAt: sql`now()` } : { sharedWithClient: false, sharedBy: null, sharedAt: null })
      .where("id", "=", documentId)
      .execute();
    await audit(trx, user, "update", "document", documentId, { new: { sharedWithClient: shared } });
  });
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

async function createLoginLink(trx: Parameters<typeof enqueueMail>[0], accessId: string, baseUrl: string, locale: Locale, minutes: number) {
  const { token, hash } = newToken();
  await trx
    .insertInto("clientLoginTokens")
    .values({ accessId, tokenHash: hash, expiresAt: new Date(Date.now() + minutes * 60_000) })
    .execute();
  return `${baseUrl}/${locale}/portal/signin?token=${token}`;
}

/**
 * A client asks for a sign-in link. Says nothing about whether the address has access (the page shows the
 * same message either way), and sends at most a few links per address every 15 minutes.
 */
export async function requestLoginLink(emailInput: string, locale: Locale, baseUrl: string): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  if (!email.includes("@") || email.length > 200) return;
  await getDb()
    .transaction()
    .execute(async (trx) => {
      const access = await trx
        .selectFrom("clientPortalAccess")
        .innerJoin("contacts", "contacts.id", "clientPortalAccess.contactId")
        .select(["clientPortalAccess.id", "contacts.fullName"])
        .where("clientPortalAccess.email", "=", email)
        .where("clientPortalAccess.revokedAt", "is", null)
        .forUpdate("clientPortalAccess")
        .executeTakeFirst();
      if (!access) return;
      const recent = await trx
        .selectFrom("clientLoginTokens")
        .select((eb) => eb.fn.countAll<string>().as("n"))
        .where("accessId", "=", access.id)
        .where("createdAt", ">", sql<Date>`now() - interval '15 minutes'`)
        .executeTakeFirstOrThrow();
      if (Number(recent.n) >= LINKS_PER_15_MIN) return;
      const link = await createLoginLink(trx, access.id, baseUrl, locale, LOGIN_LINK_MINUTES);
      const m = getMessages(locale).portalMail;
      await enqueueMail(trx, {
        to: email,
        subject: m.linkSubject,
        text: fmt(m.linkBody, { name: access.fullName, link, minutes: LOGIN_LINK_MINUTES }),
        purpose: "portal_login",
      });
    });
}

/** Checks a sign-in link without using it up (mail scanners open links; only the button press signs in). */
export async function loginTokenIsValid(token: string): Promise<boolean> {
  const row = await validTokenQuery(token).executeTakeFirst();
  return Boolean(row);
}

function validTokenQuery(token: string) {
  return getDb()
    .selectFrom("clientLoginTokens")
    .innerJoin("clientPortalAccess", "clientPortalAccess.id", "clientLoginTokens.accessId")
    .select(["clientLoginTokens.id", "clientLoginTokens.accessId"])
    .where("clientLoginTokens.tokenHash", "=", hashToken(token))
    .where("clientLoginTokens.usedAt", "is", null)
    .where("clientLoginTokens.expiresAt", ">", sql<Date>`now()`)
    .where("clientPortalAccess.revokedAt", "is", null);
}

/** Uses up a sign-in link and opens a session. Returns the session token for the cookie, or null. */
export async function consumeLoginToken(token: string): Promise<{ sessionToken: string; expiresAt: Date } | null> {
  return getDb()
    .transaction()
    .execute(async (trx) => {
      const used = await trx
        .updateTable("clientLoginTokens")
        .set({ usedAt: sql`now()` })
        .where("tokenHash", "=", hashToken(token))
        .where("usedAt", "is", null)
        .where("expiresAt", ">", sql<Date>`now()`)
        .where("accessId", "in", (eb) => eb.selectFrom("clientPortalAccess").select("id").where("revokedAt", "is", null))
        .returning("accessId")
        .executeTakeFirst();
      if (!used) return null;
      const session = newToken();
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
      await trx.insertInto("clientSessions").values({ accessId: used.accessId, tokenHash: session.hash, expiresAt }).execute();
      await trx.updateTable("clientPortalAccess").set({ lastLoginAt: sql`now()` }).where("id", "=", used.accessId).execute();
      await audit(trx, null, "login", "client_portal_access", used.accessId);
      return { sessionToken: session.token, expiresAt };
    });
}

export type PortalClient = { accessId: string; contactId: string; fullName: string; email: string; locale: Locale };

/** The client a session token belongs to, if the session and the access are still valid. Refreshes last seen. */
export async function clientForSession(sessionToken: string): Promise<PortalClient | null> {
  const db = getDb();
  const row = await db
    .selectFrom("clientSessions")
    .innerJoin("clientPortalAccess", "clientPortalAccess.id", "clientSessions.accessId")
    .innerJoin("contacts", "contacts.id", "clientPortalAccess.contactId")
    .select([
      "clientSessions.id as sessionId",
      "clientSessions.lastSeenAt",
      "clientPortalAccess.id as accessId",
      "clientPortalAccess.contactId",
      "clientPortalAccess.email",
      "clientPortalAccess.locale",
      "contacts.fullName",
    ])
    .where("clientSessions.tokenHash", "=", hashToken(sessionToken))
    .where("clientSessions.endedAt", "is", null)
    .where("clientSessions.expiresAt", ">", sql<Date>`now()`)
    .where("clientSessions.lastSeenAt", ">", sql<Date>`now() - make_interval(days => ${SESSION_IDLE_DAYS})`)
    .where("clientPortalAccess.revokedAt", "is", null)
    .executeTakeFirst();
  if (!row) return null;
  if (Date.now() - new Date(row.lastSeenAt).getTime() > 60_000) {
    await db.updateTable("clientSessions").set({ lastSeenAt: sql`now()` }).where("id", "=", row.sessionId).execute();
  }
  return { accessId: row.accessId, contactId: row.contactId, fullName: row.fullName, email: row.email, locale: row.locale as Locale };
}

export async function endClientSession(sessionToken: string) {
  await getDb().updateTable("clientSessions").set({ endedAt: sql`now()` }).where("tokenHash", "=", hashToken(sessionToken)).execute();
}

/** Daily job: drop sign-in links a day after they expire, and sessions a month after they ended. Logins stay in the audit log. */
export async function purgeExpiredPortalTokens() {
  const db = getDb();
  const links = await db.deleteFrom("clientLoginTokens").where("expiresAt", "<", sql<Date>`now() - interval '1 day'`).executeTakeFirst();
  const sessions = await db
    .deleteFrom("clientSessions")
    .where((eb) =>
      eb.or([eb("expiresAt", "<", sql<Date>`now() - interval '30 days'`), eb("endedAt", "<", sql<Date>`now() - interval '30 days'`)]),
    )
    .executeTakeFirst();
  return { links: Number(links.numDeletedRows), sessions: Number(sessions.numDeletedRows) };
}

// ---------------------------------------------------------------------------
// What the client sees
// ---------------------------------------------------------------------------

const HIDDEN_STAGES = ["cancelled", "fallen_through"] as const;

function clientDealsQuery(contactId: string) {
  return getDb()
    .selectFrom("deals")
    .innerJoin("dealParties", (j) => j.onRef("dealParties.dealId", "=", "deals.id").on("dealParties.contactId", "=", contactId))
    .leftJoin("projectUnits", "projectUnits.id", "deals.projectUnitId")
    .leftJoin("projects", "projects.id", "projectUnits.projectId")
    .leftJoin("developers", "developers.id", "projects.developerId")
    .where("dealParties.role", "in", ["buyer", "seller"])
    .where("deals.stage", "not in", HIDDEN_STAGES);
}

export async function clientDeals(client: PortalClient) {
  const rows = await clientDealsQuery(client.contactId)
    .select([
      "deals.id",
      "deals.reference",
      "deals.dealType",
      "deals.stage",
      "deals.agreedPrice",
      "dealParties.role",
      subjectSelect.as("subject"),
      "projects.name as projectName",
      "projects.expectedHandover",
      "developers.name as developerName",
    ])
    .orderBy("deals.createdAt", "desc")
    .execute();
  const payments = rows.length ? await clientPayments(client.contactId, rows.map((r) => r.id)) : [];
  return rows.map((r) => {
    const mine = payments.filter((p) => p.dealId === r.id);
    const next = mine.find((p) => ["scheduled", "due", "partially_paid"].includes(p.status));
    return {
      ...r,
      paidPct: r.dealType === "offplan" && r.agreedPrice ? paidPercent(r.agreedPrice, mine) : null,
      nextDue: next ? { dueDate: next.dueDate, amount: (Number(next.amountDue) - Number(next.amountPaid)).toFixed(2) } : null,
    };
  });
}

async function clientPayments(contactId: string, dealIds: string[]) {
  return getDb()
    .selectFrom("dealPayments")
    .leftJoin("paymentPlanMilestones", "paymentPlanMilestones.id", "dealPayments.milestoneId")
    .select([
      "dealPayments.id",
      "dealPayments.dealId",
      "dealPayments.kind",
      "dealPayments.amountDue",
      "dealPayments.amountPaid",
      "dealPayments.dueDate",
      "dealPayments.paidDate",
      "dealPayments.status",
      "dealPayments.payee",
      "paymentPlanMilestones.label as milestone",
    ])
    .where("dealPayments.dealId", "in", dealIds)
    .where("dealPayments.payerContactId", "=", contactId)
    .where("dealPayments.status", "not in", ["cancelled"])
    .orderBy(sql`deal_payments.due_date nulls last`)
    .orderBy("dealPayments.createdAt")
    .execute();
}

/** One deal as the client sees it, or null if it isn't theirs. */
export async function clientDeal(client: PortalClient, dealId: string) {
  const deal = await clientDealsQuery(client.contactId)
    .leftJoin("listings", "listings.id", "deals.listingId")
    .select([
      "deals.id",
      "deals.reference",
      "deals.dealType",
      "deals.stage",
      "deals.agreedPrice",
      "dealParties.role",
      subjectSelect.as("subject"),
      "projects.name as projectName",
      "projects.expectedHandover",
      "developers.name as developerName",
    ])
    .where("deals.id", "=", dealId)
    .executeTakeFirst();
  if (!deal) return null;
  const db = getDb();
  const [payments, documents, agent] = await Promise.all([
    clientPayments(client.contactId, [dealId]),
    sharedDocuments(client, dealId),
    db
      .selectFrom("dealAgents")
      .innerJoin("users", "users.id", "dealAgents.userId")
      .select(["users.fullName", "users.email", "users.phone"])
      .where("dealAgents.dealId", "=", dealId)
      .where("dealAgents.isPrimary", "=", true)
      .executeTakeFirst(),
  ]);
  return {
    ...deal,
    payments,
    documents,
    agent: agent ?? null,
    paidPct: deal.dealType === "offplan" && deal.agreedPrice ? paidPercent(deal.agreedPrice, payments) : null,
  };
}

async function sharedDocuments(client: PortalClient, dealId: string) {
  return getDb()
    .selectFrom("documents")
    .select(["id", "docType", "fileName", "uploadedAt", "sizeBytes"])
    .where("sharedWithClient", "=", true)
    .where("isSensitive", "=", false)
    .where((eb) =>
      eb.or([
        eb.and([eb("ownerType", "=", "deal"), eb("ownerId", "=", dealId)]),
        eb.and([eb("ownerType", "=", "contact"), eb("ownerId", "=", client.contactId)]),
      ]),
    )
    .orderBy("uploadedAt", "desc")
    .execute();
}

/** A document the client may download: shared, not sensitive, on one of their deals or on their own record. */
export async function clientDocument(client: PortalClient, documentId: string) {
  const doc = await getDb()
    .selectFrom("documents")
    .selectAll()
    .where("id", "=", documentId)
    .where("sharedWithClient", "=", true)
    .where("isSensitive", "=", false)
    .executeTakeFirst();
  if (!doc) return null;
  const mine =
    doc.ownerType === "contact"
      ? doc.ownerId === client.contactId
      : doc.ownerType === "deal" &&
        Boolean(await clientDealsQuery(client.contactId).select("deals.id").where("deals.id", "=", doc.ownerId).executeTakeFirst());
  if (!mine) return null;
  await audit(getDb(), null, "export", "document", doc.id, { new: { portalAccessId: client.accessId } });
  return doc;
}
