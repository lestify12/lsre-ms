# Go-live on crm.luxesignaturerealestate.com

How to put LSRE on its own private address, **https://crm.luxesignaturerealestate.com**, with the app on
**Vercel** and the database and files on **Supabase**, while the public website stays at
**luxesignaturerealestate.com** and never links to it. For data import and monitoring, see
[GO-LIVE.md](GO-LIVE.md). To run on your own server instead of Vercel, see the appendix at the end.

## How it fits together

```
luxesignaturerealestate.com        → the public website (unchanged, wherever it is hosted today)
crm.luxesignaturerealestate.com    → LSRE on Vercel, staff sign-in only
                                       ├─ database: Supabase (PostgreSQL)
                                       └─ files: Supabase Storage (photos, documents, post images)
```

- **Vercel** runs the app: every page, the sign-in, the portal feeds and the background jobs. Vercel Cron starts
  the daily job at 02:00 Dubai time; Supabase starts the 5-minute job (reminders, scheduled posts, retries), as
  Vercel's free plan allows timed jobs only once a day. It deploys by itself whenever the production branch
  changes.
- **Supabase** keeps the data: the database and the uploaded files. Browsers upload files straight to Supabase
  Storage, so Vercel's 4.5 MB request limit doesn't apply; listing photos are also served from there.
- **GitHub** holds the code and runs two helpers: creating the first administrator and a nightly extra backup.

The website and the CRM are separate. Nothing on the website (menus, footer, sitemap, buttons) should link to
the CRM. Staff bookmark the address or install it on their phone from the browser.

**What keeps the public out is the sign-in, not the hidden address.** An unlisted address still gets found:
HTTPS certificates are published in public logs, and bots scan every subdomain they see. That is fine, because:

- A visitor only ever sees the sign-in page. Every other page and file needs a signed-in staff member.
- Sign-in is by a one-time code emailed to the person's work address (or with Microsoft 365 / Google
  Workspace), and only for people an admin has added in **Admin → Users**. There is no sign-up and no password.
- Search engines are told to stay out: every answer carries `X-Robots-Tag: noindex`, and
  `https://crm.luxesignaturerealestate.com/robots.txt` disallows everything.
- Step 7 adds an optional extra layer.

**Where the data is:** Supabase has no UAE region; LSRE runs in **Frankfurt** for both Supabase and Vercel
(the two must be in the same region or every page is slow; Mumbai is closer to Dubai, but the project was
created in Frankfurt). Client data and ID documents are then stored in Germany and processed by two US
companies. Ask the company's legal adviser whether
that is acceptable under UAE PDPL before going live; if it isn't, use a UAE server (GO-LIVE.md) instead.

**Starting on the free plans** is fine while you set up and test with demo or test data. Before staff use it
with real clients, upgrade: Vercel's free (Hobby) plan is for non-commercial use only, and Supabase's free plan
pauses a project after a week without use and keeps no backups. Nothing needs to change in LSRE when you do.

**Cost (list prices; check before subscribing):** Supabase Pro about $25/month, Vercel Pro $20/month for one
seat (only whoever manages the hosting needs a seat; staff using the CRM don't), so about $45–70/month.

## 1. Supabase: database and file storage

### 1a. Project

1. At supabase.com, create an organization on the **Pro** plan. The free plan pauses a project after a week
   without use and has no daily backups, neither of which suits a company system.
2. **New project:** name `lsre`, region **Frankfurt** (`eu-central-1`), and a long generated database password with
   letters and digits only. Keep it in the company password manager.
3. **Turn off the Data API.** LSRE doesn't use it, and it would otherwise offer the tables over the internet to
   anyone with the project's public key. Project Settings → **Data API** → turn off **Enable Data API**. (As a
   second guard, LSRE's migrations turn on row-level security on every table, which blocks the Data API even if
   it is turned back on.)
4. Project Settings → **Database** → **SSL Configuration**: turn on **Enforce SSL on incoming connections** and
   **Download certificate**. Open the file in a text editor; its whole text (from `-----BEGIN CERTIFICATE-----`
   to `-----END CERTIFICATE-----`) is `DATABASE_CA_CERT` below.
