import { completeActivityAction, logActivityAction } from "@/actions/records";
import { ActionForm, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, Empty } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { formatDateTime } from "@/lib/format";
import { listActivities, type ActivityTarget } from "@/lib/services/activities";

export async function ActivityCard({
  target,
  m,
  locale,
  canLog = true,
  whatsappPhone,
}: {
  target: ActivityTarget;
  m: Messages;
  locale: Locale;
  canLog?: boolean;
  /** The client's WhatsApp number: shows a chat link and a quick way to record the conversation. */
  whatsappPhone?: string | null;
}) {
  const waDigits = whatsappPhone?.replace(/\D/g, "");
  const hidden = (
    <>
      {target.contactId ? <input type="hidden" name="contactId" value={target.contactId} /> : null}
      {target.leadId ? <input type="hidden" name="leadId" value={target.leadId} /> : null}
      {target.dealId ? <input type="hidden" name="dealId" value={target.dealId} /> : null}
      {target.listingId ? <input type="hidden" name="listingId" value={target.listingId} /> : null}
    </>
  );
  const activities = await listActivities(target);
  const types = ["call", "whatsapp", "email", "meeting", "viewing", "note", "task"] as const;
  return (
    <Card title={m.activities.title}>
      {canLog && waDigits && waDigits.length >= 7 ? (
        <details className="mb-4 rounded-md border border-emerald-200 bg-emerald-50/50 p-3">
          <summary className="cursor-pointer text-sm font-medium text-emerald-800">{m.activities.whatsappTitle}</summary>
          <div className="mt-3 space-y-3">
            <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer" className="inline-block rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
              {m.activities.openWhatsapp} <span dir="ltr">+{waDigits}</span>
            </a>
            <ActionForm action={logActivityAction} submitLabel={m.activities.logWhatsapp} resetOnSuccess>
              {hidden}
              <input type="hidden" name="type" value="whatsapp" />
              <input type="hidden" name="subject" value="WhatsApp" />
              <TextAreaField name="body" label={m.activities.whatsappSummary} rows={2} required />
            </ActionForm>
            <p className="text-xs text-slate-500">{m.activities.whatsappHint}</p>
          </div>
        </details>
      ) : null}
      {canLog ? (
        <ActionForm action={logActivityAction} submitLabel={m.activities.log} resetOnSuccess className="mb-4 space-y-3 border-b border-slate-100 pb-4">
          {hidden}
          <div className="grid grid-cols-2 gap-3">
            <SelectField name="type" label={m.common.type} options={types.map((t) => ({ value: t, label: m.enums.activityType[t] }))} defaultValue="call" />
            <TextField name="dueAt" type="datetime-local" label={m.activities.dueAt} />
          </div>
          <TextField name="subject" label={m.activities.subject} />
          <TextAreaField name="body" label={m.activities.body} rows={2} />
        </ActionForm>
      ) : null}
      {activities.length === 0 ? (
        <Empty>{m.activities.none}</Empty>
      ) : (
        <ol className="space-y-3">
          {activities.map((a) => (
            <li key={a.id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.type === "task" && !a.completedAt ? "amber" : "gray"}>{m.enums.activityType[a.type]}</Badge>
                <span className="font-medium text-slate-900">{a.subject}</span>
              </div>
              {a.body ? <p className="mt-1 whitespace-pre-wrap text-slate-700">{a.body}</p> : null}
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>
                  {a.userName} · {formatDateTime(a.createdAt, locale)}
                </span>
                {a.dueAt ? (
                  <span>
                    {m.activities.dueAt}: {formatDateTime(a.dueAt, locale)}
                  </span>
                ) : null}
                {a.type === "task" && !a.completedAt ? (
                  <ActionForm action={completeActivityAction} submitLabel={m.activities.complete} submitVariant="ghost" inline>
                    <input type="hidden" name="activityId" value={a.id} />
                  </ActionForm>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
