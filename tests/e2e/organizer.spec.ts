import { expect, test } from "@playwright/test";
import { openMyTrips } from "./scope";

test("an organizer handles a first passport, a student and another filing office without mixing checklists", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const checkbox = (name: RegExp) => page.getByRole("checkbox", { name });
  const saveReport = async (name: string) => {
    const download = page.waitForEvent("download");
    await button("Download " + name + "’s checklist (PDF)").click();
    return (await download).suggestedFilename();
  };
  await page.goto("/");
  await openMyTrips(page);
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await button("Travelers").click();
  await page.getByRole("combobox").selectOption("no");
  await expect(checkbox(/^Previous passports/)).toHaveCount(0);
  await button("No ITR").click();
  await checkbox(/student using the standard/i).check();
  await expect(
    checkbox(/^Six months of bank statements \(applicant\)/),
  ).toBeVisible();
  await expect(checkbox(/^Parent or spouse financial records/)).toBeVisible();
  await checkbox(/^Student consent/).check();
  await checkbox(/^Six months of bank statements/).check();
  await expect(page.getByText(/2 of [0-9]+ checked/)).toBeVisible();
  await expect(page.getByText("Shared hotel booking")).toBeVisible();
  expect(await saveReport("Meera")).toBe("Gateleaf-checklist-Meera.pdf");
  await button("Review Dev’s checklist").click();
  const banner = page.getByRole("region", { name: "Next step" });
  await expect(banner).toContainText("whether Dev has had a previous passport");
  await button("After VFS").click();
  await button("Travelers").click();
  await expect(button("Dev")).toHaveAttribute("aria-pressed", "true");
  await expect(banner).toContainText("whether Dev has had a previous passport");
  await expect(page.getByRole("combobox")).toHaveValue("unknown");
  await expect(checkbox(/^Student consent/)).toHaveCount(0);
  await page.getByRole("combobox").selectOption("yes");
  await checkbox(/^Previous passports/).check();
  await button("Yes").click();
  await expect(checkbox(/^Income tax return/)).toBeVisible();
  await checkbox(/^A dependent is traveling/).check();
  await expect(checkbox(/^Proof of relationship/)).toBeVisible();
  expect(await saveReport("Dev")).toBe("Gateleaf-checklist-Dev.pdf");
  await button("Add traveler").click();
  const alias = page.getByLabel("Traveler name or alias");
  await alias.fill(" MEERA ");
  await button("Save traveler").click();
  await expect(
    page.getByText("This name is already in use.", { exact: false }),
  ).toBeVisible();
  await alias.fill("Pari");
  await button("Save traveler").click();
  // A new traveler starts with where they live, not a checklist.
  const residence = page.getByRole("combobox", { name: /does Pari live in/ });
  await expect(residence).toHaveValue("");
  await expect(
    page.getByRole("button", { name: /^Download .*checklist/ }),
  ).toHaveCount(0);
  await residence.fill("Bangalore");
  await page.keyboard.press("Enter");
  await expect(residence).toHaveValue("Karnataka");
  await expect(page.locator("#scope-links")).toContainText(
    "Pari applies through the Consulate-General of Japan in Bengaluru",
  );
  await expect(
    page.getByRole("link", { name: /Bengaluru consulate visa page/ }),
  ).toHaveAttribute("href", /bengaluru\.in\.emb-japan\.go\.jp/);
  await expect(
    page.getByRole("button", { name: /^Download .*checklist/ }),
  ).toHaveCount(0);
  await button("Meera").click();
  await expect(checkbox(/^Student consent/)).toBeChecked();
  await expect(checkbox(/^Six months of bank statements/)).toBeChecked();
  await button("Yes").click();
  await expect(checkbox(/^Income tax return/)).not.toBeChecked();
  await expect(
    page.getByRole("status").filter({ hasText: "Cleared because" }),
  ).toContainText("Six months of bank statements");
  await button("No ITR").click();
  await expect(checkbox(/^Six months of bank statements/)).not.toBeChecked();
  await expect(
    page.getByRole("status").filter({ hasText: "Please check" }),
  ).toContainText("Six months of bank statements");
  await button("Dev").click();
  await expect(checkbox(/^Previous passports/)).toBeChecked();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
