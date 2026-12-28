import { completeActivityAction, logActivityAction } from "@/actions/records";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, Empty } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { formatDateTime } from "@/lib/format";
import { SearchSelectField } from "@/components/search-select";
import { listActivities, viewingListingOptions, type ActivityTarget } from "@/lib/services/activities";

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
  const [activities, listings] = await Promise.all([listActivities(target), canLog && !target.listingId ? viewingListingOptions() : Promise.resolve([])]);
  const types = ["call", "whatsapp", "email", "meeting", "viewing", "note", "task"] as const;
  return (
    <Card
      title={m.activities.title}
      actions={
        canLog ? (
          <div className="flex flex-wrap items-center gap-2">
            {waDigits && waDigits.length >= 7 ? (
              <FormDrawer label={m.activities.whatsappTitle} title={m.activities.logWhatsapp} description={m.activities.whatsappHint} size="md">
                <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer" className="mb-4 inline-block rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
                  {m.activities.openWhatsapp} <span dir="ltr">+{waDigits}</span>
                </a>
                <ActionForm action={logActivityAction} submitLabel={m.activities.logWhatsapp}>
                  {hidden}
                  <input type="hidden" name="type" value="whatsapp" />
                  <input type="hidden" name="subject" value="WhatsApp" />
                  <TextAreaField name="body" label={m.activities.whatsappSummary} rows={4} required />
                </ActionForm>
              </FormDrawer>
            ) : null}
            <FormDrawer label={m.activities.log} size="md">
              <ActionForm action={logActivityAction} submitLabel={m.activities.log}>
                {hidden}
                <SelectField name="type" label={m.common.type} options={types.map((t) => ({ value: t, label: m.enums.activityType[t] }))} defaultValue="call" />
                <TextField name="dueAt" type="datetime-local" label={m.activities.dueAt} />
                {listings.length > 0 ? (
                  <SearchSelectField name="viewingListingId" label={m.activities.viewingListing} hint={m.activities.viewingListingHint} options={listings} placeholder={m.common.searchList} />
                ) : null}
                <TextField name="subject" label={m.activities.subject} />
                <TextAreaField name="body" label={m.activities.body} rows={4} />
              </ActionForm>
            </FormDrawer>
          </div>
        ) : null
      }
    >
      {activities.length === 0 ? (
        <Empty>{m.activities.none}</Empty>
      ) : (
        <ol className="space-y-3">
          {activities.map((a) => (
            <li key={a.id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.type === "task" && !a.completedAt ? "amber" : "gray"}>{m.enums.activityType[a.type]}</Badge>
                <span className="font-medium text-zinc-900">{a.subject}</span>
              </div>
              {a.body ? <p className="mt-1 whitespace-pre-wrap text-zinc-700">{a.body}</p> : null}
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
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
