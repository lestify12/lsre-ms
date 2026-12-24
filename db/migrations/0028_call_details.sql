-- What the client asked for on the call (budget, property type, bedrooms, area…), picked out by the AI, so agents
-- can add it to the lead with one click. {} when the call held none.
BEGIN;
ALTER TABLE call_recordings ADD COLUMN ai_details jsonb;
COMMIT;
