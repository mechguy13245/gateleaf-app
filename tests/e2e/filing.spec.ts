import { test, expect } from "@playwright/test";

test("traveler checks a filed departure, then receives and updates a dated request", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByText("Explore an example").click();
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
  await page.getByText("Explore an example").click();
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

test("the selected traveler, both request deadlines and completed replies survive a corrected submission", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const follow = page.locator("#follow-up");
  const completed = follow.getByLabel("I completed this follow-up");
  const response = follow.getByLabel("Your response");
  const modal = page.getByRole("dialog");
  await page.goto("/");
  await page.getByText("Explore an example").click();
  await button("Travelers").click();
  await button("Dev").click();
  await button("Filing").click();
  await button("Edit request").click();
  await modal
    .getByLabel("Document request")
    .fill(
      "Please correct your Schedule of Stay by 3 pm IST on 22 December 2027.",
    );
  await modal.getByLabel("Requested by").fill("2027-12-22");
  await expect(modal.getByLabel("Time and time zone")).toHaveValue("3 pm IST");
  await button("Save request").click();
  await button("Prepare response draft").click();
  await button("Save response").click();
  await completed.check();
  await expect(follow).toContainText("Due 22 Dec 2027 3 pm IST");
  await expect(follow.getByRole("status")).toContainText("Completed");
  await button("Record a submission").click();
  const selectedTraveler = modal
    .getByLabel("Traveler", { exact: true })
    .locator("option:checked");
  await expect(selectedTraveler).toHaveText("Dev");
  await modal.getByLabel("I submitted this version").check();
  await button("Save submitted copy").click();
  await expect(
    follow.getByLabel("Related submission").locator("option:checked"),
  ).toHaveText(/Dev .*Copy 2/);
  await expect(response).toHaveValue("");
  await button("Edit request").click();
  await modal
    .getByLabel("Document request")
    .fill("Please provide a bank statement for the last six months.");
  await modal.getByLabel("Requested by").fill("2027-12-24");
  await button("Save request").click();
  await follow
    .getByLabel(/What are you providing/)
    .fill("I can supply six months of statements.");
  await button("Prepare response draft").click();
  await expect(response).toHaveValue(/I can supply six months of statements/);
  await expect(response).not.toHaveValue(/Departure|Schedule of Stay|14 Jan/i);
  await button("Save response").click();
  await completed.check();
  await expect(button("View request")).toHaveCount(0);
  await button("Follow up for Dev · Copy 1").click();
  await expect(completed).toBeChecked();
  await expect(response).toHaveValue(/Schedule of Stay/);
  await expect(follow).toContainText("Due 22 Dec 2027 3 pm IST");
  await button("Follow up for Dev · Copy 2").click();
  await expect(completed).toBeChecked();
  await expect(follow).toContainText("Due 24 Dec 2027");
  await button("Record a submission").click();
  await expect(modal).toContainText("Copy 2 already has these same rows");
  await modal.getByLabel("I submitted this version").check();
  await expect(button("Save submitted copy")).toBeDisabled();
  await modal.getByLabel("I submitted these rows again").check();
  await expect(button("Save submitted copy")).toBeEnabled();
  await modal.getByRole("button", { name: "Close" }).click();
  await button("New request").click();
  await expect(modal.getByLabel("Document request")).toHaveValue("");
  await expect(modal.getByLabel("Requested by")).toHaveValue("");
  await modal
    .getByLabel("Document request")
    .fill("Send a flight confirmation.");
  await button("Save request").click();
  await expect(response).toHaveValue("");
  const history = page.locator("aside").getByText(/Copy 2 · Completed/);
  await history.click();
  await expect(page.locator("aside")).toContainText(
    "I can supply six months of statements.",
  );
});
