"use client";

import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { Icon } from "../../ui";

export type SwipeAction = { label: string; icon: string; tone: "red" | "dark"; run: () => void };

/** How far (share of the row's width) a swipe must go to act. */
const THRESHOLD = 0.35;

/**
 * An email row that can be swiped on touch screens: to the left for `left` (delete), to the right for `right`
 * (archive / read). A short swipe springs back; a long one slides the row out and acts. Mouse and pen are left
 * alone, and up-and-down still scrolls the list.
 */
export function SwipeRow({ left, right, children, className }: { left?: SwipeAction; right?: SwipeAction; children: ReactNode; className?: string }) {
  const [dx, setDx] = useState(0);
  const [phase, setPhase] = useState<"idle" | "drag" | "back" | "out">("idle");
  // The row's width, read when a swipe starts.
  const [width, setWidth] = useState(360);
  const start = useRef<{ x: number; y: number; id: number; horizontal: boolean | null } | null>(null);
  const swiped = useRef(false);
  const row = useRef<HTMLLIElement>(null);

  const enabled = Boolean(left || right);
  const action = dx < 0 ? left : dx > 0 ? right : undefined;
  const armed = Math.abs(dx) > width * THRESHOLD;

  function end() {
    const s = start.current;
    start.current = null;
    if (!s || !s.horizontal) return;
    const w = width;
    const chosen = dx < 0 ? left : right;
    if (chosen && Math.abs(dx) > w * THRESHOLD) {
      setPhase("out");
      setDx(dx < 0 ? -w : w);
      window.setTimeout(() => chosen.run(), 180);
    } else {
      setPhase("back");
      setDx(0);
    }
  }

  return (
    <li
      ref={row}
      className={cn("relative overflow-hidden", className)}
      style={enabled ? { touchAction: "pan-y" } : undefined}
      onPointerDown={(e) => {
        if (!enabled || e.pointerType !== "touch") return;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horizontal: null };
        setWidth(row.current?.offsetWidth ?? 360);
        swiped.current = false;
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || e.pointerId !== s.id) return;
        const mx = e.clientX - s.x;
        const my = e.clientY - s.y;
        if (s.horizontal === null) {
          if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
          s.horizontal = Math.abs(mx) > Math.abs(my);
          if (!s.horizontal) {
            start.current = null;
            return;
          }
          swiped.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setPhase("drag");
        }
        // No action that way: only a little give.
        const allowed = (mx < 0 && left) || (mx > 0 && right) ? mx : mx / 6;
        setDx(allowed);
      }}
      onPointerUp={end}
      onPointerCancel={() => {
        start.current = null;
        setPhase("back");
        setDx(0);
      }}
      onClickCapture={(e) => {
        // The tap that ends a swipe doesn't open the email.
        if (swiped.current) {
          e.preventDefault();
          e.stopPropagation();
          swiped.current = false;
        }
      }}
    >
      {action && dx !== 0 ? (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center px-6 text-sm font-medium text-white transition-colors",
            dx < 0 ? "justify-end" : "justify-start",
            action.tone === "red" ? (armed ? "bg-rose-600" : "bg-rose-400") : armed ? "bg-zinc-900" : "bg-zinc-500",
          )}
        >
          <span className="flex items-center gap-2">
            <Icon d={action.icon} className="size-5" />
            {action.label}
          </span>
        </div>
      ) : null}
      <div
        className={cn("group relative bg-white", phase === "back" || phase === "out" ? "transition-transform duration-200 ease-out" : "")}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onTransitionEnd={() => phase === "back" && setPhase("idle")}
      >
        {children}
      </div>
    </li>
  );
}

const PULL_TRIGGER = 70;

/**
 * Pull down at the top of the list to check for new email (phones; an installed app has no browser pull to
 * refresh). Wraps the list's scrolling box.
 */
export function PullToRefresh({ onRefresh, children, className }: { onRefresh: () => Promise<unknown>; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [touching, setTouching] = useState(false);

  return (
    <div
      ref={box}
      className={className}
      onTouchStart={(e) => {
        startY.current = !busy && (box.current?.scrollTop ?? 0) <= 0 ? e.touches[0].clientY : null;
        setTouching(startY.current !== null);
      }}
      onTouchMove={(e) => {
        if (startY.current === null) return;
        const d = e.touches[0].clientY - startY.current;
        if (d <= 0 || (box.current?.scrollTop ?? 0) > 0) return setPull(0);
        setPull(Math.min(110, d * 0.5));
      }}
      onTouchEnd={async () => {
        startY.current = null;
        setTouching(false);
        if (pull < PULL_TRIGGER) return setPull(0);
        setBusy(true);
        setPull(48);
        await onRefresh().catch(() => undefined);
        setBusy(false);
        setPull(0);
      }}
    >
      <div
        aria-hidden={!busy}
        className={cn("flex items-end justify-center overflow-hidden text-xs text-zinc-500", !touching && "transition-[height] duration-200")}
        style={{ height: pull }}
      >
        <span className="mb-3 flex items-center gap-2">
          <span className={cn("size-4 rounded-full border-2 border-zinc-300 border-t-zinc-700", (busy || pull >= PULL_TRIGGER) && "animate-spin")} />
          {busy ? "Checking…" : pull >= PULL_TRIGGER ? "Release to check for new email" : "Pull to check for new email"}
        </span>
      </div>
      {children}
    </div>
  );
}
