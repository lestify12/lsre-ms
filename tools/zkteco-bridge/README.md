# Fingerprint machine bridge

The ZKTeco machine is only reachable inside the office, so this small program runs on an office Mac (the one that ran
the old LUXE-HRIS sync is fine) and sends the machine's people and punches to the HRIS every 2 minutes.

1. In the HRIS: **Settings → Fingerprint machine → Make a key**. Copy the key (it is shown once).
2. On the office Mac, copy this folder, then in Terminal inside it: `npm install`
3. `cp .env.example .env`, open `.env` and paste the key after `HRIS_MACHINE_KEY=` (check `ZK_IP` is the machine's
   address).
4. Double-click `sync.command` once to test. It should say "Done".
5. Double-click `install-autosync.command` to keep it running in the background (it also stops the old LUXE-HRIS sync).

Then in **Settings → Fingerprint machine**, link each person on the machine to their staff record (or put their
machine ID on the staff record).

If a key leaks, turn it off in Settings and make a new one. `.env` holds the key: never share or commit it.
