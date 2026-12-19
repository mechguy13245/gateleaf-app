import { expect, test, type Page } from "@playwright/test";
import { openMyTrips } from "./scope";
import { randomUUID } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { readFile } from "node:fs/promises";
import { contextualWarnings } from "../../src/lib/ai/grounding";
import { unverifiedField } from "../../src/lib/evidence-review";
import type { Trip } from "../../src/lib/types";

const controls = (page: Page) => ({
  button: (name: string) => page.getByRole("button", { name, exact: true }),
  field: (name: string) => page.getByLabel(name, { exact: true }),
});
async function register(page: Page, recovery = false) {
  const { button, field } = controls(page);
  await page.goto("/#signin");
  await button("New here? Create account").click();
  await field("Username").fill("audit_" + randomUUID().slice(0, 8));
  await field("Password").fill(randomUUID());
  if (recovery)
    await field("Show my one-time recovery code after sign-up").check();
  await button("Create account").click();
  await expect(page.locator(".account")).toBeVisible();
  if (recovery) {
    await expect(field("New recovery code")).toHaveValue(/\S+/);
    await button("Done").click();
  }
  return { button, field };
}

test("the landing links lead to intake guidance and optional signup recovery, then a Japanese PDF and a private backup round trip", async ({
  page,
}, testInfo) => {
  await page.goto("/#start");
  await page
    .getByRole("button", { name: "I already have bookings", exact: true })
    .click();
  await expect(
    page.getByText("Keep passports and bank records offline."),
  ).toBeVisible();
  await expect(page.getByText(/AI review requires sign-in/)).toBeVisible();
  await page.getByText("How to prepare your files").click();
  await expect(
    page.getByText(/For a PDF, remove private details/),
  ).toBeVisible();
  await page.goto("/");
  await page.reload();
  const { button, field } = await register(page, true);
  await button("I already have bookings").click();
  await button("Enter manually").click();
  for (const [name, value] of [
    ["Depart India", "2028-06-01"],
    ["Arrive in Japan", "2028-06-02"],
    ["Depart Japan", "2028-06-03"],
    ["Check-in", "2028-06-02"],
    ["Checkout", "2028-06-03"],
    ["Accommodation", "Nara Test Stay"],
    ["Contact in Japan", "stay@example.org"],
  ])
    await field(name).fill(value);
  await button("Check details").click();
  await button("Open schedule").click();
  await field("Activity 1").fill("Visit 浅草寺 and 京都駅");
  await field("Activity 2").fill("Depart Japan");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.getByLabel("I reviewed the dates").check();
  const pdf = page.waitForEvent("download", { timeout: 15000 });
  await button("Download PDF").click();
  const path = testInfo.outputPath("japanese.pdf");
  await (await pdf).saveAs(path);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(await readFile(path)),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const sheet = await doc.getPage(1);
    const content = await sheet.getTextContent();
    const text = content.items.map((x) => ("str" in x ? x.str : "")).join("");
    expect(text).toContain("浅草寺");
    expect(text).toContain("京都駅");

    // Searchable PDF text can survive even when the glyphs print blank.
    // Render without system fonts and look inside each full-width character.
    const scale = 3;
    const viewport = sheet.getViewport({ scale });
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    await sheet.render({
      canvas: null,
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport,
      intent: "print",
    }).promise;
    let printed = "";
    for (const item of content.items) {
      if (!("str" in item) || !/^[浅草寺京都駅]+$/u.test(item.str)) continue;
      const width = item.width / item.str.length;
      for (let i = 0; i < item.str.length; i++) {
        const { data } = ctx.getImageData(
          (item.transform[4] + i * width + 1) * scale,
          viewport.height - (item.transform[5] + 8) * scale,
          (width - 2) * scale,
          8 * scale,
        );
        const ink = data.filter((value, n) => n % 4 === 0 && value < 150);
        expect(
          ink.length,
          item.str[i] + " should be visible in print",
        ).toBeGreaterThan(40);
        printed += item.str[i];
      }
    }
    expect(printed).toBe("浅草寺京都駅");
  } finally {
    await task.destroy();
  }
  await button("Keep longer").click();
  await field("Keep this private trip through").fill("2029-02-15");
  await button("Extend storage").click();
  const expiry = page.getByText("Kept until 15 Feb 2029 (the date you chose)");
  await expect(expiry).toBeVisible();
  await page.reload();
  await expect(expiry).toBeVisible();
  await openMyTrips(page);
  page.once("dialog", (d) => d.accept());
  const backup = page.waitForEvent("download");
  await button("Download a backup of Japan").click();
  const buffer = await readFile(await (await backup).path());
  const original: Trip = JSON.parse(buffer.toString());
  expect(original.days[0].activity).toContain("京都駅");
  await page.getByText("Restore from a backup").click();
  const input = field("Gateleaf backup (.json)");
  const file = { name: "trip.json", mimeType: "application/json", buffer };
  await input.setInputFiles({ ...file, buffer: Buffer.from("{}") });
  await expect(page.getByText(/couldn’t be restored/)).toBeVisible();
  await expect(button("Restore as a new trip")).toHaveCount(0);
  await input.setInputFiles(file);
  await button("Restore as a new trip").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const data = (await (await page.request.get("/api/workspace")).json()) as {
    trips: Trip[];
  };
  expect(data.trips).toHaveLength(2);
  const restored = data.trips.find((t) => t.id !== original.id)!;
  expect(restored.title).toBe("Restored · Japan");
  expect(restored.reviewed).toBe(false);
  expect(restored.days).toEqual(original.days);
  expect(data.trips.find((t) => t.id === original.id)?.version).toBe(
    original.version,
  );
});

