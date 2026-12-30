-- HRIS leave: types, requests, and HR's opening balances. Balances are worked out from the requests, so
-- they can't drift (the old HRIS kept a separate counter that pending requests never touched).
BEGIN;

CREATE TABLE hr_leave_types (
  code text PRIMARY KEY,
  name text NOT NULL,
  paid boolean NOT NULL DEFAULT true,
  -- Days a year; 0 with paid = false means no limit (unpaid leave).
  days numeric(5,1) NOT NULL DEFAULT 0,
  -- Years of service needed before any of it can be taken.
  min_years numeric(4,2) NOT NULL DEFAULT 0,
  not_on_probation boolean NOT NULL DEFAULT false,
  -- Types with the same pool share one allowance (Annual and Biennial).
  pool text,
  color text NOT NULL DEFAULT '#1f3a5f',
  sort int NOT NULL DEFAULT 0
);

INSERT INTO hr_leave_types (code, name, paid, days, min_years, not_on_probation, pool, color, sort) VALUES
  ('ANNUAL',   'Annual Leave',   true,  15, 1, false, 'annual', '#1f3a5f', 1),
  ('BIENNIAL', 'Biennial Leave', true,  30, 2, false, 'annual', '#7c3aed', 2),
  ('SICK',     'Sick Leave',     true,  15, 0, true,  null,     '#e11d48', 3),
  ('UNPAID',   'Unpaid Leave',   false, 0,  0, false, null,     '#64748b', 4);

CREATE TABLE hr_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  type_code text NOT NULL REFERENCES hr_leave_types(code),
  start_date date NOT NULL,
  end_date date NOT NULL,
  -- Working days (Monday to Saturday, not holidays), counted when asked for.
  days numeric(5,1) NOT NULL CHECK (days > 0),
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'unpaid', 'rejected', 'cancelled')),
  recorded_by_hr boolean NOT NULL DEFAULT false,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX hr_leave_requests_employee ON hr_leave_requests (employee_id, start_date DESC);
CREATE INDEX hr_leave_requests_pending ON hr_leave_requests (created_at) WHERE status = 'pending';
CREATE INDEX hr_leave_requests_dates ON hr_leave_requests (start_date, end_date) WHERE status IN ('approved', 'unpaid');

-- Days already taken this year before the HRIS started (set by HR per person, type and year).
CREATE TABLE hr_leave_opening (
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  type_code text NOT NULL REFERENCES hr_leave_types(code),
  year int NOT NULL,
  used numeric(5,1) NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (employee_id, type_code, year)
);

COMMIT;
