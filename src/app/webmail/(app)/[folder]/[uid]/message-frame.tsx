"use client";

import { useEffect, useRef, useState } from "react";

/** Shows an email's own HTML in a sealed frame (no scripts) that grows to fit the text. */
export function MessageFrame({ doc, title }: { doc: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | null = null;
    const fit = () => {
      const body = frame.contentDocument?.documentElement;
      if (body) setHeight(Math.max(120, Math.ceil(body.scrollHeight) + 4));
    };
    const onLoad = () => {
      fit();
      const root = frame.contentDocument?.documentElement;
      if (root && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(fit);
        observer.observe(root);
      }
      // Pictures that finish loading later change the height too.
      frame.contentDocument?.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    };
    frame.addEventListener("load", onLoad);
    if (frame.contentDocument?.readyState === "complete") onLoad();
    return () => {
      frame.removeEventListener("load", onLoad);
      observer?.disconnect();
    };
  }, [doc]);

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={doc}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      data-email=""
      className="mail-light block w-full rounded border-0"
      style={{ height }}
    />
  );
}
