BEGIN;

-- Text messages between agents and clients, from the LSRE Calls app on company phones. Only messages with numbers
-- the CRM knows as contacts are kept: the phone asks first (with hashed numbers) and the CRM checks again on upload.
-- One thread per agent and client; its AI summary and flags are refreshed a little after new messages come in.

CREATE TABLE sms_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  lead_id         uuid REFERENCES leads(id) ON DELETE SET NULL,
  phone           text NOT NULL,
  last_message_at timestamptz NOT NULL,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  message_count   integer NOT NULL DEFAULT 0,
  summary         text,
  flags           jsonb,
  summarized_at   timestamptz,
  ai_due_at       timestamptz,
  ai_attempts     smallint NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, contact_id)
);
CREATE INDEX sms_threads_last_idx ON sms_threads (last_message_at DESC);
CREATE INDEX sms_threads_lead_idx ON sms_threads (lead_id);
CREATE INDEX sms_threads_ai_idx ON sms_threads (ai_due_at) WHERE ai_due_at IS NOT NULL;

CREATE TABLE sms_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id    uuid NOT NULL REFERENCES sms_threads(id) ON DELETE CASCADE,
  device_id    uuid REFERENCES call_devices(id) ON DELETE SET NULL,
  -- The message's id on the phone, so a message sent twice is kept once.
  phone_msg_id text NOT NULL,
  direction    text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  body         text NOT NULL,
  sent_at      timestamptz NOT NULL,
  delete_after date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, phone_msg_id)
);
CREATE INDEX sms_messages_thread_idx ON sms_messages (thread_id, sent_at);
CREATE INDEX sms_messages_delete_idx ON sms_messages (delete_after);

-- Whether the phone lets LSRE Calls read text messages, as it last said.
ALTER TABLE call_devices ADD COLUMN sms_access boolean;

COMMIT;
