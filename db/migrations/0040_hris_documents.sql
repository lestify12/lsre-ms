-- HRIS documents and saved signatures. Files live in the same storage as the CRM's; identity documents (passport,
-- visa, Emirates ID, labour card) and signatures are stored encrypted. An optional expiry date drives the "expiring
-- soon" lists (the old HRIS had none).
BEGIN;

CREATE TABLE hr_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  category     text NOT NULL CHECK (length(trim(category)) > 0),
  name         text NOT NULL CHECK (length(trim(name)) > 0),
  file_name    text NOT NULL,
  storage_key  text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint NOT NULL CHECK (size_bytes > 0),
  encrypted    boolean NOT NULL DEFAULT false,
  expiry_date  date,
  uploaded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_documents_employee_idx ON hr_documents (employee_id, created_at DESC);
CREATE INDEX hr_documents_expiry_idx ON hr_documents (expiry_date) WHERE expiry_date IS NOT NULL;

-- A saved signature (PNG, encrypted) with the terms the person agreed to when saving it.
ALTER TABLE hr_employees
  ADD COLUMN signature_key text,
  ADD COLUMN signature_consent_at timestamptz,
  ADD COLUMN signature_consent_terms text;

COMMIT;
