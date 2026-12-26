import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addCommissionRuleAction,
  addUnitAction,
  createPaymentPlanAction,
  importUnitsAction,
  setProjectCoverAction,
  togglePaymentPlanAction,
  unitStatusAction,
  updateProjectAction,
  deleteProjectAction,
  setProjectCoverFocusAction,
} from "@/actions/projects";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, DateField, FieldGrid, FileField, NumberField, SelectField, TextAreaField, TextField } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, Card, DescriptionList, Empty, LinkButton, PageHeader, Table, Td, Th, cn } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { InventoryStatus } from "@/lib/db-types";
import { formatAed, formatDateTime, formatDay, formatNumber, formatPct } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listCommunities } from "@/lib/services/locations";
import { commissionTermsFor, coverPosition, getProject, listCommissionRules, listDevelopers, listPaymentPlans, listUnits } from "@/lib/services/projects";
import { todayInDubai } from "@/lib/format";
import { inventoryTone } from "@/lib/tones";
import { ProjectFields } from "../project-fields";
import { CoverFramer } from "./cover-framer";

const MILESTONE_ROWS = 8;

export default async function ProjectPage({ params, searchParams }: PageProps<"/[locale]/projects/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const project = await getProject(id);
  if (!project) notFound();
  const sp = await searchParams;
  const rawStatus = searchParam(sp, "status");
  // Opened from a developer's page: the trail goes back through that developer.
  const fromDeveloper = searchParam(sp, "from") === "developer";
  const status = rawStatus && rawStatus in m.enums.inventoryStatus ? (rawStatus as InventoryStatus) : undefined;
  const canManage = can(user, "manageProjects");
  const canHold = can(user, "manageDeals") || canManage;
  const today = todayInDubai();
  const [units, plans, rules, terms, developers, communities] = await Promise.all([
    listUnits(id, status),
    listPaymentPlans(id),
    listCommissionRules(id),
    commissionTermsFor(id, today),
    canManage ? listDevelopers() : Promise.resolve([]),
    canManage ? listCommunities() : Promise.resolve([]),
  ]);
  const name = locale === "ar" && project.nameAr ? project.nameAr : project.name;
  const base = `/${locale}/projects/${id}`;
  const statusFilters: (InventoryStatus | undefined)[] = [undefined, "available", "on_hold", "reserved", "booked", "sold"];

  return (
    <>
      <PageHeader
        breadcrumbs={
          fromDeveloper
            ? [
                { label: m.developers.title, href: `/${locale}/developers` },
                { label: project.developerName, href: `/${locale}/developers/${project.developerId}` },
                { label: name },
              ]
            : [{ label: m.projects.title, href: `/${locale}/projects` }, { label: name }]
        }
        title={name}
        subtitle={`${project.developerName}${project.communityName ? ` · ${locale === "ar" && project.communityNameAr ? project.communityNameAr : project.communityName}` : ""}`}
        badges={<Badge>{m.enums.projectStatus[project.status]}</Badge>}
        actions={
          <>
            {can(user, "manageSettings") ? (
              <ActionForm
                action={deleteProjectAction}
                inline
                submitLabel={m.projects.deleteProject}
                submitVariant="danger"
                confirm={fmt(m.projects.deleteProjectConfirm, { name: project.name })}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="projectId" value={id} />
              </ActionForm>
            ) : null}
            {canManage ? (
              <FormDrawer label={m.projects.editProject} title={`${m.projects.editProject} · ${name}`} size="xl" variant="secondary">
                <ActionForm action={updateProjectAction} submitLabel={m.common.save}>
                  <input type="hidden" name="projectId" value={id} />
                  <ProjectFields m={m} locale={locale} developers={developers} communities={communities} p={project} />
                </ActionForm>
              </FormDrawer>
            ) : null}
            {can(user, "manageDeals") ? <LinkButton href={`/${locale}/deals/new?type=offplan&projectId=${id}`}>{m.listings.startDeal}</LinkButton> : null}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6 min-w-0">
          <Card
            title={m.projects.units}
            actions={
              canManage ? (
                <div className="flex flex-wrap gap-2">
                  <FormDrawer label={m.projects.importUnits}>
                    <ActionForm action={importUnitsAction} submitLabel={m.projects.importButton}>
                      <input type="hidden" name="projectId" value={id} />
                      <input type="hidden" name="locale" value={locale} />
                      <TextAreaField name="rows" label={m.projects.importHint} rows={12} dir="ltr" placeholder={"A-101\tApartment\t1\t780\t1\tPool\t1,250,000"} />
                    </ActionForm>
                  </FormDrawer>
                  <FormDrawer label={m.projects.addUnit} variant="primary">
                    <ActionForm action={addUnitAction} submitLabel={m.common.add}>
                      <input type="hidden" name="projectId" value={id} />
                      <FieldGrid>
                        <TextField name="unitNumber" label={m.projects.unitNumber} required />
                        <SelectField name="propertyType" label={m.common.type} defaultValue="apartment" options={Object.entries(m.enums.propertyType).map(([value, label]) => ({ value, label }))} />
                        <NumberField name="bedrooms" label={m.listings.bedrooms} hint={m.listings.studioHint} />
                        <NumberField name="sizeSqft" label={m.listings.sizeSqft} />
                        <TextField name="floor" label={m.projects.floor} />
                        <TextField name="view" label={m.listings.view} />
                        <NumberField name="price" label={m.projects.price} required />
                      </FieldGrid>
                    </ActionForm>
                  </FormDrawer>
                </div>
              ) : null
            }
          >
            <nav className="mb-3 flex flex-wrap gap-1 text-sm">
              {statusFilters.map((s) => (
                <Link
                  key={s ?? "all"}
                  href={`${base}?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(fromDeveloper ? { from: "developer" } : {}) })}`}
                  className={cn("rounded-md px-2.5 py-1", s === status ? "bg-brand-50 font-medium text-brand-800" : "text-zinc-600 hover:bg-zinc-100")}
                >
                  {s ? m.enums.inventoryStatus[s] : m.common.all}
                </Link>
              ))}
            </nav>
            {units.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.projects.unitNumber}</Th>
                    <Th>{m.common.type}</Th>
                    <Th>{m.listings.sizeSqft}</Th>
                    <Th>{m.projects.floor}</Th>
                    <Th>{m.projects.price}</Th>
                    <Th>{m.common.status}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => (
                    <tr key={u.id}>
                      <Td className="font-medium" >{u.unitNumber}</Td>
                      <Td>
                        {m.enums.propertyType[u.propertyType]}
                        {u.bedrooms !== null ? ` · ${u.bedrooms === 0 ? m.listings.studio : `${u.bedrooms} ${m.listings.br}`}` : ""}
                      </Td>
                      <Td>{u.sizeSqft ? formatNumber(u.sizeSqft, locale) : "—"}</Td>
                      <Td>{u.floor ?? "—"}{u.view ? <span className="block text-xs text-zinc-500">{u.view}</span> : null}</Td>
                      <Td>{formatAed(u.price, locale)}</Td>
                      <Td>
                        <Badge tone={inventoryTone(u.status)}>{m.enums.inventoryStatus[u.status]}</Badge>
                        {u.status === "on_hold" && u.holdUntil ? (
                          <span className="block text-xs text-zinc-500">{fmt(m.projects.holdUntil, { date: formatDateTime(u.holdUntil, locale) })}</span>
                        ) : null}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1">
                          {u.status === "available" && canHold ? (
                            <ActionForm action={unitStatusAction} submitLabel={m.projects.hold} submitVariant="secondary" inline>
                              <input type="hidden" name="unitId" value={u.id} />
                              <input type="hidden" name="action" value="hold" />
                            </ActionForm>
                          ) : null}
                          {(u.status === "on_hold" || u.status === "withdrawn") && canManage ? (
                            <ActionForm action={unitStatusAction} submitLabel={m.projects.release} submitVariant="secondary" inline>
                              <input type="hidden" name="unitId" value={u.id} />
                              <input type="hidden" name="action" value="release" />
                            </ActionForm>
                          ) : null}
                          {(u.status === "available" || u.status === "on_hold") && canManage ? (
                            <ActionForm action={unitStatusAction} submitLabel={m.projects.withdraw} submitVariant="ghost" inline>
                              <input type="hidden" name="unitId" value={u.id} />
                              <input type="hidden" name="action" value="withdraw" />
                            </ActionForm>
                          ) : null}
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card
            title={m.projects.paymentPlans}
            actions={
              canManage ? (
                <FormDrawer label={m.projects.newPlan} size="xl">
                  <ActionForm action={createPaymentPlanAction} submitLabel={m.common.create}>
                    <input type="hidden" name="projectId" value={id} />
                    <TextField name="name" label={m.projects.planName} required placeholder="60/40" />
                    <p className="text-xs text-zinc-500">{m.projects.milestonesHint}</p>
                    <div className="space-y-2">
                      {Array.from({ length: MILESTONE_ROWS }, (_, i) => (
                        <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                          <input name="mLabel" aria-label={m.projects.label} placeholder={`${m.projects.label} ${i + 1}`} className="h-9 rounded-md border border-zinc-300 px-2 text-sm sm:col-span-2" />
                          <input name="mPercent" aria-label="%" placeholder="%" inputMode="decimal" dir="ltr" className="h-9 rounded-md border border-zinc-300 px-2 text-sm" />
                          <select name="mTrigger" aria-label={m.projects.trigger} defaultValue={i === 0 ? "on_booking" : "months_after_booking"} className="h-9 rounded-md border border-zinc-300 px-1 text-sm">
                            {Object.entries(m.enums.milestoneTrigger).map(([value, label]) => (
                              <option key={value} value={value}>{label}</option>
                            ))}
                          </select>
                          <input name="mMonths" aria-label={m.projects.triggerMonths} placeholder={m.projects.triggerMonths} inputMode="numeric" dir="ltr" className="h-9 rounded-md border border-zinc-300 px-2 text-sm" />
                          <div className="flex gap-1">
                            <input name="mDate" type="date" aria-label={m.projects.triggerDate} className="h-9 min-w-0 flex-1 rounded-md border border-zinc-300 px-1 text-xs" />
                            <input name="mConstruction" aria-label={m.projects.triggerConstructionPct} placeholder={m.projects.constructionShort} inputMode="decimal" dir="ltr" className="h-9 w-14 rounded-md border border-zinc-300 px-1 text-sm" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            {plans.length === 0 ? (
              <Empty>{m.projects.noPlans}</Empty>
            ) : (
              <div className="space-y-4">
                {plans.map((p) => (
                  <div key={p.id} className={cn("rounded-md border border-zinc-200 p-3", !p.isActive && "opacity-60")}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="font-medium text-zinc-900">
                        {p.name} {!p.isActive ? <Badge>{m.projects.inactive}</Badge> : null}
                      </h3>
                      {canManage ? (
                        <ActionForm action={togglePaymentPlanAction} submitLabel={p.isActive ? m.projects.deactivate : m.projects.activate} submitVariant="ghost" inline>
                          <input type="hidden" name="planId" value={p.id} />
                          {!p.isActive ? <input type="hidden" name="isActive" value="on" /> : null}
                        </ActionForm>
                      ) : null}
                    </div>
                    <ol className="space-y-1 text-sm">
                      {p.milestones.map((ms) => (
                        <li key={ms.id} className="flex justify-between gap-2">
                          <span>
                            {ms.seq}. {ms.label}
                            <span className="text-xs text-zinc-500">
                              {" · "}
                              {m.enums.milestoneTrigger[ms.trigger]}
                              {ms.triggerDate ? ` ${formatDay(ms.triggerDate, locale)}` : ""}
                              {ms.triggerMonths !== null ? ` (${ms.triggerMonths})` : ""}
                              {ms.triggerConstructionPct ? ` (${formatPct(ms.triggerConstructionPct, locale)})` : ""}
                            </span>
                          </span>
                          <span className="font-medium">{formatPct(ms.percent, locale)}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card
            title={m.projects.cover}
            actions={
              canManage ? (
                <div className="flex gap-2">
                {project.coverKey ? (
                  <FormDrawer label={m.projects.frameCover} title={m.projects.frameCover} size="lg" variant="secondary">
                    <ActionForm action={setProjectCoverFocusAction} submitLabel={m.common.save}>
                      <input type="hidden" name="projectId" value={id} />
                      <CoverFramer
                        src={`/api/projects/${id}/cover?v=${project.coverKey.slice(-8)}`}
                        x={project.coverFocusX ?? 50}
                        y={project.coverFocusY ?? 100}
                        hint={m.projects.frameCoverHint}
                      />
                    </ActionForm>
                  </FormDrawer>
                ) : null}
                <FormDrawer label={project.coverKey ? m.projects.changeCover : m.projects.addCover} size="md">
                  <ActionForm action={setProjectCoverAction} submitLabel={m.common.upload}>
                    <input type="hidden" name="projectId" value={id} />
                    <FileField name="photo" label={m.projects.cover} accept="image/jpeg,image/png,image/webp" />
                  </ActionForm>
                </FormDrawer>
                </div>
              ) : null
            }
          >
            {project.coverKey ? (
              // eslint-disable-next-line @next/next/no-img-element -- served from our own route
              <img src={`/api/projects/${id}/cover?v=${project.coverKey.slice(-8)}`} alt="" className="aspect-[16/9] w-full rounded-lg object-cover" style={{ objectPosition: coverPosition(project) }} />
            ) : (
              <p className="text-sm text-zinc-500">{m.projects.noCover}</p>
            )}
          </Card>
          <Card
            title={m.common.details}
            actions={
              canManage ? (
                <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${name}`} size="xl">
                  <ActionForm action={updateProjectAction} submitLabel={m.common.save}>
                    <input type="hidden" name="projectId" value={id} />
                    <ProjectFields m={m} locale={locale} developers={developers} communities={communities} p={project} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.projects.reraProjectNumber, value: <span dir="ltr">{project.reraProjectNumber ?? "—"}</span> },
                { label: m.projects.escrowAccount, value: <span dir="ltr">{project.escrowAccountNumber ?? "—"}</span> },
                { label: m.projects.escrowBank, value: project.escrowBank ?? "—" },
                { label: m.projects.startingPrice, value: project.startingPrice ? formatAed(project.startingPrice, locale) : "—" },
                { label: m.projects.constructionPct, value: project.constructionPct ? formatPct(project.constructionPct, locale) : "—" },
                { label: m.projects.launchDate, value: project.launchDate ? formatDay(project.launchDate, locale) : "—" },
                { label: m.projects.expectedHandover, value: project.expectedHandover ? formatDay(project.expectedHandover, locale) : "—" },
              ]}
            />
          </Card>
          <Card
            title={m.projects.commissionRules}
            actions={
              canManage ? (
                <FormDrawer label={m.projects.addCommissionRule}>
                  <ActionForm action={addCommissionRuleAction} submitLabel={m.common.add}>
                    <input type="hidden" name="projectId" value={id} />
                    <FieldGrid>
                      <NumberField name="commissionPct" label={m.projects.commissionPct} required />
                      <NumberField name="eligibilityPct" label={m.projects.eligibilityPct} required />
                      <NumberField name="extraIncentiveAmount" label={m.projects.extraIncentive} />
                      <div />
                      <DateField name="validFrom" label={m.projects.validFrom} required defaultValue={today} />
                      <DateField name="validTo" label={m.projects.validTo} />
                    </FieldGrid>
                    <TextField name="notes" label={m.common.notes} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <p className="mb-3 text-sm text-zinc-700">
              {terms
                ? fmt(m.projects.currentTerms, { pct: formatPct(terms.commissionPct, locale), eligibility: formatPct(terms.eligibilityPct, locale) })
                : m.projects.noTerms}
            </p>
            {rules.length > 0 ? (
              <ul className="mb-3 space-y-1 text-xs text-zinc-600">
                {rules.map((r) => (
                  <li key={r.id}>
                    {formatDay(r.validFrom, locale)} – {r.validTo ? formatDay(r.validTo, locale) : "…"}: {formatPct(r.commissionPct, locale)}
                    {Number(r.extraIncentiveAmount) > 0 ? ` + ${formatAed(r.extraIncentiveAmount, locale)}` : ""} · {m.projects.eligibilityPct} {formatPct(r.eligibilityPct, locale)}
                    {r.notes ? ` · ${r.notes}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          <DocumentsCard ownerType="project" ownerId={id} m={m} locale={locale} canUpload={canManage} types={["price_list", "brochure", "floor_plan", "broker_agreement", "noc", "other"]} />
        </div>
      </div>
    </>
  );
}
