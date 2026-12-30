"use client";

export function PrintButton({ label = "Print / Save PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="rounded-xl bg-[#0b1522] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1f3a5f]">
      {label}
    </button>
  );
}
