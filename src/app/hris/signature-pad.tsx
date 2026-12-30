"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A box to draw a signature in (mouse, finger or pen). Puts the drawing in a hidden `image` field as a PNG data URL
 * (empty until something is drawn).
 */
export function SignaturePad({ name = "image" }: { name?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [value, setValue] = useState("");
  const drawing = useRef(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0b1522";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div>
      <input type="hidden" name={name} value={value} />
      <div className="relative rounded-xl border border-dashed border-slate-300 bg-white">
        <canvas
          ref={canvas}
          aria-label="Signature box: draw your signature here"
          className="h-36 w-full touch-none cursor-crosshair rounded-xl"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x + 0.1, p.y + 0.1);
            ctx.stroke();
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }}
          onPointerUp={(e) => {
            drawing.current = false;
            setValue(e.currentTarget.toDataURL("image/png"));
          }}
        />
        {value ? null : <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[11px] text-slate-300">Sign here</span>}
      </div>
      <button
        type="button"
        onClick={() => {
          const c = canvas.current;
          if (!c) return;
          c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
          setValue("");
        }}
        className="mt-1.5 text-[12px] font-medium text-slate-500 hover:text-slate-800"
      >
        Clear
      </button>
    </div>
  );
}
