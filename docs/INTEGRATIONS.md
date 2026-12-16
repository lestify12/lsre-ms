# Integrations

How LSRE-MS talks to the outside world. Everything here is off until its token is set in the environment.

## Portal feeds (Property Finder, Bayut, Dubizzle, our website)

Portals pull an XML feed from us on their own schedule.

```
GET {PUBLIC_BASE_URL}/api/feeds/{portal}?token={FEED_TOKEN}
```

`portal` is one of `property_finder`, `bayut`, `dubizzle`, `website`. A wrong portal or token returns 404.

**What goes in a feed:** listings that a listing coordinator has published to that portal (listing page →
Portals card), that are **active**, and whose **advertising permit** and **Form A** have not expired. A
listing needs at least one photo before it can be published. Each item carries the permit number, price in
AED, property details, English and Arabic title and description, the listing agent with their BRN, and photo
links (`/api/media/{id}`, public only while the listing is active).

**Publish status:** `pending` until the portal next pulls the feed, then `published` with the time of the pull.
Taking a listing off the market unpublishes it straight away. The daily job (`npm run job:daily`) also
unpublishes anything whose permit or Form A has expired.

**Before go-live:** the XML uses one generic layout for every portal. Each portal's current feed
specification (field names, property type codes, location IDs, the permit QR code requirement) must be
confirmed with its account manager, and `feedXml` in `src/lib/services/portals.ts` adjusted per portal.
Do not scrape portal websites.

## Inbound leads

Portals, the website and ad platforms (Meta and Google lead forms) send leads to one endpoint, usually through
a connector such as Zapier or Make.

```
POST {PUBLIC_BASE_URL}/api/leads/inbound
Authorization: Bearer {LEAD_WEBHOOK_TOKEN}
Content-Type: application/json
```

| Field | Required | Notes |
| --- | --- | --- |
| `name` | yes | Up to 200 characters |
| `phone` / `email` | one of them | Matched against existing contacts; a new contact is created if none matches |
| `source` | yes | `property_finder`, `bayut`, `dubizzle`, `website`, `meta_ads`, `google_ads`, `whatsapp`, `walk_in`, `referral`, `developer_event`, `existing_client`, `other` |
| `type` | no | `secondary_buyer` (default), `secondary_seller`, `offplan_buyer`, `investor` |
| `reference` | no | The sender's lead ID. A second lead with the same `source` and `reference` is ignored |
| `listing_reference` | no | Our listing reference (`L-000123`): the lead goes to that listing's agent |
| `team_id` | no | Team to route to when there is no listing reference |
| `budget_max`, `bedrooms` | no | Numbers |
| `message` | no | The enquiry text, shown on the lead |

Responses: `201 {"status":"created","lead_id":…}`, `200 {"status":"duplicate"}`, `401` bad token,
`422` invalid fields (with `issues`).

Routing: listing reference → that listing's agent; otherwise the next agent of `team_id` in turn; otherwise
the lead pool.

## CSV lead import

Admins, management and sales managers can upload a CSV in **Leads → Import**, with the same columns as the
webhook fields above (header row first). Sales managers import into their own team. Each row is handled on its
own, so one bad row does not stop the rest; the result lists created, reused, duplicate and failed rows.

## WhatsApp

Log-only in the CRM (the Marketing Center's WhatsApp inbox is separate and simulated, see above). Contact and lead pages have a WhatsApp button that opens the chat on the agent's phone
(`wa.me`) and a form to log a short summary of the conversation. There is no WhatsApp Business API connection,
so messages are not sent or stored automatically.

## Meta lead ads (connected)

Facebook and Instagram lead forms feed the CRM **Leads** pipeline directly. An admin sets it up in
**Administration → Meta lead ads** (`/admin/meta`, permission `manageSettings`), with no environment variables:

1. Create a Meta app once (type Business) and paste its App ID and App secret into the screen. The screen lists
   the steps and gives the values to paste into Meta: the redirect address (`/api/meta/callback`), the
   webhook address (`/api/meta/webhook`, Page object, field `leadgen`) and a generated verify token.
2. Click **Connect with Facebook** and allow the Pages. The CRM keeps each Page's token (encrypted with
   AES-256-GCM, key derived from `AUTH_SECRET`), subscribes the Page to lead events and loads its forms.
3. Per form: turn it off, or choose the lead type and the team that receives the leads in turn (no team:
   the lead pool).

Each webhook call is checked against the App secret (`X-Hub-Signature-256`). Each lead is recorded once
(`meta_lead_events`), read from the Graph API and passed to `intakeLead` with source `meta_ads` and the
Meta lead id as the reference, so repeats never create a second lead. Leads that could not be read are
tried again by `job:frequent` (up to 5 times within 3 days) and can be retried from the screen.