test("a mixed note gives the traveler two stays, focuses the missing date and clears answered warnings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { button, field } = await register(page);
  await button("I already have bookings").click();
  await page.route("**/api/analyze", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          json: {
            kind: "mixed",
            fields: [
              {
                key: "departure",
                value: "2028-06-01",
                page: 1,
                evidence: "Depart 1 June 2028",
              },
              {
                key: "arrival",
                value: "2028-06-02",
                page: 1,
                evidence: "Arrive 2 June 2028",
              },
            ],
            warnings: [
              contextualWarnings.multiple_stays,
              unverifiedField("returnDate"),
            ],
            days: [],
          },
        })
      : route.continue(),
  );
  await page
    .getByLabel(/Paste booking text/)
    .fill(
      "Depart 1 June 2028. Arrive 2 June 2028. Nara Test Stay then Tokyo Test Stay. Depart Japan June 4.",
    );
  await button("Review with AI").click();
  await button("Review Depart Japan").click();
  await expect(field("Depart Japan")).toBeFocused();
  for (const [name, value] of [
    ["Depart Japan", "2028-06-04"],
    ["Check-in", "2028-06-02"],
    ["Checkout", "2028-06-03"],
    ["Accommodation", "Nara Test Stay"],
    ["Contact in Japan", "nara@example.org"],
    ["Check-in 2", "2028-06-03"],
    ["Checkout 2", "2028-06-04"],
    ["Accommodation 2", "Tokyo Test Stay"],
    ["Contact in Japan 2", "tokyo@example.org"],
  ])
    await field(name).fill(value);
  await page.getByLabel("I checked the details").check();
  await button("Confirm & continue").click();
  await expect(button("Open schedule")).toBeVisible();
  await button("Documents").click();
  await expect(button("Remove Pasted notes")).toBeVisible();
  await expect(
    page.getByText(
      /lists more than one stay|includes more than one hotel stay|Depart Japan could not be verified/,
    ),
  ).toHaveCount(0);
  expect(
    (await (await page.request.get("/api/workspace")).json()).trips[0]
      .additionalStays[0].hotel,
  ).toBe("Tokyo Test Stay");
});

test("a separate voucher in the same batch as a multi-hotel note stays attached to the first stay", async ({
  page,
}) => {
  const { button, field } = await register(page);
  await button("I already have bookings").click();
  await page.route("**/api/analyze", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    const voucher = req.postDataBuffer()!.includes("first.pdf");
    const values = voucher
      ? {
          checkIn: "2028-06-02",
          checkOut: "2028-06-03",
          hotel: "Example Nara Hotel",
          contact: "stay@example.org",
        }
      : { arrival: "2028-06-02", returnDate: "2028-06-05" };
    return route.fulfill({
      json: {
        kind: voucher ? "hotel" : "mixed",
        days: [],
        fields: Object.entries(values).map(([key, value]) => ({
          key,
          value,
          evidence: value,
          page: 1,
        })),
        warnings: voucher ? [] : [contextualWarnings.multiple_stays],
      },
    });
  });
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "first.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("Fictional first hotel voucher"),
    });
  await page
    .getByLabel(/Paste booking text/)
    .fill("June 2-5, 2028. Nara then Kyoto.");
  await button("Review with AI").click();
  await button("Review stays").click();
  await expect(
    page.getByRole("heading", { name: "Review your stays" }),
  ).toBeFocused();
  await expect(field("Accommodation")).toHaveValue("Example Nara Hotel");
  await expect(field("Contact in Japan")).toHaveValue("stay@example.org");
  await expect(field("Accommodation 2")).toHaveValue("");
});
