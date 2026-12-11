-- LSRE-MS database schema (PostgreSQL 16)
-- Internal tool: Dubai secondary sales brokerage + off-plan sales.
-- See docs/SPEC.md. Money is AED, numeric(14,2). Timestamps are UTC (timestamptz).

BEGIN;

CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
CREATE TYPE user_role        AS ENUM ('admin','management','sales_manager','agent','listing_coordinator','finance','compliance');
CREATE TYPE contact_kind     AS ENUM ('individual','company');
CREATE TYPE id_doc_type      AS ENUM ('emirates_id','passport','residence_visa','trade_licence','other');
CREATE TYPE cdd_level        AS ENUM ('simplified','standard','enhanced');
CREATE TYPE risk_rating      AS ENUM ('low','medium','high');
CREATE TYPE screening_result AS ENUM ('clear','potential_match','confirmed_match');
CREATE TYPE kyc_status       AS ENUM ('pending','approved','rejected','expired');
CREATE TYPE lead_source      AS ENUM ('property_finder','bayut','dubizzle','website','meta_ads','google_ads','whatsapp','walk_in','referral','developer_event','existing_client','other');
CREATE TYPE lead_type        AS ENUM ('secondary_buyer','secondary_seller','offplan_buyer','investor');
CREATE TYPE lead_status      AS ENUM ('new','contacted','qualified','viewing','negotiating','converted','lost','in_pool');
CREATE TYPE activity_type    AS ENUM ('call','whatsapp','email','meeting','viewing','note','task');
CREATE TYPE property_type    AS ENUM ('apartment','villa','townhouse','penthouse','duplex','plot','office','retail','warehouse','other');
CREATE TYPE tenure_type      AS ENUM ('freehold','leasehold');
CREATE TYPE occupancy_status AS ENUM ('vacant','owner_occupied','tenanted');
CREATE TYPE listing_status   AS ENUM ('draft','active','under_offer','sold','withdrawn','expired');
CREATE TYPE portal           AS ENUM ('property_finder','bayut','dubizzle','website');
CREATE TYPE publication_status AS ENUM ('pending','published','unpublished','error');
CREATE TYPE project_status   AS ENUM ('pre_launch','launched','under_construction','completed','on_hold','cancelled');
CREATE TYPE inventory_status AS ENUM ('available','on_hold','reserved','booked','sold','withdrawn');
CREATE TYPE milestone_trigger AS ENUM ('on_booking','fixed_date','months_after_booking','construction_percent','on_handover','months_after_handover');
CREATE TYPE deal_type        AS ENUM ('secondary','offplan');
CREATE TYPE deal_stage       AS ENUM (
  -- secondary
  'viewing','offer_accepted','form_b_signed','mou_signed','mortgage_valuation','noc_obtained',
  'mortgage_clearance','transfer_scheduled','transferred',
  -- off-plan
  'eoi','unit_reserved','booked','spa_signed','oqood_registered','commission_eligible','commission_invoiced',
  -- shared terminal stages
  'closed','fallen_through','cancelled');
CREATE TYPE deal_party_role  AS ENUM ('buyer','seller','developer','buyer_representative','seller_representative');
CREATE TYPE finance_type     AS ENUM ('cash','mortgage','developer_plan');
CREATE TYPE rera_form        AS ENUM ('form_a','form_b','form_f','form_i');
CREATE TYPE payment_kind     AS ENUM ('security_deposit','eoi_deposit','booking_payment','installment','dld_fee','oqood_fee','noc_fee','trustee_fee','mortgage_registration_fee','balance_payment','refund','other');
CREATE TYPE payment_method   AS ENUM ('bank_transfer','cheque','managers_cheque','card','cash','virtual_asset','other');
CREATE TYPE payment_status   AS ENUM ('scheduled','due','paid','partially_paid','bounced','refunded','cancelled');
CREATE TYPE commission_payer AS ENUM ('buyer','seller','developer','co_broker');
CREATE TYPE commission_status AS ENUM ('expected','eligible','invoiced','received','written_off');
CREATE TYPE split_beneficiary AS ENUM ('company','agent','listing_agent','lead_source','manager','co_broker','referrer');
CREATE TYPE payout_status    AS ENUM ('not_payable','payable','approved','paid','cancelled');
CREATE TYPE invoice_status   AS ENUM ('draft','issued','partially_paid','paid','void');
CREATE TYPE invoice_kind     AS ENUM ('tax_invoice','credit_note');
CREATE TYPE approval_kind    AS ENUM ('commission_discount','split_change','payout_batch','cross_team_reassign','high_risk_kyc','bulk_export');
CREATE TYPE approval_status  AS ENUM ('pending','approved','rejected','cancelled');
CREATE TYPE aml_report_type  AS ENUM ('rear','str','sar','other');
CREATE TYPE audit_action     AS ENUM ('insert','update','delete','view_sensitive','export','login');

