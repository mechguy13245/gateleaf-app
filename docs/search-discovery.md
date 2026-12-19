# Search discovery

The public Gateleaf landing site is the search entry point. Its `/robots.txt` allows Googlebot and other crawlers. Set `GATELEAF_LANDING_ORIGIN` on that site to its own public HTTPS origin, then restart it. The landing page publishes its canonical URL, Open Graph URL and a sitemap containing the home page. Without a configured public origin, it omits absolute URLs and returns 404 for `/sitemap.xml`.

The paperwork workspace remains excluded from search results. Its HTML has `noindex, nofollow` metadata, and all workspace responses carry the same `X-Robots-Tag`, including API and authentication routes. Its `/robots.txt` allows crawling so search engines can read those exclusions. It deliberately publishes no sitemap. Authentication protects private data regardless of a crawler's user agent; robots rules are not access controls.

For a hosted release, check the actual public responses with a Googlebot user agent after deployment. The landing home page and robots file should return HTTP 200 without `noindex`, and its sitemap should list only the configured landing origin. The workspace should retain `noindex`; an unauthenticated workspace API response must contain no trips. Localhost checks cannot establish public reachability, Google indexing or Search Console ownership.
