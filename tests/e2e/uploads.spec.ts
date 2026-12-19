import { expect, test, type Page, type Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { fileReaderMessage } from "../../src/lib/ai/media";

// All files, bookings and properties here are fictional. The reader's
// responses are simulated; the real decoder and provider are covered by
// tests/decoder-layout.test.ts and the live acceptance runs.
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const png = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from("89504e470d0a1a0a" + "00".repeat(40), "hex"),
});
const pdf = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7 fictional"),
});
function filename(route: Route) {
  return (
    route
      .request()
      .postDataBuffer()
      ?.toString("latin1")
      .match(/filename="([^"]+)"/)?.[1] ?? "notes"
  );
}
async function register(page: Page) {
  await page.goto("/#signin");
  await button(page, "New here? Create account").click();
  await page.getByLabel("Username").fill("upload_" + randomUUID().slice(0, 8));
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await button(page, "Create account").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
// Reach the Documents tab the way a traveler does: the Plan home's
// bookings link, or the tab itself once the trip has started.
async function documents(page: Page) {
  const bookings = /I already have bookings/;
  const ways = [
    page.getByRole("link", { name: bookings }),
    page.getByRole("button", { name: bookings }),
    button(page, "Documents"),
    button(page, "Review documents"),
  ];
  // Wait for the page to render one of them before choosing, so a slower
  // machine cannot skip every way and miss the intake.
  await expect(
    ways
      .slice(1)
      .reduce((any, way) => any.or(way), ways[0])
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  for (const way of ways)
    if (await way.first().isVisible()) {
      await way.first().click();
      break;
    }
  await expect(page.getByLabel(/Paste booking text/)).toBeVisible();
}

test("pasting booking text and choosing files are equal first steps, with honest provider wording", async ({
  page,
}) => {
  await register(page);
  await documents(page);
  await expect(
    page.getByRole("heading", { name: "Add your bookings" }),
  ).toBeVisible();
  // An empty trip's first view says what the tab is for.
  await expect(
    page.getByRole("heading", { name: "What you’ll get" }),
  ).toBeVisible();
  await expect(button(page, "Build my checklist")).toBeVisible();
  await expect(
    page.getByText(/sends your input to Amazon Bedrock/),
  ).toBeVisible();
  await expect(page.getByText("AWS Bedrock")).toHaveCount(0);
  const paste = page.getByLabel(/Paste booking text/);
  const choose = page.getByRole("button", { name: /Choose files/ });
  const [a, b] = [await paste.boundingBox(), await choose.boundingBox()];
  // Side by side at desktop width, starting on the same row.
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(160);
  expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1);
  await page.setViewportSize({ width: 390, height: 844 });
  const [c, d] = [await paste.boundingBox(), await choose.boundingBox()];
  expect(d!.y).toBeGreaterThan(c!.y + c!.height);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("a review keeps each file's status, elapsed time and Stop in view, and keeps what was read", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await register(page);
  await documents(page);
  let release: () => void = () => {};
  const held = new Promise<void>((done) => (release = done));
  const calls: string[] = [];
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const name = filename(route);
    calls.push(name);
    if (name === "second.png") await held;
    await new Promise((done) => setTimeout(done, 1200));
    await route
      .fulfill({
        json: {
          kind: "flight",
          fields: [
            {
              key: "arrival",
              value: "2027-04-03",
              evidence: "Arrive Tokyo 3 April 2027",
              page: 1,
            },
          ],
          days: [],
          warnings: [],
          textPages: [1],
        },
      })
      .catch(() => {});
  });
  await page
    .getByLabel("Travel documents")
    .setInputFiles([pdf("first.pdf"), png("second.png"), png("third.png")]);
  const review = button(page, "Review with AI");
  await review.scrollIntoViewIfNeeded();
  await review.click();
  const progress = page.getByRole("list", { name: "Review progress" });
  await expect(progress).toBeInViewport();
  const rows = progress.getByRole("listitem");
  await expect(rows.nth(0)).toContainText(/Read · \d+ s/);
  await expect(rows.nth(1)).toContainText(/Reading · \d+ s/);
  await expect(rows.nth(2)).toContainText("Waiting");
  await expect(page.getByText("Reading 2 of 3")).toBeVisible();
  await expect(page.getByText(/0:0\d elapsed/)).toBeVisible();
  await button(page, "Stop").click();
  // The first file was read; it is kept for review instead of discarded.
  await expect(
    page.getByRole("heading", { name: "Confirm what we found" }),
  ).toBeInViewport();
  await expect(
    page.getByText(/Only the successful items are shown/),
  ).toBeVisible();
  expect(calls).toEqual(["first.pdf", "second.png"]);
  release();
  await button(page, "Back to sources").click();
  for (const name of ["first.pdf", "second.png", "third.png"])
    await expect(button(page, "Remove " + name)).toBeVisible();
});

