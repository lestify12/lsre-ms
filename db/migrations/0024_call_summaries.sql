-- AI transcript and summary of each recorded call: how often it was tried, when to try again, and which service did it.
BEGIN;
ALTER TABLE call_recordings
  ADD COLUMN ai_attempts smallint NOT NULL DEFAULT 0,
  ADD COLUMN ai_next_at timestamptz,
  ADD COLUMN ai_provider text;
CREATE INDEX call_recordings_ai_pending ON call_recordings (ai_next_at) WHERE status = 'stored' AND summary IS NULL;
COMMIT;
