import { shareDocumentAction } from "@/actions/portal";
import { deleteDocumentAction, uploadDocumentAction } from "@/actions/records";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, DateField, FileField, SelectField } from "@/components/form";
import { Icon } from "@/components/icons";
import { Badge, Card, Empty } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { formatDay, formatDateTime } from "@/lib/format";
import { listDocuments, type DocumentOwnerType, type DocumentType } from "@/lib/services/documents";

export async function DocumentsCard({
  ownerType,
  ownerId,
  m,
  locale,
  canUpload,
  showSensitive = true,
  canShare = false,
  types,
}: {
  ownerType: DocumentOwnerType;
  ownerId: string;
  m: Messages;
  locale: Locale;
  canUpload: boolean;
  /** False hides ID scans and other sensitive files (the user can open the record but not change it). */
  showSensitive?: boolean;
  /** Show the "shared with client" switch (investor portal) on files that aren't sensitive. */
  canShare?: boolean;
  /** Document types offered in the upload form. */
  types: DocumentType[];
}) {
  const docs = (await listDocuments(ownerType, ownerId)).filter((d) => showSensitive || !d.isSensitive);
  return (
    <Card
      title={m.documents.title}
      actions={
        canUpload ? (
          <FormDrawer label={m.documents.upload} size="md">
            <ActionForm action={uploadDocumentAction} submitLabel={m.common.upload}>
              <input type="hidden" name="ownerType" value={ownerType} />
              <input type="hidden" name="ownerId" value={ownerId} />
              <SelectField name="docType" label={m.documents.docType} options={types.map((t) => ({ value: t, label: m.documents.types[t] }))} />
              <DateField name="expiryDate" label={m.documents.expiryDate} />
              <FileField name="file" label={m.documents.file} required />
              <CheckboxField name="isSensitive" label={m.documents.sensitive} />
            </ActionForm>
          </FormDrawer>
        ) : null
      }
    >
      {docs.length === 0 ? (
        <Empty>{m.documents.none}</Empty>
      ) : (
        <ul className="divide-y divide-zinc-100 text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0 flex-1">
                <a href={`/api/documents/${d.id}`} className="font-medium text-brand-700 hover:underline">
                  {m.documents.types[d.docType as DocumentType] ?? d.docType}
                </a>
                <div className="truncate text-xs text-zinc-500">
                  {d.fileName} · {d.uploadedByName} · {formatDateTime(d.uploadedAt, locale)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {d.expiryDate ? (
                  <span className="text-xs text-zinc-600">
                    {m.common.expires} {formatDay(d.expiryDate, locale)}
                  </span>
                ) : null}
                {d.isSensitive ? <Badge tone="amber">🔒</Badge> : null}
                {d.sharedWithClient ? <Badge tone="green">{m.documents.sharedWithClient}</Badge> : null}
                {canShare && !d.isSensitive ? (
                  <ActionForm action={shareDocumentAction} inline submitVariant="ghost" submitLabel={d.sharedWithClient ? m.documents.unshare : m.documents.share}>
                    <input type="hidden" name="documentId" value={d.id} />
                    <input type="hidden" name="shared" value={d.sharedWithClient ? "false" : "true"} />
                  </ActionForm>
                ) : null}
                {canUpload ? (
                  <ActionForm
                    action={deleteDocumentAction}
                    inline
                    submitLabel={m.documents.delete}
                    submitIcon={<Icon name="trash" />}
                    confirm={fmt(m.documents.deleteConfirm, { name: d.fileName })}
                  >
                    <input type="hidden" name="documentId" value={d.id} />
                  </ActionForm>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
