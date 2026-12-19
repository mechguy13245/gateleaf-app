import { expect, test, type Dialog, type Page } from "@playwright/test";
import { confirmNewDelhiRoute, openMyTrips } from "./scope";

// Each pair combines two different traveler decisions, in a fresh browser context.
// Mobile and desktop sizes vary separately and do not contribute extra cases.
test.describe.configure({ mode: "parallel" });
function controls(page: Page) {
  return {
    button: (name: string) => page.getByRole("button", { name, exact: true }),
    field: (name: string) => page.getByLabel(name, { exact: true }),
    box: (name: RegExp) => page.getByRole("checkbox", { name }),
  };
}
let count = 0;
function journey(name: string, run: (page: Page) => Promise<void>) {
  const width = [320, 390, 768, 1024, 1440][count++ % 5];
  test(name, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 840 });
    const start = Date.now();
    await page.goto("/");
    await expect(controls(page).button("Plan my trip")).toBeVisible();
    await run(page);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
    info.annotations.push({
      type: "synthetic-duration-ms",
      description: String(Date.now() - start),
    });
  });
}

const profiles = [
  ["first passport", "no", "Yes", null, /^Income tax return/],
  ["second passport", "yes", "Not sure", null, /^Previous passports/],
  [
    "student without ITR",
    "no",
    "No ITR",
    /student using the standard/i,
    /^Student consent/,
  ],
  [
    "parent with dependent",
    "yes",
    "No ITR",
    /^A dependent/,
    /^Proof of relationship/,
  ],
  [
    "career break",
    "no",
    "Not sure",
    /explain a special circumstance/,
    /^Covering letter/,
  ],
] as const;
for (const [profile, passport, tax, qualifier, item] of profiles)
  for (const next of [
    "switch traveler",
    "revisit scope",
    "correct answer",
    "print checklist",
    "reject duplicate",
  ]) {
    journey("Checklist / " + profile + " / " + next, async (page) => {
      const { button, box } = controls(page);
      await button("I already have bookings").click();
      await button("Travelers").click();
      await confirmNewDelhiRoute(page);
      const history = page.getByRole("combobox", { name: /previous passport/ });
      await history.selectOption(passport);
      await button(tax).click();
      if (qualifier) await box(qualifier).check();
      await box(item).check();
      await box(/^Current passport/).check();
      if (next === "switch traveler" || next === "reject duplicate") {
        await button("Add traveler").click();
        const alias = page.getByLabel("Traveler name or alias");
        if (next === "reject duplicate") {
          await alias.fill("  TRAVELER    1  ");
          await button("Save traveler").click();
          await expect(
            page.getByRole("dialog").getByRole("alert"),
          ).toContainText("already in use");
        }
        await alias.fill("Isha");
        await button("Save traveler").click();
        await expect(
          page.getByRole("combobox", { name: /does Isha live in/ }),
        ).toHaveValue("");
        await confirmNewDelhiRoute(page);
        await expect(box(/^Current passport/)).not.toBeChecked();
        await button("Traveler 1").click();
      } else if (next === "revisit scope") {
        const holiday = (choice: "Yes" | "No") =>
          page
            .getByRole("group", { name: /for a holiday/ })
            .getByRole("button", { name: choice, exact: true });
        await button("Change answers").click();
        await holiday("No").click();
        await expect(
          button("Download Traveler 1’s checklist (PDF)"),
        ).toHaveCount(0);
        await button("Documents").click();
        await button("Travelers").click();
        await expect(holiday("No")).toHaveAttribute("aria-pressed", "true");
        await holiday("Yes").click();
        await expect(
          page.getByText("Applying through VFS New Delhi"),
        ).toBeVisible();
      } else if (next === "correct answer") {
        if (qualifier) {
          await box(qualifier).uncheck();
          await expect(box(item)).toHaveCount(0);
          await box(qualifier).check();
        } else if (passport === "yes") {
          await history.selectOption("no");
          await expect(box(item)).toHaveCount(0);
          await history.selectOption(passport);
        } else {
          await button("No ITR").click();
          await expect(box(/^Six months of bank statements/)).toBeVisible();
          await button(tax).click();
        }
        await expect(box(item)).not.toBeChecked();
        await box(item).check();
      } else {
        const download = page.waitForEvent("download");
        await button("Download Traveler 1’s checklist (PDF)").click();
        const file = await download;
        expect(file.suggestedFilename()).toBe(
          "Gateleaf-checklist-Traveler-1.pdf",
        );
        expect(await file.failure()).toBeNull();
      }
      await expect(history).toHaveValue(passport);
      await expect(button(tax)).toHaveAttribute("aria-pressed", "true");
      await expect(box(item)).toBeChecked();
      await expect(box(/^Current passport/)).toBeChecked();
    });
  }
