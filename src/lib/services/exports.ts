import "server-only";
import { randomUUID } from "node:crypto";
import type { ContactKind } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { toCsv } from "../csv";
import { DomainError } from "../errors";
import { requestApproval } from "./approvals";
import { kycStatusSelect, visibleContacts } from "./contacts";

/**
 * Bulk export of contacts (SPEC 3.13). Agents can't export. Others ask for approval; once approved, the requester
 * can download the file once within EXPORT_VALID_DAYS. Every file names who exported it and when.
 * ID numbers and KYC details are never exported.
 */

export const EXPORT_VALID_DAYS = 7;

export type ContactExportFilters = { q?: string; kind?: ContactKind };

export async function requestContactExport(user: CurrentUser, filters: ContactExportFilters, note?: string) {
  if (!can(user, "requestExport")) throw new DomainError("forbidden");
  const rows = await countContacts(user, filters);
  const describe = [filters.kind, filters.q ? `"${filters.q}"` : null].filter(Boolean).join(", ") || "all";
  return withActor(user, (trx) =>
    requestApproval(trx, user, {
      kind: "bulk_export",
      entityType: "contact_export",
      entityId: randomUUID(),
      payload: { summary: `Contacts (${describe}) · ${rows} rows`, link: "/exports", filters, rows },
      note: note ?? null,
    }),
  );
}

async function countContacts(user: CurrentUser, filters: ContactExportFilters) {
  const row = await filtered(user, filters).select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
  return Number(row.n);
}

function filtered(user: CurrentUser, filters: ContactExportFilters) {
  let q = visibleContacts(user);
  if (filters.kind) q = q.where("contacts.kind", "=", filters.kind);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) =>
      eb.or([eb("contacts.fullName", "ilike", term), eb("contacts.email", "ilike", term), eb("contacts.primaryPhone", "ilike", term)]),
    );
  }
  return q;
}

/** The user's export requests, newest first, with whether each was downloaded. */
export async function listMyExports(user: CurrentUser) {
  const rows = await getDb()
    .selectFrom("approvals")
    .leftJoin("dataExports", "dataExports.approvalId", "approvals.id")
    .leftJoin("users as approver", "approver.id", "approvals.approverId")
    .select([
      "approvals.id",
      "approvals.status",
      "approvals.payload",
      "approvals.requestedAt",
      "approvals.decidedAt",
      "approvals.decisionNote",
      "approver.fullName as approverName",
      "dataExports.createdAt as downloadedAt",
    ])
    .where("approvals.kind", "=", "bulk_export")
    .where("approvals.requestedBy", "=", user.id)
    .orderBy("approvals.requestedAt", "desc")
    .limit(50)
    .execute();
  return rows.map((r) => ({
    ...r,
    summary: (r.payload as { summary?: string } | null)?.summary ?? "",
    downloadable: r.status === "approved" && !r.downloadedAt && !!r.decidedAt && !exportExpired(r.decidedAt),
  }));
}

function exportExpired(decidedAt: Date, now = new Date()) {
  return now.getTime() - decidedAt.getTime() > EXPORT_VALID_DAYS * 86_400_000;
}

/** Builds the approved export as CSV, once. */
export async function downloadContactExport(user: CurrentUser, approvalId: string) {
  return withActor(user, async (trx) => {
    const approval = await trx.selectFrom("approvals").selectAll().where("id", "=", approvalId).forUpdate().executeTakeFirst();
    if (!approval || approval.kind !== "bulk_export" || approval.requestedBy !== user.id) throw new DomainError("not_found");
    if (approval.status !== "approved" || !approval.decidedAt || exportExpired(approval.decidedAt)) throw new DomainError("export_not_approved");
    const used = await trx.selectFrom("dataExports").select("id").where("approvalId", "=", approvalId).executeTakeFirst();
    if (used) throw new DomainError("export_already_downloaded");
    if (!can(user, "requestExport")) throw new DomainError("forbidden");

    const filters = ((approval.payload as { filters?: ContactExportFilters } | null)?.filters ?? {}) as ContactExportFilters;
    const rows = await filtered(user, filters)
      .leftJoin("users as owner", "owner.id", "contacts.ownerUserId")
      .select([
        "contacts.fullName",
        "contacts.fullNameAr",
        "contacts.kind",
        "contacts.primaryPhone",
        "contacts.email",
        "contacts.nationality",
        "contacts.source",
        "owner.fullName as ownerName",
        kycStatusSelect().as("kycStatus"),
        "contacts.createdAt",
      ])
      .orderBy("contacts.fullName")
      .execute();

    const stamp = new Date().toISOString();
    const watermark = `Exported by ${user.fullName} <${user.email}> on ${stamp} under approval ${approvalId}. Confidential: personal data, do not share.`;
    await trx
      .insertInto("dataExports")
      .values({ userId: user.id, entityType: "contact", rowCount: rows.length, filters: JSON.stringify(filters) as never, approvalId, watermark })
      .execute();
    await audit(trx, user, "export", "contact", null, { new: { approvalId, rows: rows.length, filters } });

    const csv = toCsv([
      [watermark],
      ["Name", "Name (Arabic)", "Type", "Phone", "Email", "Nationality", "Source", "Owner", "KYC status", "Created", "Exported by"],
      ...rows.map((r) => [
        r.fullName,
        r.fullNameAr,
        r.kind,
        r.primaryPhone,
        r.email,
        r.nationality,
        r.source,
        r.ownerName,
        r.kycStatus,
        r.createdAt,
        user.fullName,
      ]),
    ]);
    const safeName = user.fullName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "user";
    return { csv, fileName: `contacts-${stamp.slice(0, 10)}-${safeName}.csv` };
  });
}
