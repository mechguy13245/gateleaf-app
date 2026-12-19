import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 812 } });

test("the selected empty Schedule offers dates instead of an unrelated passport task", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "I already have bookings", exact: true })
    .click();
  await page.getByRole("button", { name: "Travelers", exact: true }).click();
  await page.getByLabel("Everyone on this checklist").check();
  await expect(page.getByRole("region", { name: "Next step" })).toContainText(
    "previous passport",
  );
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  const next = page.getByRole("region", { name: "Next step" });
  await expect(next).toContainText("travel dates");
  await expect(next).not.toContainText("passport");
  await next
    .getByRole("button", { name: "Enter travel dates", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Travel details" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Arrive in Japan", { exact: true }),
  ).toBeFocused();
});

test("mobile day navigation reaches missing work and PDF status uses readable dates", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  const first = page.getByLabel("Date 1", { exact: true });
  await expect(first).toBeVisible();
  const firstBounds = await first.boundingBox();
  expect(firstBounds!.y + firstBounds!.height).toBeLessThan(812);
  await page.getByRole("combobox", { name: "Jump to day" }).selectOption("3");
  await expect(page.getByLabel("Date 4", { exact: true })).toBeFocused();
  const activity = page.getByLabel("Activity 2", { exact: true });
  await activity.fill("");
  await page
    .getByRole("button", { name: "First incomplete day", exact: true })
    .click();
  await expect(activity).toBeFocused();
  await page
    .getByRole("button", { name: "Jump to export", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Download draft PDF", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("status", { name: "Last PDF status" }),
  ).toHaveText(
    "Previous PDF is out of date · 12 Jan 2027 – 14 Jan 2027 · 3 days",
  );
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("a long mobile dialog keeps Close and its primary action available with native focus containment", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "I already have bookings", exact: true })
    .click();
  const open = page.getByRole("button", {
    name: "Enter manually",
    exact: true,
  });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Travel details" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const primary = dialog.locator(".modal-actions button.primary");
  const visibleInViewport = async (locator: typeof close) => {
    const bounds = await locator.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(812);
  };
  await visibleInViewport(close);
  await visibleInViewport(primary);
  await dialog.locator(".modalcontent").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await visibleInViewport(close);
  await visibleInViewport(primary);
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(primary).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});
