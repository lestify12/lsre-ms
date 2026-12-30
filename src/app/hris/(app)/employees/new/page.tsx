import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { listDepartments } from "@/lib/services/hris";
import { getDb } from "@/lib/db";
import { EmployeeForm } from "../../../employee-form";
import { NoAccess } from "../../../ui";

export const metadata = { title: "New Employee" };

export default async function NewEmployeePage() {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageEmployees")) return <NoAccess />;
  const [departments, managers] = await Promise.all([listDepartments(), managerOptions()]);
  return (
    <div className="mx-auto max-w-3xl">
      <EmployeeForm values={{}} departments={departments} managers={managers} canSetRole={hrCan(viewer, "manageAccounts")} />
    </div>
  );
}

async function managerOptions() {
  const rows = await getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("status", "!=", "terminated").orderBy("firstName").execute();
  return rows.map((r) => ({ id: r.id, name: `${r.firstName} ${r.lastName}`.trim() }));
}
