import { test, expect } from "@playwright/test";

test("Googlebot can read exclusions without receiving private workspace data", async ({
  request,
}) => {
  const headers = { "User-Agent": "Googlebot" };
  const robots = await request.get("/robots.txt", { headers });
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect(await robots.text()).toMatch(/User-Agent: \*\s+Allow: \//i);
  expect(await robots.text()).not.toContain("Sitemap:");

  const page = await request.get("/", { headers });
  expect(page.status()).toBe(200);
  expect(page.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(await page.text()).toMatch(
    /<meta name="robots" content="noindex, nofollow"\s*\/>/,
  );

  const workspace = await request.get("/api/workspace", { headers });
  expect(workspace.status()).toBe(200);
  expect(workspace.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(workspace.headers()["cache-control"]).toContain("no-store");
  expect(await workspace.json()).toMatchObject({ user: null, trips: [] });
});
