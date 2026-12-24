-- The call as a chat: the transcript split into turns, each marked agent or client by the AI.
BEGIN;
ALTER TABLE call_recordings ADD COLUMN conversation jsonb;
COMMIT;
