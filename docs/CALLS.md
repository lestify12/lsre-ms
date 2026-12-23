# Phone calls (LSRE Calls app)

Agents' Android phones record calls with the phone's own recorder (Samsung: Phone → ⋮ → Settings → Record calls →
Auto record calls). The LSRE Calls app (`android/lsre-calls`, download at `/downloads/lsre-calls.apk`) reads the call
log, finds the recording saved for each call in the folder the agent chose, and sends both to the CRM.

- Pairing: CRM → Calls → Get a pairing code (8 characters, 10 minutes, single use). The phone gets a device token;
  only its SHA-256 is stored. Unpair in the CRM to cut a phone off at once.
- API: `POST /api/calls/pair`, `GET /api/calls/me`, `POST /api/calls/recordings` (report a call; answers where to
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
Copy `app/build/outputs/apk/release/app-release.apk` to `public/downloads/lsre-calls.apk`.
