"use client";

import { useRef, useState } from "react";
import { playTokenAction } from "@/actions/phones";
import { Alert, buttonClass } from "@/components/ui";
import { useI18n } from "@/i18n/client";

type Gapi = {
  load: (name: string, cb: () => void) => void;
  iframes: { getContext: () => { openChild: (o: { url: string; where: HTMLElement; attributes: Record<string, string> }) => unknown } };
};

function loadGapi(): Promise<Gapi> {
  const w = window as unknown as { gapi?: Gapi };
  if (w.gapi) return Promise.resolve(w.gapi);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = () => (w.gapi ? resolve(w.gapi) : reject(new Error("gapi")));
    s.onerror = () => reject(new Error("gapi"));
    document.head.appendChild(s);
  });
}

/** Google's managed Play page inside the CRM, where the admin uploads LSRE Calls as the company's private app. */
export function ManagedPlay() {
  const { m, locale } = useI18n();
  const t = m.phones;
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "loading" | "open">("idle");
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setState("loading");
    setError(null);
    const r = await playTokenAction(window.location.href.split("?")[0]!);
    if (!r.ok) {
      setError((m.errors[r.error as keyof typeof m.errors] ?? m.errors.unexpected) + (r.detail ? ` (${r.detail})` : ""));
      setState("idle");
      return;
    }
    try {
      const gapi = await loadGapi();
      gapi.load("gapi.iframes", () => {
        if (!box.current) return;
        box.current.innerHTML = "";
        gapi.iframes.getContext().openChild({
          url: `https://play.google.com/work/embedded/search?token=${encodeURIComponent(r.token)}&mode=SELECT&locale=${locale}`,
          where: box.current,
          attributes: { style: "width:100%;height:900px;border:0", scrolling: "yes" },
        });
        setState("open");
      });
    } catch {
      setError(m.errors.unexpected);
      setState("idle");
    }
  }

  return (
    <div className="space-y-3">
      {state !== "open" ? (
        <button type="button" onClick={open} disabled={state === "loading"} className={buttonClass("secondary", "md")}>
          {state === "loading" ? t.loadingPlay : t.openPlay}
        </button>
      ) : null}
      {error ? <Alert tone="red">{error}</Alert> : null}
      <div ref={box} className={state === "open" ? "overflow-hidden rounded-lg border border-zinc-200" : ""} />
    </div>
  );
}
