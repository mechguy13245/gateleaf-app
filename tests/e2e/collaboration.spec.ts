import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { Reply } from "../../src/lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const accountMenu = (page: Page, username: string) =>
  page.locator("header").getByRole("button").filter({ hasText: username });

async function register(
  page: Page,
  username: string,
  password: string,
  fromLink = false,
) {
  if (!fromLink) await button(page, "Sign in").click();
  await button(page, "New here? Create account").click();
  const dialog = page.getByRole("dialog", {
    name: "Create a private workspace",
  });
  await dialog.getByLabel("Username").fill(username);
  await dialog.getByLabel("Password").fill(password);
  await button(page, "Create account").click();
  await expect(dialog).toBeHidden();
}

async function erase(page: Page, username: string, password: string) {
  await accountMenu(page, username).click();
  await button(page, "Delete account").click();
  await page.getByLabel("Confirm password").fill(password);
  await button(page, "Permanently delete account").click();
  await expect(button(page, "Sign in")).toBeVisible();
}

async function enterPrivateTrip(page: Page, hotel: string) {
  await button(page, "Enter manually").click();
  const form = page.getByRole("dialog", { name: "Travel details" });
  for (const [name, value] of [
    ["Depart India", "2027-04-04"],
    ["Arrive in Japan", "2027-04-05"],
    ["Depart Japan", "2027-04-07"],
    ["Check-in", "2027-04-05"],
    ["Checkout", "2027-04-07"],
    ["Accommodation", hotel],
  ]) {
    const input = form.getByLabel(name, { exact: true });
    await expect(input).toHaveValue("");
    await input.fill(value);
  }
  await button(page, "Check details").click();
  await expect(button(page, "Open schedule")).toBeVisible();
}

async function state(page: Page): Promise<Reply> {
  // Check the underlying response too. Hiding another user's data in the DOM
  // alone would still disclose it to the browser.
  const response = await page.request.get("/api/workspace");
  expect(response.status()).toBe(200);
  return response.json();
}

test("an invitation shares status only and organizer deletion leaves the companion's trip intact", async ({
  page: owner,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const browser = owner.context().browser()!;
  const companionContext = await browser.newContext({ baseURL });
  const member = await companionContext.newPage();
  const suffix = randomUUID().slice(0, 12);
  const organizer = "organizer_" + suffix;
  const traveler = "traveler_" + suffix;
  const ownerStay = "Organizer Inn " + suffix;
  const memberStay = "Companion Lodge " + suffix;
  const password = randomUUID();

  try {
    await owner.goto("/");
    await register(owner, organizer, password);
    await button(owner, "I already have bookings").click();
    await enterPrivateTrip(owner, ownerStay);
    await button(owner, "Travelers").click();
    await button(owner, "Share private link").click();
    const link = owner.getByLabel("Invitation link");
    await expect(link).toHaveValue(/#join=[A-Za-z0-9_-]+/);
    const url = await link.inputValue();
    await member.goto(url);
    await register(member, traveler, password, true);
    const preview = member.getByRole("dialog", { name: "Join this trip?" });
    await expect(preview).toContainText(organizer + " invited you to Japan");
    await expect(preview).toContainText("enter your own travel dates");
    await expect(preview).not.toContainText(ownerStay);
    expect((await state(member)).trips).toEqual([]);
    const before = await state(owner);
    expect(before.members[before.trips[0].id]).toHaveLength(1);
    await button(member, "Accept invitation").click();
    await expect(
      member.getByRole("heading", { name: "Trip details" }),
    ).toBeVisible();
    await expect(
      member.getByRole("region", { name: "Next step" }),
    ).toContainText("This is your private copy");
    await expect(member.getByText(ownerStay)).toHaveCount(0);
    const joined = await state(member);
    expect(joined.trips).toHaveLength(1);
    const tripId = joined.trips[0].id;
    expect(joined.trips[0].facts).toEqual({});
    expect(JSON.stringify(joined)).not.toContain(ownerStay);
    expect(joined.members[tripId]).toEqual([
      { username: organizer, owner: true, done: false },
      { username: traveler, owner: false, done: false },
    ]);

    await button(member, "Travelers").click();
    await button(member, "Share as complete").click();
    const warning = member.getByRole("dialog", {
      name: "Share with items still open?",
    });
    await expect(warning).toContainText("Schedule missing");
    await expect(warning).toContainText("open checks");
    await expect(warning).toContainText("1 unfinished checklist");
    await button(member, "Keep in progress").click();
    expect((await state(owner)).members[tripId][1].done).toBe(false);
    await button(member, "Documents").click();

    await enterPrivateTrip(member, memberStay);
    await button(member, "Travelers").click();
    // Confirm visible status sharing in each authenticated browser.
    await expect(button(member, "Share private link")).toHaveCount(0);
    await button(member, "Share as complete").click();
    await expect(warning).toBeVisible();
    await button(member, "Share anyway").click();
    await expect(button(member, "Mark in progress")).toBeVisible();
    await button(owner, "Refresh progress").click();
    const sharedProgress = owner.locator("aside");
    await expect(
      sharedProgress.getByText(traveler, { exact: true }),
    ).toBeVisible();
    await expect(
      sharedProgress.getByText("Marked complete by traveler", { exact: true }),
    ).toBeVisible();
    const shared = await state(owner);
    expect(shared.members[tripId]).toContainEqual({
      username: traveler,
      owner: false,
      done: true,
    });
    expect(JSON.stringify(shared)).not.toContain(memberStay);
    expect(shared.trips[0].facts.hotel).toBe(ownerStay);

    await button(owner, "My trips").click();
    await button(owner, "Delete Japan").click();
    await button(owner, "Delete trip").click();
    await expect(
      owner.getByText("Trip deleted", { exact: true }),
    ).toBeVisible();
    expect((await state(owner)).trips).toEqual([]);
    await member.reload();
    await expect(button(member, "Travelers")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await button(member, "Documents").click();
    await expect(member.getByText(memberStay, { exact: true })).toBeVisible();
    const retained = await state(member);
    expect(retained.members[tripId]).toEqual([
      { username: traveler, owner: true, done: false },
    ]);
    expect(retained.trips[0].facts.hotel).toBe(memberStay);
    await erase(owner, organizer, password);
    await erase(member, traveler, password);
  } finally {
    await companionContext.close();
  }
});

test("a password is required to erase an account and an erased account can no longer sign in", async ({
  page,
}) => {
  const username = "erase_" + randomUUID().slice(0, 12);
  const password = randomUUID();
  await page.goto("/");
  await register(page, username, password);
  await accountMenu(page, username).click();
  await button(page, "Sign out").click();
  await button(page, "Sign in").click();
  const signIn = page.getByRole("dialog", { name: "Welcome back" });
  await signIn.getByLabel("Username").fill(username);
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button", { name: "Sign in", exact: true }).click();
  await accountMenu(page, username).click();
  await button(page, "Delete account").click();
  const confirm = page.getByLabel("Confirm password");
  await confirm.fill(password + "wrong");
  await button(page, "Permanently delete account").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Check your password",
  );
  expect((await state(page)).user?.username).toBe(username);
  await confirm.fill(password);
  await button(page, "Permanently delete account").click();
  await button(page, "Sign in").click();
  const dialog = page.getByRole("dialog", { name: "Welcome back" });
  await dialog.getByLabel("Username").fill(username);
  await dialog.getByLabel("Password").fill(password);
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Check your username and password",
  );
  expect((await state(page)).user).toBeNull();
});
