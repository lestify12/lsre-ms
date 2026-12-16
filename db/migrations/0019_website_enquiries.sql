-- Enquiries sent from the company website's forms. Each one becomes a CRM lead (source "website"); this table
-- only records when and from which network address, so one address can't flood the CRM with leads.
-- Rows older than 30 days are deleted by the daily job.
BEGIN;

CREATE TABLE website_enquiries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip          text NOT NULL,
  lead_id     uuid REFERENCES leads(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX website_enquiries_ip_idx ON website_enquiries (ip, created_at DESC);
CREATE INDEX website_enquiries_created_idx ON website_enquiries (created_at DESC);

ALTER TABLE website_enquiries ENABLE ROW LEVEL SECURITY;

COMMIT;
