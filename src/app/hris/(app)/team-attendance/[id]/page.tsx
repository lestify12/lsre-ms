import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteAttendanceEditAction, saveAttendanceEditAction } from "@/actions/hris-attendance";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { DomainError } from "@/lib/errors";
import { requireHrViewer } from "@/lib/hris/access";
import { DAY_STATUS_LABEL, EDIT_STATUSES, EDIT_STATUS_LABEL, hhmm } from "@/lib/hris/attendance";
import { hrCan } from "@/lib/hris/rules";
import { getDb } from "@/lib/db";
import { dubaiNow, employeeMonth } from "@/lib/services/hris-attendance";
import { monthParam } from "../../../calendar";
import { HrIcon } from "../../../icons";
import { PersonCell } from "../../../leave-ui";
import { DayChip, MonthNav, SummaryCards, Timesheet } from "../../../timesheet";
import { Card, CardTitle, NoAccess, fmtDate } from "../../../ui";

export const metadata = { title: "Timesheet" };

export default async function EmployeeTimesheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const { year, month } = monthParam(sp.m);
  const m = `${year}-${String(month).padStart(2, "0")}`;
  let data: Awaited<ReturnType<typeof employeeMonth>>;
  try {
    data = await employeeMonth(viewer, id, year, month);
  } catch (err) {
    if (err instanceof DomainError) notFound();
    throw err;
  }
  const canEdit = hrCan(viewer, "editAttendance");
  const selected = typeof sp.day === "string" ? data.days.find((d) => d.day === sp.day) : undefined;
  const edit = selected?.edited
    ? await getDb().selectFrom("hrAttendanceEdits").selectAll().where("employeeId", "=", id).where("day", "=", selected.day).executeTakeFirst()
    : undefined;
  const now = dubaiNow();
  const p = data.person;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/team-attendance?m=${m}`} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
          <HrIcon name="arrowLeft" className="size-4" />
          Back to team attendance
        </Link>
        <PersonCell first={p.firstName} last={p.lastName} color={p.avatarColor} sub={data.tracked ? `Machine ID ${p.deviceUserId}${p.agent ? " · agent hours" : ""}` : "Not on the machine: counted present"} href={`/employees/${p.id}`} />
      </div>
      <SummaryCards s={data.summary} />
      <div className={canEdit && selected ? "grid gap-4 lg:grid-cols-[1fr_20rem]" : ""}>
        <Card className="p-5">
          <CardTitle icon="calendar" aside={<MonthNav year={year} month={month} href={(x) => `/team-attendance/${id}?m=${x}`} />}>
            Timesheet
          </CardTitle>
          <Timesheet days={data.days} year={year} month={month} today={now.day} dayHref={canEdit ? (day) => `/team-attendance/${id}?m=${m}&day=${day}` : undefined} />
          {canEdit && !selected ? <p className="mt-3 text-[11px] text-slate-400">Click a day to correct it. Corrections always win over the machine.</p> : null}
        </Card>
        {canEdit && selected ? (
          <Card className="h-fit p-5">
            <CardTitle icon="pencil" aside={<Link href={`/team-attendance/${id}?m=${m}`} className="text-[12px] text-slate-400 hover:text-slate-700">Close</Link>}>
              {fmtDate(selected.day, { weekday: "short", month: "short", day: "numeric" })}
            </CardTitle>
            <div className="-mt-2 mb-4 flex items-center gap-2 text-[12px] text-slate-500">
              <DayChip d={selected} />
              {selected.edited ? "Corrected by HR" : DAY_STATUS_LABEL[selected.status] ? "From the machine" : ""}
            </div>
            <ActionForm action={saveAttendanceEditAction} submitLabel="Save">
              <input type="hidden" name="employeeId" value={id} />
              <input type="hidden" name="day" value={selected.day} />
              <SelectField
                name="status"
                label="Status"
                defaultValue={edit?.status ?? (selected.status === "absent" ? "absent" : selected.status === "leave" ? "on_leave" : selected.status === "off" ? "off" : "present")}
                options={EDIT_STATUSES.map((s) => ({ value: s, label: EDIT_STATUS_LABEL[s] }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField name="timeIn" label="Time in" type="time" defaultValue={hhmm(selected.timeIn) ?? ""} />
                <TextField name="timeOut" label="Time out" type="time" defaultValue={hhmm(selected.timeOut) ?? ""} />
              </div>
              <TextField name="note" label="Note" defaultValue={edit?.note ?? ""} placeholder="e.g. Machine down, signed in at reception" />
              <p className="text-[11px] text-slate-400">Times are used only when the status is Present. Approved leave is recorded in Approvals.</p>
            </ActionForm>
            {selected.edited ? (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <ActionForm action={deleteAttendanceEditAction} submitLabel="Undo correction (use the machine)" submitVariant="ghost" confirm="Go back to what the machine recorded for this day?">
                  <input type="hidden" name="employeeId" value={id} />
                  <input type="hidden" name="day" value={selected.day} />
                </ActionForm>
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
