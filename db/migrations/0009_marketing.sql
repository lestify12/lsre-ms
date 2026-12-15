-- Marketing Center: social inbox, social leads, content planning, campaigns, ad analytics and approvals.
--
-- No Meta API is connected yet. Every table keeps our own ids (uuid) apart from the ids Meta will send
-- (external_*), and records when it was last synced, so the real providers can fill these in later
-- without changing the schema. Access tokens and app secrets are NEVER stored here: they belong in
-- server environment variables or a secrets manager (see INTEGRATIONS.md).
BEGIN;

CREATE TYPE social_platform          AS ENUM ('instagram','facebook','whatsapp');
CREATE TYPE integration_provider     AS ENUM ('instagram_graph','instagram_messaging','facebook_graph','facebook_lead_ads','whatsapp_cloud','meta_marketing');
CREATE TYPE integration_status       AS ENUM ('not_connected','pending_configuration','connected','connection_error');
CREATE TYPE conversation_status      AS ENUM ('open','closed');
CREATE TYPE message_direction        AS ENUM ('inbound','outbound');
-- 'simulated' = stored here only; nothing was sent to the platform.
CREATE TYPE message_delivery         AS ENUM ('received','simulated','sent','delivered','read','failed');
CREATE TYPE marketing_lead_status    AS ENUM ('new','contacted','qualified','follow_up','viewing_scheduled','negotiation','converted','lost');
CREATE TYPE marketing_priority       AS ENUM ('low','medium','high','urgent');
CREATE TYPE purchase_timeline        AS ENUM ('immediately','within_3_months','within_6_months','within_12_months','browsing');
CREATE TYPE post_status              AS ENUM ('draft','pending_approval','approved','scheduled','published','rejected','failed');
CREATE TYPE campaign_objective       AS ENUM ('lead_generation','property_promotion','whatsapp_inquiries','website_traffic','brand_awareness');
CREATE TYPE campaign_platform        AS ENUM ('instagram','facebook','instagram_facebook','whatsapp');
CREATE TYPE campaign_status          AS ENUM ('draft','pending_approval','approved','active','paused','completed','rejected');
CREATE TYPE marketing_approval_kind  AS ENUM ('post','campaign','budget_change');
CREATE TYPE marketing_approval_status AS ENUM ('pending','approved','rejected','changes_requested','cancelled');

CREATE FUNCTION marketing_touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- One row per Meta integration. Status starts at not_connected; only a real connection check may set 'connected'.
CREATE TABLE social_accounts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider            integration_provider NOT NULL UNIQUE,
  platform            social_platform,                -- NULL for Meta Ads Manager
  display_name        text,                           -- page name, Instagram handle or WhatsApp number label
  external_account_id text,                           -- Page ID, IG user ID, WABA phone number ID, ad account ID
  status              integration_status NOT NULL DEFAULT 'not_connected',
  status_detail       text,
  -- Non-secret settings only (e.g. which page to use). Tokens live in env vars / a secrets manager.
  settings            jsonb NOT NULL DEFAULT '{}',
  webhook_verified_at timestamptz,
  last_checked_at     timestamptz,
  last_synced_at      timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  updated_by          uuid REFERENCES users(id)
);

