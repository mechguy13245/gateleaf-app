import { test, expect } from "@playwright/test";
import { confirmNewDelhiRoute } from "./scope";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import type { Reply } from "../../src/lib/types";

const live = process.env.GATELEAF_LIVE_AI === "1";
test(
  (live ? "real model" : "offline fixture") +
    " from evidence to reviewed exports, filing and follow-up",
  async ({ page }) => {
    if (!live) {
      const extracted = [
        {
          kind: "flight",
          values: {
            departure: "2027-01-11",
            arrival: "2027-01-12",
            returnDate: "2027-01-14",
          },
        },
        {
          kind: "hotel",
          values: {
            hotel: "Sample Lantern Hotel",
            contact: "desk@example.org",
            checkIn: "2027-01-12",
            checkOut: "2027-01-14",
          },
        },
        {
          kind: "schedule",
          values: { draftArrival: "2027-01-12", draftReturn: "2027-01-13" },
          days: [
            {
              date: "2027-01-12",
              activity: "Arrive Tokyo",
              contact: "",
              accommodation: "Sample Lantern Hotel",
            },
            {
              date: "2027-01-13",
              activity: "Depart Japan from Tokyo",
              contact: "",
              accommodation: "",
            },
          ],
        },
        {
          kind: "request",
          values: {
            deadline: "2027-01-05",
            request:
              "Please submit a revised Schedule of Stay by 5 January 2027.",
          },
        },
      ];
      await page.route("**/api/analyze", (route) => {
        if (route.request().method() === "GET") return route.continue();
        const source = extracted.shift()!;
        return route.fulfill({
          json: {
            kind: source.kind,
            days: source.days ?? [],
            warnings: [],
            fields: Object.entries(source.values).map(([key, value]) => ({
              key,
              value,
              evidence: value,
              page: 1,
            })),
          },
        });
      });
    }
    test.setTimeout(440_000);
    const user = "live_" + randomUUID().slice(0, 10);
    const pw = randomUUID();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    const current = async () =>
      ((await (await page.request.get("/api/workspace")).json()) as Reply)
        .trips[0];
    async function getFile(name: string) {
      const d = page.waitForEvent("download", { timeout: 16000 });
      await btn(name).click();
      return readFile(await (await d).path());
    }
    await page.goto("/");
    const config = await (await page.request.get("/api/analyze")).json();
    expect(config.provider).toBe(process.env.AI_PROVIDER || "bedrock");
    if (live) expect(config.configured).toBe(true);
    const notes = page.getByLabel(/Notes or document text/);
    await btn("Load sample files").click();
    await expect(notes).toHaveValue(/Schedule of Stay/);
    await btn("Sign in to review").click();
    await btn("New here? Create account").click();
    await field("Username").fill(user);
    await field("Password").fill(pw);
    await btn("Create account").click();
    const results: number[] = [];
    page.on("response", (r) => {
      if (r.url().endsWith("/api/analyze") && r.request().method() === "POST")
        results.push(r.status());
    });
    async function read(continuing = false) {
      await btn(continuing ? "Continue review" : "Review with AI").click();
      const reviewHeading = page.getByRole("heading", {
        name: "Confirm what we found",
        exact: true,
      });
      // Ignore only the framework's route announcer outside main; actual
      // reader and application errors remain part of the success assertion.
      const reviewErrors = page.getByRole("main").getByRole("alert");
      await expect(reviewHeading.or(reviewErrors).first()).toBeVisible({
        timeout: 310000,
      });
      await expect(reviewErrors).toHaveCount(0);
      await expect(reviewHeading).toBeVisible();
    }
    async function confirm() {
      await page.getByLabel("I checked the details").check();
      await btn("Confirm & continue").click();
    }
    await read(true);
    expect(results).toEqual([200, 200, 200]);
    await expect(field("Arrive in Japan")).toHaveValue("2027-01-12");
    await expect(field("Depart Japan")).toHaveValue("2027-01-14");
    await expect(field("Draft departure")).toHaveValue("2027-01-13");
    await expect(field("Contact in Japan")).toHaveValue("desk@example.org");
    await confirm();
    await btn("Review correction").click();
    if (!live) {
      await btn("Move departure plan to 14 Jan 2027").click();
      await expect(
        page.getByRole("textbox", {
          name: "Activity on 13 Jan 2027",
          exact: true,
        }),
      ).toHaveValue("");
      await expect(
        page.getByRole("textbox", {
          name: "Activity on 14 Jan 2027",
          exact: true,
        }),
      ).toHaveValue("Depart Japan from Tokyo");
    }
    await page.getByLabel("Activity on 13 Jan 2027").fill("Visit the museum");
    await page
      .getByLabel("Activity on 14 Jan 2027")
      .fill("Depart Japan from Tokyo");
    await btn("Apply to draft").click();
    await expect(field("Activity 2")).toHaveValue("Visit the museum");
    await expect(field("Activity 3")).toHaveValue("Depart Japan from Tokyo");
    await page.getByLabel("I reviewed the dates").check();
    expect(
      (await PDFDocument.load(await getFile("Download PDF"))).getPageCount(),
    ).toBe(1);
    expect((await getFile("Editable DOCX")).subarray(0, 2).toString()).toBe(
      "PK",
    );
    await btn("Travelers").click();
    await confirmNewDelhiRoute(page);
    await page.locator("select").selectOption("yes");
    await expect(
      page.getByRole("checkbox", { name: /Previous passports/ }),
    ).toBeVisible();
    await page.locator("select").selectOption("no");
    await expect(
      page.getByRole("checkbox", { name: /Previous passports/ }),
    ).toHaveCount(0);
    await page.getByRole("checkbox", { name: /^Current passport/ }).check();
    await expect(page.getByText(/1 of [0-9]+ checked/)).toBeVisible();
    expect(
      (
        await PDFDocument.load(
          await getFile("Download Traveler 1’s checklist (PDF)"),
        )
      ).getPageCount(),
    ).toBeGreaterThan(0);
    // Until something is recorded, After VFS is reached from Travelers.
    await btn("Applied? Record what you submitted").click();
    await btn("Record a submission").click();
    await page.getByLabel("I submitted this version").check();
    await btn("Save submitted copy").click();
    await expect(page.getByText("Copy 1", { exact: true })).toBeVisible();
    await btn("Schedule").click();
    await field("Activity 2").fill("Visit Ueno Park");
    await btn("Save schedule").click();
    await expect(
      page.getByText("Schedule saved · Saved to your private trip", {
        exact: true,
      }),
    ).toBeVisible();
    await page.reload();
    await btn("After VFS").click();
    const t = await current();
    expect(t.sources).toHaveLength(3);
    expect(t.days[1].activity).toBe("Visit Ueno Park");
    expect(t.filings[0].days[1].activity).toBe("Visit the museum");
    expect(t.lastPrint[1].activity).toBe("Visit the museum");
    expect(t.people[0].checked).toContain("passport");
    await btn("Import message").click();
    await notes.fill(
      "Visa application centre. Additional documents requested. Please submit a revised Schedule of Stay by 5 January 2027.",
    );
    await read();
    await expect(field("Requested by")).toHaveValue("2027-01-05");
    await confirm();
    await btn("Prepare response draft").click();
    await btn("Save response").click();
    await expect(btn("Save response")).toBeDisabled();
    expect((await getFile("Download text")).toString()).toMatch(
      /Schedule of Stay/i,
    );
    await page.getByLabel("I completed this follow-up").check();
    await expect(page.getByLabel("I completed this follow-up")).toBeEnabled();
    await expect(page.getByLabel("I completed this follow-up")).toBeChecked();
    expect((await current()).requestDone).toBe(true);
    expect(results).toEqual([200, 200, 200, 200]);
    expect(errors).toEqual([]);
    await page.locator(".account").click();
    await btn("Delete account").click();
    await field("Confirm password").fill(pw);
    await btn("Permanently delete account").click();
    await expect(btn("Sign in")).toBeVisible();
  },
);
