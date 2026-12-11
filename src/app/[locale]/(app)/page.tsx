import { PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";

export default async function DashboardPage() {
  const user = await requireUser();
  const { m } = await getI18n();
  return <PageHeader title={m.dashboard.title} subtitle={fmt(m.dashboard.greeting, { name: user.fullName })} />;
}
