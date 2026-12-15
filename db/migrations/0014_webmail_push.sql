-- Phone alerts for the mail app while it is closed, and keys the server makes for itself.
--
-- app_keys: the server's own Web Push (VAPID) keys, made on first use when none are set in the environment.
-- The private key is stored encrypted with a key derived from AUTH_SECRET.
--
-- webmail_push: one row per device that turned on "alerts when the app is closed". To check that mailbox for
-- new email, the server keeps the mailbox password, encrypted with a key derived from AUTH_SECRET; the row
-- is removed when the device turns alerts off or signs out. A refused password stops checking at once
-- (stopped = 'password') until that person signs in again, so the mail server never sees repeated failures.
BEGIN;

CREATE TABLE app_keys (
  name        text PRIMARY KEY,
  value       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webmail_push (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  endpoint      text NOT NULL UNIQUE,
  p256dh        text NOT NULL,
  auth          text NOT NULL,
  secret        text NOT NULL,
  base          text NOT NULL DEFAULT '',
  last_uid      integer NOT NULL DEFAULT 0,
  failures      integer NOT NULL DEFAULT 0,
  stopped       text,
  last_check_at timestamptz,
  last_sent_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webmail_push_email_idx ON webmail_push (email);

ALTER TABLE app_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE webmail_push ENABLE ROW LEVEL SECURITY;

COMMIT;
