-- Meta (Facebook / Instagram) Lead Ads straight into the CRM Leads pipeline, set up by an admin on screen.
--
-- meta_settings: one row. The company's Meta app (App ID, App secret encrypted with a key derived from
-- AUTH_SECRET) and the verify token Meta sends when the webhook is registered.
-- meta_pages: Facebook Pages the admin connected with "Connect with Facebook"; each keeps its Page access
-- token, encrypted the same way. subscribed: Meta sends this Page's new leads to the CRM.
-- meta_forms: the Page's lead forms; enabled ones create CRM leads, with the lead type and team chosen per form.
-- meta_lead_events: every lead Meta announced (unique on Meta's lead id, so a repeat is ignored), with what
-- happened to it, so the admin screen can show recent leads and retry ones that failed.
BEGIN;

CREATE TABLE meta_settings (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  app_id        text,
  app_secret    text,
  verify_token  text NOT NULL,
  connected_by  uuid REFERENCES users(id),
  connected_as  text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE meta_pages (
  page_id       text PRIMARY KEY,
  name          text NOT NULL,
  access_token  text NOT NULL,
  subscribed    boolean NOT NULL DEFAULT false,
  last_error    text,
  connected_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE meta_forms (
  form_id       text PRIMARY KEY,
  page_id       text NOT NULL REFERENCES meta_pages(page_id) ON DELETE CASCADE,
  name          text NOT NULL,
  status        text,
  enabled       boolean NOT NULL DEFAULT true,
  lead_type     lead_type NOT NULL DEFAULT 'secondary_buyer',
  team_id       uuid REFERENCES teams(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE meta_lead_events (
  leadgen_id    text PRIMARY KEY,
  page_id       text NOT NULL,
  form_id       text,
  status        text NOT NULL DEFAULT 'received' CHECK (status IN ('received','created','duplicate','skipped','failed')),
  lead_id       uuid REFERENCES leads(id) ON DELETE SET NULL,
  name          text,
  error         text,
  attempts      integer NOT NULL DEFAULT 0,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);
CREATE INDEX meta_lead_events_recent ON meta_lead_events (received_at DESC);
CREATE INDEX meta_lead_events_retry ON meta_lead_events (status) WHERE status IN ('received','failed');

COMMIT;
