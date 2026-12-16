-- AML reports are no longer part of the CRM: cash or virtual-asset payments no longer create a goAML report task.
-- The trigger and its function go; the aml_reports table and its data are left in place (reversible: re-run the
-- definitions from 0001_init.sql).
BEGIN;

DROP TRIGGER IF EXISTS deal_payments_aml ON deal_payments;
DROP FUNCTION IF EXISTS flag_aml_payment();

COMMIT;