const calendars = [
  ["leap day", "2028-02-27", "2028-02-29", "2028-03-02"],
  ["year change", "2027-12-30", "2028-01-01", "2028-01-03"],
  ["short February", "2027-02-26", "2027-03-01", "2027-03-06"],
  ["month end", "2027-04-27", "2027-04-30", "2027-05-02"],
  ["one night in Osaka", "2027-09-08", "2027-09-15", "2027-09-16"],
] as const;
const offset = (day: string, n: number) =>
  new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
for (const [period, first, move, last] of calendars)
  for (const shape of [
    "late checkout",
    "night gap",
    "reversed vouchers",
    "new property",
    "replacement contact",
  ]) {
    journey("Stays / " + period + " / " + shape, async (page) => {
      const { button, field } = controls(page);
      await button("I already have bookings").click();
      await button("Enter manually").click();
      await field("Depart India").fill(offset(first, -1));
      await field("Arrive in Japan").fill(first);
      await field("Depart Japan").fill(last);
      const stays = [
        {
          name: "Paper House, Tokyo",
          address: "tokyo@example.org",
          start: first,
          end: move,
        },
        {
          name: "Sea Inn, Osaka",
          address: "osaka@example.org",
          start: move,
          end: last,
        },
      ];
      const reversed = shape === "reversed vouchers";
      for (const [i, stay] of (reversed
        ? [...stays].reverse()
        : stays
      ).entries()) {
        const suffix = i ? " 2" : "";
        if (i) await button("Add another stay").click();
        await field("Check-in" + suffix).fill(stay.start);
        await field("Checkout" + suffix).fill(stay.end);
        await field("Accommodation" + suffix).fill(stay.name);
        await field("Contact in Japan" + suffix).fill(stay.address);
      }
      const change = field("Checkout");
      if (shape === "late checkout" || shape === "night gap") {
        const late = shape === "late checkout";
        await change.fill(offset(move, late ? 1 : -1));
        await expect(
          page.getByText(late ? /^Overlapping stays/ : /^Missing stay/),
        ).toBeVisible();
        await change.fill(move);
      } else if (shape === "new property") {
        await button("Remove stay 2").click();
        await expect(page.getByText(/^Missing stay/)).toBeVisible();
        await button("Add another stay").click();
        await expect(field("Check-in 2")).toHaveValue(move);
        await field("Checkout 2").fill(last);
        stays[1].name = "River Lodge";
        stays[1].address = "river@example.org";
        await field("Accommodation 2").fill(stays[1].name);
        await field("Contact in Japan 2").fill(stays[1].address);
      } else if (shape === "replacement contact") {
        stays[0].address = "night-desk@example.org";
        await field("Contact in Japan").fill(stays[0].address);
      }
      await button("Check details").click();
      await expect(
        page.getByText("Every night has a stay", { exact: true }),
      ).toBeVisible();
      await button("Open schedule").click();
      await button("First incomplete day").click();
      await expect(field("Activity 1")).toBeFocused();
      for (let n = 0; offset(first, n) <= last; n++) {
        const date = offset(first, n);
        const stay = date === last ? null : stays[date < move ? 0 : 1];
        await expect(field("Date " + (n + 1))).toHaveValue(date);
        await expect(field("Accommodation " + (n + 1))).toHaveValue(
          stay?.name ?? "",
        );
        await expect(field("Contact " + (n + 1))).toHaveValue(
          stay?.address ?? "",
        );
      }
    });
  }

const plans = [
  ["shift first morning", ["Airport express to Shinjuku", "", "", ""]],
  ["change day trip", ["", "Day trip to Nikko", "", ""]],
  ["keep blank transfer", ["Arrive by train", "", "Explore Yanaka", ""]],
  ["amend departure", ["", "", "", "Depart Japan via Narita"]],
  [
    "full replacement",
    [
      "Arrive in Japan",
      "Kamakura temples",
      "Meet guide at Ueno",
      "Depart Japan",
    ],
  ],
] as const;
for (const [purpose, lines] of plans)
  for (const choice of [
    "accept",
    "cancel",
    "reset consent",
    "too many lines",
    "oversize line",
  ]) {
    journey("Plans / " + purpose + " / " + choice, async (page) => {
      const { button, field, box } = controls(page);
      await openMyTrips(page);
      await button("Explore example trip").click();
      await button("Schedule").click();
      const activities = [1, 2, 3, 4].map((n) => field("Activity " + n));
      const old = await Promise.all(activities.map((f) => f.inputValue()));
      await button("Paste daily plans").click();
      const input = page.getByLabel("Daily activities");
      const apply = page.getByRole("button", { name: /^Apply \d+ activ/ });
      const replace = box(/^Replace existing/);
      const draft = lines.join("\n");
      await input.fill(draft);
      await expect(apply).toBeDisabled();
      await replace.check();
      await expect(apply).toBeEnabled();
      if (choice === "cancel") {
        await button("Close").click();
      } else {
        if (choice !== "accept") {
          await input.fill(
            choice === "reset consent"
              ? draft + " "
              : choice === "too many lines"
                ? draft + "\nExtra date"
                : draft + "a".repeat(501),
          );
          await expect(replace).not.toBeChecked();
          await expect(apply).toBeDisabled();
          if (choice !== "reset consent") {
            await replace.check();
            await expect(apply).toBeDisabled();
          }
          await input.fill(draft);
          await replace.check();
        }
        await apply.click();
      }
      await button("Save schedule").click();
      await button("After VFS").click();
      await button("Schedule").click();
      for (const [i, f] of activities.entries())
        await expect(f).toHaveValue(
          choice === "cancel" ? old[i] : lines[i] || old[i],
        );
    });
  }

