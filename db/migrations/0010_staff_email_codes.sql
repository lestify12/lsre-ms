-- Staff sign-in by a one-time code sent by email, for companies without Microsoft 365 or Google Workspace.
-- Only a keyed hash of each code is stored (HMAC with AUTH_SECRET), so the table alone can't be used to sign in.
BEGIN;

CREATE TABLE staff_login_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  used_at     timestamptz
);
CREATE INDEX staff_login_codes_user_idx ON staff_login_codes (user_id, created_at DESC);

ALTER TABLE staff_login_codes ENABLE ROW LEVEL SECURITY;

COMMIT;
