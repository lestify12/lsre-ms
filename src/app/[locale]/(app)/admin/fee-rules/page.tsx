import { saveCompanyAction, setFeeRuleAction } from "@/actions/admin";
import { ActionForm, DateField, FieldGrid, NumberField, TextAreaField, TextField } from "@/components/form";
import { Card, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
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
                <Th>{m.admin.newValue}</Th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const history = rules.filter((r) => r.key === key);
                const current = history.find((r) => r.effectiveFrom <= today && (!r.effectiveTo || r.effectiveTo > today)) ?? history[0];
                return (
                  <tr key={key} className="align-top">
                    <Td>
                      <div className="font-medium text-slate-900">{current.description}</div>
                      <div className="font-mono text-xs text-slate-500" dir="ltr">{key}</div>
                      {history.length > 1 ? (
                        <ul className="mt-1 text-xs text-slate-500">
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
                    <Td>
                      <ActionForm action={setFeeRuleAction} submitLabel={m.common.save} submitVariant="secondary" inline>
                        <input type="hidden" name="key" value={key} />
                        <NumberField name="value" label={m.admin.value} />
                        <DateField name="effectiveFrom" label={m.admin.effectiveFrom} defaultValue={today} />
                      </ActionForm>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
        <Card title={m.admin.company}>
          <ActionForm action={saveCompanyAction} submitLabel={m.common.save} successMessage={m.common.saved}>
            <FieldGrid cols={3}>
              <TextField name="legalName" label={m.admin.legalName} required defaultValue={company?.legalName ?? ""} />
              <TextField name="legalNameAr" label={m.admin.legalNameAr} dir="rtl" defaultValue={company?.legalNameAr ?? ""} />
              <TextField name="orn" label={m.admin.orn} dir="ltr" required defaultValue={company?.orn ?? ""} />
              <TextField name="tradeLicenceNo" label={m.admin.tradeLicence} dir="ltr" required defaultValue={company?.tradeLicenceNo ?? ""} />
              <TextField name="trn" label={m.developers.trn} dir="ltr" defaultValue={company?.trn ?? ""} />
            </FieldGrid>
            <TextAreaField name="address" label={m.admin.address} defaultValue={company?.address ?? ""} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
