import { expect, test, type Page } from "@playwright/test";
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
