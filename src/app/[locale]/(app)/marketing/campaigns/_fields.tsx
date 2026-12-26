import { SearchSelectField } from "@/components/search-select";
import { DateField, FieldGrid, NumberField, SelectField, TextAreaField, TextField } from "@/components/form";
import { CAMPAIGN_OBJECTIVES, CAMPAIGN_PLATFORMS } from "@/lib/services/marketing/campaigns";
import type { Messages } from "../_ui";

type Values = {
  name?: string;
  objective?: string;
  platform?: string;
  listingId?: string | null;
  projectId?: string | null;
  targetProperty?: string | null;
  audience?: string | null;
  dailyBudget?: string | number;
  totalBudget?: string | number;
  startDate?: string;
  endDate?: string;
};

export type CampaignOptions = {
  listings: { id: string; reference: string; titleEn: string | null }[];
  projects: { id: string; name: string }[];
};

export function CampaignFields({ m, options, values = {} }: { m: Messages; options: CampaignOptions; values?: Values }) {
  const t = m.marketing.campaigns;
  const e = m.marketing.enums;
  const num = (v: string | number | undefined) => (v === undefined ? "" : String(Number(v)));
  return (
    <>
      <FieldGrid cols={3}>
        <TextField name="name" label={t.name} required maxLength={200} defaultValue={values.name ?? ""} fieldClassName="sm:col-span-3" />
        <SelectField name="objective" label={t.objective} required defaultValue={values.objective ?? "lead_generation"} options={CAMPAIGN_OBJECTIVES.map((v) => ({ value: v, label: e.objective[v] }))} />
        <SelectField name="platform" label={t.platform} required defaultValue={values.platform ?? "instagram_facebook"} options={CAMPAIGN_PLATFORMS.map((v) => ({ value: v, label: e.campaignPlatform[v] }))} />
        <TextField name="targetProperty" label={t.targetProperty} defaultValue={values.targetProperty ?? ""} />
        <SelectField name="listingId" label={t.targetListing} placeholder="—" defaultValue={values.listingId ?? ""} options={options.listings.map((l) => ({ value: l.id, label: `${l.reference}${l.titleEn ? ` · ${l.titleEn}` : ""}` }))} />
        <SearchSelectField name="projectId" label={t.targetProject} placeholder="—" defaultValue={values.projectId ?? ""} options={options.projects.map((p) => ({ value: p.id, label: p.name }))} />
      </FieldGrid>
      <TextAreaField name="audience" label={t.audience} hint={t.audienceHint} rows={2} defaultValue={values.audience ?? ""} />
      <FieldGrid cols={4}>
        <NumberField name="dailyBudget" label={t.dailyBudget} required defaultValue={num(values.dailyBudget)} />
        <NumberField name="totalBudget" label={t.totalBudget} required defaultValue={num(values.totalBudget)} />
        <DateField name="startDate" label={t.startDate} required defaultValue={values.startDate ?? ""} />
        <DateField name="endDate" label={t.endDate} required defaultValue={values.endDate ?? ""} />
      </FieldGrid>
    </>
  );
}
