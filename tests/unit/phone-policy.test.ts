import { describe, expect, it } from "vitest";
import { buildAgentPolicy, DEFAULT_POLICY_OPTIONS, enrolmentQrText, LSRE_CALLS_PACKAGE, policyOptions } from "@/lib/phone-policy";

describe("agent phone policy", () => {
  it("locks the phone to the work apps with LSRE Calls installed and its permissions granted", () => {
    const p = buildAgentPolicy(DEFAULT_POLICY_OPTIONS, null) as Record<string, any>;
    expect(p.kioskCustomLauncherEnabled).toBe(true);
    expect(p.kioskCustomization.deviceSettings).toBe("SETTINGS_ACCESS_BLOCKED");
    expect(p.factoryResetDisabled).toBe(true);
    expect(p.advancedSecurityOverrides.untrustedAppsPolicy).toBe("DISALLOW_INSTALL");
    const calls = p.applications.find((a: any) => a.packageName === LSRE_CALLS_PACKAGE);
    expect(calls.installType).toBe("FORCE_INSTALLED");
    expect(calls.permissionGrants.map((g: any) => g.permission)).toContain("android.permission.READ_CALL_LOG");
    expect(p.screenCaptureDisabled).toBe(true);
    expect(p.openNetworkConfiguration).toBeUndefined();
    expect(p.frpAdminEmails).toBeUndefined();
  });

  it("follows the admin's choices", () => {
    const o = { ...DEFAULT_POLICY_OPTIONS, allowCamera: false, lockStatusBar: true, frpEmail: "it@example.com", wifiSsid: "Office", webApps: ["com.google.enterprise.webapp.x1"] };
    const p = buildAgentPolicy(o, "secret-pass") as Record<string, any>;
    expect(p.cameraAccess).toBe("CAMERA_ACCESS_DISABLED");
    expect(p.applications.some((a: any) => a.packageName === "com.sec.android.app.camera")).toBe(false);
    expect(p.kioskCustomization.statusBar).toBe("NOTIFICATIONS_AND_SYSTEM_INFO_DISABLED");
    expect(p.frpAdminEmails).toEqual(["it@example.com"]);
    expect(p.openNetworkConfiguration.NetworkConfigurations[0].WiFi).toMatchObject({ SSID: "Office", Security: "WPA-PSK", Passphrase: "secret-pass" });
    expect(p.applications.some((a: any) => a.packageName === "com.google.enterprise.webapp.x1" && a.installType === "FORCE_INSTALLED")).toBe(true);
  });

  it("reads stored choices safely and adds Wi-Fi to the enrolment QR", () => {
    expect(policyOptions(null)).toEqual(DEFAULT_POLICY_OPTIONS);
    expect(policyOptions({ blockScreenshots: false, webApps: ["a", 3] }).webApps).toEqual(["a"]);
    const qr = JSON.parse(enrolmentQrText(JSON.stringify({ "android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME": "x" }), "Office", "pw"));
    expect(qr["android.app.extra.PROVISIONING_WIFI_SSID"]).toBe("Office");
    expect(qr["android.app.extra.PROVISIONING_WIFI_SECURITY_TYPE"]).toBe("WPA");
    expect(enrolmentQrText("{\"a\":1}", null, null)).toBe("{\"a\":1}");
  });
});
