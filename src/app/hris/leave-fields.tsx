"use client";

import { useState } from "react";
import { DatePicker } from "@/components/date-picker";
import { Field, inputClass } from "@/components/form";
import { leaveDays } from "@/lib/hris/leave";
import { cx } from "./ui";

export type TypeOption = { code: string; name: string; color: string; paid: boolean; available: number | null; entitlement: number };

/**
 * Leave type cards, start and end dates and a live count of working days (Monday to Saturday, not holidays).
 * Paid types with nothing left can't be picked.
 */
export function LeaveFields({
  types,
  holidays,
  defaults,
  employees,
}: {
  types: TypeOption[];
  holidays: string[];
  defaults?: { typeCode: string; startDate: string; endDate: string; reason: string | null };
  /** HR recording leave for someone: pick the person first (balances shown are then the viewer's choice's). */
  employees?: { id: string; name: string }[];
}) {
  const first = defaults?.typeCode ?? (employees ? types[0]?.code : types.find((t) => !t.paid || (t.available ?? 0) > 0)?.code) ?? "";
  const [type, setType] = useState(first);
  const [start, setStart] = useState(defaults?.startDate ?? "");
  const [end, setEnd] = useState(defaults?.endDate ?? "");
  const days = start && end && end >= start ? leaveDays(start, end, holidays) : null;
  const chosen = types.find((t) => t.code === type);
  const over = chosen?.paid && days != null && chosen.available != null && days > chosen.available && !defaults;

  return (
    <div className="space-y-4">
      {employees ? (
        <Field name="employeeId" label="Employee" required>
          {(id) => (
            <select id={id} name="employeeId" required className={cx(inputClass, "h-11")} defaultValue="">
              <option value="" disabled>
                Choose a person
              </option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <Field name="typeCode" label="Leave type" required>
        {() => (
          <div className="grid gap-2 sm:grid-cols-2">
            {types.map((t) => {
              const none = !employees && !defaults && t.paid && (t.available ?? 0) <= 0;
              return (
                <label
                  key={t.code}
                  className={cx(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition",
                    type === t.code ? "border-blue-600 bg-blue-50/60 ring-2 ring-blue-600/15" : "border-slate-200 hover:border-slate-300",
                    none && "cursor-not-allowed opacity-50",
                  )}
                >
                  <input type="radio" name="typeCode" value={t.code} checked={type === t.code} disabled={none} onChange={() => setType(t.code)} className="sr-only" />
                  <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-slate-800">{t.name}</span>
                    <span className="block text-[11px] text-slate-500">
                      {!t.paid ? "Taken off your salary" : employees ? `${t.entitlement} days a year` : none ? "No balance left" : `${t.available} of ${t.entitlement} days left`}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="startDate" label="From" required>
          {(id) => <DatePicker id={id} name="startDate" value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />}
        </Field>
        <Field name="endDate" label="To" required>
          {(id) => <DatePicker id={id} name="endDate" value={end} min={start || undefined} onChange={setEnd} />}
        </Field>
      </div>
      <p className={cx("rounded-xl px-3.5 py-2.5 text-[13px]", over ? "bg-rose-50 text-rose-700" : days === 0 ? "bg-amber-50 text-amber-700" : "bg-slate-50 text-slate-600")}>
        {days == null
          ? "Pick the dates to see how many working days this is (Monday to Saturday, holidays left out)."
          : days === 0
            ? "Those dates fall on Sundays or holidays: pick at least one working day."
            : `${days} working day${days === 1 ? "" : "s"}${over ? ` — more than the ${chosen?.available} left` : ""}`}
      </p>
      <Field name="reason" label="Reason">
        {(id) => <textarea id={id} name="reason" rows={2} maxLength={1000} defaultValue={defaults?.reason ?? ""} className={cx(inputClass, "py-2.5")} placeholder="Optional" />}
      </Field>
    </div>
  );
}
