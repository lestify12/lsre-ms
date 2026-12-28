import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { getDb } from "../db";
import type { FinanceType, Json, PropertyType } from "../db-types";
import { getObject } from "../storage";

/**
 * Writes a transcript, a short summary and the call as a chat (who said what) for each recorded call.
 *
 * Services are tried in order, each only when its key is set (Vercel → Settings → Environment Variables):
 *   1. Groq, free plan (GROQ_API_KEY): Whisper for the transcript, an open model for the summary.
 *   2. OpenAI, paid backup (OPENAI_API_KEY): used when Groq is not set up, over its free limits or down. Off until
 *      AI_OPENAI_BACKUP=on is also set, so nothing is paid for until the office decides to.
 * Without either key nothing happens, and calls are summarised once a key is added.
 * Models can be changed with GROQ_STT_MODEL, GROQ_SUMMARY_MODEL, OPENAI_STT_MODEL and OPENAI_SUMMARY_MODEL.
 */

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // both services refuse larger files
const MAX_ATTEMPTS = 6;
const TIMEOUT_MS = 120_000;

type Provider = {
  name: "groq" | "openai";
  base: string;
  key: string;
  sttModel: string;
  summaryModels: string[];
};

function providers(): Provider[] {
  const list: Provider[] = [];
  const groq = process.env.GROQ_API_KEY;
  if (groq)
    list.push({
      name: "groq",
      base: "https://api.groq.com/openai/v1",
      key: groq,
      sttModel: process.env.GROQ_STT_MODEL || "whisper-large-v3",
      summaryModels: [process.env.GROQ_SUMMARY_MODEL, "llama-3.3-70b-versatile", "openai/gpt-oss-120b"].filter((m): m is string => Boolean(m)),
    });
  const openai = process.env.OPENAI_API_KEY;
  if (openai && openaiBackupOn())
    list.push({
      name: "openai",
      base: "https://api.openai.com/v1",
      key: openai,
      sttModel: process.env.OPENAI_STT_MODEL || "gpt-4o-mini-transcribe",
      summaryModels: [process.env.OPENAI_SUMMARY_MODEL, "gpt-4o-mini"].filter((m): m is string => Boolean(m)),
    });
  return list;
}

/** The OpenAI backup is kept but switched off until AI_OPENAI_BACKUP=on is set in Vercel. */
export function openaiBackupOn() {
  return process.env.AI_OPENAI_BACKUP === "on";
}

/** Which services are set up and in use, for the admin page. */
export function callAiServices() {
  return { groq: Boolean(process.env.GROQ_API_KEY), openai: Boolean(process.env.OPENAI_API_KEY) && openaiBackupOn() };
}

class ServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call(p: Provider, path: string, body: BodyInit, json: boolean) {
  const res = await fetch(`${p.base}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${p.key}`, ...(json ? { "Content-Type": "application/json" } : {}) },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new ServiceError(`${p.name} ${path} ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`, res.status);
  return res.json();
}

const EXT: Record<string, string> = {
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "audio/flac": "flac",
  "audio/amr": "amr",
  "audio/3gpp": "3gp",
};

async function transcribe(p: Provider, audio: Buffer, mimeType: string) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `call.${EXT[mimeType] ?? "m4a"}`);
  form.append("model", p.sttModel);
  form.append("response_format", "json");
  const out = (await call(p, "/audio/transcriptions", form, false)) as { text?: string };
  return (out.text ?? "").trim();
}

const SUMMARY_PROMPT = `You summarise phone calls between a Dubai real-estate agent and a client for the agent's CRM.
The call may be in English, Arabic or both. Always write the summary in English.
Write 3 to 6 short lines, each starting with "- ":
- what the client wants (buy or rent, property type, area or project, bedrooms, budget, timing), as far as the call says;
- anything agreed (viewing, offer, documents to send);
- the next step and when, if one was set.
Only use what was said; never guess. Leave out bank account, card and ID numbers.
If the call has no real conversation (voicemail, wrong number, silence), write one line saying so.
Write plain text: no bold, headings or other formatting marks such as ** or #.`;

