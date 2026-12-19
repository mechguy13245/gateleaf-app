import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

test("phone itinerary with an overnight flight, a missing night, two hotel changes and nine daily activities", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const fit = async () =>
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(390);
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Enter manually").click();
  await field("Depart India").fill("2027-02-09");
  await field("Arrive in Japan").fill("2027-02-10");
  await field("Depart Japan").fill("2027-02-18");
  const places = ["Sora House Tokyo", "Leaf Inn Kyoto", "Wood Lodge Hiroshima"];
  for (const [i, name] of places.entries()) {
    const suffix = i ? " " + (i + 1) : "";
    if (i) await button("Add another stay").click();
    if (i === 1) await expect(field("Check-in 2")).toHaveValue("2027-02-13");
    await field("Check-in" + suffix).fill("2027-02-" + [10, 14, 16][i]);
    await field("Checkout" + suffix).fill("2027-02-" + [13, 16, 18][i]);
    await field("Accommodation" + suffix).fill(name);
    await field("Contact in Japan" + suffix).fill("desk" + i + "@example.org");
  }
  await expect(page.getByText("Missing stay · 13 Feb 2027")).toBeVisible();
  await button("Check details").click();
  await expect(page.getByText("One night has no stay")).toBeVisible();
  await fit();
  await button("Edit stays").click();
  await field("Check-in 2").fill("2027-02-13");
  await button("Check details").click();
  await expect(page.getByText("Every night has a stay")).toBeVisible();
  await button("Open schedule").click();
  await button("First incomplete day").click();
  await expect(field("Activity 1")).toBeFocused();
  for (let i = 0; i < 9; i++) {
    const j = Math.floor(i / 3);
    await expect(field("Accommodation " + (i + 1))).toHaveValue(
      i === 8 ? "" : places[j],
    );
    await expect(field("Contact " + (i + 1))).toHaveValue(
      i === 8 ? "" : "desk" + j + "@example.org",
    );
  }
  await field("Activity 1").fill("Arrive at Narita and check in");
  await button("Paste daily plans").click();
  await page
    .getByLabel("Daily activities")
    .fill(
      "Arrive in Tokyo and check in\nVisit Ueno Park\nWalk through Asakusa\nTrain to Kyoto\nVisit Nijo Castle\nVisit Gion\nTrain to Hiroshima\nPeace Memorial Park\nDepart Japan",
    );
  await expect(page.getByText(/Existing plan kept/)).toBeVisible();
  await button("Apply 8 activities").click();
  await expect(field("Activity 1")).toHaveValue(
    "Arrive at Narita and check in",
  );
  await expect(field("Activity 7")).toHaveValue("Train to Hiroshima");
  await expect(field("Activity 9")).toHaveValue("Depart Japan");
  await fit();
  await button("Save schedule").click();
  await button("Jump to export").click();
  await page.getByLabel("I reviewed the dates").check();
  const file = page.waitForEvent("download");
  await button("Download PDF").click();
  const pdf = await file;
  expect(pdf.suggestedFilename()).toMatch(
    /^Gateleaf-Japan-visa-itinerary-10-to-18-Feb-2027-[a-z0-9]+\.pdf$/,
  );
  expect(
    (await PDFDocument.load(await readFile(await pdf.path()))).getPageCount(),
  ).toBeGreaterThanOrEqual(1);
});
test("get a checklist before booking and preserve pending notes while switching tabs", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("I already have bookings").click();
  const notes = page.getByLabel(/Notes or document text/);
  await notes.fill("Tokyo, dates TBD");
  await button("Travelers").click();
  await expect(button("Travelers")).toHaveAttribute("aria-current", "page");
  await button("Documents").click();
  await expect(notes).toHaveValue("Tokyo, dates TBD");
  await notes.fill("");
  await button("Travelers").click();
  await page.getByLabel("Everyone on this checklist").check();
  const passport = page.getByRole("checkbox", { name: /^Current passport/ });
  await passport.check();
  await button("Documents").click();
  await expect(button("Enter manually")).toBeVisible();
  await button("Travelers").click();
  await expect(passport).toBeChecked();
  await button("Save trip").click();
  await button("New here? Create account").click();
  await page.getByLabel("Username").fill("list_" + randomUUID().slice(0, 10));
  await page.getByLabel("Password").fill(randomUUID());
  await button("Create account").click();
  await expect(
    page.getByText("Private workspace", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await button("Travelers").click();
  await expect(passport).toBeChecked();
});