-- ---------------------------------------------------------------------------
-- Settings (every regulated fee/threshold lives here, never hard-coded)
-- ---------------------------------------------------------------------------
CREATE TABLE fee_rules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key             text NOT NULL,                 -- e.g. 'dld_transfer_fee_pct'
  value_numeric   numeric(14,4),
  value_text      text,
  description     text NOT NULL,
  effective_from  date NOT NULL,
  effective_to    date,
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  UNIQUE (key, effective_from)
);

CREATE TABLE company (
  id              smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),  -- single row
  legal_name      text NOT NULL,
  legal_name_ar   text,
  orn             text NOT NULL,                 -- RERA office registration number
  trade_licence_no text NOT NULL,
  trn             text,                          -- VAT tax registration number
  address         text
);

-- ---------------------------------------------------------------------------
-- Users and teams
-- ---------------------------------------------------------------------------
CREATE TABLE teams (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL UNIQUE,
  manager_id      uuid,                          -- FK added after users
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE commission_tiers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL UNIQUE,          -- e.g. 'Junior', 'Senior', 'Elite'
  agent_share_pct numeric(5,2) NOT NULL CHECK (agent_share_pct BETWEEN 0 AND 100)
);

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sso_subject     text UNIQUE,                   -- id from Microsoft 365 / Google
  email           citext NOT NULL UNIQUE,
  full_name       text NOT NULL,
  full_name_ar    text,
  phone           text,
  role            user_role NOT NULL,
  team_id         uuid REFERENCES teams(id),
  commission_tier_id uuid REFERENCES commission_tiers(id),
  brn             text UNIQUE,                   -- RERA broker registration number
  brn_expiry      date,
  languages       text[] NOT NULL DEFAULT '{}',
  is_active       boolean NOT NULL DEFAULT true,
  deactivated_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (role <> 'agent' OR brn IS NOT NULL OR NOT is_active)
);

ALTER TABLE teams ADD CONSTRAINT teams_manager_fk FOREIGN KEY (manager_id) REFERENCES users(id);

-- ---------------------------------------------------------------------------
-- Contacts and KYC
-- ---------------------------------------------------------------------------
CREATE TABLE contacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            contact_kind NOT NULL,
  full_name       text NOT NULL,                 -- person name or company legal name
  full_name_ar    text,
  nationality     char(2),                       -- ISO 3166-1 alpha-2 (KYC only; never used to filter clients)
  date_of_birth   date,
  primary_phone   text,
  whatsapp_phone  text,
  email           citext,
  preferred_language text DEFAULT 'en',
  is_uae_resident boolean,
  trn             text,                          -- for companies invoiced with VAT
  owner_user_id   uuid REFERENCES users(id),     -- responsible agent
  source          lead_source,
  notes           text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contacts_phone_idx ON contacts (primary_phone);
CREATE INDEX contacts_email_idx ON contacts (email);
CREATE INDEX contacts_owner_idx ON contacts (owner_user_id);

CREATE TABLE contact_identity_documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  doc_type        id_doc_type NOT NULL,
  doc_number      text NOT NULL,                 -- encrypt at application layer
  issuing_country char(2),
  issue_date      date,
  expiry_date     date,
  document_id     uuid,                          -- scanned copy, FK added after documents
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (doc_type, doc_number, issuing_country)
);
CREATE INDEX cid_expiry_idx ON contact_identity_documents (expiry_date);

CREATE TABLE company_beneficial_owners (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_contact_id uuid NOT NULL REFERENCES contacts(id),
  owner_contact_id   uuid NOT NULL REFERENCES contacts(id),
  ownership_pct   numeric(5,2) NOT NULL CHECK (ownership_pct > 0 AND ownership_pct <= 100),
  is_signatory    boolean NOT NULL DEFAULT false,
  CHECK (company_contact_id <> owner_contact_id),
  UNIQUE (company_contact_id, owner_contact_id)
);

CREATE TABLE kyc_checks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id      uuid NOT NULL REFERENCES contacts(id),
  status          kyc_status NOT NULL DEFAULT 'pending',
  cdd_level       cdd_level NOT NULL DEFAULT 'standard',
  risk            risk_rating,
  is_pep          boolean,
  sanctions_result screening_result,
  screening_provider text,
  screening_reference text,
  screened_at     timestamptz,
  source_of_funds text,
  source_of_wealth text,
  reviewed_by     uuid REFERENCES users(id),
  reviewed_at     timestamptz,
  valid_until     date,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- enhanced due diligence needs both source-of-funds and source-of-wealth before approval
  CHECK (status <> 'approved' OR cdd_level <> 'enhanced'
         OR (source_of_funds IS NOT NULL AND source_of_wealth IS NOT NULL)),
  CHECK (status <> 'approved' OR (sanctions_result IS NOT NULL AND reviewed_by IS NOT NULL)),
  CHECK (status <> 'approved' OR sanctions_result <> 'confirmed_match')
);
CREATE INDEX kyc_contact_idx ON kyc_checks (contact_id, status);

