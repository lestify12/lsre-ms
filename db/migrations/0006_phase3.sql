-- Phase 3: investor portal (client sign-in by emailed link), documents shared with clients, outgoing mail.
BEGIN;

-- One portal account per client contact. Staff invite; clients never sign up themselves.
CREATE TABLE client_portal_access (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id      uuid NOT NULL UNIQUE REFERENCES contacts(id),
  email           text NOT NULL CHECK (email = lower(email) AND email LIKE '%_@_%'),
  locale          text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar')),
  invited_by      uuid NOT NULL REFERENCES users(id),
  invited_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz,
  revoked_by      uuid REFERENCES users(id),
  last_login_at   timestamptz
);
-- An email address opens one active account.
CREATE UNIQUE INDEX client_portal_access_email_idx ON client_portal_access (email) WHERE revoked_at IS NULL;

-- Single-use sign-in links. Only a hash of the token is stored.
CREATE TABLE client_login_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_id       uuid NOT NULL REFERENCES client_portal_access(id),
  token_hash      text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  used_at         timestamptz
);
CREATE INDEX client_login_tokens_access_idx ON client_login_tokens (access_id, created_at DESC);

-- Portal sessions (cookie holds the token; only its hash is stored).
CREATE TABLE client_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_id       uuid NOT NULL REFERENCES client_portal_access(id),
  token_hash      text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  ended_at        timestamptz
);
CREATE INDEX client_sessions_access_idx ON client_sessions (access_id) WHERE ended_at IS NULL;

-- Documents a client can download in the portal. ID scans and other sensitive files are never shared.
ALTER TABLE documents
  ADD COLUMN shared_with_client boolean NOT NULL DEFAULT false,
  ADD COLUMN shared_by uuid REFERENCES users(id),
  ADD COLUMN shared_at timestamptz,
  ADD CONSTRAINT documents_sensitive_not_shared CHECK (NOT (shared_with_client AND is_sensitive));

-- Outgoing mail. Written in the same transaction as the change that needs it, sent afterwards.
CREATE TABLE mail_outbox (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email        text NOT NULL,
  subject         text NOT NULL,
  body_text       text NOT NULL,
  purpose         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text
);
CREATE INDEX mail_outbox_unsent_idx ON mail_outbox (created_at) WHERE sent_at IS NULL;

COMMIT;
