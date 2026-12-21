import { expect, test, type Page } from "@playwright/test";

// A fictional couple's five days in Japan with two confirmed stays. Their
// notes read like a blog post; "Make it embassy-ready" rewrites them.
const notes = [
  "Tokyo: Arrive in Tokyo (morning or afternoon). Settle into central accommodation (Shibuya or Asakusa area). Rest and light exploration.",
  "Tokyo: Morning: Tsukiji Outer Market or Toyosu Market for street food. Afternoon: explore Asakusa's quiet backstreets and Senso-ji Temple.",
  "Tokyo to Kyoto: Take Shinkansen (bullet train) to Kyoto (~2 hours 15 minutes). Check into ryokan or mid-range hotel. Explore Gion.",
  "Kyoto: Fushimi Inari Taisha early morning, then Nishiki Market if time allows.",
  "Check out, travel to Kansai Airport. Depart Japan on AI 315 at 13:10.",
];

async function start(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto("/");
  await button("I already have bookings").click();
  await button("Enter manually").click();
  await field("Depart India").fill("2027-04-11");
  await field("Arrive in Japan").fill("2027-04-12");
  await field("Depart Japan").fill("2027-04-16");
  await field("Check-in").fill("2027-04-12");
  await field("Checkout").fill("2027-04-14");
  await field("Accommodation").fill("Hotel Gracery Shinjuku, Tokyo");
  await field("Contact in Japan").fill("+81 3-5555-0142");
  await button("Add another stay").click();
  await field("Checkout 2").fill("2027-04-16");
  await field("Accommodation 2").fill("Kyoto Gion Machiya Stay");
  await field("Contact in Japan 2").fill("stay@gion-machiya.example");
  await button("Check details").click();
  await button("Open schedule").click();
  await button("Paste daily plans").click();
  await field("Daily activities").fill(notes.join("\n"));
  await button("Apply 5 activities").click();
  // The traveler wrote "Same as above" for the second night.
  await field("Accommodation 2").fill("Same as above");
  await field("Contact 2").fill("");
  return { button, field };
}

const rewritten = [
  { day: 1, activity: "Arrive in Tokyo. Settle into central accommodation." },
  {
    day: 2,
    activity: "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple",
  },
  { day: 3, activity: "Shinkansen to Kyoto. Explore Gion." },
  { day: 4, activity: "Kyoto — Fushimi Inari Taisha, Nishiki Market" },
];

test("embassy-ready previews AI lines and stay fills, applies only accepted changes and keeps the draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sent: unknown[] = [];
  await page.route("**/api/itinerary", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { provider: "bedrock", configured: true, issue: null },
      });
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      json: { days: rewritten.slice(0, 3), rejected: [4] },
    });
  });
  const { button, field } = await start(page);
  await expect(
    page.getByRole("heading", {
      name: "Japan visa itinerary (Schedule of Stay)",
    }),
  ).toBeVisible();
  await expect(
    page.getByText("5 of 5 days planned · 4 of 4 nights have a hotel"),
  ).toBeVisible();
  await expect(page.locator("#export")).toContainText(
    /4 days read like notes · 1 night can take its hotel from your stays/,
  );
  await page.locator("#schedule-embassy-link").click();
  const dialog = page.getByRole("dialog", { name: "Make it embassy-ready" });
  await expect(dialog).toContainText("3 activities rewritten");
  await expect(dialog).toContainText("Amazon Bedrock");
  // Only numbered activity text is sent: no dates, hotels or contacts.
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent[0])).not.toMatch(
    /2027|Gracery|5555|machiya|Same as above/,
  );
  expect(
    (sent[0] as { days: { day: number }[] }).days.map((d) => d.day),
  ).toEqual([1, 2, 3, 4, 5]);
  await expect(dialog).toContainText(
    "From your confirmed stay · Your stay details",
  );
  await expect(dialog).toContainText("Hotel Gracery Shinjuku, Tokyo");
  await expect(dialog).toContainText("Kept as written: 15 Apr 2027");
  await expect(dialog).toContainText("Your itinerary stays a draft");
  await dialog
    .getByLabel("Use the new activity for 14 Apr 2027", { exact: true })
    .uncheck();
  await expect(dialog).toContainText("4 of 5 changes selected");
  await dialog.getByRole("button", { name: "Apply 4 changes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(field("Activity 1")).toHaveValue(rewritten[0].activity);
  await expect(field("Activity 2")).toHaveValue(rewritten[1].activity);
  await expect(field("Activity 3")).toHaveValue(notes[2]);
  await expect(field("Activity 4")).toHaveValue(notes[3]);
  await expect(field("Accommodation 2")).toHaveValue(
    "Hotel Gracery Shinjuku, Tokyo",
  );
  await expect(field("Contact 2")).toHaveValue("+81 3-5555-0142");
  await expect(page.getByLabel("I reviewed the dates")).not.toBeChecked();
  await expect(button("Download draft PDF")).toBeVisible();
  await button("Undo schedule change").click();
  await expect(field("Activity 1")).toHaveValue(notes[0]);
  await expect(field("Accommodation 2")).toHaveValue("Same as above");
});

test("when the rewrite is unavailable, a basic clean-up is offered and hotels still fill", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/itinerary", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { provider: "bedrock", configured: true, issue: null },
      });
    await route.fulfill({
      status: 503,
      json: {
        error:
          "The itinerary rewrite is busy. Your schedule is unchanged; wait a minute and try again.",
        code: "itinerary_busy",
      },
    });
  });
  const { field } = await start(page);
  await page.locator("#schedule-embassy").click();
  const dialog = page.getByRole("dialog", { name: "Make it embassy-ready" });
  await expect(dialog).toContainText("The itinerary rewrite is busy");
  await expect(dialog).toContainText(
    "You can still use the hotel and contact details below.",
  );
  await expect(dialog).toContainText("2 of 2 changes selected");
  await dialog
    .getByRole("button", { name: "Use a basic clean-up instead" })
    .click();
  await expect(dialog).toContainText("Basic clean-up");
  await expect(dialog).toContainText("Tokyo to Kyoto by Shinkansen — Gion");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await dialog.getByRole("button", { name: /^Apply \d+ changes$/ }).click();
  await expect(field("Activity 3")).toHaveValue(
    "Tokyo to Kyoto by Shinkansen — Gion",
  );
  await expect(field("Activity 4")).toHaveValue(
    "Kyoto — Fushimi Inari Taisha, Nishiki Market",
  );
  await expect(field("Activity 5")).toHaveValue(notes[4]);
  await expect(field("Accommodation 2")).toHaveValue(
    "Hotel Gracery Shinjuku, Tokyo",
  );
});

test("sensitive activity text is never sent", async ({ page }) => {
  let posts = 0;
  await page.route("**/api/itinerary", async (route) => {
    if (route.request().method() === "POST") posts++;
    await route.fulfill({
      json: { provider: "bedrock", configured: true, issue: null },
    });
  });
  const { field } = await start(page);
  await field("Activity 3").fill("Train to Kyoto. Booking reference: QX7Y2Z9");
  await page.locator("#schedule-embassy").click();
  const dialog = page.getByRole("dialog", { name: "Make it embassy-ready" });
  await expect(dialog).toContainText("Nothing was sent to AI");
  await expect(dialog).toContainText("14 Apr 2027");
  expect(posts).toBe(0);
});
