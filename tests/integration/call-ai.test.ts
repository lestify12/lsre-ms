import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { plainSummary, summarizeCall, summarizePendingCalls } from "@/lib/services/call-ai";
import { summarizeCallNow, translateCall } from "@/lib/services/calls";
import { putObject } from "@/lib/storage";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function storedCall() {
  const alex = await userByEmail("agent.alex@lsre.example");
  const device = await db
    .insertInto("callDevices")
    .values({ userId: alex.id, name: "Test phone", tokenHash: `t-${crypto.randomUUID()}` })
    .returning("id")
    .executeTakeFirstOrThrow();
  const lead = await db.selectFrom("leads").select("id").limit(1).executeTakeFirstOrThrow();
  const activity = await db
    .insertInto("activities")
    .values({ type: "call", userId: alex.id, leadId: lead.id, subject: "Outgoing call · 2m" })
    .returning("id")
    .executeTakeFirstOrThrow();
  const key = await putObject(Buffer.from("fake audio"), { encrypt: false, contentType: "audio/mp4", prefix: "calls" });
  return db
    .insertInto("callRecordings")
    .values({
      userId: alex.id,
      deviceId: device.id,
      deviceCallId: crypto.randomUUID(),
      phone: "+971500000000",
      direction: "outbound",
      startedAt: new Date(),
      durationSec: 120,
      status: "stored",
      storageKey: key,
      mimeType: "audio/mp4",
      sizeBytes: 10,
      activityId: activity.id,
      deleteAfter: "2099-01-01",
    })
    .returning(["id", "activityId"])
    .executeTakeFirstOrThrow();
}

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const TRANSCRIPT = "Hello, I am looking for a two bedroom apartment in Dubai Marina, budget around two million.";

