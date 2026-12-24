/**
 * The Android Management API policy for agents' company phones: a kiosk home screen with only the work apps,
 * Settings and app installs blocked, LSRE Calls installed for good with its permissions already granted.
 * Pure, so it can be tested; lib/services/phones.ts sends it to Google.
 */

export const LSRE_CALLS_PACKAGE = "com.luxesignature.lsrecalls";
export const WHATSAPP_BUSINESS_PACKAGE = "com.whatsapp.w4b";

/** Phone (dialer) apps of the common makers. Listing one that is not on a phone does no harm. */
const DIALERS = ["com.google.android.dialer", "com.samsung.android.dialer", "com.android.dialer"];
const CAMERAS = ["com.google.android.GoogleCamera", "com.sec.android.app.camera", "com.android.camera2", "com.android.camera"];

/** What LSRE Calls needs, granted by the policy so the agent never sees the prompts and cannot turn them off. */
export const LSRE_CALLS_PERMISSIONS = [
  "android.permission.READ_PHONE_STATE",
  "android.permission.READ_CALL_LOG",
  "android.permission.RECORD_AUDIO",
  "android.permission.POST_NOTIFICATIONS",
];

export type PhonePolicyOptions = {
  /** Agents cannot take screenshots (client details). */
  blockScreenshots: boolean;
  /** Hide the pull-down status bar too: the strictest lock, but agents then cannot switch Wi-Fi themselves. */
  lockStatusBar: boolean;
  /** Show the camera, e.g. for listing photos. */
  allowCamera: boolean;
  /** The company Google account allowed to set a phone up again after a factory reset. */
  frpEmail: string | null;
  /** Office Wi-Fi the phones join by themselves. */
  wifiSsid: string | null;
  /** The CRM and webmail as home-screen apps (package names Google gave them), when created. */
  webApps: string[];
};

export const DEFAULT_POLICY_OPTIONS: PhonePolicyOptions = {
  blockScreenshots: true,
  lockStatusBar: false,
  allowCamera: true,
  frpEmail: null,
  wifiSsid: null,
  webApps: [],
};

export function policyOptions(stored: unknown): PhonePolicyOptions {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<PhonePolicyOptions>;
  return {
    blockScreenshots: typeof s.blockScreenshots === "boolean" ? s.blockScreenshots : DEFAULT_POLICY_OPTIONS.blockScreenshots,
    lockStatusBar: typeof s.lockStatusBar === "boolean" ? s.lockStatusBar : DEFAULT_POLICY_OPTIONS.lockStatusBar,
    allowCamera: typeof s.allowCamera === "boolean" ? s.allowCamera : DEFAULT_POLICY_OPTIONS.allowCamera,
    frpEmail: typeof s.frpEmail === "string" && s.frpEmail ? s.frpEmail : null,
    wifiSsid: typeof s.wifiSsid === "string" && s.wifiSsid ? s.wifiSsid : null,
    webApps: Array.isArray(s.webApps) ? s.webApps.filter((x): x is string => typeof x === "string") : [],
  };
}

type App = Record<string, unknown> & { packageName: string; installType: string };

export function buildAgentPolicy(o: PhonePolicyOptions, wifiPassword: string | null): Record<string, unknown> {
  const applications: App[] = [
    {
      packageName: LSRE_CALLS_PACKAGE,
      installType: "FORCE_INSTALLED",
      autoUpdateMode: "AUTO_UPDATE_HIGH_PRIORITY",
      defaultPermissionPolicy: "GRANT",
      permissionGrants: LSRE_CALLS_PERMISSIONS.map((permission) => ({ permission, policy: "GRANT" })),
    },
    { packageName: WHATSAPP_BUSINESS_PACKAGE, installType: "FORCE_INSTALLED", autoUpdateMode: "AUTO_UPDATE_DEFAULT" },
    ...DIALERS.map((packageName) => ({ packageName, installType: "AVAILABLE" })),
    ...(o.allowCamera ? CAMERAS.map((packageName) => ({ packageName, installType: "AVAILABLE" })) : []),
    ...o.webApps.map((packageName) => ({ packageName, installType: "FORCE_INSTALLED" })),
  ];

  const policy: Record<string, unknown> = {
    applications,
    // Home screen shows only the apps above; Settings cannot be opened.
    kioskCustomLauncherEnabled: true,
    kioskCustomization: {
      deviceSettings: "SETTINGS_ACCESS_BLOCKED",
      statusBar: o.lockStatusBar ? "NOTIFICATIONS_AND_SYSTEM_INFO_DISABLED" : "NOTIFICATIONS_AND_SYSTEM_INFO_ENABLED",
      powerButtonActions: "POWER_BUTTON_AVAILABLE",
      systemNavigation: "NAVIGATION_ENABLED",
      systemErrorWarnings: "ERROR_AND_WARNINGS_MUTED",
    },
    playStoreMode: "WHITELIST",
    factoryResetDisabled: true,
    safeBootDisabled: true,
    modifyAccountsDisabled: true,
    addUserDisabled: true,
    mountPhysicalMediaDisabled: true,
    usbDataAccess: "DISALLOW_USB_FILE_TRANSFER",
    advancedSecurityOverrides: { untrustedAppsPolicy: "DISALLOW_INSTALL", developerSettings: "DEVELOPER_SETTINGS_DISABLED" },
    screenCaptureDisabled: o.blockScreenshots,
    cameraAccess: o.allowCamera ? "CAMERA_ACCESS_USER_CHOICE" : "CAMERA_ACCESS_DISABLED",
    autoDateAndTimeZone: "AUTO_DATE_AND_TIME_ZONE_ENFORCED",
    passwordPolicies: [{ passwordScope: "SCOPE_DEVICE", passwordQuality: "NUMERIC_COMPLEX", passwordMinimumLength: 6 }],
    // Updates install at night (02:00 to 05:00 phone time).
    systemUpdate: { type: "WINDOWED", startMinutes: 120, endMinutes: 300 },
    statusReportingSettings: { hardwareStatusEnabled: true, softwareInfoEnabled: true, deviceSettingsEnabled: true, applicationReportsEnabled: true },
  };
  if (o.frpEmail) policy.frpAdminEmails = [o.frpEmail];
  if (o.wifiSsid) {
    policy.openNetworkConfiguration = {
      NetworkConfigurations: [
        {
          GUID: "lsre-office-wifi",
          Name: o.wifiSsid,
          Type: "WiFi",
          WiFi: wifiPassword
            ? { SSID: o.wifiSsid, Security: "WPA-PSK", Passphrase: wifiPassword, AutoConnect: true }
            : { SSID: o.wifiSsid, Security: "None", AutoConnect: true },
        },
      ],
    };
  }
  return policy;
}

/**
 * The QR code a phone scans at its first "Welcome" screen. Google's enrolment text, plus the office Wi-Fi so a
 * phone without a SIM can download the setup.
 */
export function enrolmentQrText(googleQr: string, wifiSsid: string | null, wifiPassword: string | null): string {
  if (!wifiSsid) return googleQr;
  const data = JSON.parse(googleQr) as Record<string, unknown>;
  data["android.app.extra.PROVISIONING_WIFI_SSID"] = wifiSsid;
  data["android.app.extra.PROVISIONING_WIFI_SECURITY_TYPE"] = wifiPassword ? "WPA" : "NONE";
  if (wifiPassword) data["android.app.extra.PROVISIONING_WIFI_PASSWORD"] = wifiPassword;
  return JSON.stringify(data);
}
