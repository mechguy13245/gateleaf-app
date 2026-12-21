import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { openMyTrips } from "./scope";
import type { PlanningContext } from "../../src/lib/planning";

const prompt = "Help me plan a journey to Japan.";
const emptyContext: PlanningContext = {
  timing: "",
  duration: "",
  party: "",
  departure: "",
  interests: "",
  budget: "",
  pace: "",
};
const flexibleContext: PlanningContext = {
  ...emptyContext,
  timing: "Flexible",
  duration: "2 days",
  party: "Solo",
};
const detailedPrompt =
  "Plan two days in Japan in April 2027 with my partner, starting from Pune. We like food and quiet gardens, a comfortable budget and a relaxed pace.";
const detailedContext: PlanningContext = {
  timing: "April 2027",
  duration: "2 days",
  party: "Partner",
  departure: "Pune",
  interests: "Food and quiet gardens",
  budget: "Comfortable",
  pace: "Relaxed",
};
const outline = {
  title: "A relaxed first visit to Japan",
  summary: "Start with Tokyo and leave time to explore at your own pace.",
  assumptions: [
    "Dates remain flexible. This route is a suggestion, not a booking.",
  ],
  days: [
    { day: 1, place: "Tokyo", activity: "Explore Asakusa and the riverside." },
    { day: 2, place: "Tokyo", activity: "Spend time in Ueno Park." },
  ],
  questions: [
    "Would you like more time for museums or neighborhoods?",
    "What do you enjoy doing?",
  ],
};
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) =>
  planner(page).getByRole("heading", { name, exact: true });
const planner = (page: Page) =>
  page.getByRole("region", { name: "Plan your Japan trip", exact: true });
const requestInput = (page: Page) =>
  page.getByLabel("What would you like to do in Japan?");
const review = (page: Page) =>
  page.getByRole("region", {
    name: "Your Japan trip, in a few words",
    exact: true,
  });

function gate() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

async function mockPlan(
  page: Page,
  options: { fail?: "brief" | "plan"; context?: PlanningContext } = {},
) {
  const submitted: Record<string, unknown>[] = [];
  let failed = false;
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    const body = route.request().postDataJSON();
    submitted.push(body);
    if (!failed && options.fail === body.mode) {
      failed = true;
      return route.fulfill({
        status: 503,
        json: {
          error:
            "The planner is busy. Your request is still here; try again shortly.",
        },
      });
    }
    await route.fulfill({
      json:
        body.mode === "brief"
          ? { brief: { context: options.context ?? emptyContext } }
          : { plan: outline },
    });
  });
  return submitted;
}

async function beginBrief(page: Page, text = prompt) {
  await requestInput(page).fill(text);
  await btn(page, "Plan my trip").click();
}

async function answerFlexibleBrief(page: Page) {
  await expect(heading(page, "When are you thinking of going?")).toBeVisible();
  await btn(page, "My dates are flexible").click();
  await btn(page, "Continue").click();
  await expect(
    heading(page, "How much time do you have in Japan?"),
  ).toBeVisible();
  await btn(page, "Another length").click();
  await page.getByLabel("Days in Japan", { exact: true }).fill("2");
  await btn(page, "Continue").click();
  await expect(heading(page, "Who are you going with?")).toBeVisible();
  await btn(page, "Solo").click();
  await btn(page, "Continue").click();
  await expect(review(page)).toBeVisible();
}

async function finishFlexiblePlan(page: Page) {
  await answerFlexibleBrief(page);
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
}

