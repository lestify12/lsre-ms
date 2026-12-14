"use client";

import { useEffect, useState } from "react";
import { subscribePushAction, unsubscribePushAction } from "@/actions/notifications";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "./ui";

type State = "loading" | "unsupported" | "blocked" | "off" | "on" | "working" | "failed";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

/** Turns phone/browser notifications on or off for this device. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { m } = useI18n();
  const t = m.notifications;
  const [state, setState] = useState<State>("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported" as const;
      if (Notification.permission === "denied") return "blocked" as const;
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      return sub ? ("on" as const) : ("off" as const);
    })()
      .catch(() => "unsupported" as const)
      .then((s) => {
        if (!cancelled) setState(s);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    setState("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "blocked" : "off");
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const res = await subscribePushAction(sub.toJSON());
      setState(res.ok ? "on" : "failed");
    } catch {
      setState("failed");
    }
  }

  async function turnOff() {
    setState("working");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } catch {
      setState("failed");
    }
  }

  const message: Record<State, string> = {
    loading: "",
    unsupported: t.pushUnsupported,
    blocked: t.pushBlocked,
    off: t.pushOff,
    on: t.pushOn,
    working: "",
    failed: t.pushFailed,
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {state === "on" ? (
        <button type="button" onClick={turnOff} className={buttonClass("secondary")}>
          {t.pushTurnOff}
        </button>
      ) : state === "off" || state === "failed" ? (
        <button type="button" onClick={turnOn} className={buttonClass("primary")}>
          {t.pushTurnOn}
        </button>
      ) : state === "working" ? (
        <button type="button" disabled className={buttonClass("primary")}>
          {t.pushWorking}
        </button>
      ) : null}
      <p className="text-sm text-slate-600" role="status">
        {message[state]}
      </p>
    </div>
  );
}
