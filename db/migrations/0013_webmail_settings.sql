-- Mail app: each mailbox's own settings (signature) and the people it has written to, for address suggestions.
-- Keyed by the mailbox address; no passwords are stored.
BEGIN;

CREATE TABLE webmail_settings (
  email           text PRIMARY KEY,
  signature_html  text NOT NULL DEFAULT '',
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webmail_recipients (
  owner       text NOT NULL,
  address     text NOT NULL,
  name        text NOT NULL DEFAULT '',
  uses        integer NOT NULL DEFAULT 1,
  last_used   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, address)
);
CREATE INDEX webmail_recipients_recent_idx ON webmail_recipients (owner, last_used DESC);

ALTER TABLE webmail_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE webmail_recipients ENABLE ROW LEVEL SECURITY;

COMMIT;
