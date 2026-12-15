"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { saveSignatureAction } from "@/actions/webmail";
import { cn } from "@/components/ui";
import { ALERTS_KEY, SOUND_KEY, useMail } from "../../mail-context";
import { readPushState, turnOffMailPush, turnOnMailPush, type PushState } from "../../push-client";
import { RichEditor } from "../editor";
import { Icon, ICON, listHref } from "../../ui";

type Theme = "light" | "dark" | "system";

function applyTheme(theme: Theme) {
  try {
    localStorage.setItem("mail-theme", theme);
  } catch {}
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.mailTheme = dark ? "dark" : "light";
  window.dispatchEvent(new Event("mail-settings"));
}

/** A setting kept in this browser, read without an effect. */
function useStored(key: string, fallback: string) {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("mail-settings", cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener("mail-settings", cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(key) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event("mail-settings"));
}

function usePermission() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("mail-settings", cb);
      return () => window.removeEventListener("mail-settings", cb);
    },
    () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission),
    () => "default",
  );
}

function Section({ title, children, note }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <div className="border-b border-zinc-100 px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {note ? <p className="mt-0.5 text-xs text-zinc-500">{note}</p> : null}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn("h-9 rounded-md border px-4 text-sm", active ? "border-zinc-900 bg-zinc-900 font-medium text-white" : "border-zinc-300 hover:bg-zinc-50")}
    >
      {children}
    </button>
  );
}

const PUSH_NOTE: Record<PushState | "loading" | "working" | "failed", string> = {
  loading: "",
  working: "",
  unsupported: "This browser can't get alerts while the app is closed.",
  "needs-home-screen": "On iPhone and iPad: open this page in Safari, tap Share → Add to Home Screen, open Mail from the Home Screen, then turn this on (iOS 16.4 or later).",
  blocked: "Notifications are blocked for this site. Allow them in the browser's or phone's settings, then try again.",
  off: "",
  on: "On for this device. New emails in the Inbox are sent to it within about a minute.",
  stopped: "Paused: the mail server refused the saved password (it was probably changed). Sign out and sign in again to start them again.",
  failed: "Couldn't turn them on. Try again in a moment.",
};

