"use client";

import { useRef, useState } from "react";

const FRAME = 16 / 9;

/**
 * The whole cover photo with a 16:9 window over it. Drag the window (or click where it should go) to choose
 * which part stays in view when the photo is cropped; posts x and y as object-position percentages.
 */
export function CoverFramer({ src, x, y, hint }: { src: string; x: number; y: number; hint: string }) {
  const [pos, setPos] = useState({ x, y });
  const [ratio, setRatio] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  // The window's size as a share of the photo, and which way it can move.
  const wide = ratio !== null && ratio > FRAME;
  const fw = ratio === null ? 1 : wide ? FRAME / ratio : 1;
  const fh = ratio === null ? 1 : wide ? 1 : ratio / FRAME;
  const left = (1 - fw) * (pos.x / 100);
  const top = (1 - fh) * (pos.y / 100);

  function moveBy(dx: number, dy: number, from: { x: number; y: number }) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const nx = fw < 1 ? from.x + (dx / box.width / (1 - fw)) * 100 : from.x;
    const ny = fh < 1 ? from.y + (dy / box.height / (1 - fh)) * 100 : from.y;
    setPos({ x: Math.min(100, Math.max(0, nx)), y: Math.min(100, Math.max(0, ny)) });
  }

  function centreOn(clientX: number, clientY: number) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const cx = (clientX - box.left) / box.width;
    const cy = (clientY - box.top) / box.height;
    const nx = fw < 1 ? ((cx - fw / 2) / (1 - fw)) * 100 : pos.x;
    const ny = fh < 1 ? ((cy - fh / 2) / (1 - fh)) * 100 : pos.y;
    setPos({ x: Math.min(100, Math.max(0, nx)), y: Math.min(100, Math.max(0, ny)) });
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name="x" value={Math.round(pos.x)} />
      <input type="hidden" name="y" value={Math.round(pos.y)} />
      <div
        ref={boxRef}
        className="relative cursor-crosshair touch-none overflow-hidden rounded-xl bg-zinc-100 select-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).dataset.frame) return;
          centreOn(e.clientX, e.clientY);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route */}
        <img
          src={src}
          alt=""
          draggable={false}
          onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          className="block w-full"
        />
        {ratio !== null ? (
          <div
            data-frame="1"
            className="absolute cursor-grab rounded-md shadow-[0_0_0_9999px_rgba(11,21,34,0.55)] ring-2 ring-white active:cursor-grabbing"
            style={{ left: `${left * 100}%`, top: `${top * 100}%`, width: `${fw * 100}%`, height: `${fh * 100}%` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { px: e.clientX, py: e.clientY, ...pos };
            }}
            onPointerMove={(e) => {
              if (drag.current) moveBy(e.clientX - drag.current.px, e.clientY - drag.current.py, drag.current);
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
          >
            <div data-frame="1" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className="border border-white/50" />
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  );
}
