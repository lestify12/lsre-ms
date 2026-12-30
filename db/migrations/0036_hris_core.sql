-- HRIS (hris.<domain>): staff records, departments, holidays and events, on the CRM's own accounts.
-- A person signs in with their CRM user; staff who don't use the CRM get the 'staff' role (HRIS only).
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'staff';

BEGIN;

CREATE TABLE hr_departments (
  code        text PRIMARY KEY CHECK (code ~ '^[A-Z][A-Z_]{1,29}$'),
  name        text NOT NULL,
  color       text NOT NULL DEFAULT '#2563eb' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  sort        smallint NOT NULL DEFAULT 0,
  -- Agents' rules: late only after 10:15, and no clock-out needed.
  agent_rules boolean NOT NULL DEFAULT false
);
INSERT INTO hr_departments (code, name, color, sort, agent_rules) VALUES
  ('EXECUTIVE', 'Executive', '#a16207', 1, false),
  ('AGENTS', 'Agents', '#7c3aed', 2, true),
  ('HR', 'HR', '#e11d48', 3, false),
  ('ACCOUNTS', 'Accounts', '#0d9488', 4, false),
  ('ADMINS', 'Admins', '#ea580c', 5, false),
  ('IT', 'IT', '#0ea5e9', 6, false),
  ('MARKETING', 'Marketing', '#db2777', 7, false);

CREATE SEQUENCE hr_employee_no_seq START 1001;

CREATE TABLE hr_employees (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The person's sign-in. Staff without one yet (or who left) keep their record.
  user_id           uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  employee_no       text NOT NULL UNIQUE DEFAULT ('EMP-' || lpad(nextval('hr_employee_no_seq')::text, 5, '0')),
  -- The person's number on the attendance machine.
  device_user_id    text UNIQUE,
  first_name        text NOT NULL CHECK (length(trim(first_name)) > 0),
  last_name         text NOT NULL DEFAULT '',
  email             text,
  phone             text,
  date_of_birth     date,
  job_title         text,
  department_code   text REFERENCES hr_departments(code) ON UPDATE CASCADE ON DELETE SET NULL,
  manager_id        uuid REFERENCES hr_employees(id) ON DELETE SET NULL CHECK (manager_id IS DISTINCT FROM id),
  -- What the person may do in the HRIS. CRM admins always have full access.
  hr_role           text NOT NULL DEFAULT 'employee' CHECK (hr_role IN ('employee', 'hr', 'finance', 'director', 'it_head')),
  -- Probation (first 6 months) is worked out from the hire date; 'probation' here keeps it on by hand.
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'probation', 'on_leave', 'terminated')),
  hire_date         date,
  base_salary       numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  housing_allowance numeric(12,2) NOT NULL DEFAULT 0 CHECK (housing_allowance >= 0),
  other_allowance   numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_allowance >= 0),
  in_payroll        boolean NOT NULL DEFAULT true,
  avatar_color      text NOT NULL DEFAULT '#2563eb' CHECK (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employees_department_idx ON hr_employees (department_code);
CREATE INDEX hr_employees_manager_idx ON hr_employees (manager_id);
CREATE UNIQUE INDEX hr_employees_email_idx ON hr_employees (lower(email)) WHERE email IS NOT NULL;

-- Public holidays: shown on the calendars and counted as days off.
CREATE TABLE hr_holidays (
  day        date PRIMARY KEY,
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Company events (training, roadshows): the people attending are counted present on those days.
CREATE TABLE hr_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  start_day  date NOT NULL,
  end_day    date NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_day >= start_day)
);
CREATE TABLE hr_event_attendees (
  event_id    uuid NOT NULL REFERENCES hr_events(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, employee_id)
);
CREATE INDEX hr_event_attendees_employee_idx ON hr_event_attendees (employee_id);

-- One-time passes from the CRM to the HRIS address, so a signed-in CRM user opens the HRIS without signing in again.
CREATE TABLE hr_sso_tokens (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

COMMIT;
