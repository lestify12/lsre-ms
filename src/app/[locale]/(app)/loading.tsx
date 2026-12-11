export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true">
      <div className="h-8 w-64 rounded bg-slate-200" />
      <div className="h-40 rounded-lg bg-white shadow-sm" />
      <div className="h-64 rounded-lg bg-white shadow-sm" />
    </div>
  );
}