test("a failed file reader never blames the file, and pasted text still goes through", async ({
  page,
}) => {
  await register(page);
  await documents(page);
  await page.route("**/api/analyze", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (filename(route) !== "notes")
      return route.fulfill({
        status: 503,
        json: { error: fileReaderMessage, code: "file_reader" },
      });
    return route.fulfill({
      json: {
        kind: "notes",
        fields: [
          {
            key: "arrival",
            value: "2027-04-03",
            evidence: "Arrive Tokyo 3 April 2027",
            page: 1,
          },
        ],
        days: [],
        warnings: [],
        textPages: [1],
      },
    });
  });
  await page
    .getByLabel("Travel documents")
    .setInputFiles([pdf("eticket.pdf"), png("voucher.png")]);
  await button(page, "Review with AI").click();
  const alert = page.getByRole("alert").filter({ hasText: "weren’t reviewed" });
  await expect(alert).toBeInViewport();
  // One reason, naming both files, said once.
  await expect(alert.getByRole("listitem")).toHaveCount(1);
  await expect(alert).toContainText("eticket.pdf, voucher.png");
  await expect(alert).toContainText(
    fileReaderMessage.replace("this file", "these files"),
  );
  await expect(alert).toContainText("Your files aren’t the problem");
  await expect(
    page.getByText(/could not be read|Use an unlocked PDF/),
  ).toHaveCount(0);
  await expect(
    page.getByText("AI review is temporarily unavailable."),
  ).toHaveCount(0);
  await button(page, "Paste booking text instead").click();
  const paste = page.getByLabel(/Paste booking text/);
  await expect(paste).toBeFocused();
  await paste.fill("Arrive Tokyo 3 April 2027");
  await button(page, "Review with AI").click();
  await expect(
    page.getByRole("heading", { name: "Confirm what we found" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Only the successful items are shown/),
  ).toContainText("eticket.pdf, voucher.png");
});

test("pasted flights and two hotels become two stays, each with its own excerpts", async ({
  page,
}) => {
  await register(page);
  await documents(page);
  const stay = (
    stay: number,
    key: string,
    value: string,
    evidence = value,
  ) => ({ key, value, evidence, page: 1, stay });
  await page.route("**/api/analyze", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          json: {
            kind: "mixed",
            days: [],
            warnings: [],
            textPages: [1],
            fields: [
              {
                key: "arrival",
                value: "2027-04-03",
                evidence: "Tokyo Haneda (HND) 3 Apr 2027 08:40",
                page: 1,
              },
              {
                key: "returnDate",
                value: "2027-04-13",
                evidence: "Return AI 307, Haneda 13 Apr 2027 11:25",
                page: 1,
              },
              stay(1, "hotel", "Hotel Gracery Shinjuku"),
              stay(1, "checkIn", "2027-04-03", "check-in 3 Apr 2027"),
              stay(1, "checkOut", "2027-04-06", "check-out 6 Apr 2027"),
              stay(1, "contact", "+81 3-5555-0142"),
              stay(2, "hotel", "Kyoto Gion Machiya Stay"),
              stay(2, "checkIn", "2027-04-06", "check-in 6 Apr 2027"),
              stay(2, "checkOut", "2027-04-13", "check-out 13 Apr 2027"),
              stay(2, "contact", "+81 75-555-0199"),
            ],
          },
        })
      : route.continue(),
  );
  await page
    .getByLabel(/Paste booking text/)
    .fill("Fictional flights and two hotels with their dates");
  await button(page, "Review with AI").click();
  await expect(
    page.getByText("We found 2 stays in Pasted notes.", { exact: false }),
  ).toBeVisible();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await expect(field("Accommodation")).toHaveValue("Hotel Gracery Shinjuku");
  await expect(field("Check-in")).toHaveValue("2027-04-03");
  await expect(field("Checkout")).toHaveValue("2027-04-06");
  await expect(field("Accommodation 2")).toHaveValue("Kyoto Gion Machiya Stay");
  await expect(field("Check-in 2")).toHaveValue("2027-04-06");
  await expect(field("Contact in Japan 2")).toHaveValue("+81 75-555-0199");
  await expect(page.getByText("“check-in 6 Apr 2027”")).toBeVisible();
  await expect(
    page.getByText(/upload separate|each hotel confirmation separately/),
  ).toHaveCount(0);
  await expect(page.getByText("10 of 10 nights with one stay")).toBeVisible();
  await page.getByLabel("I checked the details").check();
  await button(page, "Confirm & continue").click();
  await expect(button(page, "Open schedule")).toBeVisible();
  await button(page, "Documents").click();
  await expect(
    page.getByRole("heading", { name: "Trip details" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "What you’ll get" }),
  ).toHaveCount(0);
  const trip = (await (await page.request.get("/api/workspace")).json())
    .trips[0];
  expect(trip.facts.hotel).toBe("Hotel Gracery Shinjuku");
  expect(trip.additionalStays.map((s: { hotel: string }) => s.hotel)).toEqual([
    "Kyoto Gion Machiya Stay",
  ]);
  expect(
    trip.sources[0].fields.filter((f: { stay?: number }) => f.stay),
  ).toHaveLength(8);
});

test("a selected screenshot's Redact link sits on the row's centre line", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await documents(page);
    await page
      .getByLabel("Travel documents")
      .setInputFiles([png("booking-screenshot.png"), pdf("eticket.pdf")]);
    const name = page.getByText("booking-screenshot.png", { exact: true });
    const redact = button(page, "Redact booking-screenshot.png");
    const remove = button(page, "Remove booking-screenshot.png");
    const centre = async (box: Awaited<ReturnType<typeof name.boundingBox>>) =>
      box!.y + box!.height / 2;
    const line = await centre(await name.boundingBox());
    expect(
      Math.abs((await centre(await redact.boundingBox())) - line),
    ).toBeLessThan(2);
    expect(
      Math.abs((await centre(await remove.boundingBox())) - line),
    ).toBeLessThan(2);
  }
});