for (const width of [320, 375, 1280])
  test(
    "a vague guest prompt asks for context before planning without uploads at " +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const submitted = await mockPlan(page);
      let evidence = 0;
      page.on("request", (req) => {
        if (req.url().endsWith("/api/analyze") && req.method() === "POST")
          evidence++;
      });
      await page.goto("/");
      await expect(requestInput(page)).toBeVisible();
      const box = await btn(page, "Plan my trip").boundingBox();
      expect(box!.y + box!.height).toBeLessThan(812);
      await beginBrief(page);
      await expect(
        heading(page, "When are you thinking of going?"),
      ).toBeFocused();
      await expect(heading(page, outline.title)).toHaveCount(0);
      expect(submitted).toEqual([{ mode: "brief", prompt }]);
      await answerFlexibleBrief(page);
      await expect(review(page)).toContainText("Flexible");
      await expect(review(page)).toContainText("2 days");
      await expect(review(page)).toContainText("Solo");
      expect(submitted).toHaveLength(1);
      await btn(page, "Build my Japan plan").click();
      await expect(
        page.getByRole("heading", { name: outline.title, level: 2 }),
      ).toBeVisible();
      await expect(
        page.getByText(outline.questions[0], { exact: true }),
      ).toBeHidden();
      await planner(page)
        .locator("summary")
        .filter({ hasText: "Details" })
        .click();
      await expect(
        page.getByText(outline.questions[0], { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Day 1 · Tokyo", { exact: true }),
      ).toBeVisible();
      await expect(btn(page, "Sign in")).toBeVisible();
      expect(submitted).toEqual([
        { mode: "brief", prompt },
        { mode: "plan", prompt, context: flexibleContext },
      ]);
      expect(evidence).toBe(0);
      expect(
        await page.evaluate(() => document.body.scrollWidth),
      ).toBeLessThanOrEqual(width);
      page.on("dialog", (d) => d.accept());
      await page.reload();
      await expect(requestInput(page)).toHaveValue(prompt);
      await expect(
        page.getByRole("heading", { name: outline.title, level: 2 }),
      ).toBeVisible();
      expect(submitted).toHaveLength(2);
    },
  );

test("a failed first request is retained and explicitly retried before questions", async ({
  page,
}) => {
  const submitted = await mockPlan(page, { fail: "brief" });
  await page.goto("/");
  await beginBrief(page);
  await expect(planner(page).getByRole("alert")).toContainText(
    "planner is busy",
  );
  await expect(requestInput(page)).toHaveValue(prompt);
  await btn(page, "Try planning again").click();
  await expect(heading(page, "When are you thinking of going?")).toBeVisible();
  expect(submitted).toEqual([
    { mode: "brief", prompt },
    { mode: "brief", prompt },
  ]);
  await finishFlexiblePlan(page);
  expect(submitted[2]).toEqual({
    mode: "plan",
    prompt,
    context: flexibleContext,
  });
});

test("a failed itinerary retries the reviewed context without repeating questions", async ({
  page,
}) => {
  const submitted = await mockPlan(page, { fail: "plan" });
  await page.goto("/");
  await beginBrief(page);
  await answerFlexibleBrief(page);
  await btn(page, "Build my Japan plan").click();
  await expect(planner(page).getByRole("alert")).toContainText(
    "planner is busy",
  );
  await expect(planner(page)).toContainText(prompt);
  await expect(review(page)).toContainText("2 days");
  await btn(page, "Try planning again").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted).toEqual([
    { mode: "brief", prompt },
    { mode: "plan", prompt, context: flexibleContext },
    { mode: "plan", prompt, context: flexibleContext },
  ]);
});

