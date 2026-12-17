import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteListing, type SiteListing } from "@/lib/services/website";
import { OFFICE } from "../../contact-info";
import { EnquiryForm } from "../../enquiry-form";
import { Badge, ListingPicture, price, TYPE_LABEL } from "../../ui";

type Params = Promise<{ ref: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  await connection();
  const { ref } = await params;
  const listing = await siteListing(decodeURIComponent(ref));
  return { title: listing ? `${listing.title}, ${listing.community}` : "Property" };
}

export default function ListingPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-7xl px-5 pt-10" aria-hidden />}>
      <Listing params={params} />
    </Suspense>
  );
}

async function Listing({ params }: { params: Params }) {
  await connection();
  const { ref } = await params;
  const listing = await siteListing(decodeURIComponent(ref));
  if (!listing) notFound();
  const facts: [string, string][] = [
    ["Type", TYPE_LABEL[listing.propertyType]],
    ...(listing.bedrooms !== null ? [["Bedrooms", listing.bedrooms === 0 ? "Studio" : String(listing.bedrooms)] as [string, string]] : []),
    ...(listing.bathrooms !== null ? [["Bathrooms", String(listing.bathrooms)] as [string, string]] : []),
    ...(listing.sizeSqft ? [["Size", `${listing.sizeSqft.toLocaleString("en-US")} sq ft`] as [string, string]] : []),
    ...(listing.purpose === "rent" && listing.cheques ? [["Cheques", String(listing.cheques)] as [string, string]] : []),
    ...(listing.furnished !== null ? [["Furnishing", listing.furnished ? "Furnished" : "Unfurnished"] as [string, string]] : []),
    ...(listing.sizeSqft && listing.purpose === "sale" ? [["Price / sq ft", `AED ${Math.round(listing.price / listing.sizeSqft).toLocaleString("en-US")}`] as [string, string]] : []),
    ...(listing.view ? [["View", listing.view] as [string, string]] : []),
    ...(listing.parking ? [["Parking", String(listing.parking)] as [string, string]] : []),
    ["Reference", listing.sample ? "Sample" : listing.reference],
  ];
  return (
    <div className="mx-auto max-w-7xl px-5 pt-6">
      <nav aria-label="Breadcrumb" className="text-[13px] text-zinc-500">
        <Link href={listing.purpose === "rent" ? "/rent" : "/properties"} className="hover:text-zinc-950">
          {listing.purpose === "rent" ? "Rent" : "Buy"}
        </Link>{" "}
        / <span className="text-zinc-800">{listing.community}</span>
      </nav>

      <Gallery listing={listing} />

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.7fr_1fr]">
        <div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="dark">{TYPE_LABEL[listing.propertyType]}</Badge>
            {listing.sample ? <Badge>Sample</Badge> : null}
          </div>
          <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950 tabular-nums md:text-4xl">{price(listing.price)}
            {listing.purpose === "rent" ? <span className="text-xl font-normal text-zinc-500"> / year</span> : null}
          </p>
          <h1 className="mt-2 text-xl text-zinc-800">{listing.title}</h1>
          <p className="mt-1 text-[15px] text-zinc-500">
            {listing.building ? `${listing.building}, ` : ""}
            {listing.community}
          </p>

          <dl className="mt-8 grid grid-cols-2 border-s border-t border-zinc-200 sm:grid-cols-4">
            {facts.map(([k, v]) => (
              <div key={k} className="border-e border-b border-zinc-200 px-4 py-3">
                <dt className="text-[12px] text-zinc-500">{k}</dt>
                <dd className="mt-0.5 text-[15px] font-medium text-zinc-950">{v}</dd>
              </div>
            ))}
          </dl>

          {listing.description ? <div className="mt-8 max-w-2xl text-[15px] leading-7 whitespace-pre-line text-zinc-700">{listing.description}</div> : null}

          <div className="mt-8 border-t border-zinc-200 pt-4 text-[13px] leading-6 text-zinc-500">
            {listing.sample ? (
              <p>Sample listing. Not a real home.</p>
            ) : (
              <>
                {listing.permitNumber ? <p>DLD permit {listing.permitNumber}</p> : null}
                <p>
                  Agent: {listing.agentName}
                  {listing.agentBrn ? ` · BRN ${listing.agentBrn}` : ""}
                </p>
              </>
            )}
          </div>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-xl border border-zinc-200 p-5">
            <p className="text-lg font-semibold text-zinc-950">Book a viewing</p>
            <a href={OFFICE.phoneHref} className="mt-1 mb-4 block text-sm text-zinc-600 hover:text-zinc-950">
              or call {OFFICE.phone}
            </a>
            <EnquiryForm listing={listing.reference} interest={listing.purpose === "rent" ? "rent" : "buy"} submitLabel="Request viewing" />
          </div>
        </aside>
      </div>
    </div>
  );
}

function Gallery({ listing }: { listing: SiteListing }) {
  const [first, ...rest] = listing.photos;
  if (!first || rest.length === 0) {
    return (
      <div className="mt-4 aspect-[16/10] overflow-hidden rounded-xl md:aspect-[21/9]">
        <ListingPicture listing={listing} eager />
      </div>
    );
  }
  return (
    <div className="mt-4 grid gap-2 md:grid-cols-[2fr_1fr]">
      <div className="aspect-[4/3] overflow-hidden rounded-xl md:aspect-auto md:h-[480px]">
        <ListingPicture listing={listing} eager />
      </div>
      <div className="hidden gap-2 md:grid md:h-[480px] md:grid-rows-2">
        {rest.slice(0, 2).map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
          <img key={src} src={src} alt={`${listing.title}, photo ${i + 2}`} loading="lazy" className="h-full w-full rounded-xl object-cover" />
        ))}
      </div>
    </div>
  );
}
