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
}: {
  target: ActivityTarget;
  m: Messages;
  locale: Locale;
  canLog?: boolean;
}) {
  const activities = await listActivities(target);
  const types = ["call", "whatsapp", "email", "meeting", "viewing", "note", "task"] as const;
  return (
    <Card title={m.activities.title}>
      {canLog ? (
        <ActionForm action={logActivityAction} submitLabel={m.activities.log} resetOnSuccess className="mb-4 space-y-3 border-b border-slate-100 pb-4">
          {target.contactId ? <input type="hidden" name="contactId" value={target.contactId} /> : null}
          {target.leadId ? <input type="hidden" name="leadId" value={target.leadId} /> : null}
          {target.dealId ? <input type="hidden" name="dealId" value={target.dealId} /> : null}
          {target.listingId ? <input type="hidden" name="listingId" value={target.listingId} /> : null}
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
