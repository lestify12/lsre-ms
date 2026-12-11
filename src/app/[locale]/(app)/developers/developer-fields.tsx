import { DateField, FieldGrid, NumberField, TextAreaField, TextField } from "@/components/form";
import type { Messages } from "@/i18n/messages";
import type { getDeveloper } from "@/lib/services/projects";

type Developer = NonNullable<Awaited<ReturnType<typeof getDeveloper>>>;

export function DeveloperFields({ m, d }: { m: Messages; d?: Developer }) {
  return (
    <FieldGrid cols={3}>
      <TextField name="name" label={m.common.name} required defaultValue={d?.name ?? ""} />
      <TextField name="nameAr" label={m.common.nameAr} dir="rtl" defaultValue={d?.nameAr ?? ""} />
      <TextField name="trn" label={m.developers.trn} dir="ltr" defaultValue={d?.trn ?? ""} />
      <TextField name="agencyRegistrationId" label={m.developers.agencyRegistrationId} dir="ltr" defaultValue={d?.agencyRegistrationId ?? ""} />
      <DateField name="agencyAgreementExpiry" label={m.developers.agencyAgreementExpiry} defaultValue={d?.agencyAgreementExpiry ?? ""} />
      <NumberField name="paymentTermsDays" label={m.developers.paymentTermsDays} defaultValue={d?.paymentTermsDays ?? ""} />
      <NumberField name="defaultCommissionPct" label={m.developers.defaultCommissionPct} defaultValue={d?.defaultCommissionPct ?? ""} />
      <NumberField name="defaultEligibilityPct" label={m.developers.defaultEligibilityPct} defaultValue={d?.defaultEligibilityPct ?? ""} />
      <div />
      <TextAreaField name="notes" label={m.common.notes} defaultValue={d?.notes ?? ""} />
    </FieldGrid>
  );
}
