import { test, expect } from "@playwright/test";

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
  await page.getByRole("button", { name: "My trips", exact: true }).click();
  await page
    .getByRole("button", { name: "Explore example trip", exact: true })
    .click();
  await button("Travelers").click();
  await button("Dev").click();
  await button("Filing").click();
  await button("Edit request").click();
  await modal
    .getByLabel("Document request")
    .fill(
      "Please correct your Schedule of Stay by 3 pm IST on 22 December 2027.",
    );
  await modal.getByLabel("Requested by").fill("2027-12-23");
  await button("Save request").click();
  await expect(modal).toContainText(
    "The request says 22 Dec 2027 but the deadline is 23 Dec 2027",
  );
  await expect(modal.getByLabel("Requested by")).toBeFocused();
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
    .getByRole("combobox", { name: "Traveler", exact: true })
    .locator("option:checked");
  await expect(selectedTraveler).toHaveText("Dev");
  await modal.getByLabel("I submitted this version").check();
  await button("Save submitted copy").click();
  await expect(
    follow
      .getByRole("combobox", { name: "Related submission" })
      .locator("option:checked"),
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
