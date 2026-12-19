import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

async function start(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("Sign in").click();
  await button("New here? Create account").click();
  await page.getByLabel("Username").fill("reader_" + randomUUID().slice(0, 9));
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await button("Create account").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("I already have bookings").click();
  return button;
}

test("masking notes and a photo sends only the edited copies after review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  const button = await start(page);
  const submitted: FormData[] = [];
  await page.route("**/api/analyze", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const body = new Response(new Uint8Array(request.postDataBuffer()!), {
      headers: { "Content-Type": request.headers()["content-type"] },
    });
    submitted.push(await body.formData());
    await route.fulfill({ status: 422, json: { error: "Check the date." } });
  });
  const notes = "Passport number: Z0000000\nCheck-in 14 June 2027";
  const field = page.getByLabel(/Notes or document text/);
  await field.fill(notes);
  await button("Review with AI").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "redacted travel document",
  );
  await button("Hide private details").click();
  await expect(field).toHaveValue("[hidden]\nCheck-in 14 June 2027");
  await button("Undo masking").click();
  await expect(field).toHaveValue(notes);
  await button("Hide private details").click();
  await page.locator("input[type=file]").setInputFiles({
    name: "private-photo.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 300, height: 180, channels: 3, background: "white" },
    })
      .png()
      .toBuffer(),
  });
  await button("Redact private-photo.png").click();
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  const originalWidth = (await canvas.boundingBox())!.width;
  const zoom = page.getByLabel("Image zoom");
  await zoom.selectOption("2");
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(originalWidth);
  await button("Move around image").click();
  await expect(button("Draw boxes")).toHaveAttribute("aria-pressed", "true");
  await button("Draw boxes").click();
  await zoom.selectOption("1");
  await canvas.scrollIntoViewIfNeeded();
  const rect = (await canvas.boundingBox())!;
  async function mask() {
    await page.mouse.move(
      rect.x + rect.width * 0.2,
      rect.y + rect.height * 0.2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width * 0.8,
      rect.y + rect.height * 0.8,
    );
    await page.mouse.up();
  }
  await mask();
  await button("Undo last box").click();
  await expect(button("Use redacted copy")).toBeDisabled();
  await mask();
  await button("Use redacted copy").click();
  await expect(button("Remove Redacted image 1.jpg")).toBeVisible();
  expect(submitted).toHaveLength(0);
  await button("Review with AI").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Check the date.",
  );
  expect(submitted).toHaveLength(2);
  const copy = submitted[0].get("file") as File;
  expect(copy.name).toBe("Redacted image 1.jpg");
  const pixels = await sharp(new Uint8Array(await copy.arrayBuffer()))
    .raw()
    .toBuffer();
  expect(pixels[(90 * 300 + 150) * 3]).toBe(0);
  expect(pixels[0]).toBe(255);
  expect(String(submitted[1].get("text")).replaceAll("\r\n", "\n")).toBe(
    "[hidden]\nCheck-in 14 June 2027",
  );
  const workspace = await (await page.request.get("/api/workspace")).json();
  // A safe, unconfirmed note can now autosave independently of evidence.
  // Failed review must never confirm source facts or persist unmasked IDs.
  expect(
    workspace.trips.flatMap((trip: { sources: unknown[] }) => trip.sources),
  ).toEqual([]);
  expect(
    workspace.trips.every(
      (trip: { facts: object }) => !Object.keys(trip.facts).length,
    ),
  ).toBe(true);
  expect(JSON.stringify(workspace)).not.toContain("Z0000000");
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("Z0000000");
});

test("expired reader pauses the queue, keeps files through manual entry and retries on request", async ({
  page,
}) => {
  const button = await start(page);
  const calls: string[] = [];
  await page.route("**/api/analyze", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const name =
      request
        .postDataBuffer()!
        .toString("latin1")
        .match(/filename="([^"]+)"/)?.[1] ?? "notes";
    calls.push(name);
    if (calls.length === 1) {
      return route.fulfill({
        status: 503,
        json: {
          code: "reader_expired",
          error: "Document reader access expired.",
        },
      });
    }
    const [kind, key, value] =
      name === "notes"
        ? ["schedule", "draftReturn", "2027-01-13"]
        : name.endsWith(".png")
          ? ["hotel", "hotel", "Sample Lantern Hotel"]
          : ["flight", "arrival", "2027-01-12"];
    return route.fulfill({
      json: {
        kind,
        fields: [{ key, value, evidence: value, page: 1 }],
        days: [],
        warnings: [],
        textPages: kind === "hotel" ? [] : [1],
      },
    });
  });
  await button("Load sample files").click();
  await button("Review with AI").click();
  await expect(page.getByText("AI access has expired.")).toBeVisible();
  expect(calls).toEqual(["Example itinerary.pdf"]);
  await button("Continue manually").click();
  await page.getByLabel("Depart India", { exact: true }).fill("2027-01-11");
  await button("Check details").click();
  await expect(button("Open schedule")).toBeVisible();
  await button("Documents").click();
  await expect(page.getByLabel(/Notes or document text/)).toHaveValue(
    /Draft visa/,
  );
  await expect(button("Remove Example stay.png")).toBeVisible();
  await button("Review with AI").click();
  await expect(
    page.getByText("Matched source text", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Check against your original", { exact: true }),
  ).toBeVisible();
  expect(calls).toEqual([
    "Example itinerary.pdf",
    "Example itinerary.pdf",
    "Example stay.png",
    "notes",
  ]);
  await page.getByLabel("I checked the details").check();
  await button("Confirm & continue").click();
  await expect(button("Open schedule")).toBeVisible();
  await button("Documents").click();
  await expect(page.getByLabel(/Notes or document text/)).toHaveValue("");
  const trip = (await (await page.request.get("/api/workspace")).json())
    .trips[0];
  expect(trip.facts.departure).toBe("2027-01-11");
  expect(trip.sources).toHaveLength(3);
  expect(trip.sources[0].textPages).toEqual([1]);
  expect(trip.sources[1].textPages).toEqual([]);
  expect(JSON.stringify(trip)).not.toContain("Draft visa");
});