const amendments = [
  ["change visit", "Activity 2", "Tour local gardens"],
  ["move hotel", "Accommodation 1", "River walk hostel"],
  ["update number", "Contact 2", "+81 3 1234 9999"],
  ["change airport", "Activity 4", "Fly home from Haneda"],
  ["clear a night", "Accommodation 2", ""],
] as const;
for (const [purpose, label, value] of amendments)
  for (const task of [
    "revise request",
    "reopen reply",
    "download earlier copy",
    "switch applicant",
    "add follow-up",
  ]) {
    journey("Filing / " + purpose + " / " + task, async (page) => {
      const { field, button } = controls(page);
      await openMyTrips(page);
      await button("Explore example trip").click();
      await button("After VFS").click();
      const reply = page.getByLabel("Your response");
      await button("Follow up for Dev · Copy 1").click();
      await button("Prepare response draft").click();
      await expect(reply).toHaveValue(/14 Jan 2027.*15 Jan 2027/);
      await reply.fill("Please confirm how I can correct my earlier filing.");
      await button("Save response").click();
      await page.getByLabel("I completed this follow-up").check();
      await button("Schedule").click();
      await field(label).fill(value);
      await button("Save schedule").click();
      await button("After VFS").click();
      await expect(button("Download text")).toBeDisabled();
      await expect(page.getByLabel("I completed this follow-up")).toBeChecked();
      await expect(
        page.getByText(/Your previous completion stays on record/),
      ).toBeVisible();
      const previous = page.getByRole("article").filter({ hasText: "Dev" });
      await previous
        .locator("summary", { hasText: "View submitted copy" })
        .click();
      const submitted = previous
        .locator("details")
        .filter({ hasText: "View submitted copy" });
      await expect(submitted).toContainText("Depart Tokyo for Delhi");
      if (value) await expect(submitted).not.toContainText(value);
      else await expect(submitted).toContainText("Mori House");
      if (task === "download earlier copy") {
        const download = page.waitForEvent("download");
        await button("Download recorded schedule").click();
        expect((await download).suggestedFilename()).toBe(
          "Recorded-schedule-1.pdf",
        );
      } else if (task === "switch applicant") {
        await button("Record a submission").click();
        const form = page.getByRole("dialog");
        await form
          .getByRole("combobox", { name: "Traveler", exact: true })
          .selectOption({ label: "Meera" });
        await form.getByLabel("I submitted this version").check();
        await button("Save submitted copy").click();
        await button("Follow up for Meera · Copy 2").click();
        await expect(reply).toHaveValue("");
        await button("Follow up for Dev · Copy 1").click();
        await expect(reply).toHaveValue(/correct my earlier filing/);
      } else {
        if (task === "reopen reply") {
          await reply.fill("I have reviewed my revised itinerary.");
        } else {
          await button("Edit request").click();
          await field("Document request").fill(
            "Please send a revised schedule of stay.",
          );
          if (task === "revise request")
            await field("Requested by").fill("2020-05-01");
          await button("Save request").click();
          await expect(
            page
              .getByText(
                task === "revise request"
                  ? /Date passed/
                  : /No deadline recorded/,
              )
              .first(),
          ).toBeVisible();
          // Only approve the replacement the traveler just requested.
          const replace = (dialog: Dialog) =>
            /Replace this response with a fresh draft/.test(dialog.message())
              ? dialog.accept()
              : dialog.dismiss();
          page.on("dialog", replace);
          try {
            await button("Prepare response draft").click();
          } finally {
            page.off("dialog", replace);
          }
          await expect(reply).toHaveValue(
            /Please send a revised schedule of stay/,
          );
        }
        await button("Save response").click();
        await expect(button("Download text")).toBeEnabled();
        await expect(
          page.getByLabel("I completed this follow-up"),
        ).not.toBeChecked();
      }
      await button("Schedule").click();
      await expect(field(label)).toHaveValue(value);
    });
  }
if (count !== 100) throw Error("The traveler journey matrix changed.");
