# Phone calls (LSRE Calls app)

Agents' Android phones record calls with the phone's own recorder (Samsung: Phone → ⋮ → Settings → Record calls →
Auto record calls). The LSRE Calls app (`android/lsre-calls`, admins download it at `/api/calls/app`) reads the call
log, finds the recording saved for each call in the folder the agent chose, and sends both to the CRM.

- Admins only set phones up: CRM → Calls → Manage phones (/calls/phones) → Set up a phone → choose the agent → Get a pairing code (8 characters, 10 minutes, single
  use). The phone's calls go under that agent. The phone gets a device token; only its SHA-256 is stored.
- The app is locked from the first launch: it only asks for an admin code (the pairing code). Pairing opens the
  setup for 15 minutes, then it locks again. Once locked: changing the folder or unpairing needs an unlock code an admin makes for that phone
  (Manage phones → Unlock code; one use, 10 minutes, settings stay open 15 minutes). Unpair in the CRM to cut a
  phone off at once. Admins can name each phone (e.g. "Phone 1"). Each check-in reports whether call access and the folder are still set; admins see a warning.
- API: `POST /api/calls/pair`, `GET /api/calls/me?health=`, `POST /api/calls/unlock`, `POST /api/calls/recordings` (report a call; answers where to
  upload), `POST /api/calls/recordings/{id}/complete`. With S3 storage the phone uploads straight to the bucket
  through a signed address (no 4.5 MB Vercel limit); with local storage it PUTs to `/api/calls/recordings/{id}/file`.
- Filing: on the calling agent's own open lead for that number, else another open lead, else the pool lead, else a
  closed one. An unknown number becomes a `phone_call` lead of the agent on the call (the Sales Director if that agent is inactive). Calls on phones without a
  recorder are logged as "not recorded".
- Listening: the agent on the call, sales managers of their team, management and admins. Each playback is audited.
- Retention: deleted by the daily job after one year (`RETENTION_DAYS` in `src/lib/services/calls.ts`).
- UAE law: clients must be told at the start that the call is recorded.

## Building the app

```bash
cd android/lsre-calls && gradle assembleRelease
```

Needs JDK 17+ and the Android SDK (platform 35).

**Signing.** Every release is signed with the permanent LSRE Calls key (alias `lsre-calls`, certificate SHA-256
starting `a1d5686e`). Phones install an update only when it carries the same key, so never publish an APK signed
with anything else. The key is not in the repository: it is kept in the repository secrets `LSRE_KEYSTORE_B64` (the
keystore, base64) and `LSRE_KEYSTORE_PASSWORD`, and the company keeps an offline backup. GitHub secrets cannot be
read back, so the backup is the only copy that can be restored.

The **Build LSRE Calls** workflow (`.github/workflows/build-lsre-calls.yml`) runs when `android/lsre-calls/**`
changes on main, or by hand from the Actions tab: it builds with the key, checks the certificate and commits the
result to `apps/lsre-calls.apk` (served to admins only, not from public/). Locally, `gradle assembleRelease` stops
unless `LSRE_KEYSTORE` and `LSRE_KEYSTORE_PASSWORD` are set; `-PtestBuild` signs with the debug key for a check
only.

## Call summaries (AI)

Each stored recording gets a transcript and a short English summary (`src/lib/services/call-ai.ts`). It starts right
after the upload (`after()` in the complete route), and the 5-minute job retries anything still missing, waiting
15 min, 30 min, 1 h… between tries (6 tries at most).

Services, tried in order, each only when its key is set in Vercel → Settings → Environment Variables:

1. **Groq, free plan**: `GROQ_API_KEY` (console.groq.com → API Keys). Whisper for the transcript, an open model for
   the summary. Free limits apply (hours of audio per day); over them, the next service is used or the call waits.
2. **OpenAI, paid backup**: `OPENAI_API_KEY`, used only when Groq is not set up, over its limit or failing. **Switched off for now**: it is used only once `AI_OPENAI_BACKUP=on` is also set in Vercel.

Optional model overrides: `GROQ_STT_MODEL`, `GROQ_SUMMARY_MODEL`, `OPENAI_STT_MODEL`, `OPENAI_SUMMARY_MODEL`.
Recordings over 25 MB are not summarised. Google Gemini's free tier is left out on purpose: Google may use what is
sent to its free tier to improve its products, which is not acceptable for client calls.
The summary is also written on the call's activity, so it shows on the lead's timeline. The transcript is shown only
to people who may hear the recording.

