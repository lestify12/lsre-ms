import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { listDepartments } from "@/lib/services/hris";
import { EmployeeForm } from "./employee-form";
import { HrDrawer } from "./hr-drawer";
import { HrIcon } from "./icons";

/** "Add employee" (no id) or "Edit" (an id): the staff record form in a drawer. HR, Directors and the IT Head. */
export async function EmployeeDrawer({ viewer, id }: { viewer: HrViewer; id?: string }) {
  if (!hrCan(viewer, "manageEmployees")) return null;
  const db = getDb();
  const [e, departments, managers] = await Promise.all([
    id ? db.selectFrom("hrEmployees").selectAll().where("id", "=", id).executeTakeFirst() : Promise.resolve(null),
    listDepartments(),
    db.selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("status", "!=", "terminated").orderBy("firstName").execute(),
  ]);
  if (id && !e) return null;
  const form = (
    <EmployeeForm
      values={e ? { ...e, id: e.id } : {}}
      departments={departments}
      managers={managers.filter((m) => m.id !== id).map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`.trim() }))}
      canSetRole={hrCan(viewer, "manageAccounts")}
    />
  );
  return e ? (
    <HrDrawer label="Edit" icon={<HrIcon name="pencil" className="size-4" />} title={`Edit ${e.firstName} ${e.lastName}`.trim()} size="xl">
      {form}
    </HrDrawer>
  ) : (
    <HrDrawer label="Add employee" look="primary" icon={<HrIcon name="userPlus" className="size-4" />} title="New employee" size="xl">
      {form}
    </HrDrawer>
  );
}
