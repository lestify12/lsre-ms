/**
 * HRIS access, as in the LUXE-HRIS it replaces. Each person has an HR role on their staff record; CRM admins always
 * have full access ("IT Head"). Plain staff see their own records only (self-service).
 */
/** Payroll is built but switched off for now: its menu items and pages are hidden. Set to true to turn it on. */
export const PAYROLL_ON = false;

export const HR_ROLES = ["employee", "hr", "finance", "director", "it_head"] as const;
export type HrRole = (typeof HR_ROLES)[number];

export const HR_ROLE_LABEL: Record<HrRole, string> = {
  employee: "Employee",
  hr: "HR",
  finance: "Finance",
  director: "Director",
  it_head: "IT Head",
};

const RULES = {
  /** Staff directory, other people's profiles, team attendance, approvals list, holidays and events. */
  seeEmployees: ["it_head", "director", "hr", "finance"],
  /** Add and edit staff records, holidays and events. */
  manageEmployees: ["it_head", "director", "hr"],
  /** Confirm or reject leave. */
  approveLeave: ["it_head", "hr"],
  /** Documents, recruitment, company assets, offboarding. */
  manageDocs: ["it_head", "hr"],
  recruit: ["it_head", "hr"],
  manageAssets: ["it_head", "hr"],
  offboard: ["it_head", "hr"],
  /** Payroll, salaries, attendance corrections, leave recorded by HR, cash-advance decisions. */
  seePayroll: ["it_head", "director", "hr"],
  editAttendance: ["it_head", "director", "hr"],
  /** Sign-in accounts and HR roles. */
  manageAccounts: ["it_head", "director"],
  /** The Finance line on end-of-service settlements. */
  signFinance: ["finance", "it_head", "director"],
} as const satisfies Record<string, readonly HrRole[]>;

export type HrPermission = keyof typeof RULES;

export function hrCan(viewer: { hrRole: HrRole }, permission: HrPermission): boolean {
  return (RULES[permission] as readonly HrRole[]).includes(viewer.hrRole);
}

export const EMPLOYEE_STATUSES = ["active", "probation", "on_leave", "terminated"] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];
export const STATUS_LABEL: Record<EmployeeStatus, string> = {
  active: "Active",
  probation: "Probation",
  on_leave: "On leave",
  terminated: "Terminated",
};

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;

/** Whole and part years of service on a given day (365.25-day years). */
export function yearsOfService(hireDate: string | null, on: Date = new Date()): number {
  if (!hireDate) return 0;
  const start = Date.parse(`${hireDate}T00:00:00Z`);
  if (Number.isNaN(start)) return 0;
  return Math.max(0, (on.getTime() - start) / DAY_MS / YEAR_DAYS);
}

/** Probation is the first 6 months of service. */
export function onProbation(hireDate: string | null, on: Date = new Date()): boolean {
  return hireDate != null && yearsOfService(hireDate, on) < 0.5;
}

/** The status people see: probation is worked out from the hire date unless leave or termination says otherwise. */
export function effectiveStatus(e: { status: string; hireDate: string | null }, on: Date = new Date()): EmployeeStatus {
  if (e.status === "terminated" || e.status === "on_leave" || e.status === "probation") return e.status;
  return onProbation(e.hireDate, on) ? "probation" : "active";
}
