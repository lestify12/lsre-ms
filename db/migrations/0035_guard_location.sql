BEGIN;

-- Guard: AI flags on recorded calls (from the transcript) and on WhatsApp chats (with a short summary).
ALTER TABLE call_recordings
  ADD COLUMN ai_flags jsonb,
  ADD COLUMN flags_checked_at timestamptz;

ALTER TABLE wa_conversations
  ADD COLUMN summary text,
  ADD COLUMN flags jsonb,
  ADD COLUMN summarized_at timestamptz,
  ADD COLUMN ai_due_at timestamptz,
  ADD COLUMN ai_attempts smallint NOT NULL DEFAULT 0;
CREATE INDEX wa_conversations_ai_idx ON wa_conversations (ai_due_at) WHERE ai_due_at IS NOT NULL;

-- A manager has looked at a flagged call, text conversation, chat or location issue.
CREATE TABLE guard_reviews (
  source      text NOT NULL CHECK (source IN ('call', 'sms', 'whatsapp', 'viewing', 'location')),
  source_id   text NOT NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, source_id)
);

-- Location: the company phones report where they are during working hours only, when an admin has turned it on.
CREATE TABLE location_settings (
  id           smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled      boolean NOT NULL DEFAULT false,
  -- Minutes after midnight, Dubai time.
  start_minute smallint NOT NULL DEFAULT 540 CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute   smallint NOT NULL DEFAULT 1140 CHECK (end_minute BETWEEN 1 AND 1440),
  -- ISO weekdays: 1 Monday ... 7 Sunday.
  days         smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO location_settings (id) VALUES (1);

CREATE TABLE agent_locations (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id  uuid REFERENCES call_devices(id) ON DELETE SET NULL,
  at         timestamptz NOT NULL,
  lat        double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m real,
  -- The phone said the position came from a fake-location app.
  mock       boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, at)
);
CREATE INDEX agent_locations_user_at_idx ON agent_locations (user_id, at DESC);

-- What the phone last said about location: 'on', 'off' (no permission) or 'background_off' (only while the app is open).
ALTER TABLE call_devices ADD COLUMN location_access text CHECK (location_access IN ('on', 'off', 'background_off'));

-- A listing's map pin, for checking that viewings took place there.
ALTER TABLE listings
  ADD COLUMN latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude double precision CHECK (longitude BETWEEN -180 AND 180);

COMMIT;
