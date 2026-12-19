import { test, expect } from "@playwright/test";

test("traveler checks a filed departure, then receives and updates a dated request", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await btn("Filing").click();
  await expect(page.getByText("Departure date differs")).toBeVisible();
  await expect(page.getByRole("article").first()).toContainText(
    "Submitted schedule ends on 14 Jan 2027. Current departure is 15 Jan 2027.",
  );
  await expect(page.getByRole("article").first()).toContainText(
    "14 Jan 2027 · Activity",
  );
  await btn("Follow up for Dev · Copy 1").click();
  await btn("Prepare response draft").click();
  const reply = page.getByLabel("Your response");
  await expect(reply).toHaveValue(/14 Jan 2027.*15 Jan 2027/);
  await btn("Save response").click();
  await expect(btn("Save response")).toBeDisabled();
  await btn("Edit request").click();
  await expect(
    page.getByRole("dialog").getByLabel("Arrive in Japan"),
  ).toHaveCount(0);
  await page
    .getByLabel("Document request", { exact: true })
    .fill("Please submit only a revised Schedule of Stay.");
  await page.getByLabel("Requested by", { exact: true }).fill("2020-01-05");
  await btn("Save request").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Date passed/).first()).toBeVisible();
  await expect(page.getByText(/paperwork changed/)).toBeVisible();
  await expect(btn("Download text")).toBeDisabled();
  await btn("Prepare response draft").click();
  await expect(reply).toHaveValue(
    /Please submit only a revised Schedule of Stay/,
  );
  await btn("Save response").click();
  await expect(btn("Download text")).toBeEnabled();
  await btn("Schedule").click();
  await page.getByLabel("Activity 2", { exact: true }).fill("Museum visit");
  await btn("Save schedule").click();
  await btn("Filing").click();
  await expect(page.getByText(/paperwork changed/)).toBeVisible();
  await expect(btn("Download text")).toBeDisabled();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("record the actual earlier version without changing a different applicant’s rows or the current schedule", async ({
  page,
}) => {
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await btn("Filing").click();
  await btn("Record a submission").click();
  const form = page.getByRole("dialog");
  await form
    .getByRole("combobox", { name: "Traveler", exact: true })
    .selectOption({ label: "Meera" });
  await form
    .getByRole("combobox", { name: "Schedule version" })
    .selectOption("print");
  await form.locator("summary").first().click();
  await form.locator("summary").filter({ hasText: "13 Jan 2027" }).click();
  await form
    .getByLabel("Activity", { exact: true })
    .nth(1)
    .fill("See the garden");
  await form.getByLabel("I submitted this version").check();
  await btn("Save submitted copy").click();
  const meera = page.getByRole("article").filter({ hasText: "Meera" });
  await expect(meera).toContainText("See the garden");
  await expect(
    page.getByRole("article").filter({ hasText: "Dev" }),
  ).not.toContainText("See the garden");
  await btn("Follow up for Meera · Copy 2").click();
  await expect(
    page.getByLabel("Related submission").locator("option:checked"),
  ).toHaveText(/Meera/);
  await btn("Prepare response draft").click();
  await btn("Save response").click();
  await btn("Follow up for Dev · Copy 1").click();
  await expect(page.getByLabel("Your response")).toHaveValue("");
  await page.getByLabel("Your response").fill("Second traveler’s reply");
  await btn("Save response").click();
  await page.getByLabel("I completed this follow-up").check();
  await btn("Follow up for Meera · Copy 2").click();
  await expect(page.getByLabel("Your response")).toHaveValue(/Dear Sir/);
  await expect(page.getByLabel("I completed this follow-up")).not.toBeChecked();
  await btn("Follow up for Dev · Copy 1").click();
  await expect(page.getByLabel("Your response")).toHaveValue(
    "Second traveler’s reply",
  );
  await expect(page.getByLabel("I completed this follow-up")).toBeChecked();
  await btn("Schedule").click();
  await expect(page.getByLabel("Activity 2", { exact: true })).toHaveValue(
    "Visit Ueno Park",
  );
});
