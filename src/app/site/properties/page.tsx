import type { Metadata } from "next";
import { ListingSearch, type Search } from "../listing-search";

export const metadata: Metadata = { title: "Properties for sale" };

export default function PropertiesPage({ searchParams }: { searchParams: Search }) {
  return <ListingSearch purpose="sale" searchParams={searchParams} />;
}
