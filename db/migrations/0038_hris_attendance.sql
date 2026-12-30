-- HRIS attendance: the fingerprint machine's punches (sent by the office bridge), the people on the machine, and HR's
-- corrections. Days are worked out from the punches when shown, so a rule change applies to the past as well; HR's
-- corrections always win over the machine.
BEGIN;

CREATE TABLE hr_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  -- sha256 of the bridge's key; the key itself is shown once.
  token_hash text NOT NULL UNIQUE,
  serial text,
  last_sync_at timestamptz,
  last_error text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE hr_punches (
  device_user_id text NOT NULL,
  ts timestamptz NOT NULL,
  device_id uuid REFERENCES hr_devices(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_user_id, ts)
);
CREATE INDEX hr_punches_ts ON hr_punches (ts);

-- Everyone enrolled on a machine, so HR can link machine IDs to staff records.
CREATE TABLE hr_device_users (
  device_user_id text PRIMARY KEY,
  name text,
  device_id uuid REFERENCES hr_devices(id) ON DELETE SET NULL,
  ignored boolean NOT NULL DEFAULT false,
  seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_attendance_edits (
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  day date NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'on_leave', 'off')),
  time_in time,
  time_out time,
  note text,
  edited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, day)
);

COMMIT;
