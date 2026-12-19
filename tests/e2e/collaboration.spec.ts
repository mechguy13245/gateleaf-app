import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openMyTrips } from "./scope";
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
  // An explicit sign-in opens on the sign-in form (GL-043); an invitation
  // opens on account creation.
  if (!fromLink) {
    await button(page, "Sign in").click();
    await button(page, "New here? Create account").click();
  }
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Username").fill(username);
  await dialog.getByLabel("Password").fill(password);
  await button(
    page,
    fromLink ? "Create account and join" : "Create account",
  ).click();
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
  // Newer Plan homes keep manual entry behind "I already have bookings".
  // Wait for the page before choosing: the Plan home offers the bookings
  // link, while the Documents tab shows Enter manually directly.
  const bookings = button(page, "I already have bookings");
  const manual = button(page, "Enter manually");
  await expect(bookings.or(manual).first()).toBeVisible();
  if (await bookings.isVisible()) await bookings.click();
  await manual.click();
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

test("an invited partner joins as a new visitor, sees the organizer's trip read-only, copies it and keeps it", async ({
  page: owner,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const browser = owner.context().browser()!;
  const companionContext = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  const member = await companionContext.newPage();
  const suffix = randomUUID().slice(0, 12);
  const organizer = "organizer_" + suffix;
  const traveler = "traveler_" + suffix;
  const ownerStay = "Organizer Inn " + suffix;
  const privateNote = "Organizer private note " + suffix;
  const password = randomUUID();

  try {
    await owner.goto("/");
    await register(owner, organizer, password);
    await button(owner, "I already have bookings").click();
    await enterPrivateTrip(owner, ownerStay);
    await button(owner, "Open schedule").click();
    for (const [index, activity] of [
      "Arrive at Narita, train to Shinjuku",
      "Tsukiji Outer Market and Ginza",
      "Fly home from Haneda",
    ].entries())
      await owner
        .getByLabel("Activity " + (index + 1), { exact: true })
        .fill(activity);
    await expect(owner.getByText("Draft saved", { exact: true })).toBeVisible();
    await button(owner, "Documents").click();
    await owner.getByLabel(/Paste booking text/).fill(privateNote);
    await expect(owner.getByText("Draft saved", { exact: true })).toBeVisible();
    await button(owner, "Travelers").click();
    // GL-041: the organizer is told plainly what an invitation shares.
    await expect(
      owner.getByText(
        /People you invite get their own private account and will see your plan, flights, hotels and itinerary\. Your documents and checklist stay private\./,
      ),
    ).toBeVisible();
    await button(owner, "Share private link").click();
    const link = owner.getByLabel("Invitation link");
    await expect(link).toHaveValue(/#join=[A-Za-z0-9_-]+/);
    const url = await link.inputValue();

    // A brand-new visitor is invited to create an account and join.
    await member.goto(url);
    const join = member.getByRole("dialog", {
      name: "Join " + organizer + "’s trip",
    });
    await expect(join).toContainText("Create your account to join.");
    await expect(join).toContainText(organizer + " invited you to Japan");
    await expect(join).toContainText("plan, flights, hotels and itinerary");
    await expect(join).not.toContainText(ownerStay);
    await expect(join).not.toContainText("Welcome back");
    expect((await state(member)).trips).toEqual([]);
    await register(member, traveler, password, true);

    const panel = member.getByRole("region", {
      name: "Shared by " + organizer,
    });
    await expect(panel).toContainText("Read-only");
    await expect(panel).toContainText("5 Apr 2027");
    await expect(panel).toContainText(ownerStay);
    // Read-only: nothing in the shared view can be edited.
    await expect(panel.locator("input, textarea, select")).toHaveCount(0);
    const joined = await state(member);
    const tripId = joined.trips[0].id;
    expect(joined.trips[0].facts).toEqual({});
    expect(joined.shared?.[tripId].stays[0].hotel).toBe(ownerStay);
    // The organizer's notes, documents and checklist never reach the browser.
    expect(JSON.stringify(joined)).not.toContain(privateNote);
    expect(JSON.stringify(joined)).not.toContain("Traveler 1");
    expect(joined.members[tripId]).toEqual([
      { username: organizer, owner: true, done: false },
      { username: traveler, owner: false, done: false },
    ]);
    const forged = await member.request.post("/api/workspace", {
      headers: { origin: String(baseURL), "X-Gateleaf-User": traveler },
      data: { action: "sharing", tripId, shared: false },
    });
    expect(forged.status()).toBe(403);

    // Copy into my trip, then run checks and export a visa itinerary.
    await panel.getByRole("button", { name: "Copy into my trip" }).click();
    await expect(panel).toContainText("Copied into your trip on");
    const copied = await state(member);
    expect(copied.trips[0].facts.hotel).toBe(ownerStay);
    expect(copied.trips[0].facts.arrival).toBe("2027-04-05");
    expect(copied.trips[0].people[0].name).toBe(traveler);
    await panel.getByRole("button", { name: "Review checks" }).click();
    await expect(
      member
        .getByRole("navigation", { name: "Trip sections" })
        .getByRole("button", { name: /^Checks/ }),
    ).toHaveAttribute("aria-current", "page");
    await expect(member.getByText(ownerStay).first()).toBeVisible();
    await button(member, "Schedule").click();
    await expect(member.getByLabel("Activity 2", { exact: true })).toHaveValue(
      "Tsukiji Outer Market and Ginza",
    );
    const file = member.waitForEvent("download");
    await member
      .getByRole("button", { name: /^Download (draft )?PDF$/ })
      .click();
    expect((await file).suggestedFilename()).toMatch(/\.pdf$/);

    // Status sharing still works in both directions.
    await button(member, "Travelers").click();
    await expect(button(member, "Share private link")).toHaveCount(0);
    await button(member, "Share as complete").click();
    const warning = member.getByRole("dialog", {
      name: "Share with items still open?",
    });
    if (await warning.isVisible()) await button(member, "Share anyway").click();
    await expect(button(member, "Mark in progress")).toBeVisible();
    await button(owner, "Refresh progress").click();
    const sharedProgress = owner.locator("aside");
    await expect(
      sharedProgress.getByText(
        traveler +
          " will see your plan, flights, hotels and itinerary. Your documents and checklist stay private.",
      ),
    ).toBeVisible();
    await expect(
      sharedProgress.getByText("Marked complete by traveler", { exact: true }),
    ).toBeVisible();

    // The organizer stops sharing; the companion's copy stays.
    await button(owner, "Stop sharing trip details").click();
    await expect(owner.getByText(/Trip details aren’t shared/)).toBeVisible();
    await member.reload();
    await expect(
      member.getByRole("region", { name: "Shared by " + organizer }),
    ).toContainText("isn’t sharing trip details right now");
    const unshared = await state(member);
    expect(unshared.shared).toBeUndefined();
    expect(unshared.trips[0].facts.hotel).toBe(ownerStay);

    // Organizer deletion leaves the companion's own trip intact.
    await openMyTrips(owner);
    await button(owner, "Delete Japan").click();
    await button(owner, "Delete trip").click();
    await expect(
      owner.getByText("Trip deleted", { exact: true }),
    ).toBeVisible();
    expect((await state(owner)).trips).toEqual([]);
    await member.reload();
    await expect(member.getByRole("region", { name: /Shared by/ })).toHaveCount(
      0,
    );
    const retained = await state(member);
    // Detaching resets the companion's shared status, as before.
    expect(retained.members[tripId]).toEqual([
      { username: traveler, owner: true, done: false },
    ]);
    expect(retained.trips[0].facts.hotel).toBe(ownerStay);
    await erase(owner, organizer, password);
    await erase(member, traveler, password);
  } finally {
    await companionContext.close();
  }
});

test("a used invitation link explains itself and offers a plan of your own", async ({
  page: owner,
  baseURL,
}) => {
  const browser = owner.context().browser()!;
  const first = await browser.newContext({ baseURL });
  const late = await browser.newContext({ baseURL });
  const suffix = randomUUID().slice(0, 12);
  const password = randomUUID();
  try {
    await owner.goto("/");
    await register(owner, "host_" + suffix, password);
    await enterPrivateTrip(owner, "Host Inn " + suffix);
    await button(owner, "Travelers").click();
    await button(owner, "Share private link").click();
    const url = await owner.getByLabel("Invitation link").inputValue();
    const joiner = await first.newPage();
    await joiner.goto(url);
    await register(joiner, "first_" + suffix, password, true);
    await expect(
      joiner.getByRole("region", { name: /Shared by/ }),
    ).toBeVisible();
    const visitor = await late.newPage();
    await visitor.goto(url);
    const dialog = visitor.getByRole("dialog", { name: "Join this trip" });
    await expect(dialog.getByRole("alert")).toContainText(
      "This invitation has expired or has already been used.",
    );
    await expect(dialog).toContainText(
      "Ask the person who invited you for a new link.",
    );
    await expect(dialog.getByLabel("Username")).toHaveCount(0);
    await button(visitor, "Plan my own trip").click();
    await expect(visitor.getByRole("dialog")).toHaveCount(0);
    await expect(
      visitor.getByLabel("What would you like to do in Japan?", {
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await first.close();
    await late.close();
  }
});

test("closing an invitation and signing up later never joins the trip", async ({
  page: owner,
  baseURL,
}) => {
  const browser = owner.context().browser()!;
  const visitorContext = await browser.newContext({ baseURL });
  const suffix = randomUUID().slice(0, 12);
  const password = randomUUID();
  try {
    await owner.goto("/");
    await register(owner, "decline_host_" + suffix, password);
    await enterPrivateTrip(owner, "Declined Inn " + suffix);
    await button(owner, "Travelers").click();
    await button(owner, "Share private link").click();
    const url = await owner.getByLabel("Invitation link").inputValue();
    const visitor = await visitorContext.newPage();
    await visitor.goto(url);
    await expect(
      visitor.getByRole("dialog", { name: /^Join decline_host_/ }),
    ).toBeVisible();
    await button(visitor, "Close").click();
    // Later the visitor saves their own trip with a new account.
    // Wait for the page before choosing: the Plan home offers the bookings
    // link, while the Documents tab shows Enter manually directly.
    const bookings = button(visitor, "I already have bookings");
    const manual = button(visitor, "Enter manually");
    await expect(bookings.or(manual).first()).toBeVisible();
    if (await bookings.isVisible()) await bookings.click();
    await manual.click();
    await visitor
      .getByLabel("Accommodation", { exact: true })
      .fill("Visitor's own inn");
    await button(visitor, "Check details").click();
    await button(visitor, "Save trip").click();
    const save = visitor.getByRole("dialog", { name: "Save your trip" });
    await save.getByLabel("Username").fill("decline_guest_" + suffix);
    await save.getByLabel("Password").fill(password);
    await button(visitor, "Create account").click();
    await expect(save).toBeHidden();
    await expect(visitor.getByRole("dialog")).toHaveCount(0);
    const mine = await state(visitor);
    expect(mine.trips).toHaveLength(1);
    expect(mine.trips[0].facts.hotel).toBe("Visitor's own inn");
    expect(mine.shared).toBeUndefined();
    expect(Object.values(mine.members)[0]).toEqual([
      { username: "decline_guest_" + suffix, owner: true, done: false },
    ]);
    const host = await state(owner);
    expect(host.members[host.trips[0].id]).toHaveLength(1);
  } finally {
    await visitorContext.close();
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
