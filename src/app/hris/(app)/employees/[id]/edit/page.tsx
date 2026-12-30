import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { listDepartments } from "@/lib/services/hris";
import { EmployeeForm } from "../../../../employee-form";
import { NoAccess } from "../../../../ui";

export const metadata = { title: "Edit Employee" };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageEmployees")) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = getDb();
  const [e, departments, managers] = await Promise.all([
    db.selectFrom("hrEmployees").selectAll().where("id", "=", id).executeTakeFirst(),
    listDepartments(),
    db.selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("status", "!=", "terminated").orderBy("firstName").execute(),
  ]);
  if (!e) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <EmployeeForm
        values={{ ...e, id: e.id }}
        departments={departments}
        managers={managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`.trim() }))}
        canSetRole={hrCan(viewer, "manageAccounts")}
      />
    </div>
  );
}
