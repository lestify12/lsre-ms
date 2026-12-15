import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { purgeOldStaffCodes, requestStaffCode, verifyStaffCode } from "@/lib/services/staff-login";

const db = getDb();
afterAll(() => db.destroy());

const EMAIL = "agent.priya@lsre.example";

async function userId(email: string) {
  return (await db.selectFrom("users").select("id").where("email", "=", email).executeTakeFirstOrThrow()).id;
}

async function lastCode(email: string): Promise<string> {
  const mail = await db
    .selectFrom("mailOutbox")
    .select(["bodyText", "purpose"])
    .where("toEmail", "=", email)
    .where("purpose", "=", "staff_login")
    .orderBy("createdAt", "desc")
    .orderBy("id", "desc")
    .executeTakeFirstOrThrow();
  const code = /\b(\d{6})\b/.exec(mail.bodyText)?.[1];
  expect(code, "mail carries a 6-digit code").toBeTruthy();
  return code!;
}

beforeEach(async () => {
  await db.deleteFrom("staffLoginCodes").execute();
  await db.deleteFrom("mailOutbox").where("purpose", "=", "staff_login").execute();
});

describe("staff sign-in by email code", () => {
  it("signs in an active user with the emailed code, once", async () => {
    await requestStaffCode(" Agent.Priya@LSRE.example ", "en");
    const code = await lastCode(EMAIL);
    const row = await db.selectFrom("staffLoginCodes").select("codeHash").executeTakeFirstOrThrow();
    expect(row.codeHash).not.toContain(code);

    const user = await verifyStaffCode(EMAIL, `${code.slice(0, 3)} ${code.slice(3)}`);
    expect(user?.email).toBe(EMAIL);
    expect(await verifyStaffCode(EMAIL, code), "a code works only once").toBeNull();
  });

  it("sends nothing for unknown or deactivated addresses", async () => {
    await requestStaffCode("nobody@lsre.example", "en");
    const id = await userId("compliance@lsre.example");
    await db.updateTable("users").set({ isActive: false }).where("id", "=", id).execute();
    try {
      await requestStaffCode("compliance@lsre.example", "en");
    } finally {
      await db.updateTable("users").set({ isActive: true }).where("id", "=", id).execute();
    }
    const sent = await db.selectFrom("mailOutbox").select("id").where("purpose", "=", "staff_login").execute();
    expect(sent).toHaveLength(0);
  });

  it("refuses a deactivated user even with a valid code", async () => {
    await requestStaffCode(EMAIL, "en");
    const code = await lastCode(EMAIL);
    const id = await userId(EMAIL);
    await db.updateTable("users").set({ isActive: false }).where("id", "=", id).execute();
    try {
      expect(await verifyStaffCode(EMAIL, code)).toBeNull();
    } finally {
      await db.updateTable("users").set({ isActive: true }).where("id", "=", id).execute();
    }
  });

  it("only accepts the newest code, and stops after 5 wrong tries", async () => {
    await requestStaffCode(EMAIL, "en");
    const first = await lastCode(EMAIL);
    await new Promise((r) => setTimeout(r, 5));
    await requestStaffCode(EMAIL, "en");
    const second = await lastCode(EMAIL);
    if (first !== second) expect(await verifyStaffCode(EMAIL, first)).toBeNull();

    const wrong = second === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await verifyStaffCode(EMAIL, wrong)).toBeNull();
    expect(await verifyStaffCode(EMAIL, second), "locked after 5 wrong tries").toBeNull();
  });

  it("limits codes to 3 per 15 minutes and rejects expired codes", async () => {
    for (let i = 0; i < 5; i++) await requestStaffCode(EMAIL, "en");
    const rows = await db.selectFrom("staffLoginCodes").select("id").execute();
    expect(rows).toHaveLength(3);

    const code = await lastCode(EMAIL);
    await db.updateTable("staffLoginCodes").set({ expiresAt: new Date(Date.now() - 1000) }).execute();
    expect(await verifyStaffCode(EMAIL, code)).toBeNull();
  });

  it("stops sign-in by code after 20 wrong tries in a day", async () => {
    const id = await userId(EMAIL);
    await db
      .insertInto("staffLoginCodes")
      .values({ userId: id, codeHash: "x", expiresAt: new Date(Date.now() - 1000), attempts: 20 })
      .execute();
    await db.updateTable("staffLoginCodes").set({ createdAt: new Date(Date.now() - 20 * 60_000) }).execute();
    await requestStaffCode(EMAIL, "en");
    const rows = await db.selectFrom("staffLoginCodes").select("id").execute();
    expect(rows, "no new code is issued").toHaveLength(1);
  });

  it("purges codes older than two days", async () => {
    await requestStaffCode(EMAIL, "en");
    await db.updateTable("staffLoginCodes").set({ createdAt: new Date(Date.now() - 3 * 86_400_000) }).execute();
    expect(await purgeOldStaffCodes()).toBe(1);
  });
});