5. Note the PostgreSQL major version (SQL Editor → `select version();`, e.g. 17), for `PG_MAJOR` in step 6.
6. Click **Connect** (top of the project) and copy two connection strings, filling in the password:
   - **Transaction pooler** (port `6543`): this is `DATABASE_URL`, for the app on Vercel.
   - **Session pooler** (port `5432`): this is `MIGRATION_DATABASE_URL`, for creating and updating the tables.

   Leave out any `?sslmode=…` at the end: `DATABASE_CA_CERT` takes care of encryption and checks it is really
   Supabase answering.

### 1b. File storage

1. **Storage → New bucket:** name `lsre-files`, **Public bucket off**. Files are only ever reached through
   short-lived signed links the app hands out after checking who is asking.
2. **Storage → Settings → S3 Connection:** turn on **S3 protocol connection**, note the **Endpoint** (like
   `https://<project-ref>.storage.supabase.co/storage/v1/s3`) and **Region** (`eu-central-1`).
3. Under **S3 Access Keys**, **New access key** (description `lsre vercel`). Copy the **Access key ID** and the
   **Secret access key** now; the secret is shown once. These keys can read and write every file, so keep them
   only in Vercel and the password manager.

ID documents (Emirates ID, passport, visa and anything marked sensitive) are encrypted by LSRE before they reach
Supabase, with `DOCUMENT_ENCRYPTION_KEY`, which Supabase never sees. Because the app decrypts them itself on each
download, those files can be at most **4 MB**; other files up to 15 MB.

## 2. Vercel: the app

1. At vercel.com, sign in **with GitHub** and create or choose the team (e.g. `lsre-ms`) on the **Pro** plan.
   The free plan is for personal, non-commercial use only.
2. **Add New → Project → Import** the `lestify12/lsre-ms` repository. If it isn't listed, choose **Configure
   GitHub App** and give Vercel access to that repository. Framework: Next.js (detected). Leave the build
   settings as they are: `vercel.json` in the code sets the build command, the region (Frankfurt, `fra1`) and the
   timed jobs.
3. Before the first deploy, open **Environment Variables** and add the settings from step 4, each for the
   **Production** environment only (untick Preview and Development).
4. **Deploy.** The build first creates or updates the tables in Supabase (production deployments only; a
   failed update stops the deploy and the previous version keeps running), then builds the app.
5. **Settings → Deployment Protection:** keep **Vercel Authentication** on for preview deployments (the
   default). Previews are built from unmerged changes; with no database settings of their own they show an error
   page, which is expected. Only `main` becomes the live CRM.
6. **Settings → Billing → Spend Management:** set a monthly limit and email alerts, so unusual traffic can't
   cause a surprise bill.

## 3. Point crm.luxesignaturerealestate.com at Vercel

In Vercel: Project → **Settings → Domains → Add** `crm.luxesignaturerealestate.com`. Vercel then shows the DNS
record it needs: a **CNAME** record named `crm`, with a value such as `cname.vercel-dns.com` (use exactly what
Vercel shows).

The domain is registered at **GoDaddy**. You add **one record** there; the website's existing records stay as
they are.

**First, check who answers DNS for the domain.** In GoDaddy go to **My Products → luxesignaturerealestate.com →
DNS → Nameservers**.

- If the nameservers look like `ns51.domaincontrol.com` / `ns52.domaincontrol.com` (or the panel says
  "GoDaddy nameservers"), GoDaddy manages DNS: carry on below.
- If they point somewhere else (for example Cloudflare, or the website builder or host such as Wix, Squarespace
  or a hosting company), records added at GoDaddy are **ignored**. Add the same record at that provider instead.

**Add the record in GoDaddy:**

1. Sign in at godaddy.com and open **My Products**.
2. Next to `luxesignaturerealestate.com`, choose **DNS** (older accounts: **Manage DNS**).
3. On the **DNS Records** tab, click **Add New Record**.
4. Fill it in and click **Save**:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| `CNAME` | `crm` | the value Vercel shows, e.g. `cname.vercel-dns.com` | 1 Hour (the default) |

