import { headers } from "next/headers";
import { isMailHost } from "@/lib/webmail/session";

/** The phone-app description for Mail: on email.<domain> it opens at "/", elsewhere at /webmail. */
export async function GET() {
  const h = await headers();
  const root = isMailHost(h.get("x-forwarded-host") ?? h.get("host")) ? "/" : "/webmail";
  const manifest = {
    id: root,
    name: "Mail",
    short_name: "Mail",
    description: "Company email",
    start_url: root === "/" ? "/INBOX" : "/webmail/INBOX",
    scope: root,
    display: "standalone",
    background_color: "#0b1522",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/mail-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/mail-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/mail-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" },
  });
}
