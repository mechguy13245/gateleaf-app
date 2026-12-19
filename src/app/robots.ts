import type { MetadataRoute } from "next";

// Crawlers must be able to read the workspace's noindex metadata and headers.
// Authentication, rather than robots.txt, protects every private trip.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" } };
}
