import "server-only";
import { headers } from "next/headers";
import { siblingOrigin } from "./hosts";

/** This request's own address (scheme, host and port), from the forwarded headers. */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto")?.split(",")[0] ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** The address of the CRM or the HRIS as seen from this request, or null if it can't be worked out. */
export async function appOrigin(app: "hris" | "crm"): Promise<string | null> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto")?.split(",")[0] ?? null;
  return siblingOrigin(host, proto, app);
}
