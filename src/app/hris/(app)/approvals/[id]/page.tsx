import Link from "next/link";
import { notFound } from "next/navigation";
import { decideLeaveAction, deleteLeaveAction, updateRecordedLeaveAction } from "@/actions/hris-leave";
import { ActionForm } from "@/components/form";
import { DomainError } from "@/lib/errors";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { employeeBalances, getLeave, holidaysAround, listLeaveTypes } from "@/lib/services/hris-leave";
import { getDb } from "@/lib/db";
import { dubaiToday } from "../../../calendar";
import { HrDrawer } from "../../../hr-drawer";
import { HrIcon } from "../../../icons";
import { LeaveFields } from "../../../leave-fields";
import { BalanceCards, LeaveStatusPill, LeaveTypeTag, PersonCell, dateRange } from "../../../leave-ui";
import { Card, CardTitle, NoAccess, fmtDate } from "../../../ui";

export const metadata = { title: "Leave request" };

export default async function LeaveDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let r: Awaited<ReturnType<typeof getLeave>>;
  try {
    r = await getLeave(viewer, id);
  } catch (err) {
    if (err instanceof DomainError) notFound();
    throw err;
  }
  const today = dubaiToday();
  const [bal, types, holidays] = await Promise.all([
    employeeBalances(getDb(), r.employeeId, r.hireDate, Number(r.startDate.slice(0, 4))),
    listLeaveTypes(),
    holidaysAround(today),
  ]);
  const own = r.userId === viewer.id;
  const canDecide = r.status === "pending" && hrCan(viewer, "approveLeave") && !own;
  const canEdit = r.recordedByHr && hrCan(viewer, "editAttendance");
  const canDelete = r.status !== "pending" && hrCan(viewer, "editAttendance");

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/approvals" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
        <HrIcon name="arrowLeft" className="size-4" />
        Back to approvals
      </Link>

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <PersonCell first={r.firstName} last={r.lastName} color={r.avatarColor} sub={[r.employeeNo, r.departmentName].filter(Boolean).join(" · ")} href={`/employees/${r.employeeId}`} />
          <LeaveStatusPill status={r.status} />
        </div>
        <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-5 text-[13px] sm:grid-cols-4">
          <div>
            <dt className="text-[11px] text-slate-400">Type</dt>
            <dd className="mt-1">
              <LeaveTypeTag name={r.typeName} color={r.typeColor} />
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11px] text-slate-400">Dates</dt>
            <dd className="mt-1 font-medium text-slate-800">{dateRange(r.startDate, r.endDate)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-400">Working days</dt>
            <dd className="mt-1 text-lg font-bold text-slate-900">{Number(r.days)}</dd>
          </div>
        </dl>
        {r.reason ? <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-700">{r.reason}</p> : null}
        <p className="mt-4 text-[11px] text-slate-400">
          {r.recordedByHr ? "Recorded by HR" : `Asked ${fmtDate(r.createdAt.toISOString())}`}
          {r.decidedAt && !r.recordedByHr && r.status !== "cancelled" ? ` · Decided by ${r.decidedByName ?? "HR"} on ${fmtDate(r.decidedAt.toISOString())}` : ""}
          {r.decisionNote ? ` · “${r.decisionNote}”` : ""}
        </p>
      </Card>

      <Card className="p-5">
        <CardTitle icon="wallet">
          {r.firstName}&apos;s balance, {r.startDate.slice(0, 4)}
        </CardTitle>
        <BalanceCards balances={bal} compact />
        {r.status === "pending" && r.paid ? <p className="mt-3 text-[11px] text-slate-400">This request&apos;s days are already counted as waiting.</p> : null}
      </Card>

      {canDecide ? (
        <Card className="p-5">
          <CardTitle icon="check">Decision</CardTitle>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["approved", "Confirm", "Approved as asked.", "primary"],
                ["unpaid", "Approve as unpaid", "Taken off their salary; doesn't use their balance.", "secondary"],
                ["rejected", "Reject", "Their days go back to the balance.", "danger"],
              ] as const
            ).map(([decision, label, hint, variant]) => (
              <div key={decision} className="rounded-xl border border-slate-100 p-4">
                <ActionForm action={decideLeaveAction} submitLabel={label} submitVariant={variant} confirm={`${label}: ${r.firstName}, ${dateRange(r.startDate, r.endDate)}?`}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="decision" value={decision} />
                  <p className="text-[11px] text-slate-500">{hint}</p>
                  <input name="note" maxLength={500} placeholder="Note (optional)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] focus:border-blue-600 focus:outline-none" />
                </ActionForm>
              </div>
            ))}
          </div>
        </Card>
      ) : r.status === "pending" && own ? (
        <Card className="p-5 text-[13px] text-slate-500">This is your own request: another HR person or the IT Head decides it.</Card>
      ) : null}

      {canEdit || canDelete ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEdit ? (
            <HrDrawer label="Change recorded leave" icon={<HrIcon name="pencil" className="size-4" />} size="md">
              <ActionForm action={updateRecordedLeaveAction} submitLabel="Save changes">
                <input type="hidden" name="id" value={r.id} />
                <LeaveFields
                  types={types.map((t) => ({ code: t.code, name: t.name, color: t.color, paid: t.paid, available: null, entitlement: Number(t.days) }))}
                  holidays={holidays}
                  defaults={{ typeCode: r.typeCode, startDate: r.startDate, endDate: r.endDate, reason: r.reason }}
                />
              </ActionForm>
            </HrDrawer>
          ) : null}
          {canDelete ? (
            <ActionForm action={deleteLeaveAction} submitLabel="Delete this leave" submitVariant="ghost" confirm="Delete this leave? Its days go back to the balance.">
              <input type="hidden" name="id" value={r.id} />
            </ActionForm>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