-- ---------------------------------------------------------------------------
-- Locations
-- ---------------------------------------------------------------------------
CREATE TABLE communities (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL UNIQUE,          -- e.g. 'Dubai Marina'
  name_ar         text,
  dld_area_code   text
);

CREATE TABLE buildings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id    uuid NOT NULL REFERENCES communities(id),
  name            text NOT NULL,
  name_ar         text,
  developer_id    uuid,                          -- FK added after developers
  completion_year smallint,
  UNIQUE (community_id, name)
);

-- ---------------------------------------------------------------------------
-- Leads and activity
-- ---------------------------------------------------------------------------
CREATE TABLE leads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id      uuid NOT NULL REFERENCES contacts(id),
  lead_type       lead_type NOT NULL,
  source          lead_source NOT NULL,
  source_reference text,                         -- portal lead id, campaign id, referrer name
  referred_by_contact_id uuid REFERENCES contacts(id),
  status          lead_status NOT NULL DEFAULT 'new',
  owner_user_id   uuid REFERENCES users(id),     -- NULL while in team pool
  team_id         uuid REFERENCES teams(id),
  assigned_at     timestamptz,
  last_activity_at timestamptz,
  -- requirements
  budget_min      numeric(14,2),
  budget_max      numeric(14,2),
  property_types  property_type[] NOT NULL DEFAULT '{}',
  bedrooms_min    smallint,
  bedrooms_max    smallint,
  community_ids   uuid[] NOT NULL DEFAULT '{}',
  wants_ready     boolean,
  wants_offplan   boolean,
  finance         finance_type,
  purpose         text,                          -- live in / invest / golden visa
  lost_reason     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (budget_max IS NULL OR budget_min IS NULL OR budget_max >= budget_min),
  CHECK (status <> 'in_pool' OR owner_user_id IS NULL)
);
CREATE INDEX leads_owner_status_idx ON leads (owner_user_id, status);
CREATE INDEX leads_pool_idx ON leads (team_id) WHERE status = 'in_pool';

CREATE TABLE lead_assignments (                  -- history of who owned a lead
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id         uuid NOT NULL REFERENCES leads(id),
  from_user_id    uuid REFERENCES users(id),
  to_user_id      uuid REFERENCES users(id),
  reason          text NOT NULL,                 -- 'round_robin', 'manual', 'pool_reclaim', ...
  assigned_by     uuid REFERENCES users(id),     -- NULL = system
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Secondary market: properties and listings
-- ---------------------------------------------------------------------------
CREATE TABLE properties (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id    uuid NOT NULL REFERENCES communities(id),
  building_id     uuid REFERENCES buildings(id),
  unit_number     text,
  dld_property_number text,
  title_deed_number text,
  makani_number   text,
  property_type   property_type NOT NULL,
  bedrooms        smallint,                      -- 0 = studio
  bathrooms       smallint,
  size_sqft       numeric(10,2) CHECK (size_sqft > 0),
  plot_sqft       numeric(10,2),
  view            text,
  parking_spaces  smallint,
  tenure          tenure_type NOT NULL DEFAULT 'freehold',
  occupancy       occupancy_status,
  lease_end_date  date,
  CHECK (occupancy IS DISTINCT FROM 'tenanted' OR lease_end_date IS NOT NULL),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (building_id, unit_number)
);

CREATE TABLE property_owners (
  property_id     uuid NOT NULL REFERENCES properties(id),
  contact_id      uuid NOT NULL REFERENCES contacts(id),
  share_pct       numeric(5,2) NOT NULL DEFAULT 100 CHECK (share_pct > 0 AND share_pct <= 100),
  has_mortgage    boolean,
  mortgage_bank   text,
  PRIMARY KEY (property_id, contact_id)
);

CREATE TABLE listings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference       text NOT NULL UNIQUE,          -- our listing ref
  property_id     uuid NOT NULL REFERENCES properties(id),
  listing_agent_id uuid NOT NULL REFERENCES users(id),
  status          listing_status NOT NULL DEFAULT 'draft',
  asking_price    numeric(14,2) NOT NULL CHECK (asking_price > 0),
  is_exclusive    boolean NOT NULL DEFAULT false,
  form_a_document_id uuid,                       -- FK added after documents
  form_a_signed_on date,
  form_a_expiry   date,
  permit_number   text,                          -- DLD advertising permit (Trakheesi)
  permit_expiry   date,
  title_en        text,
  title_ar        text,
  description_en  text,
  description_ar  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  -- cannot be active without a valid Form A and advertising permit
  CHECK (status <> 'active' OR (form_a_signed_on IS NOT NULL AND form_a_expiry IS NOT NULL
                                AND permit_number IS NOT NULL AND permit_expiry IS NOT NULL))
);
CREATE INDEX listings_permit_expiry_idx ON listings (permit_expiry) WHERE status = 'active';

