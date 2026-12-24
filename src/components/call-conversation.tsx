"use client";

import { useActionState, useState } from "react";
import { translateCallAction } from "@/actions/calls";
import { useI18n } from "@/i18n/client";
import { idleState } from "@/lib/action-state";
import type { CallTurn } from "@/lib/services/call-ai";
import { cn } from "./ui";

/** Letters outside plain English (Arabic, Hindi, Cyrillic, accents…): the chat may need translating. */
const FOREIGN = /[^\p{Script=Latin}\P{L}]|[À-ɏ]/u;

/**
 * The call as a chat: the agent's turns on one side in navy, the client's on the other. Turns in another language can
 * be shown in English: at once when the AI wrote a translation with the chat, else after "Translate to English".
 */
/** "Translate to English": a switch when the English is already there, else asks the AI for it first. */
function TranslateButton({ recordingId, hasEnglish, english, setEnglish }: { recordingId: string; hasEnglish: boolean; english: boolean; setEnglish: (on: boolean) => void }) {
  const { m } = useI18n();
  const t = m.calls;
  const [state, translate, pending] = useActionState(async (prev: typeof idleState, form: FormData) => {
    const res = await translateCallAction(prev, form);
    if (res.status === "success") setEnglish(true);
    return res;
  }, idleState);
  const button = "rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60";
  if (hasEnglish)
    return (
      <button type="button" onClick={() => setEnglish(!english)} className={cn("mb-2", button)}>
        {english ? t.showOriginal : t.translate}
      </button>
    );
  return (
    <form action={translate} className="mb-2">
      <input type="hidden" name="recordingId" value={recordingId} />
      <button type="submit" disabled={pending} className={button}>
        {pending ? t.translating : t.translate}
      </button>
      {state.status === "error" ? <span className="ms-2 text-xs text-rose-700">{m.errors.summary_failed}</span> : null}
    </form>
  );
}

/** The plain transcript (when the AI couldn't split it into a chat), with "Translate to English" if it's in another language. */
export function CallTranscript({ recordingId, text, en }: { recordingId: string; text: string; en: string | null }) {
  const [english, setEnglish] = useState(false);
  const show = english && en ? en : text;
  return (
    <div className="mt-1">
      {en || FOREIGN.test(text) ? <TranslateButton recordingId={recordingId} hasEnglish={Boolean(en)} english={english} setEnglish={setEnglish} /> : null}
      <p className="whitespace-pre-line leading-5 text-zinc-600" dir="auto">
        {show}
      </p>
    </div>
  );
}

export function CallConversation({ recordingId, turns, agent, client }: { recordingId: string; turns: CallTurn[]; agent: string; client: string }) {
  const translated = turns.some((turn) => turn.en);
  const [english, setEnglish] = useState(false);
  const needsTranslation = !translated && turns.some((turn) => FOREIGN.test(turn.text));

  return (
    <div className="mt-2">
      {translated || needsTranslation ? <TranslateButton recordingId={recordingId} hasEnglish={translated} english={english} setEnglish={setEnglish} /> : null}
      <ol className="space-y-1.5 rounded-xl bg-zinc-50 p-3">
        {turns.map((turn, i) => {
          const isAgent = turn.who === "agent";
          const first = turns[i - 1]?.who !== turn.who;
          const text = english && turn.en ? turn.en : turn.text;
          return (
            <li key={i} className={cn("flex flex-col", isAgent ? "items-end" : "items-start", first && i > 0 && "pt-1.5")}>
              {first ? <span className="mb-0.5 px-1 text-[11px] font-medium text-zinc-500">{isAgent ? agent : client}</span> : null}
              <p
                dir="auto"
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-1.5 text-xs leading-5 whitespace-pre-line",
                  isAgent ? "rounded-ee-md bg-brand-700 text-white" : "rounded-es-md bg-white text-zinc-800 ring-1 ring-zinc-200",
                )}
              >
                {text}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
