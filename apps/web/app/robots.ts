import type { MetadataRoute } from "next";

/**
 * The site is an internal ADB tool, so search engines index none of it: with sign-in on, every page leads to the
 * sign-in page, and nothing on it should turn up in a search.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
