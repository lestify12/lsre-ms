# LSRE-MS

Internal real estate management system for our Dubai brokerage (secondary sales and off-plan sales).

- [`docs/SPEC.md`](docs/SPEC.md): functional spec: roles, modules, deal stages, compliance rules, phases, open questions.
- [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md): portal feeds, inbound lead webhook, CSV import, WhatsApp, email.
- [`db/migrations/`](db/migrations): PostgreSQL 16 schema, applied in order.

## What's in phase 1

| Area | What it does |
| --- | --- |
| Sign-in and roles | One-time code sent to the work email (for mail on cPanel or similar), or Microsoft 365 / Google Workspace single sign-on. No self sign-up: an admin creates each user. Seven roles; agents can open their team's clients, leads and deals but change only their own (deals they work on), and sales managers can open and change their team's. ID documents and KYC details are shown only to people who can change the client. |
| Contacts and KYC | Duplicate warning, identity documents (scans encrypted), beneficial owners, KYC requests and compliance review with screening, PEP and source-of-funds checks. |
| Leads | Team pool, round-robin assignment to agents with a valid BRN, requirements, activity log. Stale leads go back to the pool. |
| Listings | Property and listing in one form. A listing can only go live with a Form A (seller agreement) and a DLD advertising permit that haven't expired. Price history is kept. |
| Off-plan | Developers, projects, units (add one or paste a price list), payment plans that must total 100%, commission rules, 72-hour unit holds. |
| Deals | Secondary and off-plan stages with checklists, RERA forms, parties and agents, payments, instalment schedules from the payment plan, commissions with splits by agent tier. The database refuses KYC-gated stages until every buyer and seller has approved KYC, and refuses closing without a commission record. |
| Compliance | Cash and virtual-asset payments at or above the AML threshold create a goAML report task. Expiring IDs and permits appear on the dashboard. Every change is in the audit log. |
| Admin | Users, teams, commission tiers, fees and thresholds (with effective dates and history), company details, audit log viewer. |
| Languages | English and Arabic (right-to-left). |

## What's in phase 2

| Area | What it does |
| --- | --- |
| Approvals | One queue for commission discounts, split changes, payout batches, moving a lead or client to another team, high-risk or PEP clients, and contact exports. Nothing changes until someone other than the requester approves. Sales managers decide discounts and split changes for their team; management decides the rest. |
| Payouts | Finance groups payable splits (commission received) into a batch, management approves it, finance marks it paid with a payment reference. Statement download per batch. |
| Exports | Contact exports need management approval, can be downloaded once within 7 days, carry the user's name and time, and never include ID numbers or KYC details. Agents can't export. |
| Portals | Publish listings to Property Finder, Bayut, Dubizzle and the website through XML feeds, with listing photos. Expired permits or Form As drop out automatically. |
| Lead intake | Inbound webhook and CSV import, matched to existing contacts, duplicates skipped, listing enquiries routed to the listing agent. |
| WhatsApp | Click-to-chat from contacts and leads, with a quick log of what was said. |
| Reports | Commission pipeline, by agent and team, developer commission aging, revenue by month, leads by source, lead response times, agent ranking, high-risk clients. |

Not built, by decision: invoicing and accounting sync, automated sanctions screening, WhatsApp Business API.

## What's in phase 3

| Area | What it does |
| --- | --- |
| Investor portal | Agents invite a buyer or seller from the client's page. The client signs in with a single-use link sent to their email (no password) and sees their deals, the payments they make, how much of an off-plan price is paid, and only the documents staff chose to share. ID scans and other sensitive files can never be shared. Read-only; every download is in the audit log. Access can be revoked at any time, which signs the client out everywhere. |
| Agent app | The app installs on a phone from the browser (Add to Home Screen). The Today page lists tasks due, new leads not yet contacted and leads idle for 48 hours, with call and WhatsApp buttons and a quick log that can set a follow-up. A bottom tab bar replaces the side menu on phones. Client data is never cached on the device. |
| Analytics | For management and sales managers (their own team): leads, closed deals and commission received by month, the lead funnel, median days to close, closed value by lead source, and a forecast of when off-plan developer commission falls due, based on each buyer's payment schedule and the developer's threshold. Every chart has a table view. |

Not built: DLD integrations (Trakheesi, Ejari, Oqood, Dubai REST), which need DLD API access first.

## Marketing Center

A section of the menu for Instagram, Facebook and WhatsApp work, built to be connected to Meta later. **Nothing is connected to Meta in this version:** no API calls are made, replies and publishing are simulated and labelled as such, and the sample figures are marked "Demonstration data".

