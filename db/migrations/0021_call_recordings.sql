-- Phone call recordings from the agents' Android phones. The LSRE Calls app on each phone finds the
-- recording the phone's own recorder saved after a call and uploads it with the number, direction and length.
-- A phone is paired to one user with a short code from the CRM; it then signs its requests with a device token
-- (only its SHA-256 is kept here). A call on a phone without a recorder is still logged, with no file
-- (status no_recording). Recordings are deleted automatically when delete_after has passed.
BEGIN;

CREATE TABLE call_devices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  name          text NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX call_devices_user_idx ON call_devices (user_id);

CREATE TABLE call_pairing_codes (
  code_hash   text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

CREATE TABLE call_recordings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id),
  device_id       uuid NOT NULL REFERENCES call_devices(id),
  -- The phone's own id for the call, so a retried upload doesn't make a second recording.
  device_call_id  text NOT NULL,
  phone           text NOT NULL,
  direction       text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  started_at      timestamptz NOT NULL,
  duration_sec    integer NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  lead_id         uuid REFERENCES leads(id) ON DELETE SET NULL,
  contact_id      uuid REFERENCES contacts(id) ON DELETE SET NULL,
  activity_id     uuid REFERENCES activities(id) ON DELETE SET NULL,
  storage_key     text UNIQUE,
  mime_type       text,
  size_bytes      bigint,
  status          text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'stored', 'no_recording')),
  transcript      text,
  summary         text,
  delete_after    date NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, device_call_id)
);
CREATE INDEX call_recordings_lead_idx ON call_recordings (lead_id, started_at DESC);
CREATE INDEX call_recordings_user_idx ON call_recordings (user_id, started_at DESC);
CREATE INDEX call_recordings_delete_idx ON call_recordings (delete_after);

ALTER TYPE lead_source ADD VALUE IF NOT EXISTS 'phone_call';

COMMIT;