/** One chat request, trying the service's models in turn. */
async function chat(p: Provider, system: string, user: string, json = false) {
  let last: unknown;
  for (const model of p.summaryModels) {
    try {
      const out = (await call(
        p,
        "/chat/completions",
        JSON.stringify({
          model,
          temperature: 0.2,
          ...(json ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        true,
      )) as { choices?: { message?: { content?: string } }[] };
      const text = out.choices?.[0]?.message?.content?.trim();
      if (text) return text;
      last = new Error(`${p.name} ${model}: empty answer`);
    } catch (e) {
      last = e;
      // A retired or unknown model: try the next one. Anything else (limits, outage): give up on this service.
      if (!(e instanceof ServiceError) || (e.status !== 400 && e.status !== 404)) throw e;
    }
  }
  throw last;
}

/** Takes out formatting marks the model adds anyway (**bold**, __bold__, # headings, "* " bullets): the CRM shows plain text. */
export function plainSummary(text: string) {
  return text
    .replace(/\*\*|__/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[*•]\s+/gm, "- ")
    .trim();
}

async function summarize(p: Provider, transcript: string) {
  return plainSummary(await chat(p, SUMMARY_PROMPT, `Transcript:\n${transcript.slice(0, 40_000)}`));
}

/** One turn of the call as a chat: who spoke, what they said, and an English translation when they spoke another language. */
export type CallTurn = { who: "agent" | "client"; text: string; en?: string };

const turnsSchema = z.object({
  turns: z
    .array(z.object({ who: z.enum(["agent", "client"]), text: z.string().trim().min(1).max(4000), en: z.string().trim().max(4000).optional() }))
    .max(400),
});

function conversationPrompt(direction: string) {
  return `You get the transcript of a phone call between a Dubai real-estate agent of Luxe Signature Real Estate and a client.
The transcript has no speaker names. Split it into the turns of the conversation, in order, and say who speaks each turn:
"agent" (the company's side: asks what the client needs, offers properties or projects, arranges viewings and next steps)
or "client" (the person looking to buy, rent or sell).
${direction === "inbound" ? "The client called the agent, so the agent usually speaks first." : "The agent called the client, so the client usually answers first (for example \"Hello?\")."}
Keep the words as they were spoken and in the language spoken; do not translate or summarise. You may fix punctuation.
If a turn is not in English, also give its English translation in "en"; leave "en" out for turns already in English.
Replace bank account, card and ID numbers with [removed].
Answer with JSON only, in this form: {"turns":[{"who":"agent","text":"..."},{"who":"client","text":"...","en":"..."}]}`;
}

/** The transcript as a chat, Agent and Client; null if the service can't manage it (the plain transcript still shows). */
async function toConversation(p: Provider, transcript: string, direction: string): Promise<CallTurn[] | null> {
  if (transcript.length < 15) return null;
  try {
    const text = await chat(p, conversationPrompt(direction), `Transcript:\n${transcript.slice(0, 20_000)}`, true);
    const parsed = turnsSchema.safeParse(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
    return parsed.success && parsed.data.turns.length ? parsed.data.turns : null;
  } catch (e) {
    console.error(JSON.stringify({ level: "warn", message: "call conversation failed", error: e instanceof Error ? e.message : String(e) }));
    return null;
  }
}

const TRANSLATE_PROMPT = `You translate the turns of a phone call (Dubai real estate) into English.
You get JSON {"turns":[{"text":"..."}]}. Answer with JSON only: {"turns":[{"en":"..."}]}, one entry per turn, in the same order.
Translate naturally and keep the meaning; copy turns already in English as they are. Keep [removed] as it is.`;

const translationSchema = z.object({ turns: z.array(z.object({ en: z.string().trim().max(4000) })) });

/** English for each turn of a chat written before translations existed; null if no service manages it. */
export async function translateTurns(turns: CallTurn[]): Promise<CallTurn[] | null> {
  const ask = JSON.stringify({ turns: turns.map((t) => ({ text: t.text })) });
  for (const p of providers()) {
    try {
      const text = await chat(p, TRANSLATE_PROMPT, ask, true);
      const parsed = translationSchema.safeParse(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
      if (!parsed.success || parsed.data.turns.length !== turns.length) continue;
      return turns.map((t, i) => {
        const en = parsed.data.turns[i].en;
        return en && en !== t.text ? { ...t, en } : { who: t.who, text: t.text };
      });
    } catch (e) {
      console.error(JSON.stringify({ level: "warn", message: "call translation failed", error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return null;
}

/** What the client asked for on the call, as the AI heard it; fields it didn't hear are left out. */
export type CallDetails = {
  budgetMin?: number;
  budgetMax?: number;
  propertyTypes?: PropertyType[];
  bedrooms?: number;
  community?: string;
  readiness?: "ready" | "offplan";
  finance?: FinanceType;
  purpose?: string;
};

const PROPERTY_TYPES = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail", "warehouse"] as const;

const detailsSchema = z.object({
  budgetMin: z.number().positive().max(5e9).nullish(),
  budgetMax: z.number().positive().max(5e9).nullish(),
  propertyTypes: z.array(z.enum(PROPERTY_TYPES)).max(5).nullish(),
  bedrooms: z.number().int().min(0).max(20).nullish(),
  community: z.string().trim().max(120).nullish(),
  readiness: z.enum(["ready", "offplan"]).nullish(),
  finance: z.enum(["cash", "mortgage", "developer_plan"]).nullish(),
  purpose: z.string().trim().max(120).nullish(),
});

const DETAILS_PROMPT = `From the transcript of a call between a Dubai real-estate agent and a client, pick out what the CLIENT is looking for.
Answer with JSON only, with these keys, using null for anything not clearly said:
- "budgetMin", "budgetMax": in AED as plain numbers (e.g. 500000). One figure ("around 500k", "up to 2 million"): put it in budgetMax only. Convert other currencies only if the call gives the AED figure.
- "propertyTypes": list from ${PROPERTY_TYPES.join(", ")} (a studio is an apartment).
- "bedrooms": a number; 0 for a studio.
- "community": the area, community, project or building named (e.g. "Dubai Marina"), as said.
- "readiness": "ready" or "offplan".
- "finance": "cash", "mortgage" or "developer_plan".
- "purpose": a few words, e.g. "Live in", "Investment", "Golden Visa".
Only use what the client said or agreed to; never guess.`;

async function extractDetails(p: Provider, transcript: string): Promise<CallDetails | null> {
  if (transcript.length < 15) return {};
  try {
    const text = await chat(p, DETAILS_PROMPT, `Transcript:\n${transcript.slice(0, 40_000)}`, true);
    const parsed = detailsSchema.safeParse(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
    if (!parsed.success) return null;
    const out: CallDetails = {};
    for (const [k, v] of Object.entries(parsed.data)) {
      if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
      (out as Record<string, unknown>)[k] = v;
    }
    return out;
  } catch (e) {
    console.error(JSON.stringify({ level: "warn", message: "call details failed", error: e instanceof Error ? e.message : String(e) }));
    return null;
  }
}

/** For a call summarised before suggestions existed: the client's details from its saved transcript. */
export async function detailsFromTranscript(transcript: string): Promise<CallDetails | null> {
  for (const p of providers()) {
    const d = await extractDetails(p, transcript);
    if (d) return d;
  }
  return null;
}

const TRANSLATE_TEXT_PROMPT = `You translate the transcript of a phone call (Dubai real estate) into English.
Translate naturally and keep the meaning; keep parts already in English as they are, and keep [removed] as it is.
Answer with the English text only.`;

/** English for a plain transcript; null if no service manages it. */
export async function translateText(text: string): Promise<string | null> {
  for (const p of providers()) {
    try {
      return await chat(p, TRANSLATE_TEXT_PROMPT, text.slice(0, 40_000));
    } catch (e) {
      console.error(JSON.stringify({ level: "warn", message: "call translation failed", error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return null;
}

/** For a call summarised before conversations existed: the chat from its saved transcript. */
export async function conversationFromTranscript(transcript: string, direction: string): Promise<CallTurn[] | null> {
  for (const p of providers()) {
    const turns = await toConversation(p, transcript, direction);
    if (turns) return turns;
  }
  return null;
}

/** Transcript and summary from the first service that manages both. */
export async function transcribeAndSummarize(audio: Buffer, mimeType: string, direction = "outbound") {
  const list = providers();
  if (list.length === 0) return null;
  const errors: string[] = [];
  for (const p of list) {
    try {
      const transcript = await transcribe(p, audio, mimeType);
      const summary = transcript.length < 15 ? "- No conversation could be heard in this recording." : await summarize(p, transcript);
      const conversation = await toConversation(p, transcript, direction);
      const details = await extractDetails(p, transcript);
      return { transcript, summary, conversation, details, provider: p.name };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(errors.join(" | "));
}

/**
 * Summarises one stored call if it is due. The row is claimed first (attempts + 1, next try pushed back), so two
 * runs never work on the same call. Returns what happened, for the job report.
 */
export async function summarizeCall(recordingId: string, options: { now?: boolean } = {}): Promise<"done" | "failed" | "skipped"> {
  if (providers().length === 0) return "skipped";
  const db = getDb();
  // "Summarize" pressed on the Calls page: try now, even if earlier tries failed or the next try isn't due yet.
  if (options.now) {
    await db
      .updateTable("callRecordings")
      .set({ aiAttempts: 0, aiNextAt: null })
      .where("id", "=", recordingId)
      .where("status", "=", "stored")
      .where("summary", "is", null)
      .where((eb) => eb.or([eb("aiProvider", "is", null), eb("aiProvider", "!=", "too_large")]))
      .execute();
  }
  const row = await db
    .updateTable("callRecordings")
    .set({
      aiAttempts: sql`ai_attempts + 1`,
      aiNextAt: sql`now() + make_interval(mins => 15 * power(2, ai_attempts)::int)`,
    })
    .where("id", "=", recordingId)
    .where("status", "=", "stored")
    .where("summary", "is", null)
    .where("aiAttempts", "<", MAX_ATTEMPTS)
    .where((eb) => eb.or([eb("aiNextAt", "is", null), eb("aiNextAt", "<=", sql<Date>`now()`)]))
    .returning(["id", "storageKey", "mimeType", "sizeBytes", "activityId", "direction"])
    .executeTakeFirst();
  if (!row?.storageKey) return "skipped";
  if (Number(row.sizeBytes ?? 0) > MAX_AUDIO_BYTES) {
    await db.updateTable("callRecordings").set({ aiProvider: "too_large", aiAttempts: MAX_ATTEMPTS }).where("id", "=", row.id).execute();
    return "skipped";
  }
  try {
    const audio = await getObject(row.storageKey, { encrypted: false });
    const result = await transcribeAndSummarize(audio, row.mimeType ?? "audio/mp4", row.direction);
    if (!result) return "skipped";
    await db.transaction().execute(async (trx) => {
      await trx
        .updateTable("callRecordings")
        .set({
          transcript: result.transcript,
          summary: result.summary,
          conversation: result.conversation ? (JSON.stringify(result.conversation) as unknown as Json) : null,
          aiDetails: result.details ? (JSON.stringify(result.details) as unknown as Json) : null,
          aiProvider: result.provider,
          aiNextAt: null,
        })
        .where("id", "=", row.id)
        .execute();
      // The summary also shows on the lead's timeline, under the call.
      if (row.activityId) await trx.updateTable("activities").set({ body: result.summary }).where("id", "=", row.activityId).execute();
    });
    return "done";
  } catch (e) {
    console.error(JSON.stringify({ level: "error", message: "call summary failed", recordingId, error: e instanceof Error ? e.message : String(e) }));
    return "failed";
  }
}

/** Every 5 minutes: calls still without a summary whose next try is due (new ones, and ones that failed before). */
export async function summarizePendingCalls(limit = 5) {
  if (providers().length === 0) return { done: 0, failed: 0 };
  const due = await getDb()
    .selectFrom("callRecordings")
    .select("id")
    .where("status", "=", "stored")
    .where("summary", "is", null)
    .where("aiAttempts", "<", MAX_ATTEMPTS)
    .where((eb) => eb.or([eb("aiNextAt", "is", null), eb("aiNextAt", "<=", sql<Date>`now()`)]))
    .orderBy("createdAt")
    .limit(limit)
    .execute();
  let done = 0;
  let failed = 0;
  for (const { id } of due) {
    const r = await summarizeCall(id);
    if (r === "done") done++;
    if (r === "failed") failed++;
  }
  return { done, failed };
}

/**
 * Asks the first service that answers for a JSON object (used for text-message threads). Null when no service is set
 * up or none managed it; the caller tries again later.
 */
export async function askJson(system: string, user: string): Promise<{ provider: string; data: unknown } | null> {
  for (const p of providers()) {
    try {
      return { provider: p.name, data: JSON.parse(await chat(p, system, user, true)) };
    } catch (e) {
      console.error(JSON.stringify({ level: "warn", message: "AI request failed", provider: p.name, error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return null;
}