Type only `crm` in **Name**; GoDaddy adds `.luxesignaturerealestate.com` itself. Don't edit or delete the
existing `@`, `www` or `MX` records: they run the website and email. If GoDaddy shows an existing `crm` record,
edit that one rather than adding a second.

Back in Vercel, the domain turns to **Valid Configuration** within minutes to an hour, and Vercel issues and
renews the HTTPS certificate by itself. Check from your computer:

```bash
nslookup crm.luxesignaturerealestate.com
```

## 4. Settings (Vercel environment variables)

Generate the secrets once, on any computer with OpenSSL (macOS and Linux have it; on Windows use Git Bash), and
keep copies in the company password manager:

```bash
openssl rand -base64 33   # AUTH_SECRET
openssl rand -base64 32   # DOCUMENT_ENCRYPTION_KEY: without it, ID documents can't be read, even from backups
openssl rand -hex 24      # FEED_TOKEN
openssl rand -hex 24      # LEAD_WEBHOOK_TOKEN
openssl rand -hex 32      # CRON_SECRET
npx web-push generate-vapid-keys   # VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY
```

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Supabase transaction pooler string (step 1a) |
| `MIGRATION_DATABASE_URL` | Supabase session pooler string (step 1a) |
| `DATABASE_CA_CERT` | the whole text of the Supabase certificate (step 1a) |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT`, `S3_REGION` | from step 1b, e.g. `eu-central-1` |
| `S3_BUCKET` | `lsre-files` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from step 1b |
| `AUTH_SECRET`, `DOCUMENT_ENCRYPTION_KEY`, `FEED_TOKEN`, `LEAD_WEBHOOK_TOKEN`, `CRON_SECRET` | generated above |
| `AUTH_URL`, `PUBLIC_BASE_URL` | `https://crm.luxesignaturerealestate.com` |
| `MAIL_FROM` | `Luxe Signature Real Estate <no-reply@luxesignaturerealestate.com>` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | your mailbox's outgoing server (step 8) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | generated above |
| `VAPID_SUBJECT` | `mailto:it@luxesignaturerealestate.com` |
| `AUTH_MICROSOFT_ENTRA_ID_*` and/or `AUTH_GOOGLE_*` | step 5 |
| `AUTH_GOOGLE_HD` | `luxesignaturerealestate.com`, only with Google Workspace |
| `ERROR_WEBHOOK_URL` | optional: a Teams or Slack incoming webhook for error alerts |

Never set `AUTH_DEV_LOGIN` (the development sign-in picker) or `STORAGE_DIR` on Vercel. After changing a
variable, redeploy (Deployments → the latest → **Redeploy**) for it to take effect. Use `it@…` and `no-reply@…`
addresses that exist (or change them to ones that do).

## 5. How staff sign in

**Company email on cPanel (or any other mail host): sign-in by email code.** Staff type their work email and
LSRE emails them a 6-digit code that works once, for 10 minutes. Only people in **Admin → Users** get a code, and
the page says the same thing for every address, so it can't be used to find staff emails. After 5 wrong tries a
code stops working, a person can ask for at most 3 codes in 15 minutes, and after 20 wrong tries in a day codes
stop for that person until the next day. This is on as soon as `SMTP_HOST` (or `SMTP_URL`) is set (step 8); nothing else to set
up. Security then rests on the staff mailboxes: use strong mailbox passwords, and change a leaver's mailbox
password (and deactivate them in Admin → Users) on their last day.

**Microsoft 365 or Google Workspace (optional, instead or as well):** register LSRE with whichever one the
company uses, and a "Sign in with …" button appears too.

**Microsoft 365** (Microsoft Entra admin center → App registrations → New registration):

- Name: `LSRE CRM`; supported accounts: **this organization only**.
- Redirect URI (Web): `https://crm.luxesignaturerealestate.com/api/auth/callback/microsoft-entra-id`
- Certificates & secrets → new client secret.
- Copy into `.env.production`: Application (client) ID → `AUTH_MICROSOFT_ENTRA_ID_ID`, the secret's value →
  `AUTH_MICROSOFT_ENTRA_ID_SECRET`, and `https://login.microsoftonline.com/<Directory (tenant) ID>/v2.0` →
  `AUTH_MICROSOFT_ENTRA_ID_ISSUER`.

