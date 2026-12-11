import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Postgres driver and Kysely run on the server only.
  serverExternalPackages: ["pg"],
  experimental: {
    // Document uploads (scans of IDs, title deeds, SPAs) go through server actions.
    serverActions: { bodySizeLimit: "15mb" },
  },
  async redirects() {
    return [{ source: "/", destination: "/en", permanent: false }];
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
