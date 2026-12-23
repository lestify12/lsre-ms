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
  closed one. An unknown number becomes a `phone_call` lead for the Sales Director. Calls on phones without a
  recorder are logged as "not recorded".
- Listening: the agent on the call, sales managers of their team, management and admins. Each playback is audited.
- Retention: deleted by the daily job after one year (`RETENTION_DAYS` in `src/lib/services/calls.ts`).
- UAE law: clients must be told at the start that the call is recorded.

## Building the app

```bash
cd android/lsre-calls && gradle assembleRelease
```

Needs JDK 17+ and the Android SDK (platform 35). Without `LSRE_KEYSTORE` set it is signed with the debug key (test
builds: an update then needs the old app uninstalled first). For company-wide use, sign with a fixed key by setting
`LSRE_KEYSTORE`, `LSRE_KEYSTORE_PASSWORD` and `LSRE_KEY_ALIAS`; keep that key safe and out of the repository.
Copy `app/build/outputs/apk/release/app-release.apk` to `apps/lsre-calls.apk` (served to admins only, not from public/).
