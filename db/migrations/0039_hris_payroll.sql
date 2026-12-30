-- HRIS payroll. A month's register is worked out live from salaries, attendance (fines, absences), unpaid leave and
-- HR's extra lines until HR closes the month; closing saves each payslip as it stands, so later changes to rules,
-- salaries or attendance don't change what was paid. Reopening a month deletes its saved payslips.
BEGIN;

-- Extra lines HR adds for one person and month: a bonus or commission paid with the salary, or another deduction.
CREATE TABLE hr_payroll_adjustments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  kind        text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  label       text NOT NULL CHECK (length(trim(label)) > 0),
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_payroll_adjustments_month_idx ON hr_payroll_adjustments (month, employee_id);

-- A closed month.
CREATE TABLE hr_payroll_runs (
  month            date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  employees        int NOT NULL,
  gross            numeric(14,2) NOT NULL,
  deductions       numeric(14,2) NOT NULL,
  net              numeric(14,2) NOT NULL,
  closed_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at        timestamptz NOT NULL DEFAULT now()
);

-- Each person's payslip for a closed month, as it was when the month was closed.
CREATE TABLE hr_payslips (
  month            date NOT NULL REFERENCES hr_payroll_runs(month) ON DELETE CASCADE,
  employee_id      uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  employee_no      text NOT NULL,
  name             text NOT NULL,
  job_title        text,
  department       text,
  -- [{label, detail?, amount}]
  earnings         jsonb NOT NULL,
  deductions       jsonb NOT NULL,
  gross            numeric(12,2) NOT NULL,
  total_deductions numeric(12,2) NOT NULL,
  net              numeric(12,2) NOT NULL,
  PRIMARY KEY (month, employee_id)
);
CREATE INDEX hr_payslips_employee_idx ON hr_payslips (employee_id, month);

COMMIT;
