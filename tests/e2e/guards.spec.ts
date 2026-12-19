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
  await expect(page.locator(".problem")).toContainText("Choose a PDF");
  await page.locator("textarea").fill("Passport number: Z0000000");
  await page.getByRole("button", { name: "Review with AI" }).click();
  await expect(page.locator(".problem")).toContainText(
    "redacted travel document",
  );
  expect(
    (await (await page.request.get("/api/workspace")).json()).trips,
  ).toHaveLength(0);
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
  await page.locator("textarea").fill("Two versions of one confirmation");
  await btn("Review with AI").click();
  await expect(page.getByLabel("I checked the details")).toBeDisabled();
  await page.getByText("Arrive Tokyo 2027-03-12").click();
  await page.getByLabel("I checked the details").check();
  await btn("Confirm & continue").click();
  await expect(btn("Open schedule")).toBeVisible();
  const ws = await (await page.request.get("/api/workspace")).json();
  expect(ws.trips[0].facts.arrival).toBe("2027-03-12");
});
