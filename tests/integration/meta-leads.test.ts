import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  completeMetaLogin,
  disconnectPage,
  metaOverview,
  processMetaLead,
  recordLeadgen,
  saveMetaApp,
  updateMetaForm,
  validMetaSignature,
} from "@/lib/services/meta-leads";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const PAGE = "900100200300";
const FORM = "700100200300";
const calls: string[] = [];

// Leads Meta would return, by leadgen id.
const LEADS: Record<string, object> = {
  "5001": {
    form_id: FORM,
    platform: "ig",
    campaign_name: "Marina launch",
    field_data: [
      { name: "full_name", values: ["Meta Tester One"] },
      { name: "phone_number", values: ["+971500009001"] },
      { name: "email", values: ["meta.one@example.com"] },
      { name: "budget", values: ["2-3M AED"] },
    ],
  },
  "5002": { form_id: FORM, field_data: [{ name: "full_name", values: ["No Contact"] }] },
  "5003": { form_id: FORM, field_data: [{ name: "full_name", values: ["Form Off"] }, { name: "email", values: ["off@example.com"] }] },
};

let server: Server;
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    calls.push(`${req.method} ${url.pathname}`);
    const send = (body: object) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    const token = url.searchParams.get("access_token");
    if (token && url.searchParams.get("appsecret_proof") !== createHmac("sha256", SECRET).update(token).digest("hex")) {
      res.statusCode = 400;
      return send({ error: { message: "bad proof" } });
    }
    const path = url.pathname;
    if (path === "/oauth/access_token") return send({ access_token: url.searchParams.get("code") ? "short" : "long" });
    if (path === "/me") return send({ name: "Admin Person" });
    if (path === "/me/accounts") return send({ data: [{ id: PAGE, name: "Luxe Test Page", access_token: "page-token" }] });
    if (path === `/${PAGE}/subscribed_apps`) return send({ success: true });
    if (path === `/${PAGE}/leadgen_forms`) return send({ data: [{ id: FORM, name: "Marina enquiry", status: "ACTIVE" }] });
    const id = path.slice(1);
    if (LEADS[id]) return send(LEADS[id]);
    res.statusCode = 404;
    send({ error: { message: "not found" } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  process.env.META_GRAPH_URL = `http://127.0.0.1:${port}`;
  await db.deleteFrom("metaLeadEvents").execute();
  await db.deleteFrom("metaPages").execute();
  await db.deleteFrom("metaSettings").execute();
  await cleanLeads();
});

async function cleanLeads() {
  const ids = db.selectFrom("leads").select("id").where("source", "=", "meta_ads").where("sourceReference", "in", Object.keys(LEADS));
  await db.deleteFrom("leadAssignments").where("leadId", "in", ids).execute();
  await db.deleteFrom("leads").where("source", "=", "meta_ads").where("sourceReference", "in", Object.keys(LEADS)).execute();
  await db.deleteFrom("contacts").where("email", "=", "meta.one@example.com").execute();
}

afterAll(async () => {
  server.close();
  delete process.env.META_GRAPH_URL;
  await cleanLeads();
  await db.deleteFrom("metaLeadEvents").execute();
  await db.deleteFrom("metaPages").execute();
  await db.deleteFrom("metaSettings").execute();
  await db.destroy();
});

