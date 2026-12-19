import { test, expect } from "@playwright/test";
import { openMyTrips } from "./scope";
for (const width of [1400, 390, 320]) {
  test("Review sample and manual entry at " + width, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.setViewportSize({ width, height: 840 });
    await page.goto("/");
    await expect(btn("Plan my trip")).toBeVisible();
    await expect(btn("I already have bookings")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    async function check(label: string) {
      await page.screenshot({
        path: info.outputPath(label + ".png"),
        fullPage: true,
      });
      expect(
        await page.evaluate(() => document.body.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await check("intake");
    await openMyTrips(page);
    await btn("Explore example trip").click();
    await expect(btn("Review correction")).toBeVisible();
    await check("checks");
    await btn("Review correction").click();
    await btn("Apply to draft").click();
    await expect(btn("Save schedule")).toBeVisible();
    await check("schedule");
    await btn("Travelers").click();
    await check("travelers");
    await btn("After VFS").click();
    await check("filing");
    await btn("View submitted copy")
      .or(page.locator("summary", { hasText: "View submitted copy" }))
      .first()
      .click();
    await expect(page.getByText(/14 Jan 2027 · Depart Tokyo/)).toBeVisible();
    await btn("Start my trip").click();
    await btn("I already have bookings").click();
    await btn("Enter manually").click();
    await page
      .getByLabel("Arrive in Japan", { exact: true })
      .fill("2027-03-02");
    await page.getByLabel("Depart Japan", { exact: true }).fill("2027-03-04");
    await btn("Check details").click();
    await expect(
      page.getByText("Check the hotel dates", { exact: true }),
    ).toBeVisible();
    await btn("Open schedule").click();
    await expect(page.getByLabel("Date 3", { exact: true })).toHaveValue(
      "2027-03-04",
    );
    expect(errors).toEqual([]);
  });
}
