# Go-live runbook

How to put LSRE-MS on a server, move existing data in, keep it backed up, and know when something breaks.
Work through it top to bottom the first time; the checklist at the end is for every go-live and upgrade.
**The recommended setup is Vercel + Supabase on crm.luxesignaturerealestate.com: follow
[GO-LIVE-DOMAIN.md](GO-LIVE-DOMAIN.md).** This page covers running on your own server with Docker, and, for
either setup, moving data in and monitoring.

## 1. Server and hosting

- One Linux server with Docker is enough for an office of up to a few hundred users: 2 vCPU, 4 GB RAM,
  50 GB disk to start. Host it in the UAE (e.g. AWS `me-central-1`, Azure UAE North) so client data stays
  in the country (UAE PDPL; check with the company's legal adviser for cross-border transfer rules).
- PostgreSQL 16 or newer. The `db` service in `docker-compose.yml` is fine to start; a hosted database adds
  automatic backups. For **Supabase**, use `docker-compose.supabase.yml` and follow
  [GO-LIVE-DOMAIN.md](GO-LIVE-DOMAIN.md) section 1.
- Put HTTPS in front of port 3000: Caddy, nginx, or the cloud load balancer. The app sends HSTS, so it must
  only ever be reached over HTTPS in production. Phone notifications and the installable app need HTTPS too.

## 2. First deployment

```bash
cp .env.example .env.production      # fill in every value; see the comments in the file
export POSTGRES_PASSWORD='<long random password>'
docker compose build
docker compose up -d db
docker compose run --rm migrate      # creates the tables
docker compose up -d app jobs
curl -fsS http://127.0.0.1:3000/api/health
```

The `app` container serves the site. The `jobs` container runs `scripts/scheduler.ts`:

| When | What |
| --- | --- |
| Every 5 minutes | Task reminders; sends phone notifications and email that didn't go out straight away |
| 01:30 Dubai | Backup of the database and documents to `./backups` (when `BACKUP_DIR` is set) |
| 02:00 Dubai | Daily housekeeping: stale leads back to the pool, expired listings and holds, payments falling due, overdue-payment, ID and permit reminders, queued email, old notifications |

Without Docker: run `npm run build && node .next/standalone/server.js` for the site (copy `public` and
`.next/static` next to it, see the Next.js docs), and either `npm run scheduler` as a service or cron:

```cron
*/5 * * * *  cd /srv/lsre && npm run job:frequent
0 2 * * *    cd /srv/lsre && npm run job:daily
30 1 * * *   cd /srv/lsre && ops/backup.sh
```

(cron uses the server's time zone; set it to `Asia/Dubai` or shift the hours.)

**Every upgrade:** `git pull`, `docker compose build`, `docker compose run --rm migrate`,
`docker compose up -d`. Migrations only add; take a backup first anyway.

## 3. Secrets and settings

Set these in `.env.production` (never commit it) or the hosting platform's secret store:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Set by docker-compose from `POSTGRES_PASSWORD`; for Supabase, the session pooler string (GO-LIVE-DOMAIN.md 1a) |
| `AUTH_SECRET`, `AUTH_URL`, `AUTH_MICROSOFT_ENTRA_ID_*` or `AUTH_GOOGLE_*` | Single sign-on. `AUTH_DEV_LOGIN` must be unset in production |
| `DOCUMENT_ENCRYPTION_KEY` | Encrypts ID scans. **Store a copy outside the server** (password manager): backups can't be read without it, and it is not in the backups |
| `PUBLIC_BASE_URL` | The HTTPS address people use, e.g. `https://crm.ourcompany.ae` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (or one `SMTP_URL`), `MAIL_FROM` | Outgoing email (sign-in codes, portal links, notifications). Set SPF and DKIM for the sending domain |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Phone notifications. Generate once with `npm run push:keys`; changing them later turns notifications off on every phone |
| `FEED_TOKEN`, `LEAD_WEBHOOK_TOKEN` | Portal feeds and inbound leads (see INTEGRATIONS.md) |
| `ERROR_WEBHOOK_URL` | Optional Teams or Slack webhook for server errors |
| `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | Backups (set for you in docker-compose) |

## 4. Moving existing data in

Do this on the live server after the first deployment, before people start working in the system. Save each
Excel sheet as **CSV UTF-8** (keeps Arabic names), use the templates in `docs/import-templates/`, and run each
file once without `--commit` to check it:

```bash
# put the files in ./import on the server, then:
docker compose run --rm -v "$PWD/import:/import:ro" jobs \
  node --conditions=react-server --import tsx scripts/import-data.ts contacts /import/contacts.csv --as admin@ourcompany.ae
# fix the rows it lists, run again, then add --commit
```

(Without Docker: `npm run import -- contacts contacts.csv --as admin@ourcompany.ae [--commit]`.)

- Nothing is written unless every row is valid, and with `--commit` the whole file goes in at once.
- Rows already in the system (same phone or email; same building and unit for listings) are skipped and listed.
- Import **contacts first**, then **listings** (a listing's seller is looked up by phone or email).
- Listings come in as **drafts**: the agent checks each one, adds photos and publishes, which runs the
  Form A and permit checks.
- Users and teams are created by hand in Admin → Users (each person signs in with their own work account).
  Open deals are entered by the agents in the app, so that each one passes the KYC and stage checks.

**contacts.csv**

| Column | Required | Notes |
| --- | --- | --- |
| `full_name` | yes | |
| `full_name_ar` | | |
| `kind` | | `individual` (default) or `company` |
| `nationality` | | 2-letter code: `AE`, `GB`, `IN`… |
| `phone`, `whatsapp`, `email` | phone or email | |
| `preferred_language` | | `en` or `ar` |
| `uae_resident` | | `yes` / `no` |
| `trn` | | Companies' VAT number |
| `source` | | `property_finder`, `bayut`, `dubizzle`, `website`, `meta_ads`, `google_ads`, `whatsapp`, `walk_in`, `referral`, `developer_event`, `existing_client`, `other` |
| `owner_email` | | The agent who looks after the client; default is the person importing |
| `notes` | | |

**listings.csv**

| Column | Required | Notes |
| --- | --- | --- |
| `seller_phone` or `seller_email` | yes | Must match one imported contact |
| `community` | yes | As named in the app's community list |
| `building`, `unit_number` | | A new building name is added to the community |
| `property_type` | yes | `apartment`, `villa`, `townhouse`, `penthouse`, `duplex`, `plot`, `office`, `retail`, `warehouse`, `other` |
| `bedrooms`, `bathrooms`, `size_sqft` | | Numbers |
| `tenure` | | `freehold` (default) or `leasehold` |
| `asking_price` | yes | AED; `2,850,000` or `2850000` |
| `agent_email` | yes | An active agent |
| `exclusive` | | `yes` / `no` |
| `form_a_signed`, `form_a_expiry`, `permit_expiry` | | Dates as `2026-12-31` |
| `permit_number`, `dld_property_number`, `title_deed_number` | | |
| `title_en`, `title_ar`, `description_en` | | |

## 5. Backups

`ops/backup.sh` writes a dated folder with `database.dump` (pg_dump), `storage.tar.gz` (uploaded documents)
and `SHA256SUMS`, and deletes folders older than `BACKUP_KEEP_DAYS`.

- **Copy backups off the server** every night (e.g. `aws s3 sync ./backups s3://<bucket>` to a bucket in
  `me-central-1` with versioning and a lifecycle rule). A backup on the same disk doesn't survive losing it.
- **Test a restore every week:** `ops/verify-backup.sh` restores the newest backup into a throwaway database,
  compares row counts with the live one and deletes it again. It needs `ADMIN_DATABASE_URL`, a connection that
  may create databases.
- **Restoring for real:** stop `app` and `jobs`, create an empty database, then
  `DATABASE_URL=<empty db> STORAGE_DIR=<empty folder> ops/restore.sh backups/lsre-<date>`. The script refuses a
  database or folder that isn't empty, so it can't overwrite live data.
- Keep `DOCUMENT_ENCRYPTION_KEY` with the backups' owner, not in the backup.

## 6. Knowing when something breaks

- **Uptime:** point an uptime monitor (UptimeRobot, Azure Monitor, CloudWatch Synthetics) at
  `https://<host>/api/health`. It answers 200 with the latest migration name, or 503 when the database is down.
  The Docker image's own health check uses it too.
- **Errors:** every server error is one JSON line on the `app` container's log (`docker compose logs app`), with
  the path, message and digest (the digest also shows on the error page a user sees, so they can quote it).
  Set `ERROR_WEBHOOK_URL` to get each one in a Teams or Slack channel. Request bodies, cookies and query
  strings are never sent.
- **Jobs:** each run logs one JSON line (`docker compose logs jobs`); a failed job logs `"level":"error"`.
  `mailFailed` or `pushFailed` above 0 for a day usually means SMTP or VAPID settings are wrong.

## 7. Security

What the app does:

- Staff sign in with a one-time code emailed to their work address, or with the company's Microsoft 365 or Google
  Workspace accounts; no passwords in the app.
  Deactivating a user in Admin → Users takes effect on their next click.
- Clients (investor portal) sign in with single-use emailed links; sessions end after 7 idle days.
- ID scans are encrypted at rest; every view of a sensitive record is in the audit log.
- Headers on every response: HSTS, `X-Frame-Options: DENY` and `frame-ancestors 'none'` (no clickjacking),
  `nosniff`, a strict referrer policy, and camera, microphone and location turned off.
- Secrets compared in constant time; webhook and feed tokens are long random strings.
- CSV exports defuse spreadsheet formulas; uploads are size-limited.
- `npm audit` reports no known vulnerabilities at the time of writing; run it before each upgrade.

What the company must do:

- Turn on MFA for everyone in Microsoft 365 / Google Workspace (the app relies on it).
- Keep the server patched, allow only ports 443 (and 22 from the office IP) in the firewall, and keep
  PostgreSQL off the internet (docker-compose doesn't publish it).
- Review Admin → Audit log and the list of active users monthly; deactivate leavers on their last day.
- Re-check fees and thresholds (VAT, DLD fee, AML cash threshold) in Admin → Fees & thresholds against
  current DLD, RERA and FTA guidance.

## 8. Go-live checklist

- [ ] HTTPS works and `/api/health` answers 200 from outside
- [ ] `AUTH_DEV_LOGIN` is unset; the first administrator was created with `scripts/create-admin.ts`; a staff member signs in with SSO; a non-staff account can't
- [ ] Every user created in Admin → Users with the right role and team; BRNs and expiry dates filled in
- [ ] `DOCUMENT_ENCRYPTION_KEY` and the VAPID keys stored in the password manager
- [ ] A test email (invite a colleague to the investor portal) arrives and isn't in spam
- [ ] One agent turns on phone notifications in Notifications → Settings and gets a test lead
- [ ] Contacts and listings imported, checked by their agents
- [ ] First backup exists, has been copied off the server, and `ops/verify-backup.sh` passes
- [ ] Uptime monitor and error webhook set up
- [ ] Fees and thresholds checked against current regulations
