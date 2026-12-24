import { renameLeadContactAction } from "@/actions/leads";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, TextField } from "@/components/form";
import { Icon } from "@/components/icons";
import type { Messages } from "@/i18n/messages";

/** A small "Rename" button beside the client's name; leads made from a call start as "Caller +971…". */
export function RenameClient({ leadId, fullName, fullNameAr, m, dark = false }: { leadId: string; fullName: string; fullNameAr: string | null; m: Messages; dark?: boolean }) {
  return (
    <FormDrawer
      label={m.leads.rename}
      title={m.leads.renameTitle}
      size="md"
      variant="ghost"
      icon={<Icon name="pen" className="size-3.5" />}
      className={dark ? "h-7 gap-1 rounded-md border border-white/25 bg-transparent px-2 text-xs text-white/85 hover:bg-white/10 hover:text-white" : "h-7 gap-1 px-2 text-xs"}
    >
      <ActionForm action={renameLeadContactAction} submitLabel={m.common.save}>
        <input type="hidden" name="leadId" value={leadId} />
        <TextField name="fullName" label={m.common.name} defaultValue={/^Caller\s/i.test(fullName) ? "" : fullName} required autoFocus />
        <TextField name="fullNameAr" label={m.common.nameAr} defaultValue={fullNameAr ?? ""} dir="rtl" />
      </ActionForm>
    </FormDrawer>
  );
}
