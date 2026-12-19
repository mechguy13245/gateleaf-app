import { expect, test, type Page } from "@playwright/test";

function controls(page: Page) {
  return {
    button: (name: string) => page.getByRole("button", { name, exact: true }),
    field: (name: string) => page.getByLabel(name, { exact: true }),
    next: page.getByRole("region", { name: "Next step" }),
  };
}

test("one tap fixes a second stay, advances to the missing activity, and previews a reversible correction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 815 });
  const { button, field, next } = controls(page);
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Enter manually").click();
  await field("Arrive in Japan").fill("2028-02-28");
  await field("Depart Japan").fill("2028-03-02");
  await field("Check-in").fill("2028-02-28");
  await field("Checkout").fill("2028-02-29");
  await field("Accommodation").fill("Tokyo House");
  await field("Contact in Japan").fill("tokyo@example.org");
  await button("Add another stay").click();
  await field("Checkout 2").fill("2028-03-02");
  await field("Accommodation 2").fill("Kyoto Inn");
  await button("Check details").click();
  await expect(next).toContainText("Kyoto Inn");
  await button("Add stay contact").click();
  await expect(field("Contact in Japan 2")).toBeFocused();
  await field("Contact in Japan 2").fill("kyoto@example.org");
  const changes = page.getByRole("region", { name: "Change preview" });
  await expect(changes).toContainText("Schedule changes on 2 days");
  await changes.locator("summary").click();
  await expect(changes).toContainText("29 Feb 2028");
  await button("Check details").click();
  await expect(field("Activity 1")).toBeFocused();
  await expect(field("Contact 2")).toHaveValue("kyoto@example.org");
  await expect(field("Contact 3")).toHaveValue("kyoto@example.org");
  await button("Undo correction").click();
  await expect(next).toContainText("Kyoto Inn");
  await button("Open schedule").click();
  await expect(field("Contact 2")).toHaveValue("");
  await expect(field("Contact 1")).toHaveValue("tokyo@example.org");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("guided draft correction leaves the original filed copy intact and supports undo", async ({
  page,
}) => {
  const { button, field, next } = controls(page);
  await page.goto("/");
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await expect(next).toContainText("14 Jan 2027");
  await button("Preview fix").click();
  await page.getByLabel("Activity on 14 Jan 2027").fill("Visit the museum");
  await button("Apply to draft").click();
  await expect(field("Activity 3")).toHaveValue("Visit the museum");
  await button("Filing").click();
  const copy = page.getByRole("article").first();
  await copy.getByText("View submitted copy").click();
  await expect(
    copy.locator("details").filter({ hasText: "View submitted copy" }),
  ).toContainText("Depart Tokyo for Delhi");
  await button("Undo correction").click();
  await expect(button("Preview fix")).toBeVisible();
  await button("Open schedule").click();
  await expect(field("Activity 3")).toHaveValue("Visit Asakusa");
});

test("print lists are scoped to the selected traveler and changing answers changes the packing list", async ({
  page,
}) => {
  const { button } = controls(page);
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Travelers").click();
  await expect(page.getByText(/See what to print for/)).toHaveCount(0);
  await page.getByText("Student or graduate? Compare the two lists").click();
  await expect(
    page.getByRole("link", { name: "university requirements" }),
  ).toHaveAttribute("href", /vfsglobal\.com.*requsite\.pdf/);
  await expect(
    page.getByRole("link", { name: "official student checklist" }),
  ).toHaveAttribute("href", /document-checklist-single-entry\.pdf/);
  await page.getByLabel("Everyone on this checklist").check();
  await expect(
    page.getByText("Schedule missing", { exact: true }),
  ).toBeVisible();
  await page.getByRole("combobox").selectOption("yes");
  await button("No ITR").click();
  await page.getByText("See what to print for Traveler 1").click();
  const list = page
    .locator("details")
    .filter({ hasText: "See what to print for Traveler 1" });
  await expect(list).toContainText("Previous passports");
  await expect(list).toContainText("Six months of bank statements");
  await page.getByRole("combobox").selectOption("no");
  await button("Yes").click();
  await expect(list).not.toContainText("Previous passports");
  await expect(list).not.toContainText("bank statements");
  await expect(list).toContainText("Income tax return");
  await expect(list).toContainText("Draft only");
});

test("a guest can save directly from the current schedule field without losing the edit during registration", async ({
  page,
}) => {
  const { button, field } = controls(page);
  const password = crypto.randomUUID();
  const username = "draft_" + crypto.randomUUID().slice(0, 12);
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Enter manually").click();
  await field("Arrive in Japan").fill("2028-03-01");
  await field("Depart Japan").fill("2028-03-03");
  await button("Check details").click();
  await button("Open schedule").click();
  await field("Activity 2").fill("Train to the lakes");
  await button("Save trip").click();
  await expect(
    page.getByRole("dialog", { name: "Save your trip" }),
  ).toBeVisible();
  await field("Username").fill(username);
  await field("Password").fill(password);
  await button("Create account").click();
  await expect(
    page.getByText("Private workspace", { exact: true }),
  ).toBeVisible();
  await expect(field("Activity 2")).toHaveValue("Train to the lakes");
  await page.reload();
  await button("Schedule").click();
  await expect(field("Activity 2")).toHaveValue("Train to the lakes");
  await page.locator(".account").click();
  await button("Delete account").click();
  await field("Confirm password").fill(password);
  await button("Permanently delete account").click();
  await expect(button("Sign in")).toBeVisible();
});