| Page | What it does |
| --- | --- |
| Overview | Social leads, conversations, posts, campaigns, ad spend and cost per lead for 30 days, 90 days or 12 months; leads by platform, by campaign and by month; per-person performance; pending approvals; recent activity. Every figure is computed from the records. |
| Social inbox | Conversations from all three platforms with filters (unassigned, mine, unread, closed) and search. Reply (simulated), take, assign or transfer, mark read/unread, close/reopen, tags, internal notes, history, create or link a social lead. Phone numbers received from a platform are shown as "Not verified". |
| Social leads | Leads from DMs, lead forms and manual entry, with the statuses New → Contacted → Qualified → Follow-up → Viewing scheduled → Negotiation → Converted / Lost, priorities, follow-up reminders, duplicate warnings (same email, phone, Instagram or Facebook account), assignment history. A qualified lead is **handed to sales**, which creates a normal CRM lead (or reuses the client) for the sales agent or team. Phone is optional. |
| Content planner | Month, week and day calendar of Instagram and Facebook posts, with status colours and a list of posts without a date. |
| Post composer | Caption, hashtags, images or media placeholders, platforms, campaign and preferred time, with a live Instagram and Facebook preview. Saves a draft or submits for approval. |
| Campaigns | Ad campaigns with objective, platform, target listing or project, audience, budgets and dates. A campaign needs approval before it is ready for publishing; activation, pause and spend are simulated. Budget changes on an approved campaign need approval too. |
| Ad analytics | Impressions, reach, clicks, leads, spend, cost per lead, conversion rate, deals won, commission and ROAS by month, platform and campaign. Clearly labelled as demonstration data. |
| Approval center | Approve, reject (comment required) or ask for changes on posts, campaigns and budget changes, with the full audit trail. Nobody decides their own request. |
| Marketing settings | Admin only. The six Meta integrations and the server settings each one needs, approval and routing rules, and who answers which platform. |

Roles: the new **Marketing manager** and **Marketing agent** roles, plus the existing ones. Directors (management) and admins see everything and approve campaigns; marketing managers see everything and approve posts (can be switched off); marketing agents see their own and unassigned conversations and leads; sales agents see the social leads and conversations assigned to them; sales managers see their team's and unassigned ones. The same rules are checked on the server for every action.

Adapted to brokerage: the spec's hotel-style fields became sales fields (check-in/check-out/guests → buying timeline and bedrooms; "booking opportunity" → hand to sales as a CRM lead; bookings and revenue → deals won and commission earned).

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
| `npm run job:daily` | Daily housekeeping: stale leads to the pool, expired listings, expired unit holds, payments now due, listings that no longer qualify taken off portal feeds. Schedule it once a day. |
| `npm run job:frequent` | Every 5 minutes: task reminders, then sends queued push notifications and email |
| `npm run scheduler` | Runs the frequent job every 5 minutes, the daily job at 02:00 Dubai time and, with `BACKUP_DIR` set, a backup at 01:30. The Compose `jobs` service runs this. |
| `npm run admin:create -- it@… "Full Name"` | Creates the first administrator on a new server (they sign in with SSO). See [`docs/GO-LIVE-DOMAIN.md`](docs/GO-LIVE-DOMAIN.md). |
| `npm run import -- contacts file.csv --as admin@… [--commit]` | Checks (and with `--commit`, imports) contacts or listings from the old system. See [`docs/GO-LIVE.md`](docs/GO-LIVE.md). |
| `npm run push:keys` | Generates the VAPID key pair for push notifications |
| `npm test` | Unit and integration tests. Integration tests reset the `lsre_test` database (`TEST_DATABASE_URL`). |
| `npm run test:e2e` | Browser smoke tests against the dev server with dev login and demo data |
| `npm run typecheck`, `npm run lint` | Type and lint checks |

## Before go-live

The recommended hosting is **Vercel + Supabase** on crm.luxesignaturerealestate.com: step by step in
[`docs/GO-LIVE-DOMAIN.md`](docs/GO-LIVE-DOMAIN.md). Running on your own server with Docker, data import and
monitoring are in [`docs/GO-LIVE.md`](docs/GO-LIVE.md). In short:


- All regulated fees and thresholds (VAT, DLD fee, AML cash threshold, etc.) are rows in `fee_rules`,
  not hard-coded. Check them against current DLD, RERA and FTA guidance in Admin → Fees & thresholds.
- Register the app in Microsoft Entra ID or Google Cloud, set the `AUTH_*` variables, and create the
  users in Admin → Users with the same email addresses.
- Uploaded files go to `STORAGE_DIR` on the server's disk, or with `STORAGE_DRIVER=s3` (required on Vercel) to
  Supabase Storage, where browsers upload them directly. Back them up together with the database, and keep
  `DOCUMENT_ENCRYPTION_KEY` safe: sensitive files can't be read without it.
- Set `PUBLIC_BASE_URL`, `FEED_TOKEN` and `LEAD_WEBHOOK_TOKEN` to turn on portal feeds and inbound leads, and
  confirm each portal's feed format first (see [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md)).
- Set `SMTP_URL` and `MAIL_FROM` so portal invites and sign-in links are emailed. The sending domain needs SPF
  and DKIM, or the links land in spam. `PUBLIC_BASE_URL` must be the address clients reach the portal on.
- Run `npm run job:daily` once a day (it also retries queued email and removes expired portal links) and
  `npm run job:frequent` every 5 minutes, or run `npm run scheduler`, which does both. On Vercel, Vercel Cron
  calls `/api/cron/daily` (`vercel.json`) and Supabase's pg_cron calls `/api/cron/frequent`, both with
  `CRON_SECRET` (docs/GO-LIVE-DOMAIN.md step 6b).
- Generate VAPID keys with `npm run push:keys` and set `VAPID_*` to turn on push notifications.
