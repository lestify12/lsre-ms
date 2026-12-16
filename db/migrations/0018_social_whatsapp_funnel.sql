-- Social media leads funnel: Facebook / Instagram lead forms and DMs -> Sales Director -> agent -> WhatsApp.
--
-- meta_settings gains the Sales Director (every social lead lands with them first, to hand to an agent),
-- the DM auto-reply text, and the company's WhatsApp Cloud API number (its access token encrypted like the
-- Page tokens). meta_pages gains the linked Instagram account, so Instagram DMs reach the right Page token.
-- dm_threads: one row per person who messaged a Page or Instagram account; the CRM asks them for their
-- WhatsApp number, and once they give one (or message the WhatsApp number) the lead is created.
-- wa_conversations / wa_messages: chats on the company WhatsApp number, each tied to a CRM lead; the lead's
-- owner (the agent) sees and answers them in the CRM.
-- leads.awaiting_director: a social lead the Sales Director has not handed to an agent yet.
ALTER TYPE lead_source ADD VALUE IF NOT EXISTS 'facebook';
ALTER TYPE lead_source ADD VALUE IF NOT EXISTS 'instagram';
ALTER TYPE notification_kind ADD VALUE IF NOT EXISTS 'message_received';

BEGIN;

ALTER TABLE meta_settings
  ADD COLUMN sales_director_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN dm_auto_reply       boolean NOT NULL DEFAULT true,
  ADD COLUMN dm_ask_text         text,
  ADD COLUMN dm_thanks_text      text,
  ADD COLUMN wa_phone_number_id  text,
  ADD COLUMN wa_business_id      text,
  ADD COLUMN wa_access_token     text,
  ADD COLUMN wa_display_phone    text,
  ADD COLUMN wa_verified_name    text;

ALTER TABLE meta_pages
  ADD COLUMN instagram_id        text,
  ADD COLUMN instagram_username  text,
  ADD COLUMN messages_on         boolean NOT NULL DEFAULT false;
CREATE INDEX meta_pages_instagram ON meta_pages (instagram_id);

ALTER TABLE leads ADD COLUMN awaiting_director boolean NOT NULL DEFAULT false;
CREATE INDEX leads_awaiting_director ON leads (created_at DESC) WHERE awaiting_director;

CREATE TABLE dm_threads (
  platform      text NOT NULL CHECK (platform IN ('facebook','instagram')),
  sender_id     text NOT NULL,
  page_id       text NOT NULL,
  name          text,
  ref           text NOT NULL UNIQUE,
  transcript    text NOT NULL DEFAULT '',
  asked_at      timestamptz,
  phone         text,
  lead_id       uuid REFERENCES leads(id) ON DELETE SET NULL,
  last_error    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (platform, sender_id)
);
CREATE INDEX dm_threads_recent ON dm_threads (updated_at DESC);

CREATE TABLE wa_conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone            text NOT NULL UNIQUE,
  profile_name     text,
  lead_id          uuid REFERENCES leads(id) ON DELETE SET NULL,
  last_inbound_at  timestamptz,
  last_message_at  timestamptz,
  last_preview     text,
  unread           integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_conversations_lead ON wa_conversations (lead_id);
CREATE INDEX wa_conversations_recent ON wa_conversations (last_message_at DESC NULLS LAST);

CREATE TABLE wa_messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES wa_conversations(id) ON DELETE CASCADE,
  direction        text NOT NULL CHECK (direction IN ('inbound','outbound')),
  kind             text NOT NULL DEFAULT 'text',
  body             text NOT NULL,
  status           text NOT NULL CHECK (status IN ('received','sending','sent','delivered','read','failed')),
  wamid            text UNIQUE,
  error            text,
  sent_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_messages_conversation ON wa_messages (conversation_id, created_at);

COMMIT;
