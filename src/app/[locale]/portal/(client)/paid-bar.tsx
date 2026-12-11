/** How much of the price is paid, as a bar. */
export function PaidBar({ pct, label }: { pct: number; label: string }) {
  const width = Math.max(0, Math.min(100, pct));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200"
    >
      <div className="h-full rounded-full bg-teal-600" style={{ width: `${width}%` }} />
    </div>
  );
}
