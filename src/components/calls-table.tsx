import Link from "next/link";
import type { Messages } from "@/i18n/en";
import type { Locale } from "@/i18n/config";
import { countryFlag, countryName, phoneCountry } from "@/lib/countries";
import { formatDateTime } from "@/lib/format";
import { callAiServices } from "@/lib/services/call-ai";
import type { CallTurn } from "@/lib/services/call-ai";
import type { CallRow } from "@/lib/services/calls";
import { deleteCallAction, summarizeCallAction } from "@/actions/calls";
import { CallPlayer } from "./call-player";
import { ActionForm } from "./form";
import { Badge, cn, Empty, Table, Td, Th } from "./ui";

function duration(sec: number) {
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, "0")}`;
}

/** Calls with a player for each recording the viewer may hear. `showClient`/`showAgent` drop columns a page doesn't need. */
export function CallsTable({
  calls,
  locale,
  m,
  showClient = true,
  showAgent = true,
  canDelete = false,
}: {
  calls: CallRow[];
  locale: Locale;
  m: Messages;
  showClient?: boolean;
  showAgent?: boolean;
  /** Admins: a Delete button on each call. */
  canDelete?: boolean;
}) {
  const t = m.calls;
  if (calls.length === 0) return <Empty>{t.none}</Empty>;
  const ai = callAiServices();
  const summariesOn = ai.groq || ai.openai;
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t.when}</Th>
          {showClient ? <Th>{t.client}</Th> : null}
          {showAgent ? <Th>{t.agent}</Th> : null}
          <Th>{t.length}</Th>
          <Th className="min-w-64">{t.recording}</Th>
          {canDelete ? <Th className="w-0" /> : null}
        </tr>
      </thead>
      <tbody>
        {calls.map((c) => (
          <tr key={c.id} className="align-top">
            <Td>
              <div className="whitespace-nowrap text-zinc-900">{formatDateTime(c.startedAt, locale)}</div>
              <div className="mt-0.5">
                <Badge tone={c.direction === "inbound" ? "blue" : "gray"}>{c.direction === "inbound" ? t.incoming : t.outgoing}</Badge>
              </div>
            </Td>
            {showClient ? (
              <Td>
                {c.leadId ? (
                  <Link href={`/${locale}/leads/${c.leadId}`} className="font-medium text-brand-700 hover:underline">
                    {c.leadName ?? c.phone}
                  </Link>
                ) : (
                  <span className="text-zinc-500">{t.notFiled}</span>
                )}
                <div className="text-xs text-zinc-500">
                  <span dir="ltr">{c.phone}</span>
                </div>
                <CallCountry phone={c.phone} locale={locale} />
              </Td>
            ) : null}
            {showAgent ? <Td className="whitespace-nowrap">{c.agentName}</Td> : null}
            <Td className="tabular-nums">{duration(c.durationSec)}</Td>
            <Td>
              {c.status === "no_recording" ? (
                <span className="text-xs text-zinc-500">{t.notRecorded}</span>
              ) : c.canHear ? (
                <CallPlayer src={`/api/calls/recordings/${c.id}/audio`} louderLabel={t.louder} />
              ) : (
                <span className="text-xs text-zinc-500">{t.noAccess}</span>
              )}
              {c.summary ? <p className="mt-1.5 max-w-prose whitespace-pre-line text-xs leading-5 text-zinc-700">{c.summary}</p> : null}
              {c.conversation?.length ? (
                <details className="mt-1 max-w-prose text-xs">
                  <summary className="cursor-pointer text-zinc-500 hover:text-zinc-800">
                    {t.conversation} · {c.conversation.length}
                  </summary>
                  <Conversation turns={c.conversation} agent={c.agentName} client={c.leadName ?? t.client} />
                  <p className="mt-1.5 text-[11px] text-zinc-400">{t.conversationNote}</p>
                </details>
              ) : c.transcript ? (
                <details className="mt-1 max-w-prose text-xs">
                  <summary className="cursor-pointer text-zinc-500 hover:text-zinc-800">{t.transcript}</summary>
                  <p className="mt-1 whitespace-pre-line leading-5 text-zinc-600" dir="auto">
                    {c.transcript}
                  </p>
                </details>
              ) : null}
              {summariesOn && c.status === "stored" && c.canHear && (!c.summary || (c.transcript && !c.conversation)) ? (
                <ActionForm
                  action={summarizeCallAction}
                  inline
                  submitLabel={c.summary ? t.makeConversation : t.summarize}
                  pendingLabel={c.summary ? t.converting : t.summarizing}
                  submitVariant="secondary"
                  className="mt-2"
                >
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="recordingId" value={c.id} />
                </ActionForm>
              ) : null}
            </Td>
            {canDelete ? (
              <Td>
                <ActionForm action={deleteCallAction} inline submitLabel={t.deleteCall} submitVariant="ghost" confirm={t.deleteCallConfirm}>
                  <input type="hidden" name="recordingId" value={c.id} />
                </ActionForm>
              </Td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function CallCountry({ phone, locale }: { phone: string; locale: Locale }) {
  const code = phoneCountry(phone);
  if (!code) return null;
  return (
    <div className="mt-0.5 text-xs text-zinc-600">
      <span aria-hidden className="me-1">
        {countryFlag(code)}
      </span>
      {countryName(code, locale)}
    </div>
  );
}

/** The call as a chat: the agent's turns on one side in navy, the client's on the other. */
function Conversation({ turns, agent, client }: { turns: CallTurn[]; agent: string; client: string }) {
  return (
    <ol className="mt-2 space-y-1.5 rounded-xl bg-zinc-50 p-3">
      {turns.map((turn, i) => {
        const isAgent = turn.who === "agent";
        const first = turns[i - 1]?.who !== turn.who;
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
              {turn.text}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