CREATE TABLE listing_price_history (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id      uuid NOT NULL REFERENCES listings(id),
  price           numeric(14,2) NOT NULL,
  changed_by      uuid REFERENCES users(id),
  changed_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_media (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id      uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  storage_key     text NOT NULL,
  kind            text NOT NULL DEFAULT 'photo', -- photo, floor_plan, video
  sort_order      smallint NOT NULL DEFAULT 0
);

CREATE TABLE listing_publications (
  listing_id      uuid NOT NULL REFERENCES listings(id),
  portal          portal NOT NULL,
  status          publication_status NOT NULL DEFAULT 'pending',
  external_id     text,
  last_synced_at  timestamptz,
  last_error      text,
  PRIMARY KEY (listing_id, portal)
);

-- ---------------------------------------------------------------------------
-- Off-plan: developers, projects, inventory, payment plans
-- ---------------------------------------------------------------------------
CREATE TABLE developers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL UNIQUE,
  name_ar         text,
  trn             text,
  agency_registration_id text,                   -- our registration with this developer
  agency_agreement_expiry date,
  default_commission_pct numeric(5,2),
  default_eligibility_pct numeric(5,2),          -- % buyer must pay before commission is due
  payment_terms_days smallint,
  notes           text
);

ALTER TABLE buildings ADD CONSTRAINT buildings_developer_fk FOREIGN KEY (developer_id) REFERENCES developers(id);

CREATE TABLE projects (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  developer_id    uuid NOT NULL REFERENCES developers(id),
  community_id    uuid REFERENCES communities(id),
  name            text NOT NULL,
  name_ar         text,
  rera_project_number text,
  escrow_account_number text,
  escrow_bank     text,
  status          project_status NOT NULL DEFAULT 'launched',
  launch_date     date,
  expected_handover date,
  construction_pct numeric(5,2) CHECK (construction_pct BETWEEN 0 AND 100),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (developer_id, name)
);

CREATE TABLE project_commission_rules (          -- project-specific rates and incentives
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id),
  commission_pct  numeric(5,2) NOT NULL CHECK (commission_pct >= 0),
  extra_incentive_amount numeric(14,2) NOT NULL DEFAULT 0,
  eligibility_pct numeric(5,2) NOT NULL CHECK (eligibility_pct BETWEEN 0 AND 100),
  valid_from      date NOT NULL,
  valid_to        date,
  notes           text
);

CREATE TABLE payment_plans (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id),
  name            text NOT NULL,                 -- e.g. '60/40', '1% monthly post-handover'
  is_active       boolean NOT NULL DEFAULT true,
  UNIQUE (project_id, name)
);

CREATE TABLE payment_plan_milestones (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_plan_id uuid NOT NULL REFERENCES payment_plans(id) ON DELETE CASCADE,
  seq             smallint NOT NULL,
  label           text NOT NULL,
  percent         numeric(5,2) NOT NULL CHECK (percent > 0 AND percent <= 100),
  trigger         milestone_trigger NOT NULL,
  trigger_date    date,
  trigger_months  smallint,
  trigger_construction_pct numeric(5,2),
  UNIQUE (payment_plan_id, seq)
);

CREATE TABLE project_units (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id),
  unit_number     text NOT NULL,
  property_type   property_type NOT NULL,
  bedrooms        smallint,
  size_sqft       numeric(10,2) CHECK (size_sqft > 0),
  floor           text,
  view            text,
  price           numeric(14,2) NOT NULL CHECK (price > 0),
  status          inventory_status NOT NULL DEFAULT 'available',
  hold_until      timestamptz,
  price_list_date date,                          -- which developer price list this came from
  UNIQUE (project_id, unit_number)
);

-- ---------------------------------------------------------------------------
-- Deals
-- ---------------------------------------------------------------------------
CREATE TABLE co_broker_agencies (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  orn             text UNIQUE,
  trn             text,
  contact_name    text,
  contact_brn     text,
  phone           text,
  email           citext
);

