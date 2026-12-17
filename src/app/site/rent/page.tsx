import type { Metadata } from "next";
import { ListingSearch, type Search } from "../listing-search";

export const metadata: Metadata = { title: "Properties for rent" };

export default function RentPage({ searchParams }: { searchParams: Search }) {
  return <ListingSearch purpose="rent" searchParams={searchParams} />;
}
