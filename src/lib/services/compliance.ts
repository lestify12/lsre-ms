import "server-only";
import { audit, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";

/** Records that an AML report was filed on goAML, or that compliance decided none was needed. */
export async function resolveAmlReport(user: CurrentUser, reportId: string, input: { goamlReference?: string; notRequired?: boolean }) {
  if (!can(user, "reviewCompliance")) throw new DomainError("forbidden");
  if (!input.notRequired && !input.goamlReference) throw new DomainError("invalid_input", "goAML");
  await withActor(user, async (trx) => {
    const values = input.notRequired
      ? { status: "not_required", goamlReference: null, submittedBy: user.id, submittedAt: null }
      : { status: "submitted", goamlReference: input.goamlReference!, submittedBy: user.id, submittedAt: new Date() };
    const r = await trx.updateTable("amlReports").set(values).where("id", "=", reportId).where("status", "=", "to_submit").executeTakeFirst();
    if (Number(r.numUpdatedRows) === 0) throw new DomainError("not_found");
    await audit(trx, user, "update", "aml_report", reportId, { new: values });
  });
}