**Google Workspace** (Google Cloud console → APIs & Services):

- OAuth consent screen: user type **Internal** (only accounts in your Workspace).
- Credentials → Create OAuth client ID → Web application.
- Authorized redirect URI: `https://crm.luxesignaturerealestate.com/api/auth/callback/google`
- Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`, and set `AUTH_GOOGLE_HD` as in
  step 4.

With Microsoft 365 or Google Workspace, turn on multi-factor authentication for every staff account; LSRE relies
on it.

## 6. Create the first administrator

The database starts empty, with no users. In GitHub, open the repository's **Settings → Environments → New
environment** `production`, and add these **secrets**: `MIGRATION_DATABASE_URL` and `DATABASE_CA_CERT` (the same
values as in Vercel). Then **Actions → Create first administrator → Run workflow**, with **their exact work
email** and full name.

(From a computer with the code instead: `MIGRATION_DATABASE_URL=… DATABASE_CA_CERT="$(cat supabase.crt)" npm run
admin:create -- it@luxesignaturerealestate.com "Full Name"`.)

That person opens https://crm.luxesignaturerealestate.com, signs in (email code, or Microsoft or Google), and adds everyone
else in **Admin → Users** with their role and team. Anyone not in that list is turned away at sign-in, even with
a valid company account.

Do **not** run `npm run db:seed` against the live database: it loads demo people and data, and its `--reset`
option empties the database.

### 6b. Start the 5-minute job

Once the CRM answers on its address, open Supabase → **SQL Editor**, paste this with your `CRON_SECRET` in place
of `<CRON_SECRET>`, and **Run**. Supabase then calls the CRM every 5 minutes; the secret is kept encrypted in
Supabase's Vault.

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('<CRON_SECRET>', 'lsre_cron_secret');
select cron.schedule('lsre-frequent', '*/5 * * * *', $job$
  select net.http_get(
    url := 'https://crm.luxesignaturerealestate.com/api/cron/frequent',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (
      select decrypted_secret from vault.decrypted_secrets where name = 'lsre_cron_secret')),
    timeout_milliseconds := 60000);
$job$);
```

For phone alerts from the mail app while it is closed (section 9), also add the every-minute mail check (it
uses the same saved secret):

```sql
select cron.schedule('lsre-mail', '* * * * *', $job$
  select net.http_get(
    url := 'https://crm.luxesignaturerealestate.com/api/cron/mail',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (
      select decrypted_secret from vault.decrypted_secrets where name = 'lsre_cron_secret')),
    timeout_milliseconds := 60000);
$job$);
```

Check it after 10 minutes: `select status, return_message, start_time from cron.job_run_details order by
start_time desc limit 5;` should show `succeeded`, and `select status_code from net._http_response order by
created desc limit 5;` should show `200`. If you ever change `CRON_SECRET` in Vercel, update it here too:
`select vault.update_secret((select id from vault.secrets where name = 'lsre_cron_secret'), '<new secret>');`.

## 7. Optional: keep outsiders off the sign-in page too

The sign-in already keeps everyone else out of the data. If the company also wants most of the internet not to
reach the sign-in page, use a **Vercel Firewall** custom rule (Project → Firewall → Configure → New rule; check
it is included in your plan), for example: **if** Country is not United Arab Emirates **and** Request path does
not start with any of the open addresses below, **then** Deny. Staff abroad then need a VPN with a UAE address,
so decide with the team first. Putting Cloudflare or another proxy in front of Vercel is not recommended.

Either way, **leave these addresses open**, because people and systems outside the company use them:

| Address | Who uses it |
| --- | --- |
| `/api/feeds/*` | Property Finder, Bayut and Dubizzle fetch the listing feed (protected by `FEED_TOKEN`) |
| `/api/media/*` | The portals download listing photos (only photos of active listings are public) |
| `/api/leads/inbound` | Website forms and ad platforms send leads (protected by `LEAD_WEBHOOK_TOKEN`) |
| `/en/portal/*`, `/ar/portal/*`, `/api/portal/*`, `/api/auth/*` | Clients open the investor portal from their emailed sign-in link |
| `/api/health` | Your uptime monitor |
| `/api/cron/*` | Vercel Cron and Supabase start the background jobs (protected by `CRON_SECRET`) |
| `/api/uploads` | Staff browsers ask where to upload (needs sign-in) |


