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

## Attendance (fingerprint machine)

The ZKTeco machine is only reachable inside the office, so a small program on an office Mac sends its punches to the
HRIS every 2 minutes: `tools/zkteco-bridge` (its README has the steps). It uses a machine key made in HRIS → Settings
→ Fingerprint machine, not a database password; a key can be turned off there at any time. Installing it also stops
the old LUXE-HRIS sync on that Mac.

- **Attendance** (everyone): today's time in/out and work end, the month's counts and a Monday-first timesheet.
- **Team Attendance** (HR, management): who's in today, each person's month (present, late, no time out, absent,
  leave), their timesheet, and CSV export (up to 3 months). HR, Directors and the IT Head click a day to correct it;
  corrections always win over the machine and can be undone.
- Link people on the machine to staff records under Team Attendance (or Settings), or type the machine ID on the
  staff record.
- Rules (as in the old HRIS): first punch in, last punch out (a second tap within 10 minutes is ignored); late after
  09:15, agents after 10:15 and agents needn't clock out; work ends 19:00, Saturday 16:00; one hour lunch; Sunday
  off; directors and people not on the machine count as present; holidays, events and approved leave come first.
- Changed: a past working day with no punch is **absent** (the old HRIS called it leave). Days before the machine's
  first punch show nothing.

## Documents and signatures

- **Documents** card on each profile: staff see and add their own; HR, Directors and the IT Head see, add, edit and
  remove everyone's. PDF, Word or pictures up to 15 MB, a free-text category (suggestions: Contract, Passport, Visa,
  Emirates ID, Labour card…) and an optional **expiry date**. Passports, visas, Emirates ID and labour cards are stored
  encrypted (up to 4 MB). Files are in the CRM's storage under `hris/documents/`.
- **HR Tools → Documents**: everything expired or expiring within 60 days (with a count on the menu item), or all
  documents, with search. New: the old HRIS had no expiry dates.
- **Digital Signature** card (own profile): draw a signature once and agree to the electronic-signature terms; it is
  saved encrypted with the time and the terms agreed to, and can be removed at any time. Asset handovers and
  offboarding letters will use it when they're built. HR sees only whether one is saved.

## Payroll (built, switched off)

Switched off for now: `PAYROLL_ON` in `src/lib/hris/rules.ts` hides the menu items and pages. Set it to `true`
to turn payroll on.

**Finance → Payroll** (HR, Directors, IT Head). Each month's register is worked out live from salaries, attendance
and leave until HR **closes the month**: then every payslip is saved as it stands and staff see theirs under
**Payslips**. Reopening a month removes the saved payslips. Export CSV per month. Directors and anyone with "in
payroll" off aren't listed.

- Earnings: basic, housing and other allowance (from the staff record); someone who joined during the month is paid
  from their hire date. HR can add extra lines per person and month (commission or a bonus paid with the salary, or
  another deduction).
- Deductions (day rate = basic ÷ 26): late fines (in from 09:16 → AED 50, 10:31 → 100, 12:01 → half a day; agents only
  when late by their 10:15 rule), leaving early (Mon–Fri 18:31 → 25, 17:46 → 50, 16:00 → 100, earlier → half a day;
  Saturday 15:31 / 14:46 / 13:00; none with no time out, none for agents), absence without leave and unpaid leave (a
  day each). The person's page lists each fined day; correcting the day in Team Attendance updates it.
- Changed from the old HRIS: absences are deducted, late fines follow the agents' hours, joiners are paid from their
  hire date, and months are closed and saved (the old one was never saved).
- Payslip PDF: the browser's Print → Save as PDF, with the LSRE logo and office details.
- CRM commission payouts stay in the CRM; add one as an extra line only if it is paid with the salary.

## Company assets

HR Tools → Assets (HR and the IT Head). Add laptops, phones, SIM cards and so on; each gets a tag (AST-00001).

- **Give** an available asset to someone: it makes the handover letter (general terms, or phone & SIM terms for
  phones and SIM cards). They see "Waiting for your signature" on their dashboard and sign by drawing or with their
  saved signature. "Make it again" replaces an unsigned letter (e.g. to change the terms).
- **Take back** makes the return acknowledgment (condition, remarks, an optional amount to recover) for them to sign,
  and puts the asset back in stock, in repair or retired.
- **Change status**: repair keeps it with the holder; lost or retired ends the assignment.
- Signed on paper instead? Open the letter and upload the signed copy; it is marked signed.
- Amounts to recover are written on the letter and in the history only; nothing is taken off pay automatically.
- Each profile shows the assets the person holds. A person who has left but still holds assets gets a red warning.
- The letters take the company's legal name and trade licence number from CRM Settings → Company. Fill those in first.

## Being moved over from the old HRIS

Recruitment and
offboarding. The old app's full
spec is kept with the project notes; each part appears in the HRIS menu when it is ready.
