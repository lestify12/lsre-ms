import { cancelLeaveAction, submitLeaveAction } from "@/actions/hris-leave";
import { ActionForm } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { holidaysAround, leaveSummary } from "@/lib/services/hris-leave";
import { dubaiToday } from "../../calendar";
import { HrDrawer } from "../../hr-drawer";
import { HrIcon } from "../../icons";
import { LeaveFields } from "../../leave-fields";
import { BalanceCards, LeaveStatusPill, LeaveTypeTag, dateRange } from "../../leave-ui";
import { Card, CardTitle, Empty, fmtDate } from "../../ui";

export const metadata = { title: "Requests" };

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!viewer.employeeId) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <p className="text-lg font-semibold text-slate-900">No staff record yet</p>
        <p className="mt-1 text-sm text-slate-500">Leave requests need a staff record. Ask HR to add you.</p>
      </Card>
    );
  }
  const today = dubaiToday();
  const [summary, holidays] = await Promise.all([leaveSummary(viewer.employeeId, Number(today.slice(0, 4))), holidaysAround(today)]);
  const openForm = (await searchParams).new === "1";
  const types = summary.balances.map((b) => ({ code: b.code, name: b.name, color: b.color, paid: b.paid, available: b.available, entitlement: b.entitlement }));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] font-semibold tracking-[0.12em] text-slate-400 uppercase">My leave balance · {today.slice(0, 4)}</p>
        <HrDrawer label="Request leave" look="primary" icon={<HrIcon name="plus" className="size-4" />} description="Goes to HR for a decision. Days count Monday to Saturday." size="md" defaultOpen={openForm}>
          <ActionForm action={submitLeaveAction} submitLabel="Send request" pendingLabel="Sending…" successMessage="Sent to HR">
            <LeaveFields types={types} holidays={holidays} />
          </ActionForm>
        </HrDrawer>
      </div>
      <BalanceCards balances={summary.balances} />
      <div>
        <Card className="p-5">
          <CardTitle icon="requests" aside={<span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">{summary.requests.length}</span>}>
            My leave requests
          </CardTitle>
          {summary.requests.length === 0 ? (
            <Empty>No leave requests yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                    <th className="py-2 font-semibold">Type</th>
                    <th className="py-2 font-semibold">Dates</th>
                    <th className="py-2 font-semibold">Days</th>
                    <th className="py-2 font-semibold">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.requests.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="py-3">
                        <LeaveTypeTag name={r.typeName} color={r.typeColor} />
                        {r.reason ? <p className="mt-0.5 max-w-56 truncate text-[11px] text-slate-400">{r.reason}</p> : null}
                      </td>
                      <td className="py-3 text-slate-700">{dateRange(r.startDate, r.endDate)}</td>
                      <td className="py-3 font-semibold text-slate-800">{Number(r.days)}</td>
                      <td className="py-3">
                        <LeaveStatusPill status={r.status} />
                        {r.decidedAt && r.status !== "cancelled" ? (
                          <p className="mt-1 text-[11px] text-slate-400">
                            {r.recordedByHr ? "Recorded by HR" : `by ${r.decidedByName ?? "HR"}`} · {fmtDate(r.decidedAt.toISOString())}
                          </p>
                        ) : null}
                        {r.decisionNote ? <p className="mt-0.5 max-w-56 text-[11px] text-slate-500">“{r.decisionNote}”</p> : null}
                      </td>
                      <td className="py-3 text-right">
                        {r.status === "pending" ? (
                          <ActionForm action={cancelLeaveAction} submitLabel="Cancel" submitVariant="ghost" confirm="Cancel this leave request?" pendingLabel="…">
                            <input type="hidden" name="id" value={r.id} />
                          </ActionForm>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
            <HrIcon name="calendar" className="size-3.5" />
            Annual leave starts after a year of service and Biennial after two; they share one allowance. Sick leave starts after probation.
          </p>
        </Card>
      </div>
    </div>
  );
}