## 8. Email from the domain

**cPanel mailbox for sending.** In cPanel → **Email Accounts → Create**, make `no-reply@luxesignaturerealestate.com`
with a long password. Under **Connect Devices** for that mailbox, note the **Outgoing Server** (often
`mail.luxesignaturerealestate.com`) and its **SMTP port** (465). Then in Vercel set:

| Name | Value |
| --- | --- |
| `SMTP_HOST` | the outgoing server, e.g. `mail.luxesignaturerealestate.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | `no-reply@luxesignaturerealestate.com` |
| `SMTP_PASSWORD` | the mailbox password (as it is; symbols are fine) |
| `MAIL_FROM` | `LSRE <no-reply@luxesignaturerealestate.com>` |

(One `SMTP_URL` such as `smtps://user%40domain:password@host:465` also works, but every `@`, `#`, `:` or `/` in
the user or password must then be percent-encoded; the separate settings avoid that.)

Redeploy, then ask for a sign-in code to check that mail arrives (and isn't in spam).

LSRE sends sign-in codes, investor-portal links and notifications as `no-reply@luxesignaturerealestate.com`. So that they
don't land in spam, the domain needs SPF and DKIM for the mail service in `SMTP_HOST` (Microsoft 365 and Google
Workspace both show the exact DNS records to add in their admin centers; in cPanel, **Email → Email
Deliverability** shows them for your domain), plus a DMARC record, e.g.:

