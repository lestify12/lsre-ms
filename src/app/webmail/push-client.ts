"use client";

/**
 * This device's part of "alerts when the app is closed": the browser's push subscription, and telling the
 * server to start or stop checking the mailbox for it.
 */

export type PushState = "unsupported" | "needs-home-screen" | "blocked" | "off" | "on" | "stopped";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function standalone() {
  return matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function registerMailWorker() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? registerMailWorker();
}

async function currentSubscription() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function readPushState(): Promise<PushState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isAppleMobile() && !standalone() ? "needs-home-screen" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const sub = await currentSubscription();
  if (!sub) return "off";
  const res = await fetch(`/api/webmail/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { cache: "no-store" });
  if (!res.ok) return "off";
  const data = (await res.json()) as { on: boolean; stopped: string | null };
  return data.on ? (data.stopped ? "stopped" : "on") : "off";
}

export async function turnOnMailPush(): Promise<PushState | "failed"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const info = await fetch("/api/webmail/push", { cache: "no-store" });
  const { publicKey } = (await info.json()) as { publicKey: string | null };
  if (!publicKey) return "failed";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub: PushSubscription;
  try {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  } catch {
    // A subscription made with another key (an older server key): replace it.
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  const res = await fetch("/api/webmail/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
  return res.ok ? "on" : "failed";
}

/**
 * Stops alerts for this device. `dropSubscription` also removes the browser's subscription: only on the mail
 * app's own address, where nothing else (the CRM's notifications) uses it.
 */
export async function turnOffMailPush(dropSubscription: boolean) {
  const sub = await currentSubscription();
  if (!sub) return;
  await fetch("/api/webmail/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  if (dropSubscription) await sub.unsubscribe().catch(() => undefined);
}
