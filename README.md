# LSRE-MS

Internal real estate management system for our Dubai brokerage (secondary sales and off-plan sales).

- [`docs/SPEC.md`](docs/SPEC.md): functional spec: roles, modules, deal stages, compliance rules, phases, open questions.
- [`db/migrations/`](db/migrations): PostgreSQL 16 schema, applied in order.

## What's in phase 1

| Area | What it does |
| --- | --- |
| Sign-in and roles | Microsoft 365 or Google Workspace single sign-on. No self sign-up: an admin creates each user. Seven roles; agents can open their team's clients, leads and deals but change only their own (deals they work on), and sales managers can open and change their team's. ID documents and KYC details are shown only to people who can change the client. |
| Contacts and KYC | Duplicate warning, identity documents (scans encrypted), beneficial owners, KYC requests and compliance review with screening, PEP and source-of-funds checks. |
| Leads | Team pool, round-robin assignment to agents with a valid BRN, requirements, activity log. Stale leads go back to the pool. |
| Listings | Property and listing in one form. A listing can only go live with a Form A (seller agreement) and a DLD advertising permit that haven't expired. Price history is kept. |
| Off-plan | Developers, projects, units (add one or paste a price list), payment plans that must total 100%, commission rules, 72-hour unit holds. |
| Deals | Secondary and off-plan stages with checklists, RERA forms, parties and agents, payments, instalment schedules from the payment plan, commissions with splits by agent tier. The database refuses KYC-gated stages until every buyer and seller has approved KYC, and refuses closing without a commission record. |
| Compliance | Cash and virtual-asset payments at or above the AML threshold create a goAML report task. Expiring IDs and permits appear on the dashboard. Every change is in the audit log. |
| Admin | Users, teams, commission tiers, fees and thresholds (with effective dates and history), company details, audit log viewer. |
| Languages | English and Arabic (right-to-left). |

## Running it locally

Needs Node.js 22+ and PostgreSQL 16.

1. Create a database and a `.env.local` from the example:

   ```bash
   cp .env.example .env.local
   ```

   Fill in `DATABASE_URL`, `AUTH_SECRET` (`npx auth secret`) and `DOCUMENT_ENCRYPTION_KEY`
   (`openssl rand -base64 32`). For local work, set `AUTH_DEV_LOGIN=true` to sign in as any seeded
   user without SSO. It is ignored when `NODE_ENV=production`.

2. Install, create the tables and load demo data (fictional people and properties):

   ```bash
   npm install
   ```

   ```bash
   npm run db:migrate
   ```

   ```bash
   npm run db:seed
   ```

3. Start the app at http://localhost:3000:

   ```bash
   npm run dev
   ```

## Commands

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Applies new files in `db/migrations/` |
| `npm run db:seed` | Loads demo data into an empty database (`-- --reset` wipes it first; never in production) |
| `npm run db:types` | Regenerates `src/lib/db-types.ts` from the database after a migration |
| `npm run job:daily` | Daily housekeeping: stale leads to the pool, expired listings, expired unit holds, payments now due. Schedule it once a day. |
| `npm test` | Unit and integration tests. Integration tests reset the `lsre_test` database (`TEST_DATABASE_URL`). |
| `npm run test:e2e` | Browser smoke tests against the dev server with dev login and demo data |
| `npm run typecheck`, `npm run lint` | Type and lint checks |

## Before go-live

- All regulated fees and thresholds (VAT, DLD fee, AML cash threshold, etc.) are rows in `fee_rules`,
  not hard-coded. Check them against current DLD, RERA and FTA guidance in Admin → Fees & thresholds.
- Register the app in Microsoft Entra ID or Google Cloud, set the `AUTH_*` variables, and create the
  users in Admin → Users with the same email addresses.
- `STORAGE_DIR` holds uploaded documents on the server's disk. Back it up together with the
  database, and keep `DOCUMENT_ENCRYPTION_KEY` safe: sensitive files can't be read without it.