| Type | Name | Value |
| --- | --- | --- |
| `TXT` | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:it@luxesignaturerealestate.com` |

Add these in the same GoDaddy **DNS Records** page as step 2 (**Add New Record**, Type `TXT` or `CNAME` as the
mail service says; in **Name** type only the part before `.luxesignaturerealestate.com`, e.g. `_dmarc`).

Check the existing records first. If the company's email is Microsoft 365 or Google Workspace bought through
GoDaddy, GoDaddy has usually added SPF (a `TXT` record on `@` starting `v=spf1`) and sometimes `_dmarc` already.
A domain may have **only one** SPF record: if one exists, edit it and add the new service's `include:` to it
rather than adding a second; if a `_dmarc` record exists, keep it rather than adding another. When the CRM sends
through the same mailbox service as the website and staff email, the existing SPF and DKIM already cover it.

## 9. Company webmail at email.luxesignaturerealestate.com

LSRE also serves a mail app: staff open **https://email.luxesignaturerealestate.com**, sign in with their company
email address and its cPanel password, and read and send their email. It talks to the same GoDaddy mail server
(`mail.luxesignaturerealestate.com`, IMAP 993 and SMTP 465/587), so nothing moves: phones and Outlook keep
working as before, and every email sent from the app also lands in the mailbox's Sent folder.

`mail.` stays the mail server's own name (phones and Outlook connect to it) and `webmail.` is cPanel's own
webmail, so the app uses **email.**.

**Turn it on (once):**

1. Vercel → the project → Settings → Domains → **Add** `email.luxesignaturerealestate.com`. Vercel shows a
   CNAME value.
2. GoDaddy → DNS for luxesignaturerealestate.com → **Add** record: Type `CNAME`, Name `email`, Value = what
   Vercel showed, TTL 1 hour. Wait for Vercel to show "Valid Configuration" (SSL is automatic).
3. Vercel → Settings → Environment Variables (Production), then **Redeploy**:
   - `WEBMAIL_DOMAIN` = `luxesignaturerealestate.com` — only company addresses may sign in.
   - `WEBMAIL_SMTP_PORT` = `587` — optional; without it the app sends on `SMTP_PORT` (587 is what works from
     Vercel today).

Reading uses `SMTP_HOST` on port 993; set `WEBMAIL_IMAP_HOST` / `WEBMAIL_SMTP_HOST` only if mail ever moves
to another server.

**What it does:**

- *Reading:* three panes like Outlook (folders, the list with a preview line, the open email); unread counts;
  search; the other emails of the same conversation; meeting invites shown as a card with **Add to calendar**;
  pictures from the internet stay hidden until you tap "Show pictures" (they can tell the sender you opened
  the email); Print.
- *Writing:* formatting (bold, lists, links, quotes), pasted or dropped pictures, a signature (Settings),
  address suggestions (people written to before, colleagues, and the CRM contacts that person may see),
  attachments up to 20 MB per email, drafts saved every few seconds (open one from Drafts to carry on), and
  5 seconds to **Undo** after Send. Ctrl+Enter sends.
- *Organising:* tick several emails for delete, junk / not junk, archive, read / unread, flag or **Move**;
  make, rename and delete your own folders; **Empty Trash** / **Empty Junk**.
- *Alerts:* while the app is open (or installed), new emails show a notification and play a sound, and the
  unread count shows in the tab and on the app icon. Turn these on or off in Settings, per device.
- *Alerts while the app is closed:* in Settings, **Also alert me when the app is closed**. The server then
  checks that Inbox every minute (the `lsre-mail` job in section 6b) and sends sender, subject and first line
  to the phone. On iPhone, first add Mail to the Home Screen (Safari → Share → *Add to Home Screen*, iOS 16.4
  or later) and turn it on from there. To do this the server keeps that person's mail password, encrypted
  with a key made from `AUTH_SECRET`, until they turn it off or sign out on that device. If the password is
  changed in cPanel, checking stops at once (no repeated failed logins) and starts again when they sign in
  with the new one. The push keys are made by the server on first use; `VAPID_PUBLIC_KEY` /
  `VAPID_PRIVATE_KEY` in Vercel are used instead if set (the CRM's own notifications use the same keys).
- *Phone gestures:* swipe an email left to delete, right to archive (or mark read / unread when there is no
  Archive folder); pull the list down to check for new email.
- *Search:* sender, recipients, subject and the text of the email; quick filters (Unread, Flagged, Has files);
  and **All folders** to look everywhere except Trash and Junk.
- Keyboard shortcuts (press `?`), and light, dark or same-as-device look (Settings).

**Not in the app (cPanel does these on the mail server):** out of office (cPanel → Email → *Autoresponders*),
forwarding (*Forwarders*), filters and rules (*Email Filters*), and password changes (*Email Accounts →
Manage*). Scheduled sending isn't offered.

**Safety:** the password is checked by the mail server and not stored in the database (except, encrypted,
for a device that turned on alerts while the app is closed, as above); otherwise it is kept only
inside an encrypted, httpOnly cookie on the person’s own device: for 12 hours, or 30 days when they tick
"Keep me signed in on this device" (ticked by default; untick it on shared computers). Changing the password in
cPanel signs every device out. After 8
wrong passwords for one address (or 30 from one network) sign-in pauses for 15 minutes. Emails are cleaned of
scripts and shown in a sealed frame. On `email.` none of the CRM pages can be opened.

**Several mailboxes:** the account menu (top right; on phones, the menu) has **Add another account**. Up to 5
mailboxes can be signed in on one browser, each with its own expiry, kept in the same encrypted cookie; one is
in use at a time, and choosing another reloads the app in it. **Sign out of this account** carries on in the
next one; **Sign out of all accounts** ends them all.

**Install on a phone (as its own "Mail" app):**

- iPhone: open the address in **Safari** → Share → **Add to Home Screen** → Add.
- Android: open it in **Chrome** → ⋮ menu → **Install app** (or "Add to Home screen").

It then opens full-screen from its own icon, like an app.

## 10. Connect the portals and the website

Once live, give each portal its feed address (replace the token with your `FEED_TOKEN`):

```
https://crm.luxesignaturerealestate.com/api/feeds/property_finder?token=<FEED_TOKEN>
https://crm.luxesignaturerealestate.com/api/feeds/bayut?token=<FEED_TOKEN>
https://crm.luxesignaturerealestate.com/api/feeds/dubizzle?token=<FEED_TOKEN>
https://crm.luxesignaturerealestate.com/api/feeds/website?token=<FEED_TOKEN>    (for the public website's listings page)
```

If the website has an enquiry form, its developer sends each enquiry to
`https://crm.luxesignaturerealestate.com/api/leads/inbound` with the header
`Authorization: Bearer <LEAD_WEBHOOK_TOKEN>`, from the website's server, never from code in the visitor's
browser (that would expose the token). The fields are in [INTEGRATIONS.md](INTEGRATIONS.md).

