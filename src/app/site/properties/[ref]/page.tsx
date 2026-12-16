import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteListing, type SiteListing } from "@/lib/services/website";
import { EnquiryForm } from "../../enquiry-form";
import { Eyebrow, ListingPicture, price, SampleBadge, TYPE_LABEL } from "../../ui";

type Params = Promise<{ ref: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  await connection();
  const { ref } = await params;
  const listing = await siteListing(decodeURIComponent(ref));
  return { title: listing ? `${listing.title}, ${listing.community}` : "Property" };
}

export default function ListingPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-6xl px-5 pt-10" aria-hidden />}>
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
    ...(listing.view ? [["View", listing.view] as [string, string]] : []),
    ...(listing.parking ? [["Parking", `${listing.parking} space${listing.parking === 1 ? "" : "s"}`] as [string, string]] : []),
    ["Reference", listing.sample ? "Sample" : listing.reference],
  ];
  return (
    <div className="mx-auto max-w-6xl px-5 pt-8">
      <nav aria-label="Breadcrumb" className="text-xs tracking-wide text-[#8a8173]">
        <Link href="/properties" className="hover:text-[#1c1a17]">
          Properties
        </Link>{" "}
        / <span className="text-[#5e574c]">{listing.community}</span>
      </nav>

      <Gallery listing={listing} />

      <div className="mt-10 grid gap-14 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <Eyebrow>
              {TYPE_LABEL[listing.propertyType]} · {listing.building ? `${listing.building}, ` : ""}
              {listing.community}
            </Eyebrow>
            {listing.sample ? <SampleBadge /> : null}
          </div>
          <h1 className="mt-3 font-display text-4xl leading-[1.1] font-medium md:text-5xl">{listing.title}</h1>
          <p className="mt-4 text-2xl font-medium tabular-nums">{price(listing.price)}</p>

          <dl className="mt-10 grid grid-cols-2 overflow-hidden rounded-sm border-s border-t border-[#e7e1d6] sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="border-e border-b border-[#e7e1d6] px-5 py-4">
                <dt className="text-[11px] tracking-[0.18em] text-[#8a8173] uppercase">{k}</dt>
                <dd className="mt-1 text-[15px] text-[#1c1a17]">{v}</dd>
              </div>
            ))}
          </dl>

          {listing.description ? (
            <div className="mt-10">
              <h2 className="font-display text-2xl">About this home</h2>
              <div className="mt-4 space-y-4 text-[15px] leading-7 whitespace-pre-line text-[#4a453d]">{listing.description}</div>
            </div>
          ) : null}

          <div className="mt-10 border-t border-[#e7e1d6] pt-6 text-xs leading-6 text-[#8a8173]">
            {listing.sample ? (
              <p>This is a sample listing to show the design of the website. It is not a real home.</p>
            ) : (
              <>
                {listing.permitNumber ? <p>DLD advertising permit {listing.permitNumber}</p> : null}
                <p>
                  Listed by {listing.agentName}
                  {listing.agentBrn ? `, RERA BRN ${listing.agentBrn}` : ""}
                </p>
              </>
            )}
          </div>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-sm border border-[#e7e1d6] bg-white p-7">
            <p className="font-display text-2xl">Interested in this home?</p>
            <p className="mt-1 mb-6 text-sm text-[#6b6458]">Ask a question or book a viewing.</p>
            <EnquiryForm listing={listing.reference} submitLabel="Request a viewing" />
          </div>
        </aside>
      </div>
    </div>
  );
}

function Gallery({ listing }: { listing: SiteListing }) {
  const [first, ...rest] = listing.photoIds;
  if (!first || rest.length === 0) {
    return (
      <div className="mt-5 aspect-[16/9] overflow-hidden rounded-sm md:aspect-[21/9]">
        <ListingPicture listing={listing} eager />
      </div>
    );
  }
  return (
    <div className="mt-5 grid gap-2 md:grid-cols-[2fr_1fr]">
      <div className="aspect-[4/3] overflow-hidden rounded-sm md:aspect-auto md:h-[460px]">
        <ListingPicture listing={listing} eager />
      </div>
      <div className="hidden gap-2 md:grid md:h-[460px] md:grid-rows-2">
        {rest.slice(0, 2).map((id, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
          <img key={id} src={`/api/media/${id}`} alt={`${listing.title}, photo ${i + 2}`} loading="lazy" className="h-full w-full rounded-sm object-cover" />
        ))}
      </div>
    </div>
  );
}
