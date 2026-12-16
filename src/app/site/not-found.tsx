import Link from "next/link";

export default function SiteNotFound() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-28 text-center">
      <p className="text-[11px] font-medium tracking-[0.28em] text-[#9a7b4f] uppercase">Not found</p>
      <h1 className="mt-3 font-display text-5xl">This page has moved or no longer exists</h1>
      <p className="mt-4 text-[15px] text-[#5e574c]">The home may have been sold or taken off the market.</p>
      <Link href="/properties" className="mt-8 inline-block rounded-full bg-[#1c1a17] px-6 py-3 text-sm text-[#faf8f4] hover:bg-[#3a352d]">
        See available homes
      </Link>
    </div>
  );
}