test("refinement uses the visible outline; downloads and schedules remain provisional", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await beginBrief(page);
  await finishFlexiblePlan(page);
  await page
    .getByLabel(/Your answers or changes/)
    .fill("Keep day 1 and make day 2 quieter. Dates unknown.");
  await btn(page, "Update my plan").click();
  await expect.poll(() => submitted.length).toBe(3);
  expect(submitted[2].mode).toBe("plan");
  expect(submitted[2].previousPlan).toEqual(outline);
  expect(submitted[2].context).toEqual(flexibleContext);
  expect(submitted[2].prompt).toContain("Dates unknown");
  await expect(page.getByLabel(/Your answers or changes/)).toHaveValue("");
  await expect(btn(page, "Update my plan")).toBeDisabled();
  await expect(btn(page, "Edit request")).toBeEnabled();
  // The designed PDF replaced the .txt download (GL-051); plan-share.spec.ts
  // and tests/plan-share.test.ts check its contents.
  const downloadPending = page.waitForEvent("download");
  await btn(page, "Download PDF").click();
  const download = await downloadPending;
  expect(download.suggestedFilename()).toBe(
    "Japan-trip-plan-A-relaxed-first-visit-to-Japan.pdf",
  );
  const contents = await readFile((await download.path())!);
  expect(contents.subarray(0, 5).toString()).toBe("%PDF-");
  await page.getByLabel(/Proposed arrival in Japan/).fill("2027-01-11");
  await btn(page, "Use these ideas in my schedule").click();
  await expect(page.getByLabel("Date 1", { exact: true })).toHaveValue(
    "2027-01-11",
  );
  await expect(page.getByLabel("Activity 1", { exact: true })).toHaveValue(
    "Tokyo — Explore Asakusa and the riverside.",
  );
  await expect(page.getByLabel("Accommodation 1", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "This tab only" }),
  ).toBeVisible();
});

test("reworking a refined request retains its previously supplied trip context", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await beginBrief(page);
  await finishFlexiblePlan(page);
  await page.getByLabel(/Your answers or changes/).fill("Tokyo only, please.");
  await btn(page, "Update my plan").click();
  await expect(btn(page, "Edit request")).toBeEnabled();
  await expect(requestInput(page)).toHaveValue(
    `${prompt}\n\nTokyo only, please.`,
  );
  await expect(planner(page)).not.toContainText("My preferences");
  await btn(page, "Edit request").click();
  await btn(page, "Rework my plan").click();
  await expect(review(page)).toBeVisible();
  await expect(review(page)).toContainText("Flexible");
  await expect(review(page)).toContainText("2 days");
  await expect(review(page)).toContainText("Solo");
  await expect(heading(page, "When are you thinking of going?")).toHaveCount(0);
  await expect(
    heading(page, "How much time do you have in Japan?"),
  ).toHaveCount(0);
  await expect(heading(page, "Who are you going with?")).toHaveCount(0);
  expect(submitted).toHaveLength(4);
  expect(submitted[2]).toMatchObject({
    mode: "plan",
    context: flexibleContext,
    previousPlan: outline,
  });
  expect(submitted[3]).toEqual({
    mode: "brief",
    prompt: "Japan trip changes:\nTokyo only, please.",
  });
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  await expect(btn(page, "Edit request")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(submitted[4]).toEqual({
    mode: "plan",
    prompt: submitted[2].prompt,
    context: flexibleContext,
  });
});

test("private identifiers are never cached or sent to the planner", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await beginBrief(page, "Help plan Japan. Passport number A1234567.");
  await expect(planner(page).getByRole("alert")).toContainText(
    "Remove passport numbers",
  );
  expect(submitted).toEqual([]);
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("A1234567");
});

test("private identifiers added to trip context remain unsent and uncached", async ({
  page,
}) => {
  const submitted = await mockPlan(page, { context: detailedContext });
  await page.goto("/");
  await beginBrief(page, detailedPrompt);
  await expect(review(page)).toBeVisible();
  await page
    .getByLabel("What are you looking forward to?")
    .fill("Passport number A1234567.");
  await btn(page, "Build my Japan plan").click();
  await expect(planner(page).getByRole("alert")).toContainText(
    "Remove passport numbers",
  );
  expect(submitted).toEqual([{ mode: "brief", prompt: detailedPrompt }]);
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("A1234567");
});

test("fictional plan edits work and saves explicitly remain in the example", async ({
  page,
}) => {
  await mockPlan(page);
  await page.goto("/");
  await openMyTrips(page);
  await btn(page, "Explore example trip").click();
  await btn(page, "Plan").click();
  await beginBrief(page);
  await finishFlexiblePlan(page);
  await btn(page, "Schedule").click();
  await btn(page, "Save schedule").click();
  await expect(
    page.getByRole("status").filter({ hasText: "Fictional example only" }),
  ).toBeVisible();
});

