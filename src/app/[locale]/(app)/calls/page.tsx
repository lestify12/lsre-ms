import { CallsTable } from "@/components/calls-table";
import { Card, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { listCalls } from "@/lib/services/calls";

// Per-user data with no route params: render on request (the (app) loading screen shows meanwhile).
export const instant = false;

export default async function CallsPage() {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const calls = await listCalls(user);
  const seesAll = user.role === "admin" || user.role === "management";
  const seesTeam = user.role === "sales_manager";
  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          user.role === "admin" ? (
            <LinkButton href={`/${locale}/calls/phones`} variant="secondary">
              {t.managePhones}
            </LinkButton>
          ) : null
        }
      />
      <Card title={seesAll ? t.recentAll : seesTeam ? t.recentTeam : t.recent}>
        <CallsTable calls={calls} locale={locale} m={m} showAgent={seesAll || seesTeam} canDelete={user.role === "admin"} />
      </Card>
    </>
  );
}
