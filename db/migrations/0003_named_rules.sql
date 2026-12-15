-- Give business-rule constraints stable names and give trigger errors stable SQLSTATE codes,
-- so the application can show a clear message for each rule (see src/lib/errors.ts).
BEGIN;

ALTER TABLE listings    RENAME CONSTRAINT listings_check     TO listing_active_requires_form_a_and_permit;
ALTER TABLE deals       RENAME CONSTRAINT deals_check        TO deal_secondary_requires_property;
ALTER TABLE deals       RENAME CONSTRAINT deals_check1       TO deal_offplan_requires_unit;
ALTER TABLE deals       RENAME CONSTRAINT deals_check2       TO deal_secondary_stage_valid;
ALTER TABLE deals       RENAME CONSTRAINT deals_check3       TO deal_offplan_stage_valid;
ALTER TABLE deals       RENAME CONSTRAINT deals_check4       TO deal_exit_requires_reason;
ALTER TABLE deals       RENAME CONSTRAINT deals_check5       TO deal_co_broker_side_required;
ALTER TABLE deal_payments RENAME CONSTRAINT deal_payments_check TO offplan_money_goes_to_escrow;
ALTER TABLE kyc_checks  RENAME CONSTRAINT kyc_checks_check   TO kyc_enhanced_requires_sources;
ALTER TABLE kyc_checks  RENAME CONSTRAINT kyc_checks_check1  TO kyc_approval_requires_screening;
ALTER TABLE kyc_checks  RENAME CONSTRAINT kyc_checks_check2  TO kyc_no_approval_on_sanctions_match;
ALTER TABLE users       RENAME CONSTRAINT users_check        TO agent_requires_brn;
ALTER TABLE approvals   RENAME CONSTRAINT approvals_check    TO approval_not_self;
ALTER TABLE properties  RENAME CONSTRAINT properties_check   TO tenanted_requires_lease_end;

-- Custom SQLSTATEs (class "LS"):
--   LS001 buyer required   LS002 KYC missing   LS003 expired ID   LS004 commission required
CREATE OR REPLACE FUNCTION enforce_deal_stage_gates() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE missing int;
BEGIN
  IF NEW.stage IN ('form_b_signed','mou_signed','mortgage_valuation','noc_obtained','mortgage_clearance',
                   'transfer_scheduled','transferred','booked','spa_signed','oqood_registered',
                   'commission_eligible','commission_invoiced','closed') THEN
    IF NOT EXISTS (SELECT 1 FROM deal_parties WHERE deal_id = NEW.id AND role = 'buyer') THEN
      RAISE EXCEPTION 'Deal %: add at least one buyer before moving to stage %', NEW.reference, NEW.stage
        USING ERRCODE = 'LS001';
    END IF;

    SELECT count(*) INTO missing
      FROM deal_parties dp
     WHERE dp.deal_id = NEW.id AND dp.role IN ('buyer','seller')
       AND NOT EXISTS (SELECT 1 FROM kyc_checks k
                        WHERE k.contact_id = dp.contact_id AND k.status = 'approved'
                          AND (k.valid_until IS NULL OR k.valid_until >= current_date));
    IF missing > 0 THEN
      RAISE EXCEPTION 'Deal %: % buyer/seller(s) without approved KYC; cannot move to stage %',
        NEW.reference, missing, NEW.stage USING ERRCODE = 'LS002';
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
      RAISE EXCEPTION 'Deal %: a buyer/seller has an expired ID document with no valid replacement', NEW.reference
        USING ERRCODE = 'LS003';
    END IF;
  END IF;

  IF NEW.stage = 'closed' AND NOT EXISTS (SELECT 1 FROM commissions c WHERE c.deal_id = NEW.id) THEN
    RAISE EXCEPTION 'Deal %: cannot close without commission records', NEW.reference USING ERRCODE = 'LS004';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.stage IS DISTINCT FROM OLD.stage THEN
    INSERT INTO deal_stage_history (deal_id, from_stage, to_stage, changed_by)
    VALUES (NEW.id, OLD.stage, NEW.stage, nullif(current_setting('app.user_id', true), '')::uuid);
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;

COMMIT;
