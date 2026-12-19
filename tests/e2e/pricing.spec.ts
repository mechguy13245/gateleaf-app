import { expect, test } from "@playwright/test";

for (const width of [1280, 390, 320]) {
  test(`pricing preserves an unfinished guest trip at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto("/");
    const notes = page.getByLabel(/Notes or document text/);
    await notes.fill("Arrive in Japan on 2 March 2027.");
    const writes: string[] = [];
    page.on("request", (request) => {
      if (
        request.url().includes("/api/workspace") &&
        request.method() !== "GET"
      ) {
        writes.push(request.method());
      }
    });
    const pricing = page.getByRole("button", { name: "Pricing", exact: true });
    await pricing.click();
    const dialog = page.getByRole("dialog", { name: "Gateleaf pricing" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Monthly plans · Prices in US dollars");
    for (const [name, price] of [
      ["Starter", "$99"],
      ["Business", "$499"],
      ["Enterprise", "$999"],
    ]) {
      const plan = dialog.getByRole("article", { name: `${name} plan` });
      await expect(plan.getByText(price, { exact: true })).toBeVisible();
      await expect(plan).toContainText("/ month");
    }
    await expect(dialog).not.toContainText("₹");
    // Without Dodo settings the browser suite runs with checkout closed.
    await expect(
      dialog.getByText("Checkout isn't available yet. No payment was taken."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Subscribe/ })).toHaveCount(
      0,
    );
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(pricing).toBeFocused();
    await expect(notes).toHaveValue("Arrive in Japan on 2 March 2027.");
    expect(writes).toEqual([]);
  });
}

for (const unavailable of [false, true]) {
  test(`pricing deep link works with workspace ${unavailable ? "unavailable" : "available"}`, async ({
    page,
  }) => {
    if (unavailable) {
      await page.route("**/api/workspace", (route) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Workspace unavailable" }),
        }),
      );
    }
    await page.goto("/#pricing");
    const dialog = page.getByRole("dialog", { name: "Gateleaf pricing" });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await dialog.getByRole("button", { name: "Continue to workspace" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Enter manually", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Enter manually", exact: true }),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });
}
