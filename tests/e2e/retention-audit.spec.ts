import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { newTrip } from "../../src/lib/trip";
import type { Workspace } from "../../src/lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function openTrips(page: Page, expired = false) {
  const current = { ...newTrip("Nara"), version: 1 };
  const next = { ...newTrip("Kyoto"), version: 1 };
  const future = Date.now() + 30 * 86400000;
  // The existing tab still knows the original expiry. A workspace refresh
  // after the purge must not erase the ability to back up that open copy.
  let refreshed = false;
  await page.route("**/api/workspace", (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const removed = expired && refreshed;
    const trips = removed ? [next] : [current, next];
    const expires: Record<string, number> = { [next.id]: future };
    if (!removed) expires[current.id] = expired ? Date.now() - 1 : future;
    const workspace: Workspace = {
      user: { username: "traveler" },
      trips,
      members: {},
      expires,
    };
    return route.fulfill({ json: workspace });
  });
  await page.goto("/");
  await expect(button(page, current.title)).toBeVisible();
  refreshed = true;
  return current;
}

test("switching trips discards the unfinished storage extension", async ({
  page,
}) => {
  await openTrips(page);
  await button(page, "Keep longer").click();
  const date = page.getByLabel("Keep this private trip through");
  await date.fill("2099-12-31");
  await button(page, "My trips").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Kyoto/ })
    .click();
  await expect(button(page, "Kyoto")).toBeVisible();
  await expect(date).toHaveCount(0);
  await button(page, "Keep longer").click();
  await expect(date).not.toHaveValue("2099-12-31");
});

test("a refreshed list keeps an expired trip downloadable and warns before switching", async ({
  page,
}) => {
  const current = await openTrips(page, true);
  await expect(page.getByText(/This trip has expired/)).toBeVisible();
  await button(page, "My trips").click();
  const dialog = page.getByRole("dialog", { name: "My trips" });
  await expect(dialog).toContainText("no longer in your workspace");
  const next = dialog.getByRole("button", { name: /^Kyoto/ });
  let warning = "";
  page.once("dialog", async (prompt) => {
    warning = prompt.message();
    await prompt.dismiss();
  });
  await next.click();
  expect(warning).toContain("only exist in this tab");
  await expect(dialog).toBeVisible();
  page.once("dialog", (prompt) => prompt.accept());
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download JSON backup" }).click();
  const json = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(json)).toEqual(current);
  await button(page, "Close").click();
  await expect(button(page, "Download JSON backup")).toBeVisible();
  await expect(button(page, "Keep longer")).toHaveCount(0);
  await button(page, "My trips").click();
  page.once("dialog", (prompt) => prompt.accept());
  await next.click();
  await expect(button(page, "Kyoto")).toBeVisible();
  await expect(button(page, "Download JSON backup")).toHaveCount(0);
});

// GL-042 against the real server. Dates are shown in India time.
test.describe("trip-based retention", () => {
  test.use({ timezoneId: "Asia/Kolkata" });
  const day = 86_400_000;
  const dateText = (time: number) =>
    new Date(time).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
  async function aprilTrip(page: Page) {
    await page.goto("/");
    await button(page, "Sign in").click();
    await button(page, "New here? Create account").click();
    await page.getByLabel("Username").fill("keep_" + randomUUID().slice(0, 10));
    await page.getByLabel("Password").fill(randomUUID());
    await button(page, "Create account").click();
    await expect(page.locator(".account")).toBeVisible();
    // Newer Plan homes keep manual entry behind "I already have bookings".
    // Wait for the page before choosing: the Plan home offers the bookings
    // link, while the Documents tab shows Enter manually directly.
    const bookings = button(page, "I already have bookings");
    const manual = button(page, "Enter manually");
    await expect(bookings.or(manual).first()).toBeVisible();
    if (await bookings.isVisible()) await bookings.click();
    await manual.click();
    for (const [name, value] of [
      ["Depart India", "2027-04-02"],
      ["Arrive in Japan", "2027-04-03"],
      ["Depart Japan", "2027-04-13"],
      ["Check-in", "2027-04-03"],
      ["Checkout", "2027-04-13"],
      ["Accommodation", "Synthetic Inn Kyoto"],
    ])
      await page.getByLabel(name, { exact: true }).fill(value);
    await button(page, "Check details").click();
    await expect(button(page, "Open schedule")).toBeVisible();
  }

  test("an April trip saved in December is kept until 30 days after it; a dateless plan for 90 days", async ({
    page,
  }) => {
    await aprilTrip(page);
    await expect(
      page.getByText("Kept until 13 May 2027 (30 days after your trip)"),
    ).toBeVisible();
    await expect(page.getByText(/Auto-deletes|unless edited/)).toHaveCount(0);
    // An undated plan saved now is kept 90 days.
    await button(page, "New trip").click();
    const before = Date.now();
    await page
      .getByLabel("What would you like to do in Japan?", { exact: true })
      .fill("Japan with my partner, dates not fixed yet");
    await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
    const after = Date.now();
    await button(page, "My trips").click();
    const dialog = page.getByRole("dialog", { name: "My trips" });
    await expect(dialog).toContainText(
      "Kept until 13 May 2027 · 30 days after your trip",
    );
    const undated = dialog.getByText(/· 90 days after your last change/);
    await expect(undated).toBeVisible();
    expect([
      "Kept until " +
        dateText(before + 90 * day) +
        " · 90 days after your last change",
      "Kept until " +
        dateText(after + 90 * day) +
        " · 90 days after your last change",
    ]).toContain(await undated.textContent());
  });

  test("a week before deletion the open trip and My trips warn, with Keep longer one tap away", async ({
    page,
  }) => {
    await aprilTrip(page);
    // The browser's clock is the test seam; the server keeps real time.
    await page.clock.setFixedTime(new Date("2027-05-09T12:00:00+05:30"));
    await page.reload();
    await page
      .getByRole("navigation", { name: "Trip sections" })
      .getByRole("button", { name: /^Checks/ })
      .click();
    const warning = page.getByText(
      /This trip will be deleted on 13 May 2027, 23:59 \(in 4 days\)/,
    );
    await expect(warning).toBeVisible();
    await expect(button(page, "Keep longer")).toBeVisible();
    await button(page, "My trips").click();
    const dialog = page.getByRole("dialog", { name: "My trips" });
    await expect(dialog).toContainText("Deletes 13 May 2027 (in 4 days)");
    await dialog
      .getByRole("button", { name: /^Keep .* until 12 Jun 2027$/ })
      .click();
    await expect(dialog).toContainText(
      "Kept until 12 Jun 2027 · the date you chose",
    );
    await expect(dialog.getByText(/Deletes 13 May/)).toHaveCount(0);
    await button(page, "Close").click();
    await expect(
      page.getByText("Kept until 12 Jun 2027 (the date you chose)"),
    ).toBeVisible();
    await expect(warning).toHaveCount(0);
  });
});
