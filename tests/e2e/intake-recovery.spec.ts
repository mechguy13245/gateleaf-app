import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function documents(page: Page) {
  await page.goto("/");
  await button(page, "Review documents").click();
  await expect(page.getByLabel(/Notes or document text/)).toBeVisible();
}

test("mixed uploads keep the usable file and explain each rejected filename", async ({
  page,
}) => {
  await documents(page);
  await page.getByLabel("Travel documents").setInputFiles([
    {
      name: "stay.png",
      mimeType: "image/png",
      buffer: Buffer.from("synthetic image"),
    },
    {
      name: "planning-notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Help me plan Japan"),
    },
    { name: "empty.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) },
  ]);
  await expect(button(page, "Remove stay.png")).toBeVisible();
  const failures = page
    .getByRole("status")
    .filter({ hasText: "accepted files are still queued" });
  await expect(failures).toContainText("planning-notes.txt");
  await expect(failures).toContainText("Paste this file’s travel text");
  await expect(failures).toContainText("empty.pdf");
  await expect(failures).toContainText("This file is empty");
  await expect(button(page, "Sign in to review")).toBeEnabled();
  await expect(button(page, "Remove planning-notes.txt")).toHaveCount(0);
});

test("sign-in returns to a focused explicit review; failure and retry preserve the request", async ({
  page,
}) => {
  const submitted: string[] = [];
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const request = route.request();
    const body = new Response(new Uint8Array(request.postDataBuffer()!), {
      headers: { "content-type": request.headers()["content-type"] },
    });
    submitted.push(String((await body.formData()).get("text")));
    await route.fulfill({
      status: 422,
      json: { error: "The arrival date needs a clearer source." },
    });
  });
  await documents(page);
  const prompt =
    "Arrive in Japan 12 January 2027. Depart Japan 13 January 2027.";
  const notes = page.getByLabel(/Notes or document text/);
  await notes.fill(prompt);
  await button(page, "Sign in to review").click();
  await page
    .getByLabel("Username", { exact: true })
    .fill("intake_" + randomUUID().slice(0, 8));
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await button(page, "Create account").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Continue review")).toBeFocused();
  await expect(notes).toHaveValue(prompt);
  expect(submitted).toEqual([]);
  await page.reload();
  await expect(notes).toHaveValue(prompt);
  await expect(button(page, "Continue review")).toBeFocused();
  expect(submitted).toEqual([]);
  await button(page, "Continue review").click();
  const failure = page
    .getByRole("alert")
    .filter({ hasText: "These items weren’t reviewed yet" });
  await expect(failure).toContainText(
    "Pasted notes — The arrival date needs a clearer source.",
  );
  await expect(failure).toBeFocused();
  await expect(notes).toHaveValue(prompt);
  await expect(
    failure.getByRole("button", { name: "Continue manually", exact: true }),
  ).toBeVisible();
  await expect(
    failure.getByRole("button", { name: "Start planning", exact: true }),
  ).toBeVisible();
  await failure
    .getByRole("button", { name: "Retry review", exact: true })
    .click();
  await expect(failure).toBeVisible();
  await expect.poll(() => submitted.length).toBe(2);
  expect(submitted).toEqual([prompt, prompt]);
});

test("unknown manual details offer planning with the original request and never call the evidence reader", async ({
  page,
}) => {
  let submissions = 0;
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submissions++;
    await route.fulfill({
      status: 422,
      json: { error: "This request should use planning." },
    });
  });
  await documents(page);
  const prompt = "Help me plan a journey to Japan. I don’t know my dates yet.";
  await page.getByLabel(/Notes or document text/).fill(prompt);
  await button(page, "Enter manually").click();
  await expect(
    page.getByRole("dialog", { name: "Travel details" }),
  ).toBeVisible();
  await button(page, "Plan without dates").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByLabel("What would you like to do in Japan?", { exact: true }),
  ).toHaveValue(prompt);
  expect(submissions).toBe(0);
  await expect(
    page.getByText("Enter at least one detail.", { exact: true }),
  ).toHaveCount(0);
});