test("flexible and unsure are explicit answers, not silent itinerary defaults", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await beginBrief(page);
  await expect(btn(page, "My dates are flexible")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await btn(page, "Continue").click();
  await expect(planner(page).getByRole("alert")).toContainText(
    "Choose when you’d like to go",
  );
  expect(submitted).toHaveLength(1);
  await btn(page, "My dates are flexible").click();
  await expect(btn(page, "My dates are flexible")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await btn(page, "Continue").click();
  await btn(page, "Not sure yet").click();
  await expect(
    page.getByText(/suggest a starting length and clearly label it/),
  ).toBeVisible();
  await btn(page, "Continue").click();
  await btn(page, "Not sure yet").click();
  await btn(page, "Continue").click();
  await expect(
    review(page)
      .getByRole("definition")
      .getByText("Not sure yet", { exact: true }),
  ).toHaveCount(2);
  await expect(heading(page, outline.title)).toHaveCount(0);
  expect(submitted).toHaveLength(1);
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt,
    context: {
      ...emptyContext,
      timing: "Flexible",
      duration: "Not sure yet",
      party: "Not sure yet",
    },
  });
});

test("a detailed prompt goes straight to an editable review without redundant questions", async ({
  page,
}) => {
  const submitted = await mockPlan(page, { context: detailedContext });
  await page.goto("/");
  await beginBrief(page, detailedPrompt);
  await expect(review(page)).toBeVisible();
  await expect(heading(page, "When are you thinking of going?")).toHaveCount(0);
  await expect(
    heading(page, "How much time do you have in Japan?"),
  ).toHaveCount(0);
  await expect(heading(page, "Who are you going with?")).toHaveCount(0);
  await expect(review(page)).toContainText("April 2027");
  await expect(review(page)).toContainText("2 days");
  await expect(review(page)).toContainText("Partner");
  await expect(page.getByLabel("Where are you starting from?")).toHaveValue(
    "Pune",
  );
  await expect(
    review(page).getByRole("button", { name: "Relaxed", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("What are you looking forward to?")).toHaveValue(
    "Food and quiet gardens",
  );
  expect(submitted).toEqual([{ mode: "brief", prompt: detailedPrompt }]);
  await btn(page, "Edit when").click();
  await page.getByLabel("Month or season", { exact: true }).fill("May 2027");
  await btn(page, "Save answer").click();
  await expect(review(page)).toContainText("May 2027");
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt: detailedPrompt,
    context: { ...detailedContext, timing: "May 2027" },
  });
});

test("a 30-day request keeps its length and changing to Solo clears old companion details", async ({
  page,
}) => {
  const context = {
    ...detailedContext,
    duration: "30 days",
    party: "with my partner",
  };
  const longPrompt =
    "Plan 30 days in Japan in April 2027 with my partner, starting from Pune.";
  const submitted = await mockPlan(page, { context });
  await page.goto("/");
  await beginBrief(page, longPrompt);
  await expect(review(page)).toContainText("30 days");
  await expect(review(page)).toContainText("up to 21 days at a time");
  await expect(review(page)).toContainText("with my partner");
  await btn(page, "Edit travelling with").click();
  await btn(page, "Solo").click();
  await expect(page.getByLabel(/A little more about your group/)).toHaveValue(
    "",
  );
  await btn(page, "Save answer").click();
  await expect(review(page)).toContainText("Solo");
  await expect(review(page)).not.toContainText("with my partner");
  await btn(page, "Edit trip length").click();
  await expect(page.getByLabel("Days in Japan", { exact: true })).toHaveValue(
    "30",
  );
  await btn(page, "Save answer").click();
  await expect(review(page)).toContainText("30 days");
  await expect(planner(page).getByRole("alert")).toHaveCount(0);
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt: longPrompt,
    context: { ...context, party: "Solo" },
  });
});