/** Alerts while the app is closed: the server checks the Inbox every minute and pushes new emails to this device. */
function ClosedAppAlerts() {
  const { base } = useMail();
  const [state, setState] = useState<PushState | "loading" | "working" | "failed">("loading");

  useEffect(() => {
    let cancelled = false;
    readPushState()
      .catch(() => "unsupported" as const)
      .then((s) => {
        if (!cancelled) setState(s);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const on = state === "on" || state === "stopped";
  const canToggle = state === "on" || state === "off" || state === "stopped" || state === "failed";

  return (
    <div className="space-y-2 border-t border-zinc-100 pt-3">
      <label className={cn("flex items-center gap-3", !canToggle && "opacity-60")}>
        <input
          type="checkbox"
          className="size-4"
          checked={on}
          disabled={!canToggle}
          onChange={async (e) => {
            const want = e.target.checked;
            setState("working");
            try {
              if (want) setState(await turnOnMailPush());
              else {
                await turnOffMailPush(base === "");
                setState("off");
              }
            } catch {
              setState("failed");
            }
          }}
        />
        Also alert me when the app is closed
        {state === "working" ? <span className="text-xs text-zinc-500">…</span> : null}
      </label>
      <p className="ms-7 text-xs text-zinc-500">
        Sender, subject and the first line show on the lock screen. For this, the server keeps your mail password encrypted until you turn it off or sign out on this device.
      </p>
      {PUSH_NOTE[state] ? (
        <p role="status" className={cn("ms-7 text-xs", state === "blocked" || state === "failed" || state === "stopped" ? "text-rose-700" : "text-zinc-600")}>
          {PUSH_NOTE[state]}
        </p>
      ) : null}
    </div>
  );
}

export function SettingsForm({ email, signatureHtml }: { email: string; signatureHtml: string }) {
  const { base } = useMail();
  const editor = useRef<HTMLDivElement | null>(null);
  const [sigState, setSigState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const theme = useStored("mail-theme", "system") as Theme;
  const alerts = useStored(ALERTS_KEY, "on");
  const sound = useStored(SOUND_KEY, "on");
  const permission = usePermission();

  async function saveSignature() {
    setSigState("saving");
    const res = await saveSignatureAction(editor.current?.innerHTML ?? "").catch(() => ({ ok: false as const }));
    setSigState(res.ok ? "saved" : "error");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <Link href={listHref(base, "INBOX")} aria-label="Back" className="grid size-9 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 lg:hidden">
          <Icon d={ICON.back} className="size-5" />
        </Link>
        <h1 className="text-lg font-semibold">Settings</h1>
        <span className="ms-auto truncate text-xs text-zinc-500">{email}</span>
      </div>

      <Section title="Signature" note="Added at the end of new emails, replies and forwards. Pictures (a logo) can be pasted in.">
        <div className="overflow-hidden rounded-md border border-zinc-200">
          <RichEditor
            initialHtml={signatureHtml}
            editorRef={editor}
            onChange={() => setSigState("idle")}
            label="Signature"
            minHeight="8rem"
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void saveSignature()}
            disabled={sigState === "saving"}
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
          >
            {sigState === "saving" ? "Saving…" : "Save signature"}
          </button>
          <span role="status" className={cn("text-xs", sigState === "error" ? "text-rose-700" : "text-zinc-500")}>
            {sigState === "saved" ? "Saved." : sigState === "error" ? "Not saved. Try again (keep pictures small)." : ""}
          </span>
        </div>
      </Section>

      <Section title="Look" note="On this device.">
        <div className="flex flex-wrap gap-2">
          {(["light", "dark", "system"] as const).map((t) => (
            <Choice key={t} active={theme === t} onClick={() => applyTheme(t)}>
              {t === "light" ? "Light" : t === "dark" ? "Dark" : "Same as device"}
            </Choice>
          ))}
        </div>
      </Section>

      <Section title="New email alerts" note="While the mail app is open (in a tab or installed on this device). It checks every minute.">
        <div className="space-y-3 text-sm">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              className="size-4"
              checked={alerts === "on"}
              onChange={async (e) => {
                const on = e.target.checked;
                if (on && typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
                store(ALERTS_KEY, on ? "on" : "off");
              }}
            />
            Show a notification when an email arrives
          </label>
          {alerts === "on" && permission === "default" ? (
            <button
              type="button"
              onClick={async () => {
                await Notification.requestPermission();
                window.dispatchEvent(new Event("mail-settings"));
              }}
              className="ms-7 inline-flex h-8 items-center rounded-md border border-zinc-300 px-3 text-xs font-medium hover:bg-zinc-50"
            >
              Allow notifications on this device
            </button>
          ) : null}
          {alerts === "on" && permission === "denied" ? (
            <p className="ms-7 text-xs text-rose-700">Notifications are blocked for this site. Allow them in the browser&apos;s site settings.</p>
          ) : null}
          {permission === "unsupported" ? <p className="ms-7 text-xs text-zinc-500">This browser can&apos;t show notifications. On iPhone, add the app to the Home Screen first.</p> : null}
          <label className="flex items-center gap-3">
            <input type="checkbox" className="size-4" checked={sound === "on"} onChange={(e) => store(SOUND_KEY, e.target.checked ? "on" : "off")} />
            Play a sound
          </label>
          <ClosedAppAlerts />
        </div>
      </Section>

      <Section title="Out of office, forwarding and filters" note="These run on the mail server, so they are set in cPanel.">
        <p className="text-sm text-zinc-700">
          Ask the office administrator to set an automatic reply (cPanel → Email → <b>Autoresponders</b>), forwarding (<b>Forwarders</b>) or filters (
          <b>Email Filters</b>) for <span className="font-medium">{email}</span>. To change your password, use <b>Email Accounts → Manage</b> in cPanel or ask the administrator.
        </p>
      </Section>

      <Section title="Keyboard shortcuts">
        <p className="text-sm text-zinc-700">
          Press <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-xs">?</kbd> in the email list to see them all.
        </p>
      </Section>
    </div>
  );
}
