import Link from "next/link";
import { addHolidayAction, createEventAction, deleteEventAction, deleteHolidayAction } from "@/actions/hris";
import { ActionForm, DateField, TextField } from "@/components/form";
import { getDb } from "@/lib/db";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { listEvents, listHolidays } from "@/lib/services/hris";
import { dubaiToday } from "../../calendar";
import { HrDrawer } from "../../hr-drawer";
import { HrIcon } from "../../icons";
import { Avatar, Card, CardTitle, Empty, NoAccess, cx, fmtDate } from "../../ui";

export const metadata = { title: "Holidays / Events" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const tab = (await searchParams).tab === "events" ? "events" : "holidays";
  const canEdit = hrCan(viewer, "manageEmployees");
  const today = dubaiToday();
  const year = Number(today.slice(0, 4));

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex justify-center">
        <div className="flex gap-1 rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-100">
          {(["holidays", "events"] as const).map((t) => (
            <Link
              key={t}
              href={t === "holidays" ? "/holidays" : "/holidays?tab=events"}
              className={cx("flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold", tab === t ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:text-slate-800")}
            >
              <HrIcon name={t === "holidays" ? "party" : "calendar"} className="size-4" />
              {t === "holidays" ? "Holidays" : "Events"}
            </Link>
          ))}
        </div>
      </div>
      {tab === "holidays" ? <Holidays canEdit={canEdit} from={`${year - 1}-01-01`} to={`${year + 1}-12-31`} today={today} /> : <Events canEdit={canEdit} from={`${year - 1}-01-01`} to={`${year + 1}-12-31`} />}
    </div>
  );
}

async function Holidays({ canEdit, from, to, today }: { canEdit: boolean; from: string; to: string; today: string }) {
  const holidays = await listHolidays(from, to);
  const upcoming = holidays.filter((h) => h.day >= today).length;
  return (
    <>
      <Card className="p-5">
        <CardTitle
          aside={
            canEdit ? (
              <HrDrawer label="Add holiday" look="primary" icon={<HrIcon name="plus" className="size-4" />} description="Holidays show on the dashboard calendar and on every employee's attendance for that day." size="md">
                <ActionForm action={addHolidayAction} submitLabel="Add holiday" successMessage="Holiday added">
                  <DateField name="day" label="Date" required />
                  <TextField name="name" label="Holiday name" placeholder="e.g. Eid al-Fitr" required />
                </ActionForm>
              </HrDrawer>
            ) : null
          }
        >
          Holidays <span className="ml-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">{holidays.length}</span>
        </CardTitle>
        {holidays.length === 0 ? (
          <Empty>No holidays added yet.</Empty>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                <th className="py-2 font-semibold">Date</th>
                <th className="py-2 font-semibold">Day</th>
                <th className="py-2 font-semibold">Holiday</th>
                {canEdit ? <th className="py-2 text-right font-semibold">Actions</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {holidays.map((h) => (
                <tr key={h.day} className={h.day < today ? "text-slate-400" : "text-slate-700"}>
                  <td className="py-2.5">{fmtDate(h.day)}</td>
                  <td className="py-2.5">{fmtDate(h.day, { weekday: "short" })}</td>
                  <td className="py-2.5">
                    <span className="inline-flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-violet-500" />
                      {h.name}
                    </span>
                  </td>
                  {canEdit ? (
                    <td className="py-1.5 text-right">
                      <ActionForm action={deleteHolidayAction} inline confirm={`Delete ${h.name}?`} submitLabel="Delete" submitVariant="ghost" className="justify-end">
                        <input type="hidden" name="day" value={h.day} />
                      </ActionForm>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-slate-400">{upcoming} upcoming</p>
      </Card>
    </>
  );
}

async function Events({ canEdit, from, to }: { canEdit: boolean; from: string; to: string }) {
  const [events, people] = await Promise.all([
    listEvents(from, to),
    canEdit
      ? getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("status", "!=", "terminated").orderBy("firstName").execute()
      : Promise.resolve([]),
  ]);
  return (
    <>
      <Card className="p-5">
        <CardTitle
          aside={
            canEdit ? (
              <HrDrawer label="Add event" look="primary" icon={<HrIcon name="plus" className="size-4" />} description="Training days, roadshows and the like: the people attending are counted present on those days." size="md">
                <ActionForm action={createEventAction} submitLabel="Add event" successMessage="Event added">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField name="name" label="Event name" required fieldClassName="sm:col-span-2" />
                    <DateField name="startDay" label="From" required />
                    <DateField name="endDay" label="To" required />
                  </div>
                  <fieldset>
                    <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">Attending</legend>
                    {people.length === 0 ? (
                      <Empty>Add employees first.</Empty>
                    ) : (
                      <div className="hr-scroll grid max-h-[50vh] gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
                        {people.map((p) => (
                          <label key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-slate-50">
                            <input type="checkbox" name="employeeIds" value={p.id} className="size-4 accent-blue-600" />
                            {p.firstName} {p.lastName}
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                </ActionForm>
              </HrDrawer>
            ) : null
          }
        >
          Events <span className="ml-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">{events.length}</span>
        </CardTitle>
        {events.length === 0 ? (
          <Empty>No events yet.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {events.map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="grid size-9 place-items-center rounded-xl bg-sky-50 text-sky-600">
                  <HrIcon name="calendar" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-slate-800">{ev.name}</span>
                  <span className="block text-xs text-slate-400">
                    {ev.startDay === ev.endDay ? fmtDate(ev.startDay) : `${fmtDate(ev.startDay)} – ${fmtDate(ev.endDay)}`} · {ev.attendees.length} attending
                  </span>
                </span>
                <span className="flex -space-x-2">
                  {ev.attendees.slice(0, 6).map((a) => (
                    <span key={a.id} className="rounded-full ring-2 ring-white" title={`${a.firstName} ${a.lastName}`}>
                      <Avatar first={a.firstName} last={a.lastName} color={a.avatarColor} size="sm" />
                    </span>
                  ))}
                </span>
                {canEdit ? (
                  <ActionForm action={deleteEventAction} inline confirm={`Delete ${ev.name}?`} submitLabel="Delete" submitVariant="ghost">
                    <input type="hidden" name="id" value={ev.id} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
