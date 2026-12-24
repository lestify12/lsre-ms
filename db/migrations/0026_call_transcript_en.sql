-- English translation of a call's plain transcript, written when someone asks for it.
BEGIN;
ALTER TABLE call_recordings ADD COLUMN transcript_en text;
COMMIT;