test("a planning prompt in document notes routes away from extraction before sign-in", async ({
  page,
}) => {
  let submissions = 0;
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submissions++;
    await route.fulfill({
      status: 422,
      json: { error: "Unexpected evidence request." },
    });
  });
  await documents(page);
  const prompt = "Can you help me plan a journey to Japan without bookings?";
  await page.getByLabel(/Notes or document text/).fill(prompt);
  await button(page, "Start planning").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByLabel("What would you like to do in Japan?", { exact: true }),
  ).toHaveValue(prompt);
  expect(submissions).toBe(0);
});

async function createAccount(page: Page, recovery = false) {
  // An explicit sign-in opens on the sign-in form; other prompts start with
  // account creation (GL-043).
  const signup = button(page, "New here? Create account");
  if (await signup.isVisible()) await signup.click();
  await page
    .getByLabel("Username", { exact: true })
    .fill("draft_" + randomUUID().slice(0, 8));
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  if (recovery)
    await page
      .getByLabel("Show my one-time recovery code after sign-up")
      .check();
  await button(page, "Create account").click();
  if (recovery) {
    await expect(page.getByLabel("New recovery code")).toHaveValue(/\S+/);
    await button(page, "Done").click();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("signed-in unconfirmed notes reload from saved draft while raw files are never restored", async ({
  page,
}) => {
  let submissions = 0;
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submissions++;
    await route.fulfill({
      status: 422,
      json: { error: "Unexpected automatic review." },
    });
  });
  await documents(page);
  await button(page, "Sign in").click();
  await createAccount(page);
  const note = "Arrive Tokyo 14 June 2027. Hotel not chosen yet.";
  await page.getByLabel(/Notes or document text/).fill(note);
  await page.getByLabel("Travel documents").setInputFiles({
    name: "do-not-store-this.png",
    mimeType: "image/png",
    buffer: Buffer.from("raw-file-sentinel"),
  });
  await expect(button(page, "Remove do-not-store-this.png")).toBeVisible();
  await expect
    .poll(async () => {
      const workspace = await (await page.request.get("/api/workspace")).json();
      return workspace.trips.find(
        (trip: { intake?: { notes: string } }) => trip.intake?.notes === note,
      )?.intake?.notes;
    })
    .toBe(note);
  const persisted = await page.evaluate(() => JSON.stringify(sessionStorage));
  expect(persisted).not.toContain("do-not-store-this.png");
  expect(persisted).not.toContain("raw-file-sentinel");
  await page.reload();
  await expect(page.getByLabel(/Notes or document text/)).toHaveValue(note);
  await expect(button(page, "Remove do-not-store-this.png")).toHaveCount(0);
  await expect(
    page.getByText(/Selected files must be chosen again after reload/),
  ).toBeVisible();
  await button(page, "Enter manually").click();
  await button(page, "Plan without dates").click();
  await expect(
    page.getByLabel("What would you like to do in Japan?", { exact: true }),
  ).toHaveValue(note);
  expect(submissions).toBe(0);
});

test("a file-only review survives sign-in and reload as an explicit reselection action", async ({
  page,
}) => {
  let submissions = 0;
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submissions++;
    await route.fulfill({
      status: 422,
      json: { error: "Unexpected automatic upload." },
    });
  });
  await documents(page);
  await page.getByLabel("Travel documents").setInputFiles({
    name: "reselect-stay.png",
    mimeType: "image/png",
    buffer: Buffer.from("synthetic file"),
  });
  await button(page, "Sign in to review").click();
  await createAccount(page, true);
  await expect(button(page, "Continue review")).toBeFocused();
  await page.reload();
  await expect(button(page, "Choose files to continue review")).toBeFocused();
  await expect(
    page.getByRole("status").filter({ hasText: "Signed in — continue review" }),
  ).toContainText("reselect any missing files");
  await expect(button(page, "Remove reselect-stay.png")).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Choose files to continue review").click();
  await (
    await chooser
  ).setFiles({
    name: "reselect-stay.png",
    mimeType: "image/png",
    buffer: Buffer.from("synthetic file"),
  });
  await expect(button(page, "Continue review")).toBeVisible();
  expect(submissions).toBe(0);
});
