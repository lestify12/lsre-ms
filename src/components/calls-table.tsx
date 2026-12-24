import Link from "next/link";
import type { Messages } from "@/i18n/en";
import type { Locale } from "@/i18n/config";
import { countryFlag, countryName, phoneCountry } from "@/lib/countries";
import { formatAed, formatDateTime } from "@/lib/format";
import { callAiServices } from "@/lib/services/call-ai";
import type { CallRow } from "@/lib/services/calls";
import { suggestionKey, type CallSuggestion } from "@/lib/services/call-suggestions";
import { applyCallSuggestionAction, deleteCallAction, findCallDetailsAction, summarizeCallAction } from "@/actions/calls";
import { CallConversation, CallTranscript } from "./call-conversation";
import { CallPlayer } from "./call-player";
import { ActionForm } from "./form";
import { Badge, Empty, Table, Td, Th } from "./ui";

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
                  <CallConversation recordingId={c.id} turns={c.conversation} agent={c.agentName} client={c.leadName ?? t.client} />
                  <p className="mt-1.5 text-[11px] text-zinc-400">{t.conversationNote}</p>
                </details>
              ) : c.transcript ? (
                <details className="mt-1 max-w-prose text-xs">
                  <summary className="cursor-pointer text-zinc-500 hover:text-zinc-800">{t.transcript}</summary>
                  <CallTranscript recordingId={c.id} text={c.transcript} en={c.transcriptEn} />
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
              <CallSuggestions call={c} m={m} locale={locale} summariesOn={summariesOn} />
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

/** Under a call: one-click buttons for what the client asked for, or a button to look for it in an older call. */
export function CallSuggestions({ call: c, m, locale, summariesOn }: { call: CallRow; m: Messages; locale: Locale; summariesOn: boolean }) {
  const t = m.calls;
  return (
    <>
      {c.suggestions.length ? (
        <div className="mt-3 max-w-prose rounded-lg border border-brand-100 bg-brand-50/50 px-3.5 py-3">
          <div className="mb-2.5 text-xs font-medium text-zinc-600">{t.suggestTitle}</div>
          <div className="flex flex-wrap items-start gap-2">
            {c.suggestions.map((sg) => (
              <ActionForm
                key={suggestionKey(sg)}
                action={applyCallSuggestionAction}
                inline
                submitVariant="secondary"
                submitLabel={suggestionLabel(sg, m, locale)}
                pendingLabel={t.suggestSaving}
                className="contents"
              >
                <input type="hidden" name="recordingId" value={c.id} />
                <input type="hidden" name="key" value={suggestionKey(sg)} />
              </ActionForm>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-zinc-400">{t.suggestNote}</p>
        </div>
      ) : summariesOn && c.canFindDetails ? (
        <ActionForm
          action={findCallDetailsAction}
          inline
          submitLabel={t.suggestFind}
          pendingLabel={t.suggestFinding}
          submitVariant="ghost"
          className="mt-1"
        >
          <input type="hidden" name="recordingId" value={c.id} />
        </ActionForm>
      ) : null}
    </>
  );
}

/** The button text for one suggestion, e.g. "Budget up to AED 500,000". */
function suggestionLabel(s: CallSuggestion, m: Messages, locale: Locale): string {
  const t = m.calls;
  switch (s.kind) {
    case "budgetMin":
      return t.suggestBudgetMin.replace("{amount}", formatAed(s.amount, locale));
    case "budgetMax":
      return t.suggestBudgetMax.replace("{amount}", formatAed(s.amount, locale));
    case "propertyType":
      return t.suggestAdd.replace("{what}", m.enums.propertyType[s.type]);
    case "bedrooms":
      return s.n === 0 ? t.suggestStudio : t.suggestBedrooms.replace("{n}", String(s.n));
    case "community":
      return t.suggestArea.replace("{area}", s.name);
    case "readiness":
      return s.value === "ready" ? t.suggestReady : t.suggestOffplan;
    case "finance":
      return t.suggestFinance.replace("{what}", m.enums.finance[s.value]);
    case "purpose":
      return t.suggestPurpose.replace("{what}", s.value);
  }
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

