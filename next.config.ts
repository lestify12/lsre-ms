import type { NextConfig } from "next";

/** Hosts that serve the webmail app; keep in step with isMailHost() in src/lib/webmail/session.ts. */
const MAIL_HOST = "(?:email|webmail-app)\\..*";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Postgres driver and Kysely run on the server only.
  serverExternalPackages: ["pg", "imapflow", "mailparser"],
  experimental: {
    // Document uploads (scans of IDs, title deeds, SPAs) go through server actions.
    serverActions: { bodySizeLimit: "15mb" },
  },
  // `npm run build` produces .next/standalone, which the Docker image runs without the full node_modules.
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Every page and API answer.
        source: "/:path*",
        headers: [
          // HTTPS only, for a year (browsers ignore this on plain http://localhost).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Never shown inside another site's frame (clickjacking).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          // Internal system: search engines must not list any page, file or API answer.
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async redirects() {
    // The mail address (email.<domain>) opens the mail app instead of the CRM.
    return [
      { source: "/", destination: "/en", permanent: false, missing: [{ type: "host", value: MAIL_HOST }] },
      { source: "/", destination: "/INBOX", permanent: false, has: [{ type: "host", value: MAIL_HOST }] },
      { source: "/webmail", destination: "/webmail/INBOX", permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          // Everything on the mail address is the mail app, except its shared files and APIs.
          source: "/:path((?!api/|_next/|icons/|webmail(?:/|$)|sw\\.js$|offline\\.html$|favicon\\.ico$).+)",
          has: [{ type: "host", value: MAIL_HOST }],
          destination: "/webmail/:path",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
