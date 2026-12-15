import { inviteClientAction, revokeClientAction } from "@/actions/portal";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { formatDateTime } from "@/lib/format";
import { portalAccessFor } from "@/lib/services/client-portal";

/** Staff view of a client's investor-portal access: invite (or resend), see last sign-in, revoke. */
export async function PortalAccessCard({
  contactId,
  defaultEmail,
  hasDeal,
  canManage,
  m,
  locale,
}: {
  contactId: string;
  defaultEmail: string | null;
  hasDeal: boolean;
  canManage: boolean;
  m: Messages;
  locale: Locale;
}) {
  const access = await portalAccessFor(contactId);
  const active = access && !access.revokedAt;
  return (
    <Card
      title={m.portal.staffTitle}
      actions={
        canManage && hasDeal ? (
          <FormDrawer label={active ? m.portal.resend : m.portal.invite} variant={active ? "secondary" : "primary"} description={m.portal.staffHint} size="md">
            <ActionForm action={inviteClientAction} submitLabel={active ? m.portal.resend : m.portal.invite} successMessage={m.portal.inviteSent}>
              <input type="hidden" name="contactId" value={contactId} />
              <TextField name="email" type="email" label={m.portal.email} defaultValue={access?.email ?? defaultEmail ?? ""} required />
              <SelectField
                name="locale"
                label={m.portal.language}
                defaultValue={access?.locale ?? locale}
                options={[
                  { value: "en", label: "English" },
                  { value: "ar", label: "العربية" },
                ]}
              />
            </ActionForm>
          </FormDrawer>
        ) : null
      }
    >
      <div className="space-y-3 text-sm">
        {active ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">{m.portal.active}</Badge>
              <span className="text-zinc-700">{access.email}</span>
            </div>
            <div className="text-xs text-zinc-500">
              {m.portal.invitedBy} {access.invitedByName} · {formatDateTime(access.invitedAt, locale)}
              <br />
              {m.portal.lastSignIn}: {access.lastLoginAt ? formatDateTime(access.lastLoginAt, locale) : m.portal.never}
            </div>
          </>
        ) : (
          <p className="text-zinc-600">{access?.revokedAt ? m.portal.revoked : m.portal.notInvited}</p>
        )}
        {canManage && !hasDeal ? <p className="text-xs text-zinc-500">{m.errors.portal_needs_deal}</p> : null}
        {canManage && active ? (
          <ActionForm action={revokeClientAction} submitLabel={m.portal.revoke} submitVariant="ghost" confirm={m.portal.revokeConfirm}>
            <input type="hidden" name="contactId" value={contactId} />
          </ActionForm>
        ) : null}
        <p className="text-xs text-zinc-500">{m.portal.staffHint}</p>
      </div>
    </Card>
  );
}
