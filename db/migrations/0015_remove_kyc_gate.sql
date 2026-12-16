-- KYC checks are no longer part of the CRM: deals no longer need approved KYC for buyers/sellers to move
-- past offer/reservation. Same function as in 0003_named_rules.sql, minus the LS002 check; every other gate
-- stays. The kyc_checks table and its data are left in place (reversible: re-run the 0003 definition).
BEGIN;

-- Custom SQLSTATEs (class "LS"):
--   LS001 buyer required   LS003 expired ID   LS004 commission required   (LS002, KYC missing, retired)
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