describe("meta lead ads", () => {
  it("only admins set the app up, and the secret is checked and kept hidden", async () => {
    const agent = await userByEmail("agent.alex@lsre.example");
    const admin = await userByEmail("admin@lsre.example");
    expect(await errorCode(saveMetaApp(agent, { appId: "123456789", appSecret: SECRET }))).toBe("forbidden");
    expect(await errorCode(saveMetaApp(admin, { appId: "abc", appSecret: SECRET }))).toBe("invalid_input");
    await saveMetaApp(admin, { appId: "123456789", appSecret: SECRET });
    const row = await db.selectFrom("metaSettings").select("appSecret").executeTakeFirstOrThrow();
    expect(row.appSecret).not.toContain(SECRET);
    // Saving again without a secret keeps it.
    await saveMetaApp(admin, { appId: "123456789" });
    const o = await metaOverview();
    expect(o).toMatchObject({ appId: "123456789", hasSecret: true });
    expect(o.verifyToken.length).toBeGreaterThan(10);
  });

  it("connecting keeps the Pages, subscribes them to leads and loads their forms", async () => {
    const admin = await userByEmail("admin@lsre.example");
    expect(await completeMetaLogin(admin, "the-code", "https://crm.example/api/meta/callback")).toEqual({ pages: 1 });
    expect(calls).toContain(`POST /${PAGE}/subscribed_apps`);
    const o = await metaOverview();
    expect(o.connectedAs).toBe("Admin Person");
    expect(o.pages).toHaveLength(1);
    expect(o.pages[0]).toMatchObject({ name: "Luxe Test Page", subscribed: true, lastError: null });
    expect(o.pages[0].forms).toMatchObject([{ formId: FORM, name: "Marina enquiry", enabled: true }]);
    const page = await db.selectFrom("metaPages").select("accessToken").executeTakeFirstOrThrow();
    expect(page.accessToken).not.toContain("page-token");
  });

  it("checks Meta's signature on webhook calls", async () => {
    const body = JSON.stringify({ object: "page" });
    const sig = "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");
    expect(await validMetaSignature(body, sig)).toBe(true);
    expect(await validMetaSignature(body + " ", sig)).toBe(false);
    expect(await validMetaSignature(body, null)).toBe(false);
  });

  it("turns a Meta lead into a CRM lead once", async () => {
    const fresh = await recordLeadgen([{ leadgen_id: "5001", page_id: PAGE, form_id: FORM }]);
    expect(fresh).toEqual(["5001"]);
    expect(await recordLeadgen([{ leadgen_id: "5001", page_id: PAGE, form_id: FORM }])).toEqual([]);
    expect(await processMetaLead("5001")).toBe("created");
    const lead = await db
      .selectFrom("leads")
      .innerJoin("contacts", "contacts.id", "leads.contactId")
      .select(["leads.source", "leads.enquiry", "contacts.fullName"])
      .where("leads.source", "=", "meta_ads")
      .where("leads.sourceReference", "=", "5001")
      .executeTakeFirstOrThrow();
    expect(lead.fullName).toBe("Meta Tester One");
    expect(lead.enquiry).toContain("Budget: 2-3M AED");
    expect(lead.enquiry).toContain("Platform: Instagram");
    // Running it again changes nothing.
    expect(await processMetaLead("5001")).toBe("created");
    expect(await db.selectFrom("leads").select("id").where("sourceReference", "=", "5001").execute()).toHaveLength(1);
  });

  it("a lead without phone or email fails with a reason", async () => {
    await recordLeadgen([{ leadgen_id: "5002", page_id: PAGE, form_id: FORM }]);
    expect(await processMetaLead("5002")).toBe("failed");
    const ev = await db.selectFrom("metaLeadEvents").select(["status", "error"]).where("leadgenId", "=", "5002").executeTakeFirstOrThrow();
    expect(ev.error).toMatch(/phone|email/);
  });

  it("skips forms the admin turned off", async () => {
    const admin = await userByEmail("admin@lsre.example");
    await updateMetaForm(admin, FORM, { enabled: false, leadType: "investor", teamId: null });
    await recordLeadgen([{ leadgen_id: "5003", page_id: PAGE, form_id: FORM }]);
    expect(await processMetaLead("5003")).toBe("skipped");
    expect((await metaOverview()).stats).toMatchObject({ total: 3, created: 1, failed: 1 });
  });

  it("disconnecting a Page removes it and its forms", async () => {
    const admin = await userByEmail("admin@lsre.example");
    await disconnectPage(admin, PAGE);
    expect(calls).toContain(`DELETE /${PAGE}/subscribed_apps`);
    expect((await metaOverview()).pages).toEqual([]);
    expect(await db.selectFrom("metaForms").select("formId").execute()).toEqual([]);
  });
});
