import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("analysis requires a signed-in owner, rejects malformed data and offers manual fallback", async ({
  page,
  baseURL,
}) => {
  const origin = String(baseURL);
  const make = () =>
    page.request.post("/api/analyze", {
      headers: { origin },
      multipart: { text: "Trip to Tokyo" },
    });
  expect((await make()).status()).toBe(401);
  await page.goto("/");
  const username = "guard-" + randomUUID().slice(0, 9),
    password = randomUUID();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "New here? Create account" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "I already have bookings", exact: true })
    .click();
  expect((await make()).status()).toBe(409);
  const headers = { origin, "X-Gateleaf-User": username };
  const malformed = await page.request.post("/api/analyze", {
    headers,
    multipart: {
      file: {
        name: "test.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("no file data"),
      },
    },
  });
  expect(malformed.status()).toBe(422);
  expect((await malformed.json()).error).toContain("PDF");
  const cross = await page.request.post("/api/analyze", {
    headers: { ...headers, origin: "https://elsewhere.invalid" },
    multipart: { text: "External submission" },
  });
  expect(cross.status()).toBe(403);
  await page.locator("input[type=file]").setInputFiles({
    name: "bad.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Sample"),
  });
  await expect(
    page.getByRole("status").filter({ hasText: "bad.txt" }),
  ).toContainText("Paste this file’s travel text");
  await page
    .getByLabel(/Notes or document text/)
    .fill("Passport number: Z0000000");
  await page.getByRole("button", { name: "Review with AI" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "These items weren’t reviewed yet" }),
  ).toContainText("redacted travel document");
  const workspace = await (await page.request.get("/api/workspace")).json();
  expect(JSON.stringify(workspace)).not.toContain("Z0000000");
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("Z0000000");
  await expect(page.locator("#document-notes-storage")).toContainText(
    "won’t be saved or restored after reload",
  );
  expect(
    workspace.trips.flatMap((trip: { sources: unknown[] }) => trip.sources),
  ).toEqual([]);
  expect(
    workspace.trips.every(
      (trip: { facts: object }) => !Object.keys(trip.facts).length,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Enter manually" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("conflicting newly supplied confirmations require a deliberate source choice", async ({
  page,
}) => {
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await btn("Sign in").click();
  await btn("New here? Create account").click();
  await page.getByLabel("Username").fill("test_" + randomUUID().slice(0, 9));
  await page.getByLabel("Password").fill(randomUUID());
  await btn("Create account").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await btn("I already have bookings").click();
  await page.route("**/api/analyze", (r) =>
    r.request().method() === "POST"
      ? r.fulfill({
          json: {
            kind: "flight",
            fields: ["2027-03-11", "2027-03-12"].map((value) => ({
              key: "arrival",
              value,
              page: 1,
              evidence: "Arrive Tokyo " + value,
            })),
            days: [],
            warnings: [],
          },
        })
      : r.continue(),
  );
  await page
    .getByLabel(/Notes or document text/)
    .fill("Two versions of one confirmation");
  await btn("Review with AI").click();
  await expect(page.getByLabel("I checked the details")).toBeDisabled();
  await page.getByText("Arrive Tokyo 2027-03-12").click();
  await page.getByLabel("I checked the details").check();
  await btn("Confirm & continue").click();
  await expect(btn("Open schedule")).toBeVisible();
  const ws = await (await page.request.get("/api/workspace")).json();
  expect(ws.trips[0].facts.arrival).toBe("2027-03-12");
});

test("a failed voucher can be retried without resending a successful ticket and notes", async ({
  page,
}) => {
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await btn("I already have bookings").click();
  await btn("Load sample files").click();
  await btn("Sign in to review").click();
  await btn("New here? Create account").click();
  await page.getByLabel("Username").fill("retry_" + randomUUID().slice(0, 9));
  await page.getByLabel("Password").fill(randomUUID());
  await btn("Create account").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const calls: string[] = [];
  await page.route("**/api/analyze", (r) => {
    if (r.request().method() !== "POST") return r.continue();
    const form = r.request().postDataBuffer()!.toString("latin1");
    const name = form.includes('filename="Example stay.png"')
      ? "voucher"
      : form.includes('filename="Example itinerary.pdf"')
        ? "ticket"
        : "notes";
    calls.push(name);
    if (name === "voucher" && calls.length === 2)
      return r.fulfill({ status: 503, json: { error: "Try again." } });
    const [key, value] =
      name === "ticket"
        ? ["arrival", "2027-01-12"]
        : name === "notes"
          ? ["draftReturn", "2027-01-14"]
          : ["hotel", "Sample Lantern Hotel"];
    return r.fulfill({
      json: {
        kind: "notes",
        warnings: [],
        days: [],
        fields: [{ key, value, evidence: value, page: 1 }],
      },
    });
  });
  await btn("Continue review").click();
  await page.getByLabel("I checked the details").check();
  await btn("Save and review remaining items").click();
  await expect(page.getByText(/Confirmed items saved/)).toBeVisible();
  await expect(page.getByLabel(/Notes or document text/)).toHaveValue("");
  await expect(btn("Remove Example stay.png")).toBeVisible();
  await btn("Review with AI").click();
  await page.getByLabel("I checked the details").check();
  await btn("Confirm & continue").click();
  await expect(btn("Open schedule")).toBeVisible();
  expect(calls).toEqual(["ticket", "voucher", "notes", "voucher"]);
  const ws = await (await page.request.get("/api/workspace")).json();
  expect(ws.trips[0].sources).toHaveLength(3);
});
