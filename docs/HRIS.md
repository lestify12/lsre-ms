# HRIS (hris.luxesignaturerealestate.com)

The HRIS replaces the separate LUXE-HRIS app. It runs inside this project, on the same database and the same sign-in
accounts as the CRM, at its own address. Pages: `src/app/hris`. Rules: `src/lib/hris`. Data: `src/lib/services/hris.ts`.

## Put it online

1. Vercel → the CRM project → Settings → Domains → add `hris.luxesignaturerealestate.com`.
2. At the DNS provider, add the record Vercel shows (a CNAME `hris` → `cname.vercel-dns.com`).
3. Nothing else: the next deployment runs the database changes (`db/migrations/0036_hris_core.sql`).

If the CRM is ever opened on an address that is not `crm.<domain>`, set `HRIS_URL` (and `CRM_URL` for the HRIS side)
in Vercel so each knows where the other is.

## Signing in

- **From the CRM:** "HRIS" in the CRM menu opens the HRIS already signed in (a one-time pass, good for a minute).
- **At the HRIS address:** "Continue with LSRE CRM", or an emailed code (same as the CRM).
- **Staff who don't use the CRM** (office, admin, drivers): HRIS → Settings → Give HRIS access. Their account has the
  role "Staff (HRIS only)"; if they open the CRM they are sent to the HRIS.

## Who sees what

Each staff record has an "HRIS access" level. CRM admins always have full access.

| Access | Can |
| --- | --- |
| Employee | Their own profile, leave, attendance, payslips |
| Finance | Views staff and HR lists; signs end-of-service settlements |
| HR | Staff records, holidays and events, leave decisions, documents, hiring, assets, offboarding |
| Director | As HR (except leave decisions and hiring) plus payroll and settings |
| IT Head | Everything |

## First steps after going live

1. HRIS → Settings → **Add records for CRM users** (one record per CRM user, agents put in "Agents").
2. Fill in each record (job title, department, manager, hire date, salary, attendance machine ID).
3. Set HRIS access for HR, Finance and Directors.
4. Add the year's public holidays (Holidays / Events).

## Leave

- **Requests** (everyone): balances, "Request leave", and their own requests with Cancel while pending.
- **Approvals** (HR, management): pending requests first; HR or the IT Head opens one and chooses Confirm, Approve as
  unpaid, or Reject (with an optional note). Nobody decides their own request. HR, Directors and the IT Head can also
  **Record leave** already agreed (saved as approved), change it, or delete decided leave.
- Rules (as in the old HRIS): days count Monday to Saturday without public holidays; Annual 15 days after 1 year,
  Biennial 30 after 2, sharing one allowance; Sick 15 days after probation; Unpaid has no limit. Balances run per
  calendar year by the leave's first day.
- Fixed from the old HRIS: waiting requests now count against the balance and the server checks it (people could ask
  for more than they had), overlapping leave is refused, and sick leave is 15 days everywhere.
- Days a person took earlier in the year, before the HRIS: on their profile → Leave → "Days taken … before the HRIS".

## Being moved over from the old HRIS

Attendance from the fingerprint machine, payroll and payslips (with CRM
commissions), cash advances, documents and signatures, company assets, recruitment and offboarding. The old app's full
spec is kept with the project notes; each part appears in the HRIS menu when it is ready.
