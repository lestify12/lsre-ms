import Link from "next/link";

export default function HrisNotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="hr-card max-w-sm p-8 text-center">
        <p className="text-lg font-semibold text-slate-900">Page not found</p>
        <p className="mt-1 text-sm text-slate-500">It may have moved, or the link is incomplete.</p>
        <Link href="/" className="hr-gradient mt-5 inline-flex rounded-xl px-4 py-2 text-sm font-semibold text-white">
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
