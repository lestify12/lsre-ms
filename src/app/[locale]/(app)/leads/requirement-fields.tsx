import { CheckboxField, FieldGrid, NumberField, SelectField, TextField } from "@/components/form";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import type { PropertyType } from "@/lib/db-types";

export type RequirementDefaults = {
  budgetMin?: string | null;
  budgetMax?: string | null;
  propertyTypes?: PropertyType[];
  bedroomsMin?: number | null;
  bedroomsMax?: number | null;
  communityIds?: string[];
  wantsReady?: boolean | null;
  wantsOffplan?: boolean | null;
  finance?: string | null;
  purpose?: string | null;
};

const RESIDENTIAL: PropertyType[] = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail"];

export function RequirementFields({
  m,
  locale,
  communities,
  r = {},
}: {
  m: Messages;
  locale: Locale;
  communities: { id: string; name: string; nameAr: string | null }[];
  r?: RequirementDefaults;
}) {
  return (
    <div className="space-y-4">
      <FieldGrid cols={4}>
        <NumberField name="budgetMin" label={m.leads.budgetMin} defaultValue={r.budgetMin ?? ""} />
        <NumberField name="budgetMax" label={m.leads.budgetMax} defaultValue={r.budgetMax ?? ""} />
        <NumberField name="bedroomsMin" label={m.leads.bedroomsMin} defaultValue={r.bedroomsMin ?? ""} />
        <NumberField name="bedroomsMax" label={m.leads.bedroomsMax} defaultValue={r.bedroomsMax ?? ""} />
      </FieldGrid>
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">{m.leads.propertyTypes}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {RESIDENTIAL.map((t) => (
            <CheckboxField key={t} name="propertyTypes" value={t} label={m.enums.propertyType[t]} defaultChecked={r.propertyTypes?.includes(t)} />
          ))}
        </div>
      </fieldset>
      <FieldGrid>
        <SelectField
          name="communityIds"
          label={m.leads.communities}
          multiple
          size={5}
          defaultValue={r.communityIds ?? []}
          options={communities.map((c) => ({ value: c.id, label: locale === "ar" && c.nameAr ? c.nameAr : c.name }))}
        />
        <div className="space-y-4">
          <SelectField
            name="finance"
            label={m.leads.finance}
            placeholder={m.common.select}
            defaultValue={r.finance ?? ""}
            options={Object.entries(m.enums.finance).map(([value, label]) => ({ value, label }))}
          />
          <div className="flex gap-6">
            <CheckboxField name="wantsReady" label={m.leads.wantsReady} defaultChecked={r.wantsReady ?? false} />
            <CheckboxField name="wantsOffplan" label={m.leads.wantsOffplan} defaultChecked={r.wantsOffplan ?? false} />
          </div>
        </div>
      </FieldGrid>
      <TextField name="purpose" label={m.leads.purpose} hint={m.leads.purposeHint} defaultValue={r.purpose ?? ""} />
    </div>
  );
}
