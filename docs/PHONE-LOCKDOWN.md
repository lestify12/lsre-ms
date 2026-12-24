# Locking agents' phones (Android Enterprise)

How to set up company phones so agents only see the apps they need for work (LSRE Calls, the phone app, WhatsApp
Business and the CRM) and cannot open Settings, install apps, remove LSRE Calls or reset the phone.

This needs a device management service (MDM) and **company-owned phones**. It cannot be done on an agent's personal
phone: there Android only allows a separate "work profile", which does not block Settings.

Every MDM below works the same way. Menu names differ a little between services, so the steps say what to set,
not where to click.

## Option A: the CRM's own phone manager (free)

The CRM has its own phone manager under **Admin → Phones**. It uses Google's free Android Management API, which is
the same system the paid services are built on. The screen walks through four steps:

1. **Connect Google Cloud.** Create a Google Cloud project with a company Google account, enable the
   "Android Management API", create a service account with the role "Android Management User", download its JSON key
   and paste it into the CRM. The key is stored encrypted and never shown again; delete the downloaded file.
2. **Create the company's Android Enterprise.** "Sign up with Google" opens Google's sign-up page; use the company
   Google account. Google returns to the CRM when done.
3. **Apps.** Download the LSRE Calls APK from the same screen, open managed Google Play inside the screen →
   Private apps → +, and upload it as "LSRE Calls". Google can take up to 10 minutes to publish it. Upload each new
   version the same way. "Add CRM and mail apps" puts the CRM and webmail on the home screen as apps.
4. **Rules.** Fixed: kiosk home screen (LSRE Calls, Phone, WhatsApp Business, CRM, mail, and the camera if allowed),
   Settings, app installs, factory reset, safe mode, USB file transfer and developer options blocked, LSRE Calls
   installed for good with its permissions granted, screen PIN of 6+ digits, system updates at night. Choices:
   screenshots, camera, the pull-down status bar, office Wi-Fi, and the company account for Factory Reset
   Protection. "Save and send to phones" sends them to Google; phones apply them within minutes.

Then, under **Phones**, pick an agent and click "Make enrolment QR". Factory-reset the phone, tap its Welcome screen
6 times and scan the code. The list shows each phone, its agent, whether it follows the rules (and why not), when it
last reported, and Lock, Restart and Wipe buttons.

Before rolling out, enrol one test phone and check: LSRE Calls installs and records, the Phone app opens, and the CRM
app signs in. If Google refuses to publish LSRE Calls as a private app because it reads the call log, the screen
shows the phone as "Not following" with `APP_NOT_INSTALLED`; tell the developer, and use option B meanwhile.

## Option B: a ready-made MDM service

### 1. Choose an MDM

| Service | Good for |
|---|---|
| Scalefusion, Hexnode, ManageEngine MDM | Simplest. Web console, kiosk mode, upload your own APK. A few US dollars per phone per month. |
| Microsoft Intune | If the company already uses Microsoft 365 Business Premium (Intune is included). |
| Samsung Knox Manage | Samsung phones only. Adds deeper locks (status bar, power menu, recovery mode). |

Most offer a free trial: try it with one phone before buying for everyone.

### 2. One-time setup in the MDM console