## Built-in recorder (no phone recorder needed)

Phones whose Phone app keeps recordings to itself (Google's Phone app on Xiaomi, Motorola, Pixel) or has none (Samsung
phones sold in the UAE) can't feed the folder method. LSRE Calls 1.3 records calls itself (`CallRecorderService`):
Android lets an app record during a call only while it has an accessibility service on, so the admin turns on
"LSRE Calls recorder" under Accessibility during setup (sideloaded apps first need App info → ⋮ → Allow restricted
settings). The service reads nothing on screen. Android silences an app's capture during a call unless it started after the
call's own capture or the app shows UI on top, so recording starts 1.5 s after the call connects, a small "● Recording"
accessibility overlay shows during the call, and if `isClientSilenced` is reported after 3 s the recording restarts
with the next sound source. It records until hang-up into the app's own storage
(`rec_<start>_<end>.m4a`, AAC 64 kbps mono); SyncWorker matches the recording to the call-log entry by time, uploads it
and deletes the local copy. Which sound source carries the other person differs by phone; admins can switch it
(Automatic / Voice recognition / Voice call / Microphone) in the app's Admin settings and check a test call. The phone's
own recordings folder can still be used instead. Agents must tell clients the call is recorded.

## Text messages (app 1.8 and later)

The app also sends text messages (SMS) with clients to the CRM, under **Calls → Texts**.

- **Only clients.** For each new text, the phone sends the CRM a hash of the number's last 9 digits, never the number or the text. The CRM answers which hashes belong to contacts. The phone uploads only those messages, and the CRM checks each number again. Bank messages, codes, named senders and personal texts stay on the phone.
- **From pairing on.** Texts from before the phone was paired are never sent.
- **Turning it on.** In the app's admin settings, the **Text messages** card asks the phone for permission. Tell the agent first: UAE data-protection law expects staff to know their work phone's client texts are monitored. **Calls → Manage phones** shows *Texts on* or *Texts off* for each phone.
- **AI summary and flags.** About 5 minutes after new messages arrive, the AI (Groq first, then OpenAI) summarises the conversation and flags: dealing outside the company, payment details, complaints, risky promises, rude or pushy messages, and ID or bank details sent by text. A client's message unanswered for 4 hours shows as *waiting for reply*.
- **Who can read them.** The same people who can hear calls: the agent, sales managers of the agent's team, management and admins. The lead page shows a *Text messages* card with each conversation's summary.
- **How long they are kept.** Texts are kept for the same time as call recordings (365 days), then deleted by the daily job.
- **WhatsApp and iPhone.** These are not covered. Android does not let apps read WhatsApp chats, and iPhones do not let apps read texts.

## Guard (managers)

**Calls → Guard** lists, for admins, management and sales managers (their own team), everything from the last 30 days that a manager should look at:

- **Calls, text messages and WhatsApp chats** the AI flagged: a private deal, payment details, a complaint, a promise the company may not keep, pressure on the client, or sensitive data. Calls are checked once they have a transcript; WhatsApp chats 5 minutes after the last message (the same job also writes the chat's summary, shown beside the chat). The flags show on the call and chat screens too.
- **Viewings with no visit**: the agent's phone was not within 300 m of the listing's map pin between 45 minutes before and 90 minutes after the viewing, or had no position then.
- **Fake-location apps**: positions the phone marked as mock.

"Mark reviewed" moves an item to the Reviewed tab. AI flags are hints to check, not findings.

## Location (app 1.9 and later)

Off until an admin turns it on in **Calls → Location → Location settings**, which also sets the working hours and days (Dubai time). **Tell agents before turning it on.**

- The app sends one position every 15 minutes, **during working hours only**; the CRM also drops any position outside them. Positions are deleted after 90 days.
- The phone must allow location "all the time"; the Phones page and the Location page show when it doesn't.
- The Location page shows where each agent's phone was last seen today, an agent's day (stops of 10 minutes or more and the path), and each viewing's check. Agents see only their own day; sales managers their team.
- Give listings a **Map pin** (edit listing: paste a Google Maps link or type "25.0865, 55.1442"). Viewings are logged as activities of type "Viewing" with the listing picked.