test("reloading halfway through the questions keeps answers and skips supplied context", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  await beginBrief(page);
  await btn(page, "My dates are flexible").click();
  await btn(page, "Continue").click();
  await btn(page, "Another length").click();
  await page.getByLabel("Days in Japan", { exact: true }).fill("2");
  await expect
    .poll(async () => page.evaluate(() => JSON.stringify(sessionStorage)))
    .toContain("2 days");
  await page.reload();
  await expect(planner(page)).toContainText(prompt);
  await expect(heading(page, "Who are you going with?")).toBeVisible();
  await expect(heading(page, "When are you thinking of going?")).toHaveCount(0);
  expect(submitted).toHaveLength(1);
  await btn(page, "Solo").click();
  await btn(page, "Continue").click();
  await expect(review(page)).toContainText("Flexible");
  await expect(review(page)).toContainText("2 days");
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt,
    context: flexibleContext,
  });
});

test("chosen arrival and departure dates supply the duration without asking twice", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await beginBrief(page);
  await btn(page, "I know my dates").click();
  await page.getByLabel("Arrive in Japan", { exact: true }).fill("2027-04-10");
  await btn(page, "Continue").click();
  await expect(planner(page).getByRole("alert")).toContainText(
    "Add both arrival and departure dates",
  );
  await page.getByLabel("Leave Japan", { exact: true }).fill("2027-04-11");
  await btn(page, "Continue").click();
  await expect(heading(page, "Who are you going with?")).toBeVisible();
  await expect(
    heading(page, "How much time do you have in Japan?"),
  ).toHaveCount(0);
  await btn(page, "Partner").click();
  await btn(page, "Continue").click();
  await expect(review(page)).toContainText("2027-04-10 to 2027-04-11");
  await expect(review(page)).toContainText("2 days");
  expect(submitted).toHaveLength(1);
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt,
    context: {
      ...emptyContext,
      timing: "2027-04-10 to 2027-04-11",
      duration: "2 days",
      party: "Partner",
    },
  });
});

