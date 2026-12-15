-- "form_a_*" doesn't survive the snake_case <-> camelCase mapping used by the application
-- (form_a_signed_on -> formASignedOn -> form_asigned_on). Form A is the RERA seller–broker agreement.
BEGIN;
ALTER TABLE listings RENAME COLUMN form_a_document_id TO seller_agreement_document_id;
ALTER TABLE listings RENAME COLUMN form_a_signed_on   TO seller_agreement_signed_on;
ALTER TABLE listings RENAME COLUMN form_a_expiry      TO seller_agreement_expiry;
COMMIT;
