-- Phase 2: approvals, payout batches, exports, portal feeds and inbound leads.
BEGIN;

-- At most one open request per record and kind (e.g. one pending split change per commission).
CREATE UNIQUE INDEX approvals_one_pending_idx ON approvals (kind, entity_type, entity_id) WHERE status = 'pending';
CREATE INDEX approvals_entity_idx ON approvals (entity_type, entity_id);
CREATE INDEX approvals_status_idx ON approvals (status, requested_at);

-- An approved export can be downloaded once.
CREATE UNIQUE INDEX data_exports_approval_idx ON data_exports (approval_id) WHERE approval_id IS NOT NULL;

-- Inbound leads are de-duplicated on the source's own reference.
CREATE UNIQUE INDEX leads_source_reference_idx ON leads (source, source_reference) WHERE source_reference IS NOT NULL;

-- The enquiry text that came with an inbound lead.
ALTER TABLE leads ADD COLUMN enquiry text;

-- Payout batches: who recorded the payment, and the bank reference.
ALTER TABLE payout_batches
  ADD COLUMN paid_by uuid REFERENCES users(id),
  ADD COLUMN payment_reference text;

-- Portal publishing: who asked for it and when.
ALTER TABLE listing_publications
  ADD COLUMN requested_by uuid REFERENCES users(id),
  ADD COLUMN requested_at timestamptz NOT NULL DEFAULT now();

-- Listing photos are served publicly to portals; keep the content type.
ALTER TABLE listing_media ADD COLUMN mime_type text NOT NULL DEFAULT 'image/jpeg',
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

COMMIT;