CREATE TABLE deals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference       text NOT NULL UNIQUE,
  deal_type       deal_type NOT NULL,
  stage           deal_stage NOT NULL,
  lead_id         uuid REFERENCES leads(id),
  listing_id      uuid REFERENCES listings(id),         -- secondary
  property_id     uuid REFERENCES properties(id),       -- secondary
  project_unit_id uuid REFERENCES project_units(id),    -- off-plan
  payment_plan_id uuid REFERENCES payment_plans(id),    -- off-plan
  agreed_price    numeric(14,2) CHECK (agreed_price > 0),
  finance         finance_type,
  mortgage_bank   text,
  co_broker_agency_id uuid REFERENCES co_broker_agencies(id),
  co_broker_side  text CHECK (co_broker_side IN ('buyer','seller')),
  team_id         uuid REFERENCES teams(id),
  expected_close_date date,
  closed_at       timestamptz,
  exit_reason     text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (deal_type <> 'secondary' OR (property_id IS NOT NULL AND project_unit_id IS NULL)),
  CHECK (deal_type <> 'offplan'   OR (project_unit_id IS NOT NULL AND property_id IS NULL)),
  CHECK (deal_type <> 'secondary' OR stage IN ('viewing','offer_accepted','form_b_signed','mou_signed',
         'mortgage_valuation','noc_obtained','mortgage_clearance','transfer_scheduled','transferred',
         'closed','fallen_through')),
  CHECK (deal_type <> 'offplan' OR stage IN ('eoi','unit_reserved','booked','spa_signed','oqood_registered',
         'commission_eligible','commission_invoiced','closed','cancelled')),
  CHECK (stage NOT IN ('fallen_through','cancelled') OR exit_reason IS NOT NULL),
  CHECK ((co_broker_agency_id IS NULL) = (co_broker_side IS NULL))
);
CREATE INDEX deals_stage_idx ON deals (deal_type, stage);
CREATE UNIQUE INDEX deals_one_live_per_unit ON deals (project_unit_id)
  WHERE project_unit_id IS NOT NULL AND stage NOT IN ('cancelled','fallen_through');

CREATE TABLE deal_parties (
  deal_id         uuid NOT NULL REFERENCES deals(id),
  contact_id      uuid NOT NULL REFERENCES contacts(id),
  role            deal_party_role NOT NULL,
  share_pct       numeric(5,2) CHECK (share_pct > 0 AND share_pct <= 100),
  PRIMARY KEY (deal_id, contact_id, role)
);

CREATE TABLE deal_agents (
  deal_id         uuid NOT NULL REFERENCES deals(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  is_primary      boolean NOT NULL DEFAULT false,
  PRIMARY KEY (deal_id, user_id)
);
CREATE UNIQUE INDEX deal_agents_one_primary ON deal_agents (deal_id) WHERE is_primary;

CREATE TABLE deal_stage_history (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES deals(id),
  from_stage      deal_stage,
  to_stage        deal_stage NOT NULL,
  changed_by      uuid REFERENCES users(id),
  changed_at      timestamptz NOT NULL DEFAULT now(),
  note            text
);

CREATE TABLE deal_forms (                        -- RERA forms A, B, F, I
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid REFERENCES deals(id),
  listing_id      uuid REFERENCES listings(id),  -- Form A belongs to a listing
  form            rera_form NOT NULL,
  form_reference  text,
  signed_on       date,
  expiry          date,
  document_id     uuid,                          -- FK added after documents
  CHECK ((deal_id IS NOT NULL) OR (listing_id IS NOT NULL AND form = 'form_a'))
);

CREATE TABLE deal_checklist_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  stage           deal_stage NOT NULL,
  label           text NOT NULL,                 -- e.g. 'Developer NOC received'
  is_required     boolean NOT NULL DEFAULT true,
  done_at         timestamptz,
  done_by         uuid REFERENCES users(id)
);

-- Money moving in a deal (whether or not it passes through us)
CREATE TABLE deal_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES deals(id),
  kind            payment_kind NOT NULL,
  milestone_id    uuid REFERENCES payment_plan_milestones(id),
  payer_contact_id uuid REFERENCES contacts(id),
  payee           text,                          -- 'seller', 'developer escrow', 'DLD', ...
  amount_due      numeric(14,2) NOT NULL CHECK (amount_due >= 0),
  amount_paid     numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  due_date        date,
  paid_date       date,
  method          payment_method,
  cheque_number   text,
  bank            text,
  status          payment_status NOT NULL DEFAULT 'scheduled',
  held_by_company boolean NOT NULL DEFAULT false, -- e.g. Form F deposit cheque in our safe
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (held_by_company AND kind IN ('booking_payment','installment'))) -- off-plan money goes to escrow
);
CREATE INDEX deal_payments_due_idx ON deal_payments (due_date) WHERE status IN ('scheduled','due','partially_paid');