1. **Sign up** with a company email (an admin account, not an agent's).
2. **Connect Android Enterprise.** The console asks you to link a Google account for the company (a "managed Google
   Play" account). Use a company Gmail or Google Workspace account that the company keeps, not a personal one.
3. **Add LSRE Calls as a private app.** Upload the APK (the admin download in the CRM under Calls, `apps/lsre-calls.apk`)
   to the MDM's own app library ("Enterprise store", "Custom apps" or similar).
   - Package name: `com.luxesignature.lsrecalls`
   - Do not publish it on the public Play Store: it reads the call log, which Google allows only for default phone apps.
   - When a new LSRE Calls version comes out, upload the new APK here. The MDM pushes it to every phone. It must be
     signed with the same LSRE Calls key, or phones refuse the update.
4. **Add the public apps** from managed Google Play: WhatsApp Business, Google Chrome (for the CRM), and the phone
   maker's Phone app if it is not already on the phone.

### 3. The policy (profile) for agents

Create one policy called "LSRE agent" with these settings.

#### Apps

- **Kiosk mode: multi-app.** Allowed apps:
  - LSRE Calls
  - Phone (dialer)
  - WhatsApp Business
  - Chrome, locked to `crm.luxesignaturerealestate.com` and `email.luxesignaturerealestate.com`
    (use the MDM's website allow list; add the CRM to the home screen as a shortcut)
  - Optional: Camera (for listing photos), Clock, Calculator
- **Install LSRE Calls automatically** and mark it **required / cannot be uninstalled**.
- **Keep LSRE Calls running**: allow it to run in the background, ignore battery optimisation, and start after a
  restart. Some services call this "always-on app" or "exempt from battery saver".
- **Grant LSRE Calls' permissions automatically**, so the agent never sees the prompts and cannot turn them off:
  - Phone (`READ_PHONE_STATE`)
  - Call logs (`READ_CALL_LOG`)
  - Microphone (`RECORD_AUDIO`)
  - Notifications (`POST_NOTIFICATIONS`)
- **Auto-update apps**, on Wi-Fi only if data plans are small.

#### Restrictions

Turn these on (block):

- Settings app (kiosk hides it; also block "Settings" in the quick panel)
- Installing apps from anywhere (Play Store and unknown sources)
- Uninstalling apps
- Factory reset from the Settings app
- Safe mode
- USB file transfer and USB debugging (developer options)
- Adding or removing accounts
- Changing date and time (keeps call times correct)
- Status bar / notification shade pull-down, if you want the strictest lock (agents then cannot switch Wi-Fi
  themselves: see Wi-Fi below)
- Screen capture, if you do not want agents screenshotting client details

Leave these allowed:

- Phone calls and SMS
- Mobile data
- Volume and brightness

#### Wi-Fi and network

- Add the office Wi-Fi in the policy so phones connect by themselves.
- If the status bar is blocked, add any other networks the agent needs here too, or allow Wi-Fi settings only.

#### Security

- Screen lock: PIN of at least 6 digits.
- **Factory Reset Protection (FRP)**: set the company Google account as the only account allowed to set up the phone
  after a reset. A stolen phone that is reset is then useless to the thief, and is enrolled again automatically.
- Lost phone: the console's **Lock** and **Wipe** buttons work over the internet. Use Wipe when an agent leaves with a
  phone or loses it.

### 4. Enrolling each phone

1. Start with a phone that is new or **factory reset**. Enrolment only works from the first "Welcome" screen.
2. On the Welcome screen, **tap the screen 6 times** in the same spot. A QR code reader opens (on older phones it
   asks to connect to Wi-Fi first).
3. Scan the **enrolment QR code** from the MDM console for the "LSRE agent" policy.
4. The phone sets itself up, installs the apps and enters kiosk mode. This takes 5 to 10 minutes.
5. Open LSRE Calls and **pair it** with the agent's CRM account (CRM → Calls → Pair a phone), as before.
6. Make a test call to the office number and check it appears in the CRM under Calls with a recording.

Buying many phones: ask the shop for **Android Zero-touch** (or **Samsung Knox Mobile Enrollment**). The phones then
enrol themselves the first time they are switched on, without the QR step.

### 5. Day to day

- **An admin needs Settings on a phone** (for example to fix Wi-Fi): use the MDM's "exit kiosk" admin PIN on the
  phone, or move the phone to a less strict policy in the console for a few minutes. Keep the admin PIN private.
- **New agent**: give them an enrolled phone and pair LSRE Calls with their CRM account.
- **Agent leaves**: in the CRM, turn off their account (this also stops their phone uploading). In the MDM, wipe the
  phone, then enrol it again for the next agent.

## Things to know

- **The client's number can still show** on the phone app's in-call screen while it rings. Kiosk mode stops agents
  opening the call history or saving contacts elsewhere, but only a business phone line (du or Etisalat cloud PBX)
  hides the number completely.
- **Call recording law**: agents must still tell clients the call is recorded. Locking the phone does not change that.
- **Personal phones**: if some agents use their own phones, only a work profile is possible. LSRE Calls can be put in
  the work profile, but Settings and the personal side stay open.
