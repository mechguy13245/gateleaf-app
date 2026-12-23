import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });
async function create(page: Page) {
  const username = "pilot_" + randomUUID().slice(0, 10),
    password = randomUUID();
  await page.goto("/");
  await btn(page, "Sign in").click();
  await btn(page, "New here? Create account").click();
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(password);
  await btn(page, "Create account").click();
  await expect(page.locator(".account")).toBeVisible();
  return { username, password };
}
test("landing entries reopen the planner with the existing session", async ({ page }) => {
  await page.goto("/?entry=signin");
  await expect(page.getByRole("dialog")).toBeVisible();
  const { username } = await create(page);
  for (const entry of ["/?entry=start", "/?entry=signin", "/#signin"]) {
    await page.goto(entry);
    await expect(page.locator(".account")).toContainText(username);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(btn(page, "I already have bookings")).toBeVisible();
  }
});

async function schedule(page: Page) {
  await create(page);
  await btn(page, "I already have bookings").click();
  await btn(page, "Enter manually").click();
  for (const [key, value] of [
    ["Depart India", "2028-06-01"],
    ["Arrive in Japan", "2028-06-02"],
    ["Depart Japan", "2028-06-03"],
    ["Check-in", "2028-06-02"],
    ["Checkout", "2028-06-03"],
    ["Accommodation", "Nara Test Stay"],
    ["Contact in Japan", "stay@example.org"],
  ]) {
    await field(page, key).fill(value);
  }
  await btn(page, "Check details").click();
  await btn(page, "Open schedule").click();
  // GL-042: a dated trip is kept until 30 days after it ends.
  await expect(
    page.getByText("Kept until 3 Jul 2028 (30 days after your trip)"),
  ).toBeVisible();
}
test("an interrupted save keeps the latest edit and resumes the field after reconnect", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await schedule(page);
  const activity = field(page, "Activity 2");
  await page.context().setOffline(true);
  await activity.fill("Depart Japan from Osaka");
  await expect(btn(page, "Retry save")).toBeVisible();
  await expect(activity).toHaveValue("Depart Japan from Osaka");
  await page.context().setOffline(false);
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(activity).toHaveValue("Depart Japan from Osaka");
  await expect(activity).toBeFocused();
  const fresh = await page.context().newPage();
  await fresh.goto("/");
  await expect(field(fresh, "Activity 2")).toHaveValue(
    "Depart Japan from Osaka",
  );
  await expect(field(fresh, "Activity 2")).toBeFocused();
  await fresh.close();
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("Osaka");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
test("a stale tab protects its draft, cannot replace the accepted version and can sign out", async ({
  page,
}) => {
  await schedule(page);
  const other = await page.context().newPage();
  await other.goto("/");
  await btn(other, "Schedule").click();
  await field(page, "Activity 1").fill("Visit Nara Park");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await field(other, "Activity 1").fill("Visit a different park");
  await expect(btn(other, "Download my draft")).toBeVisible();
  await expect(field(other, "Activity 1")).toHaveValue(
    "Visit a different park",
  );
  expect(
    (await (await page.request.get("/api/workspace")).json()).trips[0].days[0]
      .activity,
  ).toBe("Visit Nara Park");
  await other.locator(".account").click();
  other.once("dialog", (dialog) => dialog.accept());
  await btn(other, "Sign out").click();
  await expect(btn(other, "Sign in")).toBeVisible();
  await expect(other.getByText(/different park/)).toHaveCount(0);
});
test("a slow PDF export waits for the same reviewed draft and preserves its print history", async ({
  page,
}) => {
  await schedule(page);
  await field(page, "Activity 1").fill("Arrive and check in");
  await field(page, "Activity 2").fill("Depart Japan");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.route("**/_next/static/chunks/*.js*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page.getByLabel("I reviewed the dates").check();
  const file = page.waitForEvent("download", { timeout: 15000 });
  await btn(page, "Download PDF").click();
  expect((await file).suggestedFilename()).toMatch(
    /^Gateleaf-Japan-visa-itinerary-2-to-3-Jun-2028-[a-z0-9]+\.pdf$/,
  );
  const trip = (await (await page.request.get("/api/workspace")).json())
    .trips[0];
  expect(trip.lastPrint).toEqual(trip.days);
});
test("account recovery rotates the code and requires a fresh login", async ({
  page,
}) => {
  const { username, password } = await create(page);
  await page.locator(".account").click();
  await expect(page.getByRole("dialog", { name: "My account" }).getByText(username, { exact: true })).toBeVisible();
  await btn(page, "Get recovery code").click();
  await field(page, "Current password").fill(password);
  await btn(page, "Generate recovery code").click();
  const code = await field(page, "New recovery code").inputValue();
  await btn(page, "Done").click();
  await page.locator(".account").click();
  await btn(page, "Sign out").click();
  await btn(page, "Sign in").click();
  await btn(page, "Forgot password?").click();
  const next = randomUUID();
  for (const [key, value] of [
    ["Username", username],
    ["Recovery code", code],
    ["New password", next],
    ["Repeat new password", next],
  ])
    await field(page, key).fill(value);
  await btn(page, "Reset password").click();
  await expect(field(page, "New recovery code")).toBeVisible();
  expect(await field(page, "New recovery code").inputValue()).not.toBe(code);
  await btn(page, "Back to sign in").click();
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(next);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page.locator(".account")).toBeVisible();
});
