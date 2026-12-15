# Go-live on crm.luxesignaturerealestate.com

How to put LSRE on its own private address, **https://crm.luxesignaturerealestate.com**, while the public
website stays at **luxesignaturerealestate.com** and never links to it. This guide covers the domain, HTTPS,
sign-in and keeping the system out of sight. For the server itself, backups, data import and monitoring, follow
[GO-LIVE.md](GO-LIVE.md); this page tells you which values to use there.

## How it fits together

```
luxesignaturerealestate.com        → the public website (unchanged, wherever it is hosted today)
crm.luxesignaturerealestate.com    → LSRE, on its own server, staff sign-in only
```

The website and the CRM are separate. Nothing on the website (menus, footer, sitemap, buttons) should link to
the CRM. Staff bookmark the address or install it on their phone from the browser.

**What keeps the public out is the sign-in, not the hidden address.** An unlisted address still gets found:
HTTPS certificates are published in public logs, and bots scan every subdomain they see. That is fine, because:

- A visitor only ever sees the sign-in page. Every other page and file needs a signed-in staff member.
- Sign-in is only with the company's Microsoft 365 or Google Workspace accounts, and only for people an admin
  has added in **Admin → Users**. There is no sign-up and no password form.
- Search engines are told to stay out: every answer carries `X-Robots-Tag: noindex`, and
  `https://crm.luxesignaturerealestate.com/robots.txt` disallows everything.
- Section 7 adds an optional extra layer, so outsiders can't even reach the sign-in page.

## 1. Choose the server

Follow GO-LIVE.md section 1. In short: one Linux server with Docker (2 vCPU, 4 GB RAM, 50 GB disk), in a UAE
region such as AWS `me-central-1` or Azure UAE North, with a **fixed public IP address** (AWS: an Elastic IP;
Azure: a static public IP). Write the IP down; it goes into DNS in step 2.

Firewall: allow ports **80 and 443** from anywhere (80 is only used to obtain and renew the HTTPS certificate),
and port 22 from the office IP only. Nothing else.

## 2. Point crm.luxesignaturerealestate.com at the server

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
| `A` | `crm` | the server's public IP, e.g. `203.0.113.10` | 1 Hour (the default) |

Type only `crm` in **Name**; GoDaddy adds `.luxesignaturerealestate.com` itself. Don't edit or delete the
existing `@`, `www` or `MX` records: they run the website and email. If GoDaddy shows an existing `crm` record
(rare), edit that one rather than adding a second. If the server also has an IPv6 address, add an `AAAA` record
with Name `crm` as well.

**If you later move DNS to Cloudflare** (only needed for Cloudflare Access in step 7): Cloudflare copies the
existing records when you add the site, then you change the nameservers in GoDaddy's **Nameservers → Change
Nameservers → I'll use my own nameservers** to the two Cloudflare gives you. The domain stays registered at
GoDaddy. In Cloudflare, keep the `crm` record **DNS only** (grey cloud) until step 3 has its certificate, then
switch it to **Proxied** (orange cloud) and set SSL/TLS mode to **Full (strict)**.

Check it from your computer after a few minutes:

```bash
nslookup crm.luxesignaturerealestate.com
```

It should answer with the server's IP. Changes can take up to an hour to reach everyone.

## 3. HTTPS in front of the app

