import { SearchSelectField } from "@/components/search-select";
import { DateField, FieldGrid, NumberField, SelectField, TextField } from "@/components/form";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import type { getProject } from "@/lib/services/projects";

type Project = NonNullable<Awaited<ReturnType<typeof getProject>>>;

export function ProjectFields({
  m,
  locale,
  developers,
  communities,
  p,
  developerId,
}: {
  m: Messages;
  locale: Locale;
  developers: { id: string; name: string }[];
  communities: { id: string; name: string; nameAr: string | null }[];
  p?: Project;
  developerId?: string;
}) {
  return (
    <FieldGrid cols={3}>
      <SearchSelectField
        name="developerId"
        label={m.projects.developer}
        required
        placeholder={m.common.select}
        defaultValue={p?.developerId ?? developerId ?? ""}
        options={developers.map((d) => ({ value: d.id, label: d.name }))}
      />
      <TextField name="name" label={m.common.name} required defaultValue={p?.name ?? ""} />
      <TextField name="nameAr" label={m.common.nameAr} dir="rtl" defaultValue={p?.nameAr ?? ""} />
      <SearchSelectField
        name="communityId"
        label={m.projects.community}
        placeholder={m.common.select}
        defaultValue={p?.communityId ?? ""}
        options={communities.map((c) => ({ value: c.id, label: locale === "ar" && c.nameAr ? c.nameAr : c.name }))}
      />
      <SelectField
        name="status"
        label={m.common.status}
        defaultValue={p?.status ?? "launched"}
        options={Object.entries(m.enums.projectStatus).map(([value, label]) => ({ value, label }))}
      />
      <TextField name="reraProjectNumber" label={m.projects.reraProjectNumber} dir="ltr" defaultValue={p?.reraProjectNumber ?? ""} />
      <TextField name="escrowAccountNumber" label={m.projects.escrowAccount} dir="ltr" defaultValue={p?.escrowAccountNumber ?? ""} />
      <TextField name="escrowBank" label={m.projects.escrowBank} defaultValue={p?.escrowBank ?? ""} />
      <NumberField name="startingPrice" label={m.projects.startingPrice} defaultValue={p?.startingPrice ?? ""} />
      <NumberField name="constructionPct" label={m.projects.constructionPct} defaultValue={p?.constructionPct ?? ""} />
      <DateField name="launchDate" label={m.projects.launchDate} defaultValue={p?.launchDate ?? ""} />
      <DateField name="expectedHandover" label={m.projects.expectedHandover} defaultValue={p?.expectedHandover ?? ""} />
    </FieldGrid>
  );
}