describe("call summaries", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does nothing without a key", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("skipped");
  });

  it("uses Groq first and puts the summary on the lead's timeline", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "test-openai");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url.endsWith("/audio/transcriptions")) return reply({ text: TRANSCRIPT });
      return reply({ choices: [{ message: { content: "- Wants a 2-bed in Dubai Marina, about AED 2M." } }] });
    });
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("done");
    expect(urls.every((u) => u.startsWith("https://api.groq.com/"))).toBe(true);
    const row = await db.selectFrom("callRecordings").selectAll().where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ transcript: TRANSCRIPT, summary: "- Wants a 2-bed in Dubai Marina, about AED 2M.", aiProvider: "groq" });
    const act = await db.selectFrom("activities").select("body").where("id", "=", rec.activityId!).executeTakeFirstOrThrow();
    expect(act.body).toContain("Dubai Marina");
    // Done once: not summarised again.
    expect(await summarizeCall(rec.id)).toBe("skipped");
  });

  it("falls back to OpenAI when Groq is over its limit, and a retired model moves to the next one", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "test-openai");
    vi.stubEnv("OPENAI_SUMMARY_MODEL", "retired-model");
    vi.stubEnv("AI_OPENAI_BACKUP", "on");
    const models: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.startsWith("https://api.groq.com/")) return reply({ error: "rate limit" }, 429);
      if (url.endsWith("/audio/transcriptions")) return reply({ text: TRANSCRIPT });
      const model = JSON.parse(String(init.body)).model as string;
      models.push(model);
      if (model === "retired-model") return reply({ error: "model not found" }, 404);
      return reply({ choices: [{ message: { content: "- Summary by the backup." } }] });
    });
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("done");
    // Summary, then the conversation: each tries the retired model first.
    expect(models.slice(0, 2)).toEqual(["retired-model", "gpt-4o-mini"]);
    const row = await db.selectFrom("callRecordings").select(["aiProvider", "summary"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row).toEqual({ aiProvider: "openai", summary: "- Summary by the backup." });
  });

  it("leaves the OpenAI backup alone until it is switched on", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "test-openai");
    vi.stubEnv("AI_OPENAI_BACKUP", "");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return reply({ error: "rate limit" }, 429);
    });
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("failed");
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some((u) => u.startsWith("https://api.openai.com/"))).toBe(false);
  });

  it("when every service fails, waits and tries again later", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubGlobal("fetch", async () => reply({ error: "down" }, 503));
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("failed");
    const row = await db.selectFrom("callRecordings").select(["aiAttempts", "aiNextAt", "summary"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row.aiAttempts).toBe(1);
    expect(row.summary).toBeNull();
    expect(new Date(row.aiNextAt!).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    // Not due yet, so the 5-minute job leaves it alone.
    expect(await summarizeCall(rec.id)).toBe("skipped");
    await db.updateTable("callRecordings").set({ aiNextAt: new Date(Date.now() - 1000) }).where("id", "=", rec.id).execute();
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("/audio/transcriptions") ? reply({ text: TRANSCRIPT }) : reply({ choices: [{ message: { content: "- Later summary." } }] }),
    );
    const res = await summarizePendingCalls(50);
    expect(res.done).toBeGreaterThanOrEqual(1);
    const after = await db.selectFrom("callRecordings").select("summary").where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(after.summary).toBe("- Later summary.");
  });
  it("Summarize button: an older call, even after failed tries, for someone allowed to hear it", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/audio/transcriptions")) return reply({ text: TRANSCRIPT });
      return reply({ choices: [{ message: { content: "- Wants a 2-bed in Dubai Marina." } }] });
    });
    const rec = await storedCall();
    // Earlier tries all failed and the next one isn't due: the background job would skip it.
    await db.updateTable("callRecordings").set({ aiAttempts: 6, aiNextAt: new Date(Date.now() + 86_400_000) }).where("id", "=", rec.id).execute();
    expect(await summarizeCall(rec.id)).toBe("skipped");

    const other = await userByEmail("agent.ivan@lsre.example");
    expect(await errorCode(summarizeCallNow(other, rec.id))).toBe("forbidden");

    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await summarizeCallNow(alex, rec.id)).toBe("done");
    const row = await db.selectFrom("callRecordings").select(["summary", "aiProvider"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ summary: "- Wants a 2-bed in Dubai Marina.", aiProvider: "groq" });
  });
  it("writes the call as a chat, Agent and Client; older calls get it from their saved transcript", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    const turns = [
      { who: "client", text: "Hello?" },
      { who: "agent", text: "Hi, this is Alex from Luxe Signature Real Estate." },
      { who: "client", text: "I'm looking for a two bedroom in Dubai Marina." },
    ];
    const asks: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/audio/transcriptions")) return reply({ text: TRANSCRIPT });
      const body = JSON.parse(String(init.body));
      asks.push(body.messages[0].content);
      if (body.response_format) return reply({ choices: [{ message: { content: JSON.stringify({ turns }) } }] });
      return reply({ choices: [{ message: { content: "- Wants a 2-bed in Dubai Marina." } }] });
    });
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("done");
    const row = await db.selectFrom("callRecordings").select(["summary", "conversation"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row.summary).toBe("- Wants a 2-bed in Dubai Marina.");
    expect(row.conversation).toEqual(turns);
    // An outgoing call: the AI is told the client answers first.
    expect(asks.some((a) => a.includes("client usually answers first"))).toBe(true);

    // A call summarised before conversations existed: the button adds just the chat, without listening again.
    await db.updateTable("callRecordings").set({ conversation: null }).where("id", "=", rec.id).execute();
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/audio/transcriptions")) throw new Error("should not transcribe again");
      return reply({ choices: [{ message: { content: JSON.stringify({ turns }) } }] });
    });
    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await summarizeCallNow(alex, rec.id)).toBe("done");
    const again = await db.selectFrom("callRecordings").select(["summary", "conversation"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(again).toEqual({ summary: "- Wants a 2-bed in Dubai Marina.", conversation: turns });
  });

  it("a garbled chat answer is dropped; the summary and plain transcript stay", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/audio/transcriptions")) return reply({ text: TRANSCRIPT });
      const body = JSON.parse(String(init.body));
      return reply({ choices: [{ message: { content: body.response_format ? "not json" : "- Summary." } }] });
    });
    const rec = await storedCall();
    expect(await summarizeCall(rec.id)).toBe("done");
    const row = await db.selectFrom("callRecordings").select(["summary", "transcript", "conversation"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row).toEqual({ summary: "- Summary.", transcript: TRANSCRIPT, conversation: null });
  });
  it("Translate to English: adds English under the turns in another language", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    const rec = await storedCall();
    const turns = [
      { who: "agent", text: "Hello, this is Alex." },
      { who: "client", text: "مرحبا، أبحث عن شقة في دبي مارينا" },
    ];
    await db.updateTable("callRecordings").set({ summary: "- Summary.", conversation: JSON.stringify(turns) as never }).where("id", "=", rec.id).execute();
    vi.stubGlobal("fetch", async () =>
      reply({ choices: [{ message: { content: JSON.stringify({ turns: [{ en: "Hello, this is Alex." }, { en: "Hello, I'm looking for an apartment in Dubai Marina" }] }) } }] }),
    );
    const ivan = await userByEmail("agent.ivan@lsre.example");
    expect(await errorCode(translateCall(ivan, rec.id))).toBe("forbidden");
    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await translateCall(alex, rec.id)).toBe("done");
    const row = await db.selectFrom("callRecordings").select("conversation").where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row.conversation).toEqual([turns[0], { ...turns[1], en: "Hello, I'm looking for an apartment in Dubai Marina" }]);
  });
  it("Translate to English on a plain transcript (no chat)", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("OPENAI_API_KEY", "");
    const rec = await storedCall();
    await db.updateTable("callRecordings").set({ summary: "- Summary.", transcript: "مرحبا، أبحث عن شقة" }).where("id", "=", rec.id).execute();
    vi.stubGlobal("fetch", async () => reply({ choices: [{ message: { content: "Hello, I'm looking for an apartment" } }] }));
    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await translateCall(alex, rec.id)).toBe("done");
    const row = await db.selectFrom("callRecordings").select(["transcript", "transcriptEn"]).where("id", "=", rec.id).executeTakeFirstOrThrow();
    expect(row).toEqual({ transcript: "مرحبا، أبحث عن شقة", transcriptEn: "Hello, I'm looking for an apartment" });
  });
  it("summaries are plain text: formatting marks from the AI are taken out", () => {
    expect(plainSummary("- The client wants to **buy a studio** in **Peace Homes**.\n* Next step: __call back__ Sunday.\n## Notes")).toBe(
      "- The client wants to buy a studio in Peace Homes.\n- Next step: call back Sunday.\nNotes",
    );
  });
});
