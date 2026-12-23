-- A name an admin gives a company phone in the CRM (for example "Phone 1"), shown with the agent handling it.
BEGIN;
ALTER TABLE call_devices ADD COLUMN label text CHECK (char_length(label) <= 60);
COMMIT;