for (const phase of ["brief", "plan"] as const)
  test(
    "the delayed " +
      phase +
      " loader updates honestly and cancellation keeps the request" +
      (phase === "plan" ? " with reduced motion at 320px" : ""),
    async ({ page }) => {
      const finish = gate();
      const started = gate();
      const settled = gate();
      const submitted: Record<string, unknown>[] = [];
      await page.setViewportSize({
        width: phase === "plan" ? 320 : 1280,
        height: 812,
      });
      await page.emulateMedia({
        reducedMotion: phase === "plan" ? "reduce" : "no-preference",
      });
      await page.route("**/api/plan", async (route) => {
        if (route.request().method() === "GET")
          return route.fulfill({
            json: { provider: "bedrock", configured: true },
          });
        const body = route.request().postDataJSON();
        submitted.push(body);
        if (body.mode !== phase)
          return route.fulfill({
            json: { brief: { context: detailedContext } },
          });
        started.release();
        await finish.pending;
        try {
          await route.fulfill({
            json:
              phase === "brief"
                ? { brief: { context: emptyContext } }
                : { plan: outline },
          });
        } catch {
          // Stopping intentionally aborts the request before its late response.
        } finally {
          settled.release();
        }
      });
      try {
        await page.goto("/");
        await expect(requestInput(page)).toBeVisible();
        await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
        await page.clock.pauseAt(new Date("2026-12-19T12:00:01Z"));
        const text = phase === "brief" ? prompt : detailedPrompt;
        await beginBrief(page, text);
        if (phase === "plan") {
          await expect(review(page)).toBeVisible();
          await btn(page, "Build my Japan plan").click();
        }
        await started.pending;
        const progress = page.getByRole("region", {
          name:
            phase === "brief"
              ? "Getting to know your trip"
              : "Shaping your Japan itinerary",
          exact: true,
        });
        await expect(progress).toBeVisible();
        // The live status names only the stage that is really running; a
        // JSON reply has no stream events, so it stays on writing the plan.
        const status = progress.getByRole("status");
        const stage =
          phase === "brief"
            ? "Reading the details in your request."
            : "Writing your plan.";
        await expect(status).toHaveText(stage);
        await expect(status).toHaveAttribute("aria-live", "polite");
        await expect(progress.getByRole("timer")).toHaveAttribute(
          "aria-live",
          "off",
        );
        await expect(status.getByRole("timer")).toHaveCount(0);
        // Rotating lines are labelled tips, outside the live region.
        const tip = progress.getByText("While you wait", { exact: true });
        await expect(tip).toBeVisible();
        const firstTip = await tip.locator("..").innerText();
        await page.clock.runFor(5_000);
        await expect(progress.getByRole("timer")).toHaveText("0:05 elapsed");
        await expect(status).toHaveText(stage);
        await page.clock.runFor(1_000);
        await expect(tip.locator("..")).not.toHaveText(firstTip);
        await expect(status).toHaveText(stage);
        await expect(progress).not.toContainText(
          /detecting your location|checking availability|searching flights|\d+%/i,
        );
        if (phase === "plan") {
          const chips = progress.getByRole("listitem");
          await expect(chips.filter({ hasText: "From Pune" })).toHaveCount(1);
          await expect(chips.filter({ hasText: "April 2027" })).toHaveCount(1);
          await expect(chips.filter({ hasText: "You + partner" })).toHaveCount(1);
          await expect(chips.filter({ hasText: "Relaxed pace" })).toHaveCount(1);
        } else {
          await expect(progress).not.toContainText("Leaving from");
          await expect(progress).toContainText("a few questions");
        }
        const hasAnimation = await progress
          .locator("img, span")
          .evaluateAll((elements) =>
            elements.some(
              (element) => getComputedStyle(element).animationName !== "none",
            ),
          );
        expect(hasAnimation).toBe(phase === "brief");
        await page.clock.runFor(24_000);
        await expect(progress.getByRole("timer")).toHaveText("0:30 elapsed");
        await expect(status).toHaveText(
          "Still waiting for the planner’s reply.",
        );
        await expect(
          progress.getByText("Taking a little longer"),
        ).toBeVisible();
        await expect(progress).toContainText("Your request will stay here");
        expect(
          await page.evaluate(() => document.body.scrollWidth),
        ).toBeLessThanOrEqual(phase === "plan" ? 320 : 1280);
        await btn(page, "Stop planning").click();
        await expect(progress).toHaveCount(0);
        if (phase === "brief")
          await expect(requestInput(page)).toHaveValue(text);
        else await expect(planner(page)).toContainText(text);
        await expect(planner(page).getByRole("alert")).toContainText(
          "Your request and choices are still here",
        );
        finish.release();
        await settled.pending;
        await page.clock.runFor(1_000);
        await expect(heading(page, outline.title)).toHaveCount(0);
        expect(submitted).toEqual(
          phase === "brief"
            ? [{ mode: "brief", prompt }]
            : [
                { mode: "brief", prompt: detailedPrompt },
                {
                  mode: "plan",
                  prompt: detailedPrompt,
                  context: detailedContext,
                },
              ],
        );
        if (phase === "plan") {
          await expect(review(page)).toContainText("April 2027");
          await expect(review(page)).toContainText("Partner");
          await expect(btn(page, "Build my Japan plan")).toBeEnabled();
        }
      } finally {
        finish.release();
      }
    },
  );