-- How new leads are labelled. Integration sources are filled by Meta later; manual is typed in.
CREATE TABLE lead_sources (
  code                text PRIMARY KEY,
  platform            social_platform,
  is_integration      boolean NOT NULL DEFAULT true,
  -- The CRM lead source a converted lead gets.
  crm_source          lead_source NOT NULL,
  sort_order          smallint NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
INSERT INTO lead_sources (code, platform, is_integration, crm_source, sort_order) VALUES
  ('instagram_dm',       'instagram', true,  'meta_ads', 1),
  ('instagram_lead_ads', 'instagram', true,  'meta_ads', 2),
  ('facebook_messenger', 'facebook',  true,  'meta_ads', 3),
  ('facebook_lead_ads',  'facebook',  true,  'meta_ads', 4),
  ('whatsapp',           'whatsapp',  true,  'whatsapp', 5),
  ('manual',             NULL,        false, 'other',    6);

CREATE SEQUENCE marketing_lead_ref_seq;
CREATE SEQUENCE marketing_campaign_ref_seq;

CREATE TABLE marketing_campaigns (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference           text NOT NULL UNIQUE,           -- C-000001
  name                text NOT NULL,
  objective           campaign_objective NOT NULL,
  platform            campaign_platform NOT NULL,
  listing_id          uuid REFERENCES listings(id),
  project_id          uuid REFERENCES projects(id),
  target_property     text,                           -- free text when no listing/project fits
  audience            text,
  daily_budget        numeric(12,2) NOT NULL CHECK (daily_budget > 0),
  total_budget        numeric(14,2) NOT NULL CHECK (total_budget >= daily_budget),
  start_date          date NOT NULL,
  end_date            date NOT NULL CHECK (end_date >= start_date),
  status              campaign_status NOT NULL DEFAULT 'draft',
  approved_by         uuid REFERENCES users(id),
  approved_at         timestamptz,
  activated_at        timestamptz,
  -- Meta ids (filled by the Marketing API provider)
  external_campaign_id text,
  external_adset_id   text,
  last_synced_at      timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz
);
CREATE INDEX marketing_campaigns_status_idx ON marketing_campaigns (status) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX marketing_campaigns_external_idx ON marketing_campaigns (external_campaign_id) WHERE external_campaign_id IS NOT NULL;

-- Daily results per campaign and platform. Until the Marketing API is connected these rows are demonstration data.
CREATE TABLE campaign_analytics (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id         uuid NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
  day                 date NOT NULL,
  platform            social_platform NOT NULL,
  impressions         int NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  reach               int NOT NULL DEFAULT 0 CHECK (reach >= 0),
  clicks              int NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  leads               int NOT NULL DEFAULT 0 CHECK (leads >= 0),
  spend               numeric(12,2) NOT NULL DEFAULT 0 CHECK (spend >= 0),
  -- Sales results credited to the campaign (adapted from "bookings" and "revenue": deals won and commission).
  deals_won           int NOT NULL DEFAULT 0 CHECK (deals_won >= 0),
  commission          numeric(14,2) NOT NULL DEFAULT 0 CHECK (commission >= 0),
  is_demo             boolean NOT NULL DEFAULT true,
  synced_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, day, platform)
);
CREATE INDEX campaign_analytics_day_idx ON campaign_analytics (day);

-- A person on a social platform (one row per platform account). Several can be linked to one marketing lead.
CREATE TABLE social_contacts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform            social_platform NOT NULL,
  display_name        text NOT NULL,
  username            text,                           -- Instagram handle / Facebook profile name
  profile_url         text,
  -- WhatsApp sends a phone number; it is not verified by us and is shown as such.
  phone               text,
  phone_verified      boolean NOT NULL DEFAULT false,
  external_user_id    text,                           -- IGSID / PSID / WhatsApp wa_id
  marketing_lead_id   uuid,                           -- FK added below
  is_demo             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz
);
CREATE UNIQUE INDEX social_contacts_external_idx ON social_contacts (platform, external_user_id) WHERE external_user_id IS NOT NULL;
CREATE INDEX social_contacts_lead_idx ON social_contacts (marketing_lead_id);

