-- Webmail sign-in: failed attempts, to slow down password guessing through the web page. Only the address and
-- the network address are kept (never the password), and rows older than a day are deleted by the daily job.
BEGIN;

CREATE TABLE webmail_login_failures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  ip          text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webmail_login_failures_email_idx ON webmail_login_failures (email, created_at DESC);
CREATE INDEX webmail_login_failures_ip_idx ON webmail_login_failures (ip, created_at DESC);

ALTER TABLE webmail_login_failures ENABLE ROW LEVEL SECURITY;

COMMIT;
