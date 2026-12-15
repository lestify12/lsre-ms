import type { MetadataRoute } from "next";

/** Internal system: ask every crawler to stay out. Pages also send `X-Robots-Tag: noindex`. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
