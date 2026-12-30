-- HRIS company assets: laptops, phones, SIM cards, cars… who has each one, its history, and the handover and return
-- letters the person signs (drawn or with their saved signature) or HR uploads signed on paper.
BEGIN;

CREATE SEQUENCE hr_asset_tag_seq;

CREATE TABLE hr_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag             text NOT NULL UNIQUE DEFAULT ('AST-' || lpad(nextval('hr_asset_tag_seq')::text, 5, '0')),
  name            text NOT NULL CHECK (length(trim(name)) > 0),
  category        text,
  serial          text,
  status          text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'repair', 'lost', 'retired')),
  condition       text NOT NULL DEFAULT 'good' CHECK (condition IN ('new', 'good', 'fair', 'poor')),
  assigned_to     uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  assigned_date   date,
  purchase_date   date,
  cost            numeric(12,2) CHECK (cost >= 0),
  supplier        text,
  warranty_expiry date,
  notes           text,
  photo_key       text,
  photo_mime      text,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  -- Assigned exactly when someone holds it (or it's in repair while they still do).
  CHECK ((status = 'assigned') = (assigned_to IS NOT NULL AND status <> 'repair') OR status = 'repair')
);
CREATE INDEX hr_assets_assigned_idx ON hr_assets (assigned_to) WHERE assigned_to IS NOT NULL;

-- What happened to an asset: given, returned, sent for repair, lost, retired, back in stock.
CREATE TABLE hr_asset_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id    uuid NOT NULL REFERENCES hr_assets(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('added', 'assigned', 'returned', 'repair', 'available', 'lost', 'retired')),
  employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  note        text,
  vendor      text,
  cost        numeric(12,2),
  -- Recorded for information only (not taken off payroll automatically).
  deduction   numeric(12,2),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_asset_events_asset_idx ON hr_asset_events (asset_id, created_at DESC);

-- Handover and return letters. `data` keeps what the letter says as it was made (name, designation, item, terms…).
CREATE TABLE hr_asset_letters (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id       uuid REFERENCES hr_assets(id) ON DELETE SET NULL,
  employee_id    uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('handover', 'return')),
  data           jsonb NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'signed')),
  -- Signed on screen: the signature image (encrypted) and the name it was signed under.
  signature_key  text,
  signed_name    text,
  signed_with    text CHECK (signed_with IN ('drawn', 'saved', 'upload')),
  -- Or signed on paper and uploaded by HR.
  upload_key     text,
  upload_mime    text,
  signed_at      timestamptz,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_asset_letters_employee_idx ON hr_asset_letters (employee_id, status);
CREATE INDEX hr_asset_letters_asset_idx ON hr_asset_letters (asset_id, created_at DESC);

COMMIT;
