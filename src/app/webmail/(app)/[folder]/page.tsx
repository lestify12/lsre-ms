import { Icon, ICON } from "../../ui";

export const metadata = { title: "Mail" };

/** Reading pane with no email chosen yet. */
export default function NoMessageOpen() {
  return (
    <div className="grid h-full place-items-center bg-zinc-50/60 p-8 text-center">
      <div>
        <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-white text-zinc-400 shadow-sm ring-1 ring-zinc-200">
          <Icon d={ICON.unread} className="size-6" />
        </div>
        <p className="text-sm font-medium text-zinc-700">Select an email to read</p>
        <p className="mt-1 text-xs text-zinc-500">Nothing is selected</p>
      </div>
    </div>
  );
}