CREATE TABLE marketing_leads (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference           text NOT NULL UNIQUE,           -- ML-000001
  full_name           text NOT NULL,
  phone               text,                           -- optional
  email               text,
  instagram_username  text,
  facebook_profile    text,
  source              text NOT NULL REFERENCES lead_sources(code),
  campaign_id         uuid REFERENCES marketing_campaigns(id),
  listing_id          uuid REFERENCES listings(id),
  project_id          uuid REFERENCES projects(id),
  interested_property text,
  property_location   text,
  budget_min          numeric(14,2),
  budget_max          numeric(14,2),
  bedrooms            smallint CHECK (bedrooms IS NULL OR bedrooms BETWEEN 0 AND 10),
  timeline            purchase_timeline,
  assigned_user_id    uuid REFERENCES users(id),
  status              marketing_lead_status NOT NULL DEFAULT 'new',
  priority            marketing_priority NOT NULL DEFAULT 'medium',
  last_contact_at     timestamptz,
  next_follow_up_at   timestamptz,
  follow_up_note      text,
  lost_reason         text,
  -- Set when the lead is handed to the sales pipeline (the CRM's Leads).
  converted_lead_id   uuid REFERENCES leads(id),
  converted_at        timestamptz,
  -- Meta Lead Ads ids
  external_lead_id    text,
  external_form_id    text,
  webhook_event_id    text,
  synced_at           timestamptz,
  is_demo             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),     -- NULL when it came from a platform
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz,
  CHECK (budget_max IS NULL OR budget_min IS NULL OR budget_max >= budget_min),
  CHECK (status <> 'converted' OR converted_lead_id IS NOT NULL)
);
CREATE INDEX marketing_leads_assigned_idx ON marketing_leads (assigned_user_id, status) WHERE deleted_at IS NULL;
CREATE INDEX marketing_leads_created_idx ON marketing_leads (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX marketing_leads_campaign_idx ON marketing_leads (campaign_id);
CREATE INDEX marketing_leads_follow_up_idx ON marketing_leads (next_follow_up_at) WHERE deleted_at IS NULL AND next_follow_up_at IS NOT NULL;
CREATE INDEX marketing_leads_email_idx ON marketing_leads (lower(email)) WHERE deleted_at IS NULL;
CREATE INDEX marketing_leads_phone_idx ON marketing_leads (regexp_replace(phone, '\D', '', 'g')) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX marketing_leads_external_idx ON marketing_leads (external_lead_id) WHERE external_lead_id IS NOT NULL;
ALTER TABLE social_contacts ADD CONSTRAINT social_contacts_lead_fk FOREIGN KEY (marketing_lead_id) REFERENCES marketing_leads(id);

-- History of who handled a marketing lead (the CRM's lead_assignments covers sales leads).
CREATE TABLE marketing_lead_assignments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketing_lead_id   uuid NOT NULL REFERENCES marketing_leads(id),
  from_user_id        uuid REFERENCES users(id),
  to_user_id          uuid REFERENCES users(id),
  reason              text NOT NULL,                  -- manual, auto, conversation, transfer
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id)
);
CREATE INDEX marketing_lead_assignments_lead_idx ON marketing_lead_assignments (marketing_lead_id, created_at DESC);

