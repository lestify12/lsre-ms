export default function LoadingMessage() {
  return (
    <div className="animate-pulse">
      <div className="h-12 border-b border-zinc-200" />
      <div className="space-y-4 p-6">
        <div className="h-6 w-2/3 rounded bg-zinc-100" />
        <div className="flex gap-3">
          <div className="size-10 rounded-full bg-zinc-100" />
          <div className="flex-1 space-y-2 pt-1">
            <div className="h-3 w-1/3 rounded bg-zinc-100" />
            <div className="h-3 w-1/4 rounded bg-zinc-100" />
          </div>
        </div>
        <div className="space-y-2 pt-4">
          <div className="h-3 rounded bg-zinc-100" />
          <div className="h-3 w-11/12 rounded bg-zinc-100" />
          <div className="h-3 w-4/5 rounded bg-zinc-100" />
        </div>
      </div>
    </div>
  );
}
