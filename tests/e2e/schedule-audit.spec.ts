import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

const plans = [
  "12 Apr: Train to Apricot Hotel Tokyo",
  "13 Apr: Explore Ueno",
  "14 Apr: Train to Kyoto",
  "15 Apr: Visit Arashiyama",
  "16 Apr: Depart Japan",
];
async function start(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const review = page.getByLabel("I reviewed the dates");
  const checks = page.getByRole("button", { name: /^Checks/ });
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Enter manually").click();
  await field("Depart India").fill("2027-04-11");
  await field("Arrive in Japan").fill("2027-04-12");
  await field("Depart Japan").fill("2027-04-16");
  await field("Check-in").fill("2027-04-12");
  await field("Checkout").fill("2027-04-14");
  await field("Accommodation").fill("Apricot Hotel Tokyo");
  await field("Contact in Japan").fill("tokyo@example.org");
  await button("Add another stay").click();
  await field("Checkout 2").fill("2027-04-16");
  await field("Accommodation 2").fill("Kyoto Green Inn");
  await field("Contact in Japan 2").fill("kyoto@example.org");
  await button("Check details").click();
  await button("Open schedule").click();
  await button("Paste daily plans").click();
  await field("Daily activities").fill(plans.join("\n"));
  await button("Apply 5 activities").click();
  await expect(review).toBeVisible();
  return { button, field, review, checks };
}

test("a mismatched hotel blocks reviewed PDF until a traveler fixes or confirms that exact stay", async ({
  page,
}) => {
  const { button, field, review, checks } = await start(page);
  await review.check();
  const download = page.waitForEvent("download");
  await button("Download PDF").click();
  const filename = (await download).suggestedFilename();
  expect(filename).toMatch(
    /^Gateleaf-Japan-visa-itinerary-12-to-16-Apr-2027-[a-z0-9]+\.pdf$/,
  );
  const pdfStatus = page.getByRole("status", { name: "Last PDF status" });
  await expect(pdfStatus).toContainText("12 Apr 2027 – 16 Apr 2027 · 5 days");
  await expect(pdfStatus).not.toContainText(
    filename.split("-").at(-1)!.replace(".pdf", ""),
  );
  await field("Accommodation 1").fill("Apricot Hotel Osaka");
  await button("Jump to export").click();
  await expect(review).toHaveCount(0);
  await expect(button("Download draft PDF")).toBeVisible();
  await expect(button("Download PDF")).toHaveCount(0);
  await expect(page.locator("#export")).toContainText(
    "Previous PDF is out of date",
  );
  await expect(page.locator("#export")).toContainText(
    "Booking · Apricot Hotel Tokyo",
  );
  await expect(page.locator("#export")).toContainText(
    "Schedule · Apricot Hotel Osaka",
  );
  await button("Keep my accommodation for 12 Apr 2027").click();
  await expect(review).not.toBeChecked();
  await checks.click();
  await button("Open schedule").click();
  await expect(review).toBeVisible();
  await field("Accommodation 1").fill("Apricot Hotel Nagoya");
  await expect(review).toHaveCount(0);
  await button("Use booking hotel for 12 Apr 2027").click();
  await expect(field("Accommodation 1")).toHaveValue("Apricot Hotel Tokyo");
  await field("Activity 1").fill("Visit the Tokyo museum");
  await review.check();
  const revised = page.waitForEvent("download");
  await button("Download PDF").click();
  expect((await revised).suggestedFilename()).not.toBe(filename);
  await expect(page.locator("#export")).toContainText("Last reviewed PDF");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("dated plans are matched on request and destructive edits stay undoable after visiting Checks", async ({
  page,
}) => {
  const { button, field, checks, review } = await start(page);
  await button("Paste daily plans").click();
  await field("Daily activities").fill(
    "\n14 Apr: Travel to Kyoto\n13 Apr: Explore Asakusa",
  );
  const replace = page.getByLabel("Replace existing activities");
  await replace.check();
  await expect(button("Apply 2 activities")).toBeDisabled();
  await button("Match written dates").click();
  await expect(replace).not.toBeChecked();
  await replace.check();
  await button("Apply 2 activities").click();
  await expect(field("Activity 2")).toHaveValue("13 Apr: Explore Asakusa");
  await expect(field("Activity 3")).toHaveValue("14 Apr: Travel to Kyoto");
  await checks.click();
  await button("Open schedule").click();
  await button("Undo schedule change").click();
  await expect(field("Activity 2")).toHaveValue(plans[1]);
  page.once("dialog", (dialog) => dialog.accept());
  await button("Delete row 1").click();
  await button("Review checks").click();
  await button("Open schedule").click();
  await button("Undo schedule change").click();
  await expect(field("Activity 1")).toHaveValue(plans[0]);
  await field("Activity 2").fill("14 Apr: Wrong day");
  await expect(review).toHaveCount(0);
  await expect(page.locator("#export")).toContainText(
    "Check the activity date on 13 Apr 2027",
  );
});

test("an accidental tap preserves unsaved edits, a shorter trip previews removals and contact fragments block review", async ({
  page,
}) => {
  const { button, field, checks, review } = await start(page);
  await checks.click();
  await button("Edit stays").click();
  await field("Contact in Japan").fill("+81");
  await field("Contact in Japan 2").fill("reception@maple.");
  const prompt = page.waitForEvent("dialog");
  const tap = page.mouse.click(385, 480);
  const dialog = await prompt;
  expect(dialog.message()).toContain("Discard");
  await dialog.dismiss();
  await tap;
  await expect(field("Contact in Japan 2")).toHaveValue("reception@maple.");
  await field("Depart Japan").fill("2027-04-15");
  await field("Checkout 2").fill("2027-04-15");
  await page.getByLabel("Update schedule to match my travel dates").check();
  await expect(page.getByRole("dialog")).toContainText(plans[4]);
  await button("Check details").click();
  await expect(
    page.getByText("Check the contact for Apricot Hotel Tokyo", {
      exact: true,
    }),
  ).toBeVisible();
  await button("Open schedule").click();
  await expect(field("Date 5")).toHaveCount(0);
  await expect(field("Date 4")).toHaveValue("2027-04-15");
  await expect(field("Contact 4")).toHaveValue("");
  await expect(field("Accommodation 4")).toHaveValue("");
  await expect(review).toHaveCount(0);
  await checks.click();
  await button("Edit stays").click();
  await field("Contact in Japan").fill("tokyo@example.org");
  await field("Contact in Japan 2").fill("kyoto@example.org");
  await field("Accommodation").fill("Sakura House");
  await button("Check details").click();
  await button("Open schedule").click();
  await expect(page.locator("#export")).toContainText("Previous hotel");
  await field("Activity 1").fill("Train to Sakura House");
  await expect(review).toBeVisible();
});