## 11. Backups

- **Supabase** keeps daily backups of the database for 7 days on Pro (Database → Backups); restore from there
  for most problems. It does not back up the stored files.
- **GitHub, nightly at 01:30 Dubai:** the `Backup` workflow saves an encrypted copy of the database for 30 days
  (Actions → Backup → a run → Artifacts). Add the secret `BACKUP_PASSPHRASE` (a long random phrase, kept in the
  password manager) to the `production` environment from step 6, and the variable `PG_MAJOR` (step 1a). It runs
  once this code is on the `main` branch.
- **Stored files (optional, recommended):** create a bucket with a second provider (e.g. Cloudflare R2 or
  Backblaze B2) and add `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`
  and `BACKUP_S3_SECRET_ACCESS_KEY`, plus the `S3_*` values from step 4, as `production` secrets. The nightly
  workflow then copies every file there too.

To restore a GitHub backup into an empty database:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in lsre-<date>.tar.gz.enc -pass env:BACKUP_PASSPHRASE | tar -xz -C restore/
DATABASE_URL=<empty database, session pooler> STORAGE_DIR=$(mktemp -d) ops/restore.sh restore/
```

## 12. Check before telling staff

- [ ] `https://crm.luxesignaturerealestate.com` shows the LSRE sign-in page with a valid padlock
- [ ] The sign-in page shows the work-email box (and any Microsoft or Google buttons): no list of demo users
- [ ] A sign-in code email arrives within a minute and isn't in spam
- [ ] The first administrator signs in; someone with a company account who isn't in Admin → Users is turned away
- [ ] A personal Gmail or Outlook address gets no code and can't sign in
- [ ] `https://crm.luxesignaturerealestate.com/robots.txt` shows `Disallow: /`
- [ ] `https://crm.luxesignaturerealestate.com/api/health` answers `{"status":"ok", …}`
- [ ] Upload a large listing photo (5–10 MB) and a passport scan; both show and download correctly
- [ ] Vercel → Project → **Cron Jobs** lists the daily job; Supabase's `cron.job_run_details` shows the 5-minute
      job succeeding (step 6b)
- [ ] Supabase: the Data API is off, SSL is enforced, and the `lsre-files` bucket is not public
- [ ] Vercel spend limit is set; preview deployments are protected
- [ ] The `Backup` workflow has run once (Actions → Backup → Run workflow) and produced an artifact
- [ ] The public website has no link to the CRM (menus, footer, sitemap.xml)
- [ ] `https://email.luxesignaturerealestate.com` shows "Sign in to Mail"; a company mailbox signs in, sees its
      Inbox, and an email sent from it arrives and shows in Sent; `/en` there answers "not found"
- [ ] An investor-portal invite email arrives, isn't in spam, and its link opens the portal
- [ ] Then the rest of the checklist in GO-LIVE.md section 8

## Appendix: your own server instead of Vercel

LSRE also runs on one Linux server with Docker (GO-LIVE.md), with or without Supabase:

- **With Supabase:** `docker-compose.supabase.yml`. Put the Supabase certificate next to it as
  `supabase-ca.crt`; `DATABASE_URL` is the session pooler string followed by
  `?sslmode=verify-full&sslrootcert=/run/certs/supabase-ca.crt`; set `PG_MAJOR` to the project's version. Files
  stay on the server's disk (or set `STORAGE_DRIVER=s3` as above to use Supabase Storage).
  `docker compose -f docker-compose.supabase.yml run --rm migrate`, then `… up -d app jobs`.
- **All on the server:** `docker-compose.yml` (GO-LIVE.md section 2).

Either way, point the GoDaddy record at the server with an `A` record (`crm` → the server's IP) instead of the
CNAME, and put Caddy in front for HTTPS, with this `/etc/caddy/Caddyfile`:

```caddy
crm.luxesignaturerealestate.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
	request_body {
		max_size 20MB
	}
}
```
