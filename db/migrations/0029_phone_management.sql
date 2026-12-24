-- Company phone management (our own MDM), through Google's Android Management API.
-- One row: the Google Cloud service account the CRM signs in with (its JSON key, encrypted with a key derived
-- from AUTH_SECRET), the Android Enterprise the admin created by signing up, and the choices for the agent
-- policy (what is blocked, office Wi-Fi, the account that may set a phone up after a reset).
-- The phones themselves stay in Google's records; the CRM reads them live and keeps no copy.
BEGIN;

CREATE TABLE phone_settings (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  service_account  text,
  project_id       text,
  signup_url_name  text,
  enterprise_name  text,
  enterprise_label text,
  policy_options   jsonb NOT NULL DEFAULT '{}',
  wifi_password    text,
  policy_synced_at timestamptz,
  policy_error     text,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

COMMIT;
