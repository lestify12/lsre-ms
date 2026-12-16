import Link from "next/link";

export default function SiteNotFound() {
  return (
    <div className="mx-auto max-w-7xl px-5 py-28 text-center">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950">Page not found</h1>
      <p className="mt-2 text-[15px] text-zinc-600">The property may have been sold.</p>
      <Link href="/properties" className="mt-6 inline-block rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800">
        View properties
      </Link>
    </div>
  );
}