CREATE TABLE social_conversations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform            social_platform NOT NULL,
  social_account_id   uuid REFERENCES social_accounts(id),
  social_contact_id   uuid NOT NULL REFERENCES social_contacts(id),
  assigned_user_id    uuid REFERENCES users(id),
  status              conversation_status NOT NULL DEFAULT 'open',
  unread_count        int NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_at     timestamptz,
  last_message_preview text,
  last_inbound_at     timestamptz,                    -- WhatsApp's 24-hour reply window starts here
  closed_at           timestamptz,
  external_thread_id  text,
  last_synced_at      timestamptz,
  is_demo             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz
);
CREATE INDEX social_conversations_list_idx ON social_conversations (status, last_message_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX social_conversations_assigned_idx ON social_conversations (assigned_user_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX social_conversations_external_idx ON social_conversations (platform, external_thread_id) WHERE external_thread_id IS NOT NULL;

CREATE TABLE social_messages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id     uuid NOT NULL REFERENCES social_conversations(id),
  direction           message_direction NOT NULL,
  body                text NOT NULL CHECK (length(body) BETWEEN 1 AND 4096),
  delivery            message_delivery NOT NULL,
  sent_by             uuid REFERENCES users(id),     -- staff member for outbound messages
  error               text,
  external_message_id text,
  webhook_event_id    text,
  sent_at             timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (direction = 'inbound' OR sent_by IS NOT NULL)
);
CREATE INDEX social_messages_conversation_idx ON social_messages (conversation_id, sent_at);
CREATE UNIQUE INDEX social_messages_external_idx ON social_messages (external_message_id) WHERE external_message_id IS NOT NULL;

CREATE TABLE marketing_posts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title               text NOT NULL,
  caption             text NOT NULL DEFAULT '' CHECK (length(caption) <= 2200),
  hashtags            text[] NOT NULL DEFAULT '{}',
  -- text[] (not social_platform[]) so the driver returns a JavaScript array; values are checked below.
  platforms           text[] NOT NULL CHECK (cardinality(platforms) > 0 AND platforms <@ ARRAY['instagram', 'facebook']::text[]),
  campaign_id         uuid REFERENCES marketing_campaigns(id),
  status              post_status NOT NULL DEFAULT 'draft',
  scheduled_at        timestamptz,
  published_at        timestamptz,
  failure_reason      text,
  approved_by         uuid REFERENCES users(id),
  approved_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz,
  CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL)
);
CREATE INDEX marketing_posts_calendar_idx ON marketing_posts (scheduled_at) WHERE deleted_at IS NULL;
CREATE INDEX marketing_posts_status_idx ON marketing_posts (status) WHERE deleted_at IS NULL;

-- Uploaded images, or a placeholder describing the asset still to be produced.
CREATE TABLE post_media (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id             uuid NOT NULL REFERENCES marketing_posts(id) ON DELETE CASCADE,
  kind                text NOT NULL CHECK (kind IN ('image','placeholder')),
  storage_key         text,
  mime_type           text,
  description         text,                           -- alt text / what the placeholder should show
  sort_order          smallint NOT NULL DEFAULT 0,
  external_media_id   text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  CHECK (kind <> 'image' OR storage_key IS NOT NULL),
  CHECK (kind <> 'placeholder' OR description IS NOT NULL)
);
CREATE INDEX post_media_post_idx ON post_media (post_id, sort_order);

-- One row per platform a post goes to, so each platform keeps its own result and Meta post id.
CREATE TABLE content_schedules (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id             uuid NOT NULL REFERENCES marketing_posts(id) ON DELETE CASCADE,
  platform            social_platform NOT NULL,
  scheduled_at        timestamptz NOT NULL,
  status              text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','published','failed','cancelled')),
  simulated           boolean NOT NULL DEFAULT true,  -- true until a real provider publishes
  external_post_id    text,
  error               text,
  attempted_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, platform)
);
CREATE INDEX content_schedules_due_idx ON content_schedules (scheduled_at) WHERE status = 'scheduled';

CREATE TABLE marketing_approvals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                marketing_approval_kind NOT NULL,
  post_id             uuid REFERENCES marketing_posts(id),
  campaign_id         uuid REFERENCES marketing_campaigns(id),
  status              marketing_approval_status NOT NULL DEFAULT 'pending',
  -- What is asked for (e.g. the new budgets of a budget change) and a short summary for the list.
  payload             jsonb NOT NULL DEFAULT '{}',
  summary             text NOT NULL,
  request_note        text,
  requested_by        uuid NOT NULL REFERENCES users(id),
  decided_by          uuid REFERENCES users(id),
  decision_comment    text,
  requested_at        timestamptz NOT NULL DEFAULT now(),
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'post') = (post_id IS NOT NULL)),
  CHECK (kind = 'post' OR campaign_id IS NOT NULL),
  CHECK (decided_by IS NULL OR decided_by <> requested_by)
);
CREATE INDEX marketing_approvals_pending_idx ON marketing_approvals (kind, requested_at) WHERE status = 'pending';
-- One open request per item and kind.
CREATE UNIQUE INDEX marketing_approvals_open_post_idx ON marketing_approvals (post_id) WHERE status = 'pending' AND post_id IS NOT NULL;
CREATE UNIQUE INDEX marketing_approvals_open_campaign_idx ON marketing_approvals (campaign_id, kind) WHERE status = 'pending' AND campaign_id IS NOT NULL;