Meta may require Business Verification, and Advanced Access for `leads_retrieval` and
`pages_manage_metadata`, before Pages outside the app's own business can be connected. `META_GRAPH_URL` and
`META_DIALOG_URL` exist only for tests (a fake Graph server); leave them unset.

This is the one exception to the Marketing Center rule below: only lead ads use a real Meta connection.

## Meta (Marketing Center)

Not connected in this version. The Marketing Center works end to end with mock providers
(`src/lib/marketing/providers.ts`) that make no network calls: replies are stored as "Simulated", publishing
is simulated per platform (Instagram still refuses a post without an image, as the real API would), and
campaign activation returns a `mock_…` id. Records created by the demo data or the "Simulate" buttons are
flagged `is_demo` and shown as "Demonstration data". Integrations are never shown as Connected without a
real connection check.

To connect later, implement the `MessagingProvider`, `PublishingProvider` and `AdsProvider` interfaces for
the real APIs and register them in `providers()`. Webhook handlers should call `receiveInboundMessage`
(DMs, WhatsApp) and `receiveLeadAdSubmission` (Lead Ads); both are idempotent on the Meta message or lead id.

**Credentials:** never type tokens into LSRE or store them in the database or in front-end code. Set them as
server environment variables (or in a secrets manager that provides them as environment variables). Names
per integration, also shown in **Marketing settings**:

| Integration | Environment variables |
| --- | --- |
| Instagram Graph API (publishing) | `META_APP_ID`, `META_APP_SECRET`, `INSTAGRAM_BUSINESS_ACCOUNT_ID`, `META_PAGE_ACCESS_TOKEN` |
| Instagram Messaging | the above plus `META_WEBHOOK_VERIFY_TOKEN` |
| Facebook Graph API (Page posts, Messenger) | `META_APP_ID`, `META_APP_SECRET`, `FACEBOOK_PAGE_ID`, `META_PAGE_ACCESS_TOKEN` |
| Facebook Lead Ads | none: set up in **Administration → Meta lead ads** (see above) |
| WhatsApp Business Cloud API | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`, `META_WEBHOOK_VERIFY_TOKEN` |
| Meta Marketing API (Ads Manager) | `META_APP_ID`, `META_APP_SECRET`, `META_AD_ACCOUNT_ID`, `META_MARKETING_ACCESS_TOKEN` |

Scheduled posts are published by `npm run job:frequent` (every 5 minutes), simulated until a real
publishing provider is registered.

## Email

Used for investor portal invites and sign-in links, and for staff notifications that a person chose to get by email. Messages go into the `mail_outbox` table in the same
transaction as the change that sends them, then go out over SMTP (`SMTP_URL`, `MAIL_FROM`). A message that fails is
sent right after the request and retried by the frequent and daily jobs, up to 5 attempts; the error is kept on the row.

- Development without `SMTP_URL`: messages are printed to the server log (`[mail] ...`) and marked sent.
- Production without `SMTP_URL`: messages stay queued and nothing is sent until it is set.
- Any SMTP service works (Microsoft 365, Google Workspace, Amazon SES in me-central-1). Set SPF and DKIM for the sending domain.

## Web Push (staff notifications)

Push uses the browser's standard Web Push service (Google, Mozilla, Apple, Microsoft push servers); no account is
needed. Generate a key pair once with `npm run push:keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` (a `mailto:` address of whoever runs the system). Changing the keys signs every device out of push;
people turn it on again under Notifications → Settings.

- Each person turns push on per device. iPhones need the app added to the home screen first (iOS 16.4 or later).
- The payload holds a title, a short text and a link back into the app. The server needs outbound HTTPS to the push services.
- A device that the push service reports as gone (404/410) is removed. Sending is tried up to 3 times; messages older than an hour are dropped.
- Without the VAPID variables, push is off and the settings page says so; in-app and email still work.

## Error alerts

Server errors are logged as one JSON line each (message, digest, route; never the query string or the request body).
Set `ERROR_WEBHOOK_URL` to a Slack or Microsoft Teams incoming webhook to also post each error there.

## Not connected (by decision)

- **Accounting / invoicing:** cancelled for now. Commission is tracked as received in LSRE-MS; invoices stay in
  the accounting system.
- **Sanctions screening provider:** not needed; KYC checks were removed from the CRM.
- **DLD (Trakheesi, Ejari, Oqood, Dubai REST):** not built until we have DLD API access. Permit numbers, Form A
  details and Oqood references are entered by hand.
