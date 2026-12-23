-- LSRE Calls is set up by admins only. A code in call_pairing_codes with device_id set is an unlock code: it lets
-- that one paired phone open its locked settings. created_by records which admin made the code.
-- call_devices.health is what the phone last reported about itself (call access and recordings folder).
BEGIN;

ALTER TABLE call_pairing_codes
  ADD COLUMN device_id  uuid REFERENCES call_devices(id) ON DELETE CASCADE,
  ADD COLUMN created_by uuid REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE call_devices
  ADD COLUMN health text CHECK (health IN ('ok', 'no_access', 'no_folder'));

COMMIT;
