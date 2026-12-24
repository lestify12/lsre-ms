-- A cover photo for each off-plan project, shown in the projects list and preview. Stored like listing photos
-- (not encrypted; marketing images).
BEGIN;
ALTER TABLE projects ADD COLUMN cover_key text, ADD COLUMN cover_mime text;
COMMIT;
