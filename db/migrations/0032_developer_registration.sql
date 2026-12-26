-- Our agency's registration with a developer: whether we are registered, when, which of our email, contact person
-- and phone the developer has on file, the developer's own contact for brokers, and free notes.
BEGIN;

ALTER TABLE developers
  ADD COLUMN is_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN registered_on date,
  ADD COLUMN registered_email text,
  ADD COLUMN registered_contact_name text,
  ADD COLUMN registered_phone text,
  ADD COLUMN developer_contact_name text,
  ADD COLUMN developer_contact_email text,
  ADD COLUMN developer_contact_phone text,
  ADD COLUMN registration_notes text;

-- A registration ID already entered means we are registered.
UPDATE developers SET is_registered = true WHERE nullif(trim(agency_registration_id), '') IS NOT NULL;

COMMIT;