The app listens on `127.0.0.1:3000` only (docker-compose doesn't publish it to the internet). Put Caddy in front:
it gets and renews a free certificate for the address by itself.

On the server, install Caddy (`sudo apt install caddy` on Ubuntu 24.04, or see caddyserver.com) and replace
`/etc/caddy/Caddyfile` with:

```caddy
crm.luxesignaturerealestate.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
	request_body {
		max_size 20MB
	}
}
```

```bash
sudo systemctl reload caddy
curl -fsS https://crm.luxesignaturerealestate.com/api/health
```

The health check should answer with `{"status":"ok", …}`. If Caddy can't get a certificate, the DNS record from step 2
isn't pointing at this server yet, or port 80 is closed.

## 4. Settings for this address

In `.env.production` (GO-LIVE.md section 3), use these values for the address. Everything else is as in that
section.

```dotenv
AUTH_URL=https://crm.luxesignaturerealestate.com
PUBLIC_BASE_URL=https://crm.luxesignaturerealestate.com
MAIL_FROM="Luxe Signature Real Estate <no-reply@luxesignaturerealestate.com>"
VAPID_SUBJECT=mailto:it@luxesignaturerealestate.com
# Only if staff sign in with Google Workspace:
AUTH_GOOGLE_HD=luxesignaturerealestate.com
# Must NOT be set in production (the development sign-in picker):
# AUTH_DEV_LOGIN
```

Generate the secrets on the server, once, and keep copies in the company password manager:

```bash
openssl rand -base64 33   # AUTH_SECRET
openssl rand -base64 32   # DOCUMENT_ENCRYPTION_KEY (needed to read backups: store it outside the server)
openssl rand -hex 24      # FEED_TOKEN
openssl rand -hex 24      # LEAD_WEBHOOK_TOKEN
npm run push:keys         # VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY
```

Use `it@…` and `no-reply@…` addresses that exist (or change them to ones that do).

## 5. Single sign-on for this address

Staff sign in with their work accounts. Register LSRE with whichever one the company uses (or both).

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

Turn on multi-factor authentication for every staff account in Microsoft 365 or Google Workspace; LSRE relies
on it.

## 6. Start it and create the first administrator

Deploy as in GO-LIVE.md section 2 (build, migrate, start `app` and `jobs`). The database starts empty, with no
users, so create the first administrator with **their exact work email**:

```bash
docker compose run --rm migrate node --import tsx scripts/create-admin.ts it@luxesignaturerealestate.com "Full Name"
```

(Without Docker: `npm run admin:create -- it@luxesignaturerealestate.com "Full Name"`.)

That person opens https://crm.luxesignaturerealestate.com, signs in with Microsoft or Google, and adds everyone
else in **Admin → Users** with their role and team. Anyone not in that list is turned away at sign-in, even with
a valid company account.

Do **not** run `npm run db:seed` on the live server: it loads demo people and data, and its `--reset` option
empties the database.

## 7. Optional: hide the sign-in page too

With the steps above, outsiders can reach the sign-in page but can't get past it. If the company wants them not
to reach anything at all, put one of these in front:

- **Cloudflare Access** (free for up to 50 users; needs the domain's DNS moved from GoDaddy to Cloudflare as in
  step 2, and the record proxied): add a
  self-hosted application for `crm.luxesignaturerealestate.com` with a policy "emails ending in
  `@luxesignaturerealestate.com`". Staff then confirm their email before they see LSRE.
- **Office network only:** allow 443 only from the office's fixed IP (and a company VPN for people outside the
  office). Simplest, but agents in the field then need the VPN on their phones.

Either way, **leave these addresses open**, because people and systems outside the company use them:

| Address | Who uses it |
| --- | --- |
| `/api/feeds/*` | Property Finder, Bayut and Dubizzle fetch the listing feed (protected by `FEED_TOKEN`) |
| `/api/media/*` | The portals download listing photos (only photos of active listings are public) |
| `/api/leads/inbound` | Website forms and ad platforms send leads (protected by `LEAD_WEBHOOK_TOKEN`) |
| `/en/portal/*`, `/ar/portal/*`, `/api/portal/*`, `/api/auth/*` | Clients open the investor portal from their emailed sign-in link |
| `/api/health` | Your uptime monitor |

In Cloudflare Access, add a second application for these paths with the action **Bypass**. If you don't use the
portal feeds, inbound leads or the investor portal, you can leave the matching addresses out.

## 8. Email from the domain

LSRE sends investor-portal links and notifications as `no-reply@luxesignaturerealestate.com`. So that they
don't land in spam, the domain needs SPF and DKIM for the mail service in `SMTP_URL` (Microsoft 365 and Google
Workspace both show the exact DNS records to add in their admin centers), plus a DMARC record, e.g.:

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

## 9. Connect the portals and the website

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

## 10. Check before telling staff

- [ ] `https://crm.luxesignaturerealestate.com` shows the LSRE sign-in page with a valid padlock
- [ ] `http://crm.luxesignaturerealestate.com` (no s) redirects to https
- [ ] The sign-in page shows only Microsoft and/or Google buttons: no list of demo users
- [ ] The first administrator signs in; someone with a company account who isn't in Admin → Users is turned away
- [ ] A personal Gmail or Outlook account is turned away
- [ ] `https://crm.luxesignaturerealestate.com/robots.txt` shows `Disallow: /`
- [ ] The public website has no link to the CRM (menus, footer, sitemap.xml)
- [ ] An investor-portal invite email arrives, isn't in spam, and its link opens the portal
- [ ] Then the rest of the checklist in GO-LIVE.md section 8