-- Every step of a request: submitted, approved, rejected, changes requested, cancelled.
CREATE TABLE approval_history (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id         uuid NOT NULL REFERENCES marketing_approvals(id),
  action              text NOT NULL CHECK (action IN ('submitted','approved','rejected','changes_requested','cancelled')),
  actor_id            uuid NOT NULL REFERENCES users(id),
  comment             text,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX approval_history_approval_idx ON approval_history (approval_id, created_at);

-- Activity feed and audit trail for everything in the Marketing Center.
CREATE TABLE marketing_activities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type         text NOT NULL CHECK (entity_type IN ('conversation','lead','post','campaign','approval','integration')),
  entity_id           uuid NOT NULL,
  action              text NOT NULL,                  -- e.g. message_sent, assigned, status_changed
  details             jsonb NOT NULL DEFAULT '{}',
  actor_id            uuid REFERENCES users(id),     -- NULL for platform events
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX marketing_activities_entity_idx ON marketing_activities (entity_type, entity_id, created_at DESC);
CREATE INDEX marketing_activities_recent_idx ON marketing_activities (created_at DESC);

CREATE TABLE internal_notes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type         text NOT NULL CHECK (entity_type IN ('conversation','lead')),
  entity_id           uuid NOT NULL,
  body                text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz
);
CREATE INDEX internal_notes_entity_idx ON internal_notes (entity_type, entity_id, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE marketing_tags (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  deleted_at          timestamptz
);
CREATE UNIQUE INDEX marketing_tags_name_idx ON marketing_tags (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE marketing_tag_links (
  tag_id              uuid NOT NULL REFERENCES marketing_tags(id),
  entity_type         text NOT NULL CHECK (entity_type IN ('conversation','lead')),
  entity_id           uuid NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  PRIMARY KEY (tag_id, entity_type, entity_id)
);
CREATE INDEX marketing_tag_links_entity_idx ON marketing_tag_links (entity_type, entity_id);

-- Who answers which platform's new conversations (round robin among active rows).
CREATE TABLE agent_assignments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id),
  platform            social_platform NOT NULL,
  is_active           boolean NOT NULL DEFAULT true,
  last_assigned_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES users(id),
  updated_by          uuid REFERENCES users(id),
  UNIQUE (user_id, platform)
);

-- Marketing Center settings (one row).
CREATE TABLE marketing_settings (
  id                  smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Marketing managers may approve posts (directors and admins always can).
  managers_approve_posts boolean NOT NULL DEFAULT true,
  -- New conversations go round robin to agent_assignments; otherwise they wait unassigned.
  auto_assign_conversations boolean NOT NULL DEFAULT false,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid REFERENCES users(id)
);
INSERT INTO marketing_settings (id) VALUES (1);

INSERT INTO social_accounts (provider, platform) VALUES
  ('instagram_graph', 'instagram'),
  ('instagram_messaging', 'instagram'),
  ('facebook_graph', 'facebook'),
  ('facebook_lead_ads', 'facebook'),
  ('whatsapp_cloud', 'whatsapp'),
  ('meta_marketing', NULL);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['social_accounts','lead_sources','marketing_campaigns','campaign_analytics','social_contacts','marketing_leads',
    'social_conversations','marketing_posts','content_schedules','marketing_approvals','internal_notes','marketing_tags','agent_assignments','marketing_settings']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION marketing_touch_updated_at()', t || '_touch', t);
  END LOOP;
END $$;

COMMIT;
