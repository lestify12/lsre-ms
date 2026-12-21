import type { MetadataRoute } from "next";

/**
 * Internal system: ask every crawler to stay out. Pages also send `X-Robots-Tag: noindex`.
 * Meta's crawler may read the website's privacy page: Meta checks that address before the company's Meta app can go live.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: ["facebookexternalhit", "Facebot"], allow: "/privacy$", disallow: "/" },
      { userAgent: "*", disallow: "/" },
    ],
  };
}
