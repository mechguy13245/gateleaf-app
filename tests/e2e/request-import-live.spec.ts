import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Reply } from "../../src/lib/types";

const live = process.env.GATELEAF_LIVE_AI === "1";
const bank = "Please provide a bank statement by 22 December 2026.";
const correction =
  "Please submit a corrected Schedule of Stay and an updated return flight confirmation by 3 pm IST on 24 December 2026.";

test(
  (live ? "real model" : "deadline-only fixture") +
    " keeps a completed bank request separate from a new schedule and return flight request on Copy 1",
  async ({ page }) => {
    test.setTimeout(live ? 345_000 : 45_000);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    const follow = page.locator("#follow-up");
    const reply = follow.getByLabel("Your response");
    const done = follow.getByLabel("I completed this follow-up");
    const current = async () =>
      ((await (await page.request.get("/api/workspace")).json()) as Reply)
        .trips[0];
    const password = randomUUID();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    // Reproduce the partial extraction on every offline run. The live run
    // sends the same original message and lets the reader return either case.
    if (!live) {
      await page.route("**/api/analyze", (route) => {
        if (route.request().method() !== "POST") return route.continue();
        return route.fulfill({
          json: {
            kind: "request",
            days: [],
            warnings: ["The document request could not be verified."],
            fields: [
              {
                key: "deadline",
                value: "2026-12-24",
                evidence: "by 3 pm IST on 24 December 2026",
                page: 1,
              },
            ],
          },
        });
      });
    }

    await page.goto("/");
    await button("Sign in").click();
    await button("New here? Create account").click();
    await field("Username").fill("follow_" + randomUUID().slice(0, 10));
    await field("Password").fill(password);
    await button("Create account").click();
    await expect(page.locator(".account")).toBeVisible();
    await button("I already have bookings").click();
    await button("Enter manually").click();
    for (const [key, value] of [
      ["Depart India", "2027-01-11"],
      ["Arrive in Japan", "2027-01-12"],
      ["Depart Japan", "2027-01-13"],
      ["Check-in", "2027-01-12"],
      ["Checkout", "2027-01-13"],
      ["Accommodation", "Fictional Tokyo Inn"],
      ["Contact in Japan", "inn@example.org"],
    ]) {
      await field(key).fill(value);
    }
    await button("Check details").click();
    await button("Open schedule").click();
    await field("Activity 1").fill("Arrive in Tokyo");
    await field("Activity 2").fill("Depart Japan");
    await button("Save schedule").click();
    await expect(
      page.getByText("Schedule saved · Saved to your private trip", {
        exact: true,
      }),
    ).toBeVisible();
    // Until something is recorded, After VFS is reached from the schedule.
    await button("Record what you submitted").click();
    await button("Record a submission").click();
    await page.getByLabel("I submitted this version").check();
    await button("Save submitted copy").click();
    await expect(
      follow.getByLabel("Related submission").locator("option:checked"),
    ).toHaveText(/Copy 1/);

    await button("Edit request").click();
    await field("Document request").fill(bank);
    await field("Requested by").fill("2026-12-22");
    await button("Save request").click();
    await button("Prepare response draft").click();
    await expect(reply).toHaveValue(/bank statement/i);
    const bankReply = await reply.inputValue();
    await button("Save response").click();
    await done.check();
    await expect(follow.getByRole("status")).toContainText("Completed");
    await expect(follow).toContainText("Due 22 Dec 2026");
    const before = await current();
    const filingId = before.filings[0].id;
    expect(before.requestHistory).toEqual([
      expect.objectContaining({
        filingId,
        request: bank,
        deadline: "2026-12-22",
        done: true,
        completedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        text: bankReply,
      }),
    ]);

    await button("Import message").click();
    await page
      .getByLabel(/Paste booking text/)
      .fill(
        "Visa application centre. Additional documents requested. " +
          correction,
      );
    const analyzed = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/analyze") && r.request().method() === "POST",
      { timeout: live ? 310_000 : 7_000 },
    );
    await button("Review with AI").click();
    expect((await analyzed).status()).toBe(200);
    const review = page.getByRole("group", { name: "Check this request" });
    await expect(review).toContainText("Pasted notes · p. 1");
    await expect(review).toContainText(bank);
    await expect(review.getByLabel("Related submission")).toHaveValue(filingId);
    await expect(review.getByLabel("How should this be saved?")).toHaveValue(
      "new",
    );
    await expect(review.getByLabel("Requested by")).toHaveValue("2026-12-24");
    await expect(review.getByLabel("Time and time zone")).toHaveValue(
      "3 pm IST",
    );
    const request = review.getByLabel("Document request");
    const checked = page.getByLabel("I checked the details");
    const confirm = button("Confirm & continue");
    if (!live || !(await request.inputValue()).trim()) {
      await expect(request).toHaveValue("");
      await expect(review).toContainText("A date alone");
      await expect(checked).toBeDisabled();
      await expect(confirm).toBeDisabled();
      expect((await current()).facts).toEqual(before.facts);
      await request.fill(correction);
    }
    await expect(request).toHaveValue(/corrected Schedule of Stay/i);
    await expect(request).toHaveValue(/updated return flight confirmation/i);
    await expect(request).not.toHaveValue(/bank statement/i);
    await checked.check();
    await confirm.click();

    await expect(follow).toContainText("24 Dec 2026 3 pm IST");
    await expect(follow).toContainText(/corrected Schedule of Stay/i);
    await expect(follow).toContainText(/updated return flight confirmation/i);
    await expect(follow).not.toContainText(
      /bank statement|22 Dec 2026|paperwork changed/i,
    );
    await expect(reply).toHaveValue("");
    await expect(done).not.toBeChecked();
    await expect(button("Download text")).toBeDisabled();
    const imported = await current();
    expect(imported.requests).toEqual([
      expect.objectContaining({
        filingId,
        deadline: "2026-12-24",
        cutoff: "3 pm IST",
        request: expect.stringMatching(
          /corrected Schedule of Stay.*return flight confirmation/i,
        ),
      }),
    ]);
    expect(imported.response).toBe("");
    expect(imported.requestDone).toBe(false);
    expect(imported.requestHistory).toEqual(before.requestHistory);

    await button("Prepare response draft").click();
    await expect(reply).toHaveValue(/corrected Schedule of Stay/i);
    await expect(reply).toHaveValue(/updated return flight confirmation/i);
    await expect(reply).not.toHaveValue(
      /bank statement|financial records|22 December/i,
    );
    const newReply = await reply.inputValue();
    await button("Save response").click();
    await expect(button("Save response")).toBeDisabled();
    await expect(button("Download text")).toBeEnabled();
    await page.reload();
    await button("After VFS").click();
    await expect(reply).toHaveValue(newReply);
    await expect(follow).toContainText("24 Dec 2026 3 pm IST");
    const history = page
      .locator("aside details")
      .filter({ hasText: /Copy 1 · Completed/ });
    await history.locator("summary").click();
    await expect(history).toContainText("Due 22 Dec 2026");
    await expect(history).toContainText(bank);
    await expect(history).toContainText(bankReply);
    expect((await current()).requestHistory).toEqual(before.requestHistory);
    expect(errors).toEqual([]);

    await page.locator(".account").click();
    await button("Delete account").click();
    await field("Confirm password").fill(password);
    await button("Permanently delete account").click();
    await expect(button("Sign in")).toBeVisible();
  },
);
