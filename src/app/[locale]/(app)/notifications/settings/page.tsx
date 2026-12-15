import Link from "next/link";
import { saveNotificationSettingsAction } from "@/actions/notifications";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField } from "@/components/form";
import { PushToggle } from "@/components/push-toggle";
import { Alert, Card, DescriptionList, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { notificationSettings, vapidPublicKey } from "@/lib/notifications";

export default async function NotificationSettingsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const t = m.notifications;
  const settings = await notificationSettings(user.id);
  const publicKey = await vapidPublicKey();
  return (
    <>
      <PageHeader
        title={t.settingsTitle}
        subtitle={t.settingsSubtitle}
        actions={
          <Link href={`/${locale}/notifications`} className="text-sm font-medium text-brand-700 hover:underline">
            ← {t.title}
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card
            title={t.whatToSend}
            actions={
              <FormDrawer label={m.common.edit} title={t.whatToSend} description={t.settingsSubtitle}>
                <ActionForm action={saveNotificationSettingsAction} submitLabel={t.save}>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-zinc-500">
                        <th className="py-2 text-start font-medium">{t.kind}</th>
                        <th className="w-20 py-2 text-center font-medium">{t.inApp}</th>
                        <th className="w-20 py-2 text-center font-medium">{t.email}</th>
                        <th className="w-20 py-2 text-center font-medium">{t.push}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {settings.kinds.map((k) => (
                        <tr key={k.kind} className="border-t border-zinc-100">
                          <td className="py-2.5 pe-2">
                            <div className="font-medium text-zinc-900">{t.kinds[k.kind]}</div>
                            <div className="text-xs text-zinc-500">{t.kindHints[k.kind]}</div>
                          </td>
                          <td className="text-center text-zinc-500" aria-label={t.always}>
                            ✓
                          </td>
                          <td className="text-center">
                            <input
                              type="checkbox"
                              name={`email_${k.kind}`}
                              defaultChecked={k.email}
                              aria-label={`${t.email}: ${t.kinds[k.kind]}`}
                              className="size-5 rounded border-zinc-300 text-brand-700"
                            />
                          </td>
                          <td className="text-center">
                            <input
                              type="checkbox"
                              name={`push_${k.kind}`}
                              defaultChecked={k.push}
                              aria-label={`${t.push}: ${t.kinds[k.kind]}`}
                              className="size-5 rounded border-zinc-300 text-brand-700"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <SelectField
                    name="locale"
                    label={t.language}
                    defaultValue={settings.locale}
                    options={[
                      { value: "en", label: "English" },
                      { value: "ar", label: "العربية" },
                    ]}
                  />
                </ActionForm>
              </FormDrawer>
            }
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-zinc-500">
                  <th className="py-2 text-start font-medium">{t.kind}</th>
                  <th className="w-20 py-2 text-center font-medium">{t.inApp}</th>
                  <th className="w-20 py-2 text-center font-medium">{t.email}</th>
                  <th className="w-20 py-2 text-center font-medium">{t.push}</th>
                </tr>
              </thead>
              <tbody>
                {settings.kinds.map((k) => (
                  <tr key={k.kind} className="border-t border-zinc-100">
                    <td className="py-2.5 pe-2">
                      <div className="font-medium text-zinc-900">{t.kinds[k.kind]}</div>
                      <div className="text-xs text-zinc-500">{t.kindHints[k.kind]}</div>
                    </td>
                    <td className="text-center text-zinc-500" aria-label={t.always}>
                      ✓
                    </td>
                    <td className="text-center" aria-label={`${t.email}: ${k.email ? m.common.yes : m.common.no}`}>
                      {k.email ? <span className="text-emerald-700">✓</span> : <span className="text-zinc-300">—</span>}
                    </td>
                    <td className="text-center" aria-label={`${t.push}: ${k.push ? m.common.yes : m.common.no}`}>
                      {k.push ? <span className="text-emerald-700">✓</span> : <span className="text-zinc-300">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 border-t border-zinc-100 pt-3">
              <DescriptionList items={[{ label: t.language, value: settings.locale === "ar" ? "العربية" : "English" }]} />
            </div>
          </Card>
        </div>
        <Card title={t.thisDevice}>
          {publicKey ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">{t.thisDeviceHint}</p>
              <PushToggle publicKey={publicKey} />
              <p className="text-xs text-zinc-500">{fmt(t.devices, { n: settings.devices })}</p>
            </div>
          ) : (
            <Alert tone="amber">{t.pushNotConfigured}</Alert>
          )}
        </Card>
      </div>
    </>
  );
}
