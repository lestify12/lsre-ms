import { notFound } from "next/navigation";
import Link from "next/link";
import type { ReactNode } from "react";
import { setUserActiveAction, updateUserAction } from "@/actions/admin";
import { FormDrawer } from "@/components/drawer";
import { ActionForm } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, buttonClass, Card, ExpiryBadge, NoAccess } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime, formatDay, formatNumber, todayInDubai } from "@/lib/format";
import { getUser, listTiers, userWorkload } from "@/lib/services/admin";
import { listTeams } from "@/lib/services/users";
import { UserFields } from "../user-fields";

/** Roles that work clients directly and need a RERA broker card. */
const RERA_ROLES = new Set(["agent", "sales_manager"]);

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-zinc-500">{label}</dt>
      <dd className="mt-1 text-sm break-words text-zinc-900">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-6 gap-y-4 py-5 first:pt-0 last:pb-0 md:grid-cols-[11rem_1fr]">
      <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

export default async function UserPage({ params }: PageProps<"/[locale]/admin/users/[id]">) {
  const { id } = await params;
  const { locale, m } = await getI18n();
  const a = m.admin;
  const actor = await requirePermission("manageUsers");
  if (!actor) return <NoAccess message={m.common.noAccess} />;
  const u = await getUser(id);
  if (!u) notFound();
  const [teams, tiers, work] = await Promise.all([listTeams(), listTiers(), userWorkload(u.id)]);
  const tier = tiers.find((t) => t.id === u.commissionTierId);
  const team = teams.find((t) => t.id === u.teamId)?.name;
  const initials = u.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const ltr = (v: string | null | undefined) => (v ? <span dir="ltr">{v}</span> : "—");

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-zinc-900 text-base font-semibold text-white sm:size-14 sm:text-lg">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-zinc-900 lg:text-2xl">{u.fullName}</h1>
              {u.isActive ? <Badge tone="green">{a.active}</Badge> : <Badge tone="red">{a.deactivated}</Badge>}
            </div>
            <p className="mt-1 flex flex-wrap gap-x-2 text-sm text-zinc-500">
              <span className="font-medium text-zinc-700">{m.enums.userRole[u.role]}</span>
              {team ? <span>· {team}</span> : null}
              <span className="min-w-0 truncate">
                ·{" "}
                <a href={`mailto:${u.email}`} dir="ltr" className="hover:text-zinc-900 hover:underline">
                  {u.email}
                </a>
              </span>
              {u.phone ? (
                <span>
                  ·{" "}
                  <a href={`tel:${u.phone.replace(/\s/g, "")}`} dir="ltr" className="hover:text-zinc-900 hover:underline">
                    {u.phone}
                  </a>
                </span>
              ) : null}
            </p>
          </div>
        </div>
        <div className="flex gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
          <Link href={`/${locale}/admin/audit?userId=${u.id}`} className={buttonClass("secondary", "sm")}>
            {m.nav.auditLog}
          </Link>
          <FormDrawer label={m.common.edit} variant="primary" title={`${m.common.edit} · ${u.fullName}`} size="xl">
            <ActionForm action={updateUserAction} submitLabel={m.common.save}>
              <input type="hidden" name="userId" value={u.id} />
              <UserFields m={m} teams={teams} tiers={tiers} u={u} />
            </ActionForm>
          </FormDrawer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.common.details}>
            <div className="divide-y divide-zinc-100">
              <Section title={a.contactSection}>
                <Field label={m.common.email}>{ltr(u.email)}</Field>
                <Field label={m.common.phone}>{ltr(u.phone)}</Field>
                <Field label={a.fullNameAr}>{u.fullNameAr ? <span dir="rtl">{u.fullNameAr}</span> : "—"}</Field>
                <Field label={a.languages}>{u.languages.length ? u.languages.join(", ") : "—"}</Field>
                <Field label={a.appLanguage}>{u.locale === "ar" ? "العربية" : "English"}</Field>
              </Section>
              <Section title={a.roleSection}>
                <div className="sm:col-span-2">
                  <Field label={a.role}>
                    <span className="font-medium">{m.enums.userRole[u.role]}</span>
                    <span className="mt-0.5 block text-zinc-500">{a.roleHelp[u.role]}</span>
                  </Field>
                </div>
                <Field label={m.common.team}>{team ?? "—"}</Field>
                <Field label={a.commissionTier}>{tier ? `${tier.name} (${Number(tier.agentSharePct)}%)` : "—"}</Field>
              </Section>
              <Section title={a.reraSection}>
                {RERA_ROLES.has(u.role) || u.brn ? (
                  <>
                    <Field label={a.brn}>{ltr(u.brn)}</Field>
                    <Field label={a.brnExpiry}>
                      <span className="flex flex-wrap items-center gap-2">
                        {u.brnExpiry ? formatDay(u.brnExpiry, locale) : null}
                        <ExpiryBadge
                          expiry={u.brn ? u.brnExpiry : null}
                          today={todayInDubai()}
                          labels={{ expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing }}
                        />
                      </span>
                    </Field>
                  </>
                ) : (
                  <p className="text-sm text-zinc-500 sm:col-span-2">{a.reraNotRequired}</p>
                )}
              </Section>
            </div>
          </Card>
          <DocumentsCard ownerType="user" ownerId={u.id} m={m} locale={locale} canUpload types={["emirates_id", "passport", "visa", "other"]} />
        </div>

        <div className="space-y-6">
          <Card title={a.work}>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-zinc-200 bg-zinc-200">
              {[
                [a.openLeads, work.openLeads],
                [a.activeDeals, work.activeDeals],
              ].map(([label, n]) => (
                <div key={label} className="bg-white p-3">
                  <dt className="text-xs font-medium text-zinc-500">{label}</dt>
                  <dd className="mt-1 text-xl font-semibold text-zinc-900 tabular-nums">{formatNumber(n, locale)}</dd>
                </div>
              ))}
            </dl>
            <dl className="mt-4 space-y-3">
              <Field label={a.lastLeadAssigned}>{formatDateTime(u.lastLeadAssignedAt, locale)}</Field>
              <Field label={a.memberSince}>{formatDay(new Date(u.createdAt).toISOString(), locale)}</Field>
            </dl>
          </Card>

          <Card title={a.access}>
            {u.id === actor.id ? (
              <p className="text-sm text-zinc-600">{a.accessSelf}</p>
            ) : (
              <>
                <p className="mb-3 flex items-start gap-2 text-sm text-zinc-700">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${u.isActive ? "bg-green-500" : "bg-red-500"}`} />
                  {u.isActive
                    ? a.accessActive
                    : a.accessDeactivated.replace("{date}", u.deactivatedAt ? formatDay(new Date(u.deactivatedAt).toISOString(), locale) : "—")}
                </p>
                <p className="mb-3 text-xs text-zinc-500">{u.isActive ? a.deactivateHint : a.reactivateHint}</p>
                <ActionForm
                  action={setUserActiveAction}
                  inline
                  submitLabel={u.isActive ? a.deactivate : a.reactivate}
                  submitVariant={u.isActive ? "danger" : "primary"}
                  confirm={u.isActive ? a.deactivateHint : undefined}
                >
                  <input type="hidden" name="userId" value={u.id} />
                  {!u.isActive ? <input type="hidden" name="isActive" value="on" /> : null}
                </ActionForm>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
