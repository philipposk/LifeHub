import type { MetadataRoute } from "next";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://lifehub.6x7.gr").replace(/\/$/, "");

// Crawlers that fetch thousands of pages and send nobody back; vercel.json also denies them.
const BLOCKED_BOTS = ["meta-webindexer", "SERankingBacklinksBot"];

// Only the landing is public; the workspace pages are personal (and noindex).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: BLOCKED_BOTS, disallow: "/" },
      { userAgent: "*", allow: "/", disallow: ["/api/", "/integrations/", "/vault", "/settings"] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
