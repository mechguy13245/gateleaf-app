import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { Reply } from "../../src/lib/types";

const live = process.env.GATELEAF_LIVE_AI === "1";
const tokyo = {
  hotel: "Sumire Tokyo Lodge",
  contact: "tokyo@example.org",
  checkIn: "2027-01-12",
  checkOut: "2027-01-14",
};
const kyoto = {
  hotel: "Bamboo Kyoto Inn",
  contact: "kyoto@example.org",
  checkIn: "2027-01-14",
  checkOut: "2027-01-16",
};
const flight = {
  departure: "2027-01-11",
  arrival: "2027-01-12",
  returnDate: "2027-01-16",
};

async function voucher(name: string, stay: typeof tokyo) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([500, 310]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const when = (iso: string) => iso.slice(-2) + " January 2027";
  const lines = [
    "Hotel reservation confirmation",
    "Property: " + stay.hotel,
    "Check in: " + when(stay.checkIn),
    "Check out: " + when(stay.checkOut),
    "Hotel contact: " + stay.contact,
  ];
  for (const [index, text] of lines.entries())
    page.drawText(text, {
      x: 24,
      y: 262 - index * 46,
      size: index ? 16 : 21,
      font,
    });
  page.drawText("Fictional test document - no travel value", {
    x: 24,
    y: 24,
    size: 12,
    font,
  });
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  };
}

test(
  (live ? "real model" : "offline fixture") +
    " maps reverse-order hotel PDFs to the correct nights and keeps the other voucher after deletion",
  async ({ page }) => {
    test.setTimeout(live ? 345000 : 45000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    const trip = async () =>
      ((await (await page.request.get("/api/workspace")).json()) as Reply)
        .trips[0];
    if (!live) {
      await page.route("**/api/analyze", (route) => {
        const request = route.request();
        if (request.method() === "GET") return route.continue();
        const content = request.postDataBuffer()!;
        const values = content.includes("kyoto.pdf")
          ? kyoto
          : content.includes("tokyo.pdf")
            ? tokyo
            : flight;
        return route.fulfill({
          json: {
            kind: values === flight ? "flight" : "hotel",
            days: [],
            warnings: [],
            fields: Object.entries(values).map(([key, value]) => ({
              key,
              value,
              evidence: value,
              page: 1,
            })),
          },
        });
      });
    }
    await page.goto("/");
    const username = "stay_" + randomUUID().slice(0, 10),
      password = randomUUID();
    await btn("Sign in").click();
    await btn("New here? Create account").click();
    await field("Username").fill(username);
    await field("Password").fill(password);
    await btn("Create account").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await btn("I already have bookings").click();
    await page
      .getByLabel("Travel documents")
      .setInputFiles([
        await voucher("kyoto.pdf", kyoto),
        await voucher("tokyo.pdf", tokyo),
      ]);
    await page
      .getByLabel(/Notes or document text/)
      .fill(
        "Confirmed flight itinerary\nDepart Delhi 11 January 2027 at 22:00\nArrive Tokyo 12 January 2027 at 08:30\nDepart Osaka 16 January 2027 at 10:00",
      );
    const results: number[] = [];
    page.on("response", (response) => {
      if (
        response.url().endsWith("/api/analyze") &&
        response.request().method() === "POST"
      )
        results.push(response.status());
    });
    await btn("Review with AI").click();
    const reviewHeading = page.getByRole("heading", {
      name: "Confirm what we found",
      exact: true,
    });
    // Next keeps an empty route-announcement alert outside the workspace.
    // The reader's inline errors and application save errors are inside main.
    const reviewErrors = page.getByRole("main").getByRole("alert");
    await expect(reviewHeading.or(reviewErrors).first()).toBeVisible({
      timeout: live ? 310_000 : 7000,
    });
    await expect(reviewErrors).toHaveCount(0);
    await expect(reviewHeading).toBeVisible();
    expect(results).toEqual([200, 200, 200]);
    await expect(page.getByText("Review your stays")).toBeVisible();
    await expect(field("Arrive in Japan")).toHaveValue(flight.arrival);
    await expect(field("Depart Japan")).toHaveValue(flight.returnDate);
    for (const stay of [kyoto, tokyo]) {
      const editor = page.locator("div:has(> div > label > input)").filter({
        has: page.locator("summary", {
          hasText: stay === kyoto ? "kyoto.pdf" : "tokyo.pdf",
        }),
      });
      await expect(editor.getByLabel(/^Accommodation/)).toHaveValue(stay.hotel);
      await expect(editor.getByLabel(/^Contact in Japan/)).toHaveValue(
        stay.contact,
      );
      await expect(editor.getByLabel(/^Check-in/)).toHaveValue(stay.checkIn);
      await expect(editor.getByLabel(/^Checkout/)).toHaveValue(stay.checkOut);
    }
    await expect(page.getByText("4 of 4 nights with one stay")).toBeVisible();
    await page.getByLabel("I checked the details").check();
    await btn("Confirm & continue").click();
    await expect(page.getByText("Every night has a stay")).toBeVisible();
    await btn("Open schedule").click();
    async function checkRows() {
      for (const [i, stay] of [
        tokyo,
        tokyo,
        kyoto,
        kyoto,
        undefined,
      ].entries()) {
        await expect(field("Date " + (i + 1))).toHaveValue(
          "2027-01-" + (12 + i),
        );
        await expect(field("Accommodation " + (i + 1))).toHaveValue(
          stay?.hotel ?? "",
        );
        await expect(field("Contact " + (i + 1))).toHaveValue(
          stay?.contact ?? "",
        );
      }
    }
    await checkRows();
    await page.reload();
    await btn("Schedule").click();
    await checkRows();
    const saved = await trip();
    expect(saved.sources).toHaveLength(3);
    expect(saved.facts).toMatchObject({ ...flight, ...tokyo });
    expect(saved.additionalStays).toHaveLength(1);
    expect(saved.additionalStays?.[0]).toMatchObject(kyoto);
    const kyotoId = saved.sources.find((s) => s.name === "kyoto.pdf")!.id;
    expect(saved.additionalStays?.[0]?.origins.hotel).toBe(kyotoId);

    // Removing the first chronological stay must promote the remaining
    // voucher without mutating the user's independent schedule entries.
    await btn("Documents").click();
    page.once("dialog", (dialog) => dialog.accept());
    const removed = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/workspace") && r.request().method() === "POST",
    );
    await btn("Remove tokyo.pdf").click();
    expect((await removed).status()).toBe(200);
    await page.reload();
    await expect(btn("Remove kyoto.pdf")).toBeVisible();
    await expect(btn("Remove tokyo.pdf")).toHaveCount(0);
    const remaining = await trip();
    expect(remaining.sources).toHaveLength(2);
    expect(remaining.facts).toMatchObject({ ...flight, ...kyoto });
    expect(remaining.origins.hotel).toBe(kyotoId);
    expect(remaining.additionalStays).toEqual([]);
    expect(remaining.days).toEqual(saved.days);
    await btn("Schedule").click();
    await checkRows();
    expect(errors).toEqual([]);
    await page.locator(".account").click();
    await btn("Delete account").click();
    await field("Confirm password").fill(password);
    await btn("Permanently delete account").click();
    await expect(btn("Sign in")).toBeVisible();
  },
);
