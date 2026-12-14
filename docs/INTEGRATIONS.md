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

Log-only for now. Contact and lead pages have a WhatsApp button that opens the chat on the agent's phone
(`wa.me`) and a form to log a short summary of the conversation. There is no WhatsApp Business API connection,
so messages are not sent or stored automatically.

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
- **Sanctions screening provider:** compliance screens manually and records the result and reference on the
  KYC review.
- **DLD (Trakheesi, Ejari, Oqood, Dubai REST):** not built until we have DLD API access. Permit numbers, Form A
  details and Oqood references are entered by hand.
