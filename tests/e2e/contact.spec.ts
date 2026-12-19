import { test, expect } from "@playwright/test";
test("a phone user can keep a custom contact and accept the booking only on a chosen night", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await button("Schedule").click();
  const first = page.getByLabel("Contact 1", { exact: true });
  const second = page.getByLabel("Contact 2", { exact: true });
  const original = await first.inputValue();
  await first.fill("old-desk@example.org");
  await second.fill("host@example.org");
  await button("Use booking contact for 12 Jan 2027").click();
  await expect(first).toHaveValue(original);
  await expect(second).toHaveValue("host@example.org");
  await button("Save schedule").click();
  await button("Travelers").click();
  await button("Schedule").click();
  await expect(second).toHaveValue("host@example.org");
  await expect(button("Use booking contact for 13 Jan 2027")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
