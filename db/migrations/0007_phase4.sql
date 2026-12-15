-- Phase 4: notifications for staff (in the app, by email and as phone push), and the language they are sent in.
BEGIN;

CREATE TYPE notification_kind AS ENUM (
  'lead_assigned',     -- a lead was given to you
  'task_due',          -- one of your tasks is due within the next few minutes
  'approval_waiting',  -- a request is waiting for your decision
  'approval_decided',  -- your request was approved or rejected
  'payment_overdue',   -- a client payment on your deal is overdue
  'id_expiring',       -- a client ID you own expires soon
  'permit_expiring'    -- your listing's advertising permit or Form A expires soon
);

-- Language for emails and push messages (the app itself follows the URL).
ALTER TABLE users ADD COLUMN locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar'));

CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id),
  kind            notification_kind NOT NULL,
  -- Values for the message text, which is written in the reader's language when shown or sent.
  params          jsonb NOT NULL DEFAULT '{}',
  -- App path without locale, e.g. /leads/<id>.
  link            text,
  -- The same event never notifies the same person twice (e.g. 'task:<id>:<due>').
  dedupe_key      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  read_at         timestamptz,
  push_pending    boolean NOT NULL DEFAULT false,
  push_attempts   int NOT NULL DEFAULT 0,
  pushed_at       timestamptz,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_push_idx ON notifications (created_at) WHERE push_pending;

-- Per person and kind: whether to also email or push. No row means the default for that kind.
CREATE TABLE notification_settings (
  user_id         uuid NOT NULL REFERENCES users(id),
  kind            notification_kind NOT NULL,
  email           boolean NOT NULL,
  push            boolean NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- Phones and browsers a person turned push on for (Web Push; keys come from the browser).
CREATE TABLE push_subscriptions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id),
  endpoint        text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh          text NOT NULL,
  auth            text NOT NULL,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

COMMIT;