-- ---------------------------------------------------------------------------
-- Commissions, splits, payouts
-- ---------------------------------------------------------------------------
CREATE TABLE commissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES deals(id),
  payer           commission_payer NOT NULL,
  payer_contact_id uuid REFERENCES contacts(id),
  payer_developer_id uuid REFERENCES developers(id),
  payer_co_broker_id uuid REFERENCES co_broker_agencies(id),
  rate_pct        numeric(5,2),
  amount          numeric(14,2) NOT NULL CHECK (amount >= 0),   -- excl. VAT
  vat_amount      numeric(14,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  status          commission_status NOT NULL DEFAULT 'expected',
  eligible_on     date,
  received_amount numeric(14,2) NOT NULL DEFAULT 0,
  received_on     date,
  discount_approval_id uuid,                     -- FK added after approvals
  CHECK (payer <> 'developer' OR payer_developer_id IS NOT NULL),
  CHECK (payer <> 'co_broker' OR payer_co_broker_id IS NOT NULL),
  CHECK (payer NOT IN ('buyer','seller') OR payer_contact_id IS NOT NULL)
);

CREATE TABLE commission_splits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_id   uuid NOT NULL REFERENCES commissions(id),
  beneficiary     split_beneficiary NOT NULL,
  user_id         uuid REFERENCES users(id),
  co_broker_id    uuid REFERENCES co_broker_agencies(id),
  referrer_contact_id uuid REFERENCES contacts(id),
  share_pct       numeric(5,2) NOT NULL CHECK (share_pct >= 0 AND share_pct <= 100),
  amount          numeric(14,2) NOT NULL CHECK (amount >= 0),
  payout_status   payout_status NOT NULL DEFAULT 'not_payable',
  payout_batch_id uuid,                          -- FK added after payout_batches
  CHECK (beneficiary NOT IN ('agent','listing_agent','manager') OR user_id IS NOT NULL),
  CHECK (beneficiary <> 'co_broker' OR co_broker_id IS NOT NULL)
);

CREATE TABLE payout_batches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_label    text NOT NULL,                 -- e.g. '2027-01'
  approval_id     uuid,                          -- FK added after approvals
  paid_at         timestamptz,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE commission_splits ADD CONSTRAINT splits_batch_fk FOREIGN KEY (payout_batch_id) REFERENCES payout_batches(id);

-- ---------------------------------------------------------------------------
-- Invoices (FTA tax invoices; accounting ledger stays in Zoho Books / Xero)
-- ---------------------------------------------------------------------------
CREATE TABLE invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number          text NOT NULL UNIQUE,          -- sequential
  kind            invoice_kind NOT NULL DEFAULT 'tax_invoice',
  credit_note_for uuid REFERENCES invoices(id),
  commission_id   uuid REFERENCES commissions(id),
  bill_to_name    text NOT NULL,
  bill_to_trn     text,
  bill_to_address text,
  issue_date      date NOT NULL,
  supply_date     date,
  due_date        date,
  subtotal        numeric(14,2) NOT NULL,
  vat_rate_pct    numeric(5,2) NOT NULL,
  vat_amount      numeric(14,2) NOT NULL,
  total           numeric(14,2) NOT NULL,
  status          invoice_status NOT NULL DEFAULT 'draft',
  accounting_external_id text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (total = subtotal + vat_amount),
  CHECK (kind <> 'credit_note' OR credit_note_for IS NOT NULL)
);

CREATE TABLE invoice_lines (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description     text NOT NULL,
  quantity        numeric(10,2) NOT NULL DEFAULT 1,
  unit_price      numeric(14,2) NOT NULL,
  vat_rate_pct    numeric(5,2) NOT NULL,
  line_total      numeric(14,2) NOT NULL
);

-- ---------------------------------------------------------------------------
-- Documents (files in object storage; sensitive ones encrypted and access-logged)
-- ---------------------------------------------------------------------------
CREATE TABLE documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type      text NOT NULL CHECK (owner_type IN ('contact','listing','property','project','developer','deal','user','company')),
  owner_id        uuid NOT NULL,
  doc_type        text NOT NULL,                 -- 'emirates_id','title_deed','form_f','spa','oqood','noc',...
  file_name       text NOT NULL,
  storage_key     text NOT NULL UNIQUE,
  mime_type       text,
  size_bytes      bigint,
  sha256          text,
  is_sensitive    boolean NOT NULL DEFAULT false,
  expiry_date     date,
  uploaded_by     uuid REFERENCES users(id),
  uploaded_at     timestamptz NOT NULL DEFAULT now(),
  retain_until    date                           -- deletion blocked before this date (AML retention)
);
CREATE INDEX documents_owner_idx ON documents (owner_type, owner_id);
CREATE INDEX documents_expiry_idx ON documents (expiry_date) WHERE expiry_date IS NOT NULL;

