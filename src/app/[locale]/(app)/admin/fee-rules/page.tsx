import { saveCompanyAction, setFeeRuleAction } from "@/actions/admin";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, DateField, FieldGrid, NumberField, TextAreaField, TextField } from "@/components/form";
import { Card, DescriptionList, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDay, formatNumber, todayInDubai } from "@/lib/format";
import { getCompany, listFeeRules } from "@/lib/services/admin";

export default async function FeeRulesPage() {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageSettings");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const [rules, company] = await Promise.all([listFeeRules(), getCompany()]);
  const today = todayInDubai();
  const keys = [...new Set(rules.map((r) => r.key))];

  return (
    <>
      <PageHeader title={m.admin.feeRulesTitle} subtitle={m.admin.feeRulesHint} />
      <div className="space-y-6">
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>{m.admin.key}</Th>
                <Th>{m.admin.value}</Th>
                <Th>{m.admin.effectiveFrom}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const history = rules.filter((r) => r.key === key);
                const current = history.find((r) => r.effectiveFrom <= today && (!r.effectiveTo || r.effectiveTo > today)) ?? history[0];
                return (
                  <tr key={key} className="align-top">
                    <Td>
                      <div className="font-medium text-zinc-900">{current.description}</div>
                      <div className="font-mono text-xs text-zinc-500" dir="ltr">{key}</div>
                      {history.length > 1 ? (
                        <ul className="mt-1 text-xs text-zinc-500">
                          {history
                            .filter((r) => r.id !== current.id)
                            .map((r) => (
                              <li key={r.id}>
                                {formatNumber(r.valueNumeric, locale, 4)} · {formatDay(r.effectiveFrom, locale)} – {r.effectiveTo ? formatDay(r.effectiveTo, locale) : "…"}
                              </li>
                            ))}
                        </ul>
                      ) : null}
                    </Td>
                    <Td className="font-medium">{formatNumber(current.valueNumeric, locale, 4)}</Td>
                    <Td>{formatDay(current.effectiveFrom, locale)}</Td>
                    <Td className="text-end">
                      <FormDrawer label={m.admin.newValue} title={`${m.admin.newValue} · ${current.description}`} description={m.admin.feeRulesHint} size="md">
                        <ActionForm action={setFeeRuleAction} submitLabel={m.common.save}>
                          <input type="hidden" name="key" value={key} />
                          <NumberField name="value" label={m.admin.value} />
                          <DateField name="effectiveFrom" label={m.admin.effectiveFrom} defaultValue={today} />
                        </ActionForm>
                      </FormDrawer>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
        <Card
          title={m.admin.company}
          actions={
            <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${m.admin.company}`} size="xl">
              <ActionForm action={saveCompanyAction} submitLabel={m.common.save}>
                <FieldGrid cols={3}>
                  <TextField name="legalName" label={m.admin.legalName} required defaultValue={company?.legalName ?? ""} />
                  <TextField name="legalNameAr" label={m.admin.legalNameAr} dir="rtl" defaultValue={company?.legalNameAr ?? ""} />
                  <TextField name="orn" label={m.admin.orn} dir="ltr" required defaultValue={company?.orn ?? ""} />
                  <TextField name="tradeLicenceNo" label={m.admin.tradeLicence} dir="ltr" required defaultValue={company?.tradeLicenceNo ?? ""} />
                  <TextField name="trn" label={m.developers.trn} dir="ltr" defaultValue={company?.trn ?? ""} />
                </FieldGrid>
                <TextAreaField name="address" label={m.admin.address} defaultValue={company?.address ?? ""} />
              </ActionForm>
            </FormDrawer>
          }
        >
          <DescriptionList
            items={[
              { label: m.admin.legalName, value: company?.legalName || "—" },
              { label: m.admin.legalNameAr, value: company?.legalNameAr ? <span dir="rtl">{company.legalNameAr}</span> : "—" },
              { label: m.admin.orn, value: company?.orn ? <span dir="ltr">{company.orn}</span> : "—" },
              { label: m.admin.tradeLicence, value: company?.tradeLicenceNo ? <span dir="ltr">{company.tradeLicenceNo}</span> : "—" },
              { label: m.developers.trn, value: company?.trn ? <span dir="ltr">{company.trn}</span> : "—" },
              { label: m.admin.address, value: company?.address ? <span className="whitespace-pre-line">{company.address}</span> : "—" },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
