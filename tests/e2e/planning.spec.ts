import { test, expect, type Page } from "@playwright/test";

const prompt = "Help me plan a journey to Japan.";
const outline = {
  title: "A relaxed first visit to Japan",
  summary: "Start with Tokyo and leave time to explore at your own pace.",
  assumptions: [
    "Dates are not chosen. Two days are a starting point, not a booking.",
  ],
  days: [
    { day: 1, place: "Tokyo", activity: "Explore Asakusa and the riverside." },
    { day: 2, place: "Tokyo", activity: "Spend time in Ueno Park." },
  ],
  questions: ["How many days would you like?", "What do you enjoy doing?"],
};
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function mockPlan(page: Page, failed = false) {
  const submitted: Record<string, unknown>[] = [];
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    submitted.push(route.request().postDataJSON());
    if (failed && submitted.length === 1)
      return route.fulfill({
        status: 503,
        json: {
          error:
            "The planner is busy. Your request is still here; try again shortly.",
        },
      });
    await route.fulfill({ json: { plan: outline } });
  });
  return submitted;
}
for (const width of [375, 1280])
  test(`one prompt starts a useful guest plan without uploads at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    const submitted = await mockPlan(page);
    let evidence = 0;
    page.on("request", (req) => {
      if (req.url().endsWith("/api/analyze") && req.method() === "POST")
        evidence++;
    });
    await page.goto("/");
    const input = page.getByLabel("What would you like to do in Japan?");
    await expect(input).toBeVisible();
    const box = await btn(page, "Plan my trip").boundingBox();
    expect(box!.y + box!.height).toBeLessThan(812);
    await input.fill(prompt);
    await btn(page, "Plan my trip").click();
    await expect(
      page.getByRole("heading", { name: outline.title, level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByText(outline.questions[0], { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Day 1 · Tokyo", { exact: true }),
    ).toBeVisible();
    await expect(btn(page, "Sign in")).toBeVisible();
    expect(submitted).toEqual([{ prompt }]);
    expect(evidence).toBe(0);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    page.on("dialog", (d) => d.accept());
    await page.reload();
    await expect(input).toHaveValue(prompt);
    await expect(
      page.getByRole("heading", { name: outline.title, level: 2 }),
    ).toBeVisible();
  });

test("a failed request is retained and retried beside the prompt", async ({
  page,
}) => {
  const submitted = await mockPlan(page, true);
  await page.goto("/");
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(
    page
      .getByRole("region", { name: "Plan your Japan trip" })
      .getByRole("alert"),
  ).toContainText("planner is busy");
  await expect(
    page.getByLabel("What would you like to do in Japan?"),
  ).toHaveValue(prompt);
  await btn(page, "Try planning again").click();
  await expect(
    page.getByRole("heading", { name: outline.title, level: 2 }),
  ).toBeVisible();
  expect(submitted).toEqual([{ prompt }, { prompt }]);
});

test("refinement uses the visible outline; converting ideas never creates bookings", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(
    page.getByRole("heading", { name: outline.title, level: 2 }),
  ).toBeVisible();
  await page
    .getByLabel(/Your answers or changes/)
    .fill("Keep day 1 and make day 2 quieter. Dates unknown.");
  await btn(page, "Update my plan").click();
  await expect.poll(() => submitted.length).toBe(2);
  expect(submitted[1].previousPlan).toEqual(outline);
  expect(submitted[1].prompt).toContain("Dates unknown");
  await page.getByLabel(/Proposed arrival in Japan/).fill("2027-01-11");
  await btn(page, "Use these ideas in my schedule").click();
  await expect(page.getByLabel("Date 1", { exact: true })).toHaveValue(
    "2027-01-11",
  );
  await expect(page.getByLabel("Activity 1", { exact: true })).toHaveValue(
    "Tokyo: Explore Asakusa and the riverside.",
  );
  await expect(page.getByLabel("Accommodation 1", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "This tab only" }),
  ).toBeVisible();
});

test("private identifiers are never cached or sent to the planner", async ({
  page,
}) => {
  const submitted = await mockPlan(page);
  await page.goto("/");
  await page
    .getByLabel("What would you like to do in Japan?")
    .fill("Help plan Japan. Passport number A1234567.");
  await btn(page, "Plan my trip").click();
  await expect(
    page
      .getByRole("region", { name: "Plan your Japan trip" })
      .getByRole("alert"),
  ).toContainText("Remove passport numbers");
  expect(submitted).toEqual([]);
  expect(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ).not.toContain("A1234567");
});

test("fictional plan edits work and saves explicitly remain in the example", async ({
  page,
}) => {
  await mockPlan(page);
  await page.goto("/");
  await page.getByText("Explore an example", { exact: true }).click();
  await btn(page, "Plan").click();
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(
    page.getByRole("heading", { name: outline.title, level: 2 }),
  ).toBeVisible();
  await btn(page, "Schedule").click();
  await btn(page, "Save schedule").click();
  await expect(
    page.getByRole("status").filter({ hasText: "Fictional example only" }),
  ).toBeVisible();
});