ALTER TABLE contact_identity_documents ADD CONSTRAINT cid_document_fk FOREIGN KEY (document_id) REFERENCES documents(id);
ALTER TABLE listings  ADD CONSTRAINT listings_form_a_fk FOREIGN KEY (form_a_document_id) REFERENCES documents(id);
ALTER TABLE deal_forms ADD CONSTRAINT deal_forms_document_fk FOREIGN KEY (document_id) REFERENCES documents(id);

-- ---------------------------------------------------------------------------
-- Activities (after deals/listings so they can link to them)
-- ---------------------------------------------------------------------------
CREATE TABLE activities (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type            activity_type NOT NULL,
  contact_id      uuid REFERENCES contacts(id),
  lead_id         uuid REFERENCES leads(id),
  deal_id         uuid REFERENCES deals(id),
  listing_id      uuid REFERENCES listings(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  subject         text,
  body            text,
  due_at          timestamptz,                   -- tasks and viewings
  completed_at    timestamptz,
  external_message_id text,                      -- WhatsApp / email id
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (contact_id IS NOT NULL OR lead_id IS NOT NULL OR deal_id IS NOT NULL OR listing_id IS NOT NULL)
);
CREATE INDEX activities_lead_idx ON activities (lead_id, created_at DESC);
CREATE INDEX activities_due_idx ON activities (user_id, due_at) WHERE completed_at IS NULL;

-- ---------------------------------------------------------------------------
-- Approvals
-- ---------------------------------------------------------------------------
CREATE TABLE approvals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            approval_kind NOT NULL,
  entity_type     text NOT NULL,
  entity_id       uuid NOT NULL,
  requested_by    uuid NOT NULL REFERENCES users(id),
  approver_id     uuid REFERENCES users(id),
  status          approval_status NOT NULL DEFAULT 'pending',
  request_note    text,
  decision_note   text,
  payload         jsonb,                         -- proposed values, e.g. new split
  requested_at    timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz,
  CHECK (approver_id IS NULL OR approver_id <> requested_by),
  CHECK ((status IN ('approved','rejected')) = (decided_at IS NOT NULL AND approver_id IS NOT NULL))
);
CREATE INDEX approvals_pending_idx ON approvals (approver_id) WHERE status = 'pending';

ALTER TABLE commissions    ADD CONSTRAINT commissions_discount_approval_fk FOREIGN KEY (discount_approval_id) REFERENCES approvals(id);
ALTER TABLE payout_batches ADD CONSTRAINT payout_batches_approval_fk FOREIGN KEY (approval_id) REFERENCES approvals(id);

-- ---------------------------------------------------------------------------
-- AML reporting (submission happens in goAML; we record it)
-- ---------------------------------------------------------------------------
CREATE TABLE aml_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type     aml_report_type NOT NULL,
  deal_id         uuid REFERENCES deals(id),
  contact_id      uuid REFERENCES contacts(id),
  trigger_payment_id uuid REFERENCES deal_payments(id),
  reason          text NOT NULL,
  status          text NOT NULL DEFAULT 'to_submit' CHECK (status IN ('to_submit','submitted','not_required')),
  goaml_reference text,
  submitted_by    uuid REFERENCES users(id),
  submitted_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'submitted' OR (goaml_reference IS NOT NULL AND submitted_at IS NOT NULL))
);

-- Cash / virtual-asset payment at or above the threshold creates an AML report task.
CREATE FUNCTION fee_rule(p_key text, p_on date DEFAULT current_date) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT value_numeric FROM fee_rules
   WHERE key = p_key AND effective_from <= p_on AND (effective_to IS NULL OR effective_to > p_on)
   ORDER BY effective_from DESC LIMIT 1
$$;

CREATE FUNCTION flag_aml_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE threshold numeric;
BEGIN
  IF NEW.method IN ('cash','virtual_asset') AND NEW.amount_paid > 0 THEN
    threshold := fee_rule('aml_cash_reporting_threshold_aed', coalesce(NEW.paid_date, current_date));
    IF threshold IS NOT NULL AND NEW.amount_paid >= threshold
       AND NOT EXISTS (SELECT 1 FROM aml_reports WHERE trigger_payment_id = NEW.id) THEN
      INSERT INTO aml_reports (report_type, deal_id, contact_id, trigger_payment_id, reason)
      VALUES ('rear', NEW.deal_id, NEW.payer_contact_id, NEW.id,
              format('%s payment of AED %s at or above threshold AED %s', NEW.method, NEW.amount_paid, trim_scale(threshold)));
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER deal_payments_aml AFTER INSERT OR UPDATE OF amount_paid, method ON deal_payments
  FOR EACH ROW EXECUTE FUNCTION flag_aml_payment();

