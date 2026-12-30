import { ignoreDeviceUserAction, linkDeviceUserAction } from "@/actions/hris-attendance";
import { ActionForm, SelectField } from "@/components/form";

/** People enrolled on the fingerprint machine who aren't linked to a staff record yet, with Link / Ignore. */
export function MachineLinks({ users, people }: { users: { deviceUserId: string; name: string | null }[]; people: { id: string; firstName: string; lastName: string }[] }) {
  if (users.length === 0) return null;
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold text-slate-800">On the machine but not linked to a staff record ({users.length})</p>
      <div className="space-y-2">
        {users.map((u) => (
          <div key={u.deviceUserId} className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 px-3 py-2">
            <span className="min-w-40 text-[13px]">
              <span className="block font-semibold text-slate-800">{u.name || "No name"}</span>
              <span className="block text-[11px] text-slate-400">Machine ID {u.deviceUserId}</span>
            </span>
            <ActionForm action={linkDeviceUserAction} inline submitLabel="Link" submitVariant="secondary">
              <input type="hidden" name="deviceUserId" value={u.deviceUserId} />
              <SelectField
                name="employeeId"
                label="Staff record"
                placeholder="Choose a person"
                options={people.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}`.trim() }))}
                fieldClassName="min-w-56"
              />
            </ActionForm>
            <ActionForm action={ignoreDeviceUserAction} submitLabel="Ignore" submitVariant="ghost">
              <input type="hidden" name="deviceUserId" value={u.deviceUserId} />
            </ActionForm>
          </div>
        ))}
      </div>
    </div>
  );
}
