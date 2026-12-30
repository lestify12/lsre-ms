import Link from "next/link";
import { notFound } from "next/navigation";
import type { HrViewer } from "@/lib/hris/access";
import { hrCan, yearsOfService } from "@/lib/hris/rules";
import { DomainError } from "@/lib/errors";
import { getEmployeeProfile } from "@/lib/services/hris";
import { leaveSummary } from "@/lib/services/hris-leave";
import { setOpeningAction } from "@/actions/hris-leave";
import { ActionForm } from "@/components/form";
import { dubaiToday } from "./calendar";
import { AssetsCard } from "./asset-ui";
import { DocumentsCard, SignatureCard } from "./documents-ui";
import { BalanceCards, LeaveStatusPill, LeaveTypeTag, dateRange } from "./leave-ui";
import { HrIcon, type HrIconName } from "./icons";
import { Avatar, Card, CardTitle, DeptPill, NoAccess, RolePill, StatusPill, aed, fmtDate, secondaryButton } from "./ui";

/** The profile page, also shown at /me for the signed-in person's own record. */
export async function Profile({ viewer, id }: { viewer: HrViewer; id: string }) {
  let e: Awaited<ReturnType<typeof getEmployeeProfile>>;
  try {
    e = await getEmployeeProfile(viewer, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "not_found") notFound();
    if (err instanceof DomainError && err.code === "forbidden") return <NoAccess />;
    throw err;
  }
  const gross = e.baseSalary === null ? null : Number(e.baseSalary) + Number(e.housingAllowance) + Number(e.otherAllowance);
  const service = yearsOfService(e.hireDate);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {e.own ? <span /> : (
          <Link href="/employees" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
            <HrIcon name="arrowLeft" className="size-4" />
            Back to employees
          </Link>
        )}
        {hrCan(viewer, "manageEmployees") ? (
          <Link href={`/employees/${e.id}/edit`} className={secondaryButton}>
            <HrIcon name="pencil" className="size-4" />
            Edit
          </Link>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="space-y-4">
          <Card className="p-6">
            <div className="flex flex-col items-center text-center">
              <Avatar first={e.firstName} last={e.lastName} color={e.avatarColor} size="xl" />
              <p className="mt-3 text-lg font-bold text-slate-900">
                {e.firstName} {e.lastName}
              </p>
              <p className="text-[13px] text-slate-500">{[e.jobTitle, e.departmentName].filter(Boolean).join(" · ") || "—"}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">{e.employeeNo}</span>
                <StatusPill status={e.effectiveStatus} />
              </div>
            </div>
            <dl className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-[13px]">
              <Row label="Hire date" value={fmtDate(e.hireDate)} />
              <Row label="Service" value={e.hireDate ? `${service.toFixed(1)} years` : "—"} />
              <Row label="Department" value={<DeptPill name={e.departmentName} color={e.departmentColor} />} />
              <Row label="Manager" value={e.managerName ?? "—"} />
              <Row label="HRIS access" value={<RolePill role={e.crmRole === "admin" ? "it_head" : e.hrRole} />} />
            </dl>
          </Card>

          <Card className="p-5">
            <CardTitle>Personal Info</CardTitle>
            <div className="space-y-3">
              <Info icon="cake" label="Date of birth" value={fmtDate(e.dateOfBirth)} />
              <Info icon="mail" label="Email" value={e.email ?? "—"} />
              <Info icon="phone" label="Phone" value={e.phone ?? "—"} />
              <Info icon="fingerprint" label="Attendance machine ID" value={e.deviceUserId ?? "—"} />
            </div>
          </Card>

          {e.reports.length ? (
            <Card className="p-5">
              <CardTitle icon="users">Direct reports ({e.reports.length})</CardTitle>
              <div className="space-y-1">
                {e.reports.map((r) => (
                  <Link key={r.id} href={`/employees/${r.id}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-slate-50">
                    <Avatar first={r.firstName} last={r.lastName} color={r.avatarColor} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-slate-800">
                        {r.firstName} {r.lastName}
                      </span>
                      <span className="block truncate text-[11px] text-slate-400">{r.jobTitle ?? ""}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}
        </div>

        <div className="grid content-start gap-4 xl:grid-cols-2">
          {gross !== null ? (
            <Card className="p-5">
              <CardTitle icon="wallet">Compensation</CardTitle>
              <dl className="space-y-2.5 text-[13px]">
                <Row label="Basic salary" value={aed(e.baseSalary)} />
                <Row label="Housing allowance" value={aed(e.housingAllowance)} />
                <Row label="Other allowance" value={aed(e.otherAllowance)} />
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                  <dt className="font-semibold text-slate-700">Gross salary / month</dt>
                  <dd className="text-base font-bold text-slate-900">{aed(gross)}</dd>
                </div>
                <Row label="Payroll" value={e.inPayroll ? "Included" : "Not included"} />
              </dl>
            </Card>
          ) : null}

          <Card className="p-5">
            <CardTitle icon="link">Sign-in</CardTitle>
            {e.userId ? (
              <dl className="space-y-2.5 text-[13px]">
                <Row label="Account" value={e.accountEmail ?? "—"} />
                <Row label="Uses" value={e.crmRole === "staff" ? "HRIS only" : "CRM and HRIS"} />
                <Row label="Status" value={e.accountActive ? "Active" : "Turned off"} />
              </dl>
            ) : (
              <p className="text-[13px] text-slate-500">
                No sign-in yet.{" "}
                {hrCan(viewer, "manageAccounts") ? (
                  <Link href="/settings" className="font-medium text-blue-700 underline">
                    Give access in Settings
                  </Link>
                ) : (
                  "An administrator can give access in Settings."
                )}
              </p>
            )}
          </Card>

          <LeaveCard viewer={viewer} employeeId={e.id} own={e.own} />
          {e.own || hrCan(viewer, "manageEmployees") ? (
            <>
              <DocumentsCard viewer={viewer} employeeId={e.id} />
              <SignatureCard viewer={viewer} employeeId={e.id} own={e.own} />
            </>
          ) : null}
          {e.own || hrCan(viewer, "manageAssets") || hrCan(viewer, "manageEmployees") ? (
            <AssetsCard viewer={viewer} employeeId={e.id} terminated={e.status === "terminated"} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

async function LeaveCard({ viewer, employeeId, own }: { viewer: HrViewer; employeeId: string; own: boolean }) {
  const year = Number(dubaiToday().slice(0, 4));
  const { balances, requests } = await leaveSummary(employeeId, year);
  const recent = requests.slice(0, 5);
  const canSetOpening = hrCan(viewer, "editAttendance");
  return (
    <Card className="p-5 xl:col-span-2">
      <CardTitle
        icon="calendar"
        aside={
          <Link href={own ? "/requests" : `/approvals?status=all&q=${encodeURIComponent(requests[0] ? `${requests[0].firstName} ${requests[0].lastName}` : "")}`} className="text-[13px] font-semibold text-blue-700 hover:underline">
            {own ? "Request leave" : "All leave"}
          </Link>
        }
      >
        Leave {year}
      </CardTitle>
      <BalanceCards balances={balances} compact />
      {recent.length ? (
        <ul className="mt-4 divide-y divide-slate-100 text-[13px]">
          {recent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <LeaveTypeTag name={r.typeName} color={r.typeColor} />
              <span className="text-slate-600">{dateRange(r.startDate, r.endDate)}</span>
              <span className="font-semibold text-slate-800">{Number(r.days)} d</span>
              <LeaveStatusPill status={r.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[13px] text-slate-400">No leave yet this year.</p>
      )}
      {canSetOpening ? (
        <details className="mt-4 rounded-xl bg-slate-50 px-4 py-3">
          <summary className="cursor-pointer text-[13px] font-medium text-slate-600">Days taken in {year} before the HRIS</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {balances
              .filter((b) => b.paid)
              .map((b) => (
                <ActionForm key={b.code} action={setOpeningAction} inline submitLabel="Save" submitVariant="secondary">
                  <input type="hidden" name="employeeId" value={employeeId} />
                  <input type="hidden" name="typeCode" value={b.code} />
                  <input type="hidden" name="year" value={year} />
                  <label className="min-w-0 flex-1 text-[11px] text-slate-500">
                    {b.name}
                    <input name="used" inputMode="decimal" placeholder="0" className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px]" />
                  </label>
                </ActionForm>
              ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">Counts as used on top of leave recorded here. Saving replaces the earlier figure.</p>
        </details>
      ) : null}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-400">{label}</dt>
      <dd className="truncate text-right font-medium text-slate-700">{value}</dd>
    </div>
  );
}

function Info({ icon, label, value }: { icon: HrIconName; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-50 text-slate-400">
        <HrIcon name={icon} className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] text-slate-400">{label}</span>
        <span className="block truncate text-[13px] font-medium text-slate-800">{value}</span>
      </span>
    </div>
  );
}
