-- Support objects the application needs on top of the initial schema.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Human-readable references: L-000001, D-000001, INV-000001
CREATE SEQUENCE listing_ref_seq;
CREATE SEQUENCE deal_ref_seq;
CREATE SEQUENCE invoice_number_seq;

-- Round-robin lead routing: the active agent assigned longest ago gets the next lead.
ALTER TABLE users ADD COLUMN last_lead_assigned_at timestamptz;

-- Fast name search
CREATE INDEX contacts_name_trgm_idx ON contacts USING gin (full_name gin_trgm_ops);

-- Unit hold expiry lookups
CREATE INDEX project_units_status_idx ON project_units (project_id, status);

COMMIT;
