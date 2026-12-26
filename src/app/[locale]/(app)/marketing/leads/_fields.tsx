import { SearchSelectField } from "@/components/search-select";
import { FieldGrid, NumberField, SelectField, TextAreaField, TextField } from "@/components/form";
import { MARKETING_PRIORITIES, PURCHASE_TIMELINES } from "@/lib/services/marketing/leads";
import { toDubaiInput, type Messages } from "../_ui";

type Values = {
  fullName?: string | null;
  phone?: string | null;
  email?: string | null;
  instagramUsername?: string | null;
  facebookProfile?: string | null;
  campaignId?: string | null;
  listingId?: string | null;
  projectId?: string | null;
  interestedProperty?: string | null;
  propertyLocation?: string | null;
  budgetMin?: string | number | null;
  budgetMax?: string | number | null;
  bedrooms?: number | null;
  timeline?: string | null;
  priority?: string | null;
  nextFollowUpAt?: Date | string | null;
  followUpNote?: string | null;
};

export type LeadFormOptions = {
  campaigns: { id: string; reference: string; name: string }[];
  listings: { id: string; reference: string; titleEn: string | null }[];
  projects: { id: string; name: string }[];
};

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(Number(v)));

/** The shared fields of the new-lead and edit-lead forms. */
export function LeadFields({ m, options, values = {}, followUp = true }: { m: Messages; options: LeadFormOptions; values?: Values; followUp?: boolean }) {
  const t = m.marketing.leads;
  const e = m.marketing.enums;
  return (
    <>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-zinc-900">{t.sectionPerson}</legend>
        <FieldGrid cols={3}>
          <TextField name="fullName" label={t.fullName} required defaultValue={values.fullName ?? ""} maxLength={200} />
          <TextField name="phone" label={t.phone} hint={t.phoneHint} type="tel" dir="ltr" defaultValue={values.phone ?? ""} />
          <TextField name="email" label={t.email} type="email" dir="ltr" defaultValue={values.email ?? ""} />
          <TextField name="instagramUsername" label={t.instagram} dir="ltr" placeholder="@" defaultValue={values.instagramUsername ?? ""} />
          <TextField name="facebookProfile" label={t.facebook} dir="ltr" defaultValue={values.facebookProfile ?? ""} />
        </FieldGrid>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-zinc-900">{t.sectionInterest}</legend>
        <FieldGrid cols={3}>
          <TextField name="interestedProperty" label={t.interestedProperty} hint={t.interestedPropertyHint} defaultValue={values.interestedProperty ?? ""} />
          <TextField name="propertyLocation" label={t.location} defaultValue={values.propertyLocation ?? ""} />
          <SelectField name="campaignId" label={t.campaign} placeholder={t.noCampaign} defaultValue={values.campaignId ?? ""} options={options.campaigns.map((c) => ({ value: c.id, label: `${c.reference} · ${c.name}` }))} />
          <SelectField name="listingId" label={t.listing} placeholder={t.noListing} defaultValue={values.listingId ?? ""} options={options.listings.map((l) => ({ value: l.id, label: `${l.reference}${l.titleEn ? ` · ${l.titleEn}` : ""}` }))} />
          <SearchSelectField name="projectId" label={t.project} placeholder={t.noListing} defaultValue={values.projectId ?? ""} options={options.projects.map((p) => ({ value: p.id, label: p.name }))} />
          <SelectField name="timeline" label={t.timeline} placeholder="—" defaultValue={values.timeline ?? ""} options={PURCHASE_TIMELINES.map((v) => ({ value: v, label: e.timeline[v] }))} />
          <NumberField name="budgetMin" label={t.budgetMin} defaultValue={num(values.budgetMin)} />
          <NumberField name="budgetMax" label={t.budgetMax} defaultValue={num(values.budgetMax)} />
          <NumberField name="bedrooms" label={t.bedrooms} inputMode="numeric" defaultValue={num(values.bedrooms)} />
        </FieldGrid>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-zinc-900">{t.sectionHandling}</legend>
        <FieldGrid cols={3}>
          <SelectField name="priority" label={t.priority} defaultValue={values.priority ?? "medium"} options={MARKETING_PRIORITIES.map((v) => ({ value: v, label: e.priority[v] }))} />
          {followUp ? (
            <>
              <TextField name="nextFollowUpAt" label={t.nextFollowUp} type="datetime-local" defaultValue={toDubaiInput(values.nextFollowUpAt)} />
              <TextAreaField name="followUpNote" label={t.followUpNote} rows={1} defaultValue={values.followUpNote ?? ""} />
            </>
          ) : null}
        </FieldGrid>
      </fieldset>
    </>
  );
}
