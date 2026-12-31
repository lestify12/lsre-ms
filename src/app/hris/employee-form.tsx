"use client";

import { useState } from "react";
import { saveEmployeeAction } from "@/actions/hris";
import { ActionForm, CheckboxField, DateField, FieldGrid, NumberField, SelectField, TextField } from "@/components/form";
import { EMPLOYEE_STATUSES, HR_ROLES, HR_ROLE_LABEL, STATUS_LABEL } from "@/lib/hris/rules";
import { aed } from "./ui";

export type EmployeeFormValues = {
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  jobTitle?: string | null;
  departmentCode?: string | null;
  managerId?: string | null;
  hrRole?: string;
  status?: string;
  hireDate?: string | null;
  deviceUserId?: string | null;
  baseSalary?: string | null;
  housingAllowance?: string | null;
  otherAllowance?: string | null;
  inPayroll?: boolean;
};

function Section({ step, title, children }: { step: number; title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-slate-100 pb-6 last-of-type:border-0">
      <h2 className="mb-4 flex items-center gap-2.5 text-[15px] font-semibold text-slate-900">
        <span className="hr-gradient grid size-7 place-items-center rounded-full text-xs font-bold text-white">{step}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Add or edit a staff record: personal details, role and assignment, compensation (as in the LUXE-HRIS form). */
export function EmployeeForm({
  values,
  departments,
  managers,
  canSetRole,
}: {
  values: EmployeeFormValues;
  departments: { code: string; name: string }[];
  managers: { id: string; name: string }[];
  canSetRole: boolean;
}) {
  const num = (v: string | null | undefined) => (v == null || v === "" ? 0 : Number(v));
  const [pay, setPay] = useState({ base: num(values.baseSalary), housing: num(values.housingAllowance), other: num(values.otherAllowance) });
  const onPay = (key: keyof typeof pay) => (e: React.ChangeEvent<HTMLInputElement>) => setPay((p) => ({ ...p, [key]: Number(e.target.value.replace(/,/g, "")) || 0 }));

  return (
    <ActionForm action={saveEmployeeAction} submitLabel={values.id ? "Save changes" : "Add employee"} className="space-y-6">
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <Section step={1} title="Personal">
        <FieldGrid>
          <TextField name="firstName" label="First name" required defaultValue={values.firstName ?? ""} autoComplete="off" />
          <TextField name="lastName" label="Last name" defaultValue={values.lastName ?? ""} autoComplete="off" />
          <TextField name="email" label="Email" type="email" defaultValue={values.email ?? ""} autoComplete="off" />
          <TextField name="phone" label="Phone" type="tel" defaultValue={values.phone ?? ""} placeholder="+971 …" />
          <DateField name="dateOfBirth" label="Date of birth" defaultValue={values.dateOfBirth ?? ""} />
        </FieldGrid>
      </Section>

      <Section step={2} title="Role & assignment">
        <FieldGrid>
          <TextField name="jobTitle" label="Job title" defaultValue={values.jobTitle ?? ""} />
          <SelectField name="departmentCode" label="Department" placeholder="Unassigned" defaultValue={values.departmentCode ?? ""} options={departments.map((d) => ({ value: d.code, label: d.name }))} />
          <SelectField name="managerId" label="Manager" placeholder="No manager" defaultValue={values.managerId ?? ""} options={managers.filter((m) => m.id !== values.id).map((m) => ({ value: m.id, label: m.name }))} />
          <SelectField name="status" label="Status" defaultValue={values.status ?? "active"} options={EMPLOYEE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} hint="Probation shows on its own for the first 6 months after the hire date." />
          {canSetRole ? (
            <SelectField
              name="hrRole"
              label="HRIS access"
              defaultValue={values.hrRole ?? "employee"}
              options={HR_ROLES.map((r) => ({ value: r, label: HR_ROLE_LABEL[r] }))}
              hint="Employee: own records only. HR: staff, leave, documents, assets. Finance: views and signs settlements. Director and IT Head: everything plus settings."
            />
          ) : null}
          <TextField name="deviceUserId" label="Attendance machine ID" defaultValue={values.deviceUserId ?? ""} hint="The person's number on the fingerprint machine, so their punches link to this record." />
        </FieldGrid>
      </Section>

      <Section step={3} title="Compensation">
        <FieldGrid>
          <NumberField name="baseSalary" label="Basic salary" prefix="AED" defaultValue={values.baseSalary ?? ""} onChange={onPay("base")} />
          <DateField name="hireDate" label="Hire date" defaultValue={values.hireDate ?? ""} />
          <NumberField name="housingAllowance" label="Housing allowance" prefix="AED" defaultValue={values.housingAllowance ?? ""} onChange={onPay("housing")} />
          <NumberField name="otherAllowance" label="Other allowance" prefix="AED" defaultValue={values.otherAllowance ?? ""} onChange={onPay("other")} />
        </FieldGrid>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-blue-50 px-4 py-3">
          <span className="text-[13px] font-medium text-blue-900">Gross salary / month</span>
          <span className="text-lg font-bold text-blue-900">{aed(pay.base + pay.housing + pay.other)}</span>
        </div>
        <CheckboxField name="inPayroll" value="on" label="Include in payroll" defaultChecked={values.inPayroll ?? true} description="Off for people paid outside payroll (for example commission-only agents)." className="mt-4" />
      </Section>
    </ActionForm>
  );
}