-- ---------------------------------------------------------------------------
-- Deal stage gate: approved KYC for all buyers/sellers before passing offer/reservation
-- ---------------------------------------------------------------------------
CREATE FUNCTION enforce_deal_stage_gates() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE missing int;
BEGIN
  IF NEW.stage IN ('form_b_signed','mou_signed','mortgage_valuation','noc_obtained','mortgage_clearance',
                   'transfer_scheduled','transferred','booked','spa_signed','oqood_registered',
                   'commission_eligible','commission_invoiced','closed') THEN
    IF NOT EXISTS (SELECT 1 FROM deal_parties WHERE deal_id = NEW.id AND role = 'buyer') THEN
      RAISE EXCEPTION 'Deal %: add at least one buyer before moving to stage %', NEW.reference, NEW.stage;
    END IF;

    SELECT count(*) INTO missing
      FROM deal_parties dp
     WHERE dp.deal_id = NEW.id AND dp.role IN ('buyer','seller')
       AND NOT EXISTS (SELECT 1 FROM kyc_checks k
                        WHERE k.contact_id = dp.contact_id AND k.status = 'approved'
                          AND (k.valid_until IS NULL OR k.valid_until >= current_date));
    IF missing > 0 THEN
      RAISE EXCEPTION 'Deal %: % buyer/seller(s) without approved KYC; cannot move to stage %',
        NEW.reference, missing, NEW.stage;
    END IF;

    SELECT count(*) INTO missing
      FROM deal_parties dp
      JOIN contact_identity_documents cid ON cid.contact_id = dp.contact_id
     WHERE dp.deal_id = NEW.id AND dp.role IN ('buyer','seller')
       AND cid.expiry_date < current_date
       AND NOT EXISTS (SELECT 1 FROM contact_identity_documents c2
                        WHERE c2.contact_id = cid.contact_id AND c2.doc_type = cid.doc_type
                          AND (c2.expiry_date IS NULL OR c2.expiry_date >= current_date));
    IF missing > 0 AND NEW.stage IN ('transfer_scheduled','transferred','booked','spa_signed') THEN
      RAISE EXCEPTION 'Deal %: a buyer/seller has an expired ID document with no valid replacement', NEW.reference;
    END IF;
  END IF;

  IF NEW.stage = 'closed' AND NOT EXISTS (SELECT 1 FROM commissions c WHERE c.deal_id = NEW.id) THEN
    RAISE EXCEPTION 'Deal %: cannot close without commission records', NEW.reference;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.stage IS DISTINCT FROM OLD.stage THEN
    INSERT INTO deal_stage_history (deal_id, from_stage, to_stage, changed_by)
    VALUES (NEW.id, OLD.stage, NEW.stage, nullif(current_setting('app.user_id', true), '')::uuid);
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER deals_stage_gates BEFORE INSERT OR UPDATE OF stage ON deals
  FOR EACH ROW EXECUTE FUNCTION enforce_deal_stage_gates();

-- ---------------------------------------------------------------------------
-- Audit log (application writes rows; app sets `app.user_id` per request)
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id              bigserial PRIMARY KEY,
  user_id         uuid REFERENCES users(id),
  action          audit_action NOT NULL,
  entity_type     text NOT NULL,
  entity_id       uuid,
  old_values      jsonb,
  new_values      jsonb,
  ip_address      inet,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_log (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_user_idx ON audit_log (user_id, created_at DESC);

CREATE TABLE data_exports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id),
  entity_type     text NOT NULL,
  row_count       int NOT NULL,
  filters         jsonb,
  approval_id     uuid REFERENCES approvals(id),
  watermark       text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Starting fee rules. VERIFY every value with current DLD / RERA / FTA guidance before go-live.
-- ---------------------------------------------------------------------------
INSERT INTO fee_rules (key, value_numeric, description, effective_from) VALUES
  ('vat_rate_pct',                      5,     'UAE VAT standard rate',                                          '2018-01-01'),
  ('dld_transfer_fee_pct',              4,     'DLD transfer / Oqood registration fee, % of price',             '2013-01-01'),
  ('secondary_buyer_commission_pct',    2,     'Default commission charged to secondary buyer',                  '2024-01-01'),
  ('form_f_deposit_pct',                10,    'Customary Form F (MOU) security deposit, % of price',            '2024-01-01'),
  ('aml_cash_reporting_threshold_aed',  55000, 'Cash/virtual-asset amount at or above which a REAR is required', '2021-01-01'),
  ('aml_record_retention_years',        5,     'Minimum record retention after relationship ends',              '2019-01-01'),
  ('lead_reclaim_days_new',             3,     'Days without activity before a new lead returns to pool',        '2024-01-01'),
  ('lead_reclaim_days_active',          14,    'Days without activity before an active lead returns to pool',    '2024-01-01'),
  ('id_expiry_alert_days',              30,    'Days before ID/permit/BRN expiry to alert',                     '2024-01-01');

COMMIT;
