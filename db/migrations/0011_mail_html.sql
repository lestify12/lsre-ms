-- Outgoing mail can carry a designed HTML version next to the plain text (mail apps show whichever they support).
BEGIN;
ALTER TABLE mail_outbox ADD COLUMN body_html text;
COMMIT;
