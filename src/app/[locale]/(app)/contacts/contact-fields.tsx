import { CheckboxField, DateField, FieldGrid, SelectField, TextAreaField, TextField } from "@/components/form";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { countryOptions } from "@/lib/countries";
import type { LeadSource } from "@/lib/db-types";

export type ContactDefaults = {
  kind?: string;
  fullName?: string;
  fullNameAr?: string | null;
  nationality?: string | null;
  dateOfBirth?: string | null;
  primaryPhone?: string | null;
  whatsappPhone?: string | null;
  email?: string | null;
  preferredLanguage?: string | null;
  isUaeResident?: boolean | null;
  trn?: string | null;
  source?: LeadSource | null;
  notes?: string | null;
};

export function ContactFields({ m, locale, c = {} }: { m: Messages; locale: Locale; c?: ContactDefaults }) {
  return (
    <>
      <FieldGrid cols={3}>
        <SelectField
          name="kind"
          label={m.contacts.kind}
          required
          defaultValue={c.kind ?? "individual"}
          options={(["individual", "company"] as const).map((k) => ({ value: k, label: m.enums.contactKind[k] }))}
        />
        <TextField name="fullName" label={m.contacts.fullName} required defaultValue={c.fullName ?? ""} />
        <TextField name="fullNameAr" label={m.common.nameAr} dir="rtl" defaultValue={c.fullNameAr ?? ""} />
        <TextField name="primaryPhone" label={m.common.phone} type="tel" dir="ltr" defaultValue={c.primaryPhone ?? ""} placeholder="+971 5x xxx xxxx" />
        <TextField name="whatsappPhone" label={m.common.whatsapp} type="tel" dir="ltr" defaultValue={c.whatsappPhone ?? ""} />
        <TextField name="email" label={m.common.email} type="email" dir="ltr" defaultValue={c.email ?? ""} />
        <SelectField name="nationality" label={m.contacts.nationality} placeholder={m.common.select} options={countryOptions(locale)} defaultValue={c.nationality ?? ""} />
        <DateField name="dateOfBirth" label={m.contacts.dateOfBirth} defaultValue={c.dateOfBirth ?? ""} />
        <SelectField
          name="preferredLanguage"
          label={m.contacts.preferredLanguage}
          defaultValue={c.preferredLanguage ?? "en"}
          options={[
            { value: "en", label: "English" },
            { value: "ar", label: "العربية" },
            { value: "ru", label: "Русский" },
            { value: "zh", label: "中文" },
            { value: "hi", label: "हिन्दी" },
            { value: "fr", label: "Français" },
            { value: "de", label: "Deutsch" },
          ]}
        />
        <TextField name="trn" label={m.contacts.trn} dir="ltr" defaultValue={c.trn ?? ""} />
        <SelectField
          name="source"
          label={m.contacts.source}
          placeholder={m.common.select}
          defaultValue={c.source ?? ""}
          options={Object.entries(m.enums.leadSource).map(([value, label]) => ({ value, label }))}
        />
      </FieldGrid>
      <CheckboxField name="isUaeResident" label={m.contacts.isUaeResident} defaultChecked={c.isUaeResident ?? false} />
      <TextAreaField name="notes" label={m.common.notes} defaultValue={c.notes ?? ""} />
    </>
  );
}