test("a corrected companion choice survives refinement without old prompt text winning", async ({
  page,
}) => {
  const submitted: Record<string, unknown>[] = [];
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    const body = route.request().postDataJSON();
    submitted.push(body);
    return route.fulfill({
      json:
        body.mode === "brief"
          ? {
              brief: {
                context: body.prompt.includes("solo")
                  ? flexibleContext
                  : emptyContext,
              },
            }
          : { plan: outline },
    });
  });
  await page.goto("/");
  await beginBrief(page, "Japan, flexible dates, 2 days, solo.");
  await btn(page, "Edit travelling with").click();
  await btn(page, "Partner").click();
  await btn(page, "Save answer").click();
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  await page.getByLabel(/Your answers or changes/).fill("Tokyo only, please.");
  await btn(page, "Update my plan").click();
  await expect(btn(page, "Edit request")).toBeEnabled();
  await btn(page, "Edit request").click();
  await btn(page, "Rework my plan").click();
  await expect(review(page)).toContainText("Partner");
  await expect(review(page)).not.toContainText("Solo");
  expect(submitted[3]).toEqual({
    mode: "brief",
    prompt: "Japan trip changes:\nTokyo only, please.",
  });
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[4].context).toEqual({
    ...flexibleContext,
    party: "Partner",
  });
});

test("exact dates in the request supply the trip length without asking for it", async ({
  page,
}) => {
  const submitted = await mockPlan(page, {
    context: {
      ...emptyContext,
      timing: "3 to 13 april 2027",
      party: "me and my girlfriend",
      interests: "food anime photography",
      budget: "2 lakh each",
    },
  });
  const text =
    "3 to 13 april 2027, tokyo kyoto osaka, food anime photography, 2 lakh each, me and my girlfriend";
  await page.goto("/");
  await beginBrief(page, text);
  await expect(review(page)).toBeVisible();
  await expect(
    heading(page, "How much time do you have in Japan?"),
  ).toHaveCount(0);
  await expect(heading(page, "When are you thinking of going?")).toHaveCount(0);
  await expect(review(page)).toContainText("11 days");
  await expect(review(page)).toContainText("Your dates span 11 days");
  await btn(page, "Build my Japan plan").click();
  await expect(heading(page, outline.title)).toBeVisible();
  expect(submitted[1]).toMatchObject({
    mode: "plan",
    context: { timing: "3 to 13 april 2027", duration: "11 days" },
  });
});

test("a streamed reply ends with the validated plan, and a streamed error keeps the reviewed brief", async ({
  page,
}) => {
  const accepts: string[] = [];
  let failNext = true;
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    const body = route.request().postDataJSON();
    if (body.mode === "brief")
      return route.fulfill({ json: { brief: { context: detailedContext } } });
    accepts.push(route.request().headers().accept ?? "");
    const lines = failNext
      ? [
          { type: "stage", stage: "drafting" },
          { type: "stage", stage: "retrying", reason: "invalid" },
          { type: "error", status: 502, code: "planning_response", error: "The planner hit a snag and couldn’t finish a usable plan. Your request and choices are still here; try again." },
        ]
      : [
          { type: "stage", stage: "drafting" },
          { type: "title", title: outline.title },
          { type: "day", day: outline.days[0] },
          { type: "day", day: outline.days[1] },
          { type: "stage", stage: "finishing", days: 2 },
          { type: "stage", stage: "checking" },
          { type: "plan", plan: outline },
        ];
    failNext = false;
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson; charset=utf-8",
      body: lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
    });
  });
  await page.goto("/");
  await beginBrief(page, detailedPrompt);
  await btn(page, "Build my Japan plan").click();
  await expect(planner(page).getByRole("alert")).toContainText("hit a snag");
  await expect(planner(page).getByRole("alert")).not.toContainText("trip length");
  await expect(review(page)).toContainText("2 days");
  await btn(page, "Try planning again").click();
  await expect(heading(page, outline.title)).toBeVisible();
  await expect(page.getByText("Day 2 · Tokyo", { exact: true })).toBeVisible();
  expect(accepts).toEqual([
    "application/x-ndjson, application/json",
    "application/x-ndjson, application/json",
  ]);
});
