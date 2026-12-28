import "server-only";
import { z } from "zod";
import { askJson } from "./call-ai";

/**
 * Guard: the AI reads a conversation between an agent and a client (text messages, a WhatsApp chat or a call's
 * transcript) and flags what a manager should see. Text conversations also get a short summary.
 */

export const GUARD_FLAGS = ["private_deal", "payment", "complaint", "promise", "pressure", "sensitive_data"] as const;
export type GuardFlagKind = (typeof GUARD_FLAGS)[number];
export type GuardFlag = { kind: GuardFlagKind; note: string };

export type Channel = "sms" | "whatsapp" | "call";
const WHAT: Record<Channel, string> = {
  sms: "the text messages",
  whatsapp: "the WhatsApp chat",
  call: "the transcript of a phone call",
};

const FLAG_RULES = `"flags": a list (often empty) of {"kind", "note"} for things the manager must see. kind is one of:
- "private_deal": the agent suggests dealing outside the company (personal account, own commission, another agency, keep it from the office).
- "payment": money is asked to be paid to anyone but the developer, escrow or the company account, or payment details are discussed.
- "complaint": the client is unhappy or complains.
- "promise": the agent promises something that may be risky to promise (guaranteed returns, prices, discounts, approvals, dates).
- "pressure": the agent is rude or pushes the client unfairly.
- "sensitive_data": passport, Emirates ID, bank or card details are asked for or sent in the conversation.
note: one short sentence saying what happened, in English. Only flag what the conversation clearly shows.`;

function prompt(channel: Channel, withSummary: boolean) {
  return `You review ${WHAT[channel]} between a Dubai real-estate agent and a client, for the agent's manager.
Answer with a JSON object with ${withSummary ? "two keys" : "one key"}:
${withSummary ? `"summary": at most 4 short lines of plain text (no markdown): what the client wants (property, area, budget), where things stand, and the next step with any date.\n` : ""}${FLAG_RULES}
Write in English even if the conversation is in another language.`;
}

const answerSchema = z.object({
  summary: z.string().max(2000).optional(),
  flags: z
    .array(z.object({ kind: z.string(), note: z.string().max(400) }))
    .max(10)
    .catch([]),
});

function cleanFlags(flags: { kind: string; note: string }[]): GuardFlag[] {
  return flags
    .filter((f): f is GuardFlag => (GUARD_FLAGS as readonly string[]).includes(f.kind) && f.note.trim().length > 0)
    .map((f) => ({ kind: f.kind, note: f.note.trim() }));
}

/** Summary and flags for a text conversation (lines like "[time] Client: ..."); null if no AI service managed it. */
export async function reviewConversation(channel: Channel, lines: string): Promise<{ summary: string; flags: GuardFlag[] } | null> {
  const answer = await askJson(prompt(channel, true), `Conversation:\n${lines.slice(-30_000)}`);
  const parsed = answer ? answerSchema.safeParse(answer.data) : null;
  if (!parsed?.success || !parsed.data.summary?.trim()) return null;
  return { summary: parsed.data.summary.replace(/\*\*|__/g, "").trim(), flags: cleanFlags(parsed.data.flags) };
}

/** Flags only, for a call's transcript (it already has its own summary); null if no AI service managed it. */
export async function reviewFlags(channel: Channel, text: string): Promise<GuardFlag[] | null> {
  const answer = await askJson(prompt(channel, false), `Conversation:\n${text.slice(0, 30_000)}`);
  const parsed = answer ? answerSchema.safeParse(answer.data) : null;
  return parsed?.success ? cleanFlags(parsed.data.flags) : null;
}

/** "[2026-12-28 10:05] Client: ..." lines, oldest first. */
export function conversationLines(messages: { direction: string; body: string; at: Date | string }[]) {
  return messages
    .map((m) => `[${new Date(m.at).toISOString().slice(0, 16).replace("T", " ")}] ${m.direction === "inbound" ? "Client" : "Agent"}: ${m.body}`)
    .join("\n");
}
