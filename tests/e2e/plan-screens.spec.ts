import { test, expect, type Page } from "@playwright/test";
import type { PlanningContext, PlanningPlan } from "../../src/lib/planning";

// Synthetic ICP scenario: a first-time couple planning ten April days.
const prompt =
  "japan trip in april with my boyfriend, 10 days, street food, coffee and quiet heritage";
const context: PlanningContext = {
  timing: "april",
  duration: "10 days",
  party: "my boyfriend",
  departure: "",
  interests: "street food, coffee and quiet heritage",
  budget: "",
  pace: "",
};
const cities = [
  ["Tokyo", 4],
  ["Kyoto", 3],
  ["Osaka", 2],
] as const;
const bases = cities.flatMap(([city, nights]) =>
  Array<string>(nights).fill(city),
);
const outline: PlanningPlan = {
  title: "April in Japan: Street Food, Coffee & Quiet Heritage",
  summary:
    "A relaxed ten-day route: Tokyo for old neighbourhoods, Kyoto for gardens at quiet hours and Osaka for street food.",
  assumptions: ["Dates are flexible within April.", "Travelling as a couple."],
  days: Array.from({ length: 10 }, (_, index) => ({
    day: index + 1,
    place: index === 4 ? "Tokyo to Kyoto" : (bases[index] ?? "Osaka"),
    activity: `Unhurried ideas for day ${index + 1}, with time for coffee and food.`,
    ...(bases[index] ? { base: bases[index] } : {}),
    estimateUsd: { low: 35 + index, high: 55 + index },
  })),
  questions: [
    "Would you like one ryokan night with an onsen?",
    "Should we keep the Kamakura day trip?",
  ],
  transport:
    "A 7-day JR Pass usually doesn't pay off for one Shinkansen ride; use single tickets and an IC card.",
  tips: [
    "Vegetarian? Ask about dashi (fish stock).",
    "Carry some cash for small eateries.",
  ],
};
const legacy: PlanningPlan = {
  ...outline,
  days: outline.days.map(({ day, place, activity }) => ({
    day,
    place,
    activity,
  })),
  transport: undefined,
  tips: undefined,
};

const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const planner = (page: Page) =>
  page.getByRole("region", { name: "Plan your Japan trip", exact: true });
const review = (page: Page) =>
  page.getByRole("region", {
    name: "Your Japan trip, in a few words",
    exact: true,
  });

async function mockPlan(
  page: Page,
  plans: PlanningPlan[] = [outline],
  brief: PlanningContext = context,
) {
  const submitted: Record<string, unknown>[] = [];
  let built = 0;
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    const body = route.request().postDataJSON();
    submitted.push(body);
    if (body.mode === "brief")
      return route.fulfill({ json: { brief: { context: brief } } });
    const plan = plans[Math.min(built, plans.length - 1)];
    built++;
    return route.fulfill({ json: { plan } });
  });
  return submitted;
}

async function buildPlan(page: Page, title = outline.title) {
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(review(page)).toBeVisible();
  await btn(page, "Build my Japan plan").click();
  await expect(
    planner(page).getByRole("heading", { name: title, level: 2 }),
  ).toBeVisible();
}

for (const width of [1440, 390])
  test(`the Plan home offers one task and loads painted art only on wide screens at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width > 900 ? 900 : 844 });
    const images: string[] = [];
    page.on("request", (request) => {
      if (/\.(webp|png|jpe?g)$/.test(new URL(request.url()).pathname))
        images.push(new URL(request.url()).pathname);
    });
    await mockPlan(page);
    await page.goto("/");
    await expect(btn(page, "Plan my trip")).toBeVisible();
    const cta = await btn(page, "Plan my trip").boundingBox();
    expect(cta!.y + cta!.height).toBeLessThan(width > 900 ? 900 : 844);
    await expect(btn(page, "I already have bookings")).toBeVisible();
    for (const name of [
      "Enter manually",
      "Build my checklist",
      "Choose files",
      "Review documents",
    ])
      await expect(btn(page, name)).toHaveCount(0);
    await expect(
      page.getByText("What you’ll get", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText(/An example of what you’ll get/)).toBeVisible();
    await expect(
      page.getByText(/doesn’t submit or approve visas/),
    ).toBeVisible();
    await expect(planner(page).getByRole("heading")).toHaveCount(1);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.waitForLoadState("networkidle");
    expect(images.includes("/kawaguchi.webp")).toBe(width > 900);
    expect(images).not.toContain("/journey.webp");
    await btn(page, "I already have bookings").click();
    await expect(btn(page, "Documents")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(btn(page, "Enter manually")).toBeVisible();
  });

test("a landed plan shows its title and Day 1 on an iPhone-sized screen, with route, estimates and advice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPlan(page);
  await page.goto("/");
  await buildPlan(page);
  const title = planner(page).getByRole("heading", {
    name: outline.title,
    level: 2,
  });
  await expect(title).toBeFocused();
  await expect
    .poll(async () => (await title.boundingBox())!.y)
    .toBeLessThan(120);
  const day1 = planner(page)
    .getByRole("listitem")
    .filter({
      has: page.getByRole("heading", { name: "Day 1 · Tokyo", exact: true }),
    });
  const box = (await day1.boundingBox())!;
  expect(box.y).toBeGreaterThan(0);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  await expect(
    page.getByText("Provisional ideas — no bookings are confirmed."),
  ).toBeVisible();
  const route = page.getByRole("list", { name: "Where you’ll stay" });
  await expect(route.getByRole("listitem")).toHaveText([
    "Tokyo · 4 nights",
    "Kyoto · 3",
    "Osaka · 2",
  ]);
  await expect(day1).toContainText("Night in Tokyo");
  await expect(day1).toContainText("≈ $35–55 per person · estimate");
  await expect(planner(page)).toContainText("≈ $395–595 per person");
  await expect(planner(page)).not.toContainText("₹");
  await expect(planner(page)).toContainText(
    "Excludes flights and hotels; not live prices.",
  );
  await expect(planner(page)).toContainText("Getting around");
  await expect(planner(page)).toContainText(outline.transport!);
  await expect(planner(page)).toContainText(outline.tips![0]);
  await expect(page.getByText(outline.summary)).toBeHidden();
  await expect(page.getByText(outline.questions[0])).toBeHidden();
  await planner(page).locator("summary").filter({ hasText: "Details" }).click();
  await expect(page.getByText(outline.summary)).toBeVisible();
  await expect(page.getByText(outline.assumptions[0])).toBeVisible();
  await expect(page.getByText(outline.questions[1])).toBeVisible();
  for (const edit of await btn(page, "Edit day").all())
    expect((await edit.boundingBox())!.height).toBeLessThanOrEqual(40);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await expect(page.getByLabel(/Your answers or changes/)).toHaveAttribute(
    "placeholder",
    "More time in Kyoto, a slower Day 5 and more street food.",
  );
});

test("an older outline without route or estimate fields shows only its days", async ({
  page,
}) => {
  await mockPlan(page, [legacy]);
  await page.goto("/");
  await buildPlan(page);
  await expect(
    page.getByRole("list", { name: "Where you’ll stay" }),
  ).toHaveCount(0);
  await expect(planner(page)).not.toContainText("per person");
  await expect(planner(page)).not.toContainText("Getting around");
  await expect(planner(page)).not.toContainText("Night in");
  await expect(
    planner(page).getByRole("heading", { name: "Day 10 · Osaka", exact: true }),
  ).toBeVisible();
});

for (const motion of ["reduce", "no-preference"] as const)
  test(`the plan reveal ${motion === "reduce" ? "is skipped with reduced motion" : "animates the days in"}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await mockPlan(page);
    await page.goto("/");
    await buildPlan(page);
    // CSS-module keyframe names are hashed, so match on the local name.
    const animated = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((animation) =>
            (animation as CSSAnimation).animationName?.includes("rise"),
          ).length,
    );
    if (motion === "reduce") expect(animated).toBe(0);
    else expect(animated).toBeGreaterThanOrEqual(outline.days.length);
  });

test("reworking keeps the traveler's words and renames only an unrenamed trip", async ({
  page,
}) => {
  const reworked = { ...outline, title: "April in Japan: Coffee, Food & Art" };
  const third = { ...outline, title: "A slower April in Japan" };
  const submitted = await mockPlan(page, [outline, reworked, third]);
  await page.goto("/");
  await buildPlan(page);
  // The trip title is the page's only h1. On the Plan tab a plan with the
  // same title keeps it for screen readers instead of repeating it (GL-045).
  const tripName = page.getByRole("heading", { level: 1 });
  await expect(tripName).toHaveText(outline.title);
  const change = "skip takayama, swap in naoshima for the art.";
  await page.getByLabel(/Your answers or changes/).fill(change);
  await btn(page, "Update my plan").click();
  await expect(
    planner(page).getByRole("heading", { name: reworked.title, level: 2 }),
  ).toBeVisible();
  await expect(tripName).toHaveText(reworked.title);
  expect(submitted.at(-1)).toMatchObject({
    mode: "plan",
    prompt: `${prompt}\n\n${change}`,
    previousPlan: outline,
  });
  await expect(planner(page)).toContainText(`${prompt} · ${change}`);
  await expect(planner(page)).not.toContainText("My preferences");
  await btn(page, "Edit request").click();
  await expect(
    page.getByLabel("What would you like to do in Japan?"),
  ).toHaveValue(`${prompt}\n\n${change}`);
  await btn(page, "Close").click();

  // Rename from a tab where the header shows the trip name, then return.
  await btn(page, "Documents").click();
  await page.locator(".tripName").click();
  await page.getByLabel("Name", { exact: true }).fill("Our April trip");
  await btn(page, "Save name").click();
  await btn(page, "Plan").click();
  await expect(tripName).toHaveText("Our April trip");
  await page
    .getByLabel(/Your answers or changes/)
    .fill("One slower day in Kyoto.");
  await btn(page, "Update my plan").click();
  await expect(
    planner(page).getByRole("heading", { name: third.title, level: 2 }),
  ).toBeVisible();
  await expect(tripName).toHaveText("Our April trip");
});

test("brief chips add optional interests, a dollar budget and pace without asking supplied answers again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const supplied = { ...context, interests: "street food and izakayas" };
  const submitted = await mockPlan(page, [outline], supplied);
  await page.goto("/");
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(review(page)).toBeVisible();
  for (const question of [
    "When are you thinking of going?",
    "How much time do you have in Japan?",
    "Who are you going with?",
  ])
    await expect(
      page.getByRole("heading", { name: question, exact: true }),
    ).toHaveCount(0);
  await expect(
    review(page).getByRole("list", { name: "Your brief so far" }),
  ).toContainText("10 days");
  const build = btn(page, "Build my Japan plan");
  const sticky = (await build.boundingBox())!;
  expect(sticky.y + sticky.height).toBeLessThanOrEqual(844);
  const other = page.getByLabel("What are you looking forward to?");
  await expect(other).toHaveValue("street food and izakayas");
  await expect(btn(page, "Something else")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await btn(page, "Food").click();
  await btn(page, "Onsen").click();
  await btn(page, "Onsen").click();
  await btn(page, "Temples & gardens").click();
  await expect(btn(page, "Food")).toHaveAttribute("aria-pressed", "true");
  await expect(btn(page, "Onsen")).toHaveAttribute("aria-pressed", "false");
  await btn(page, "$3,000+").click();
  await btn(page, "$3,000+").click();
  await btn(page, "$1,000–2,000").click();
  await btn(page, "Balanced").click();
  await page.getByLabel("Where are you starting from?").fill("Gurugram");
  await build.click();
  await expect(
    planner(page).getByRole("heading", { name: outline.title, level: 2 }),
  ).toBeVisible();
  expect(submitted).toHaveLength(2);
  expect(submitted[1]).toEqual({
    mode: "plan",
    prompt,
    context: {
      ...supplied,
      departure: "Gurugram",
      interests: "Food, Temples & gardens, street food and izakayas",
      budget: "$1,000–2,000 per person, including flights",
      pace: "Balanced",
    },
  });
});

test("an unsure budget and an unlisted pace stay valid brief answers", async ({
  page,
}) => {
  const supplied = { ...context, budget: "comfortable", pace: "slow mornings" };
  const submitted = await mockPlan(page, [outline], supplied);
  await page.goto("/");
  await page.getByLabel("What would you like to do in Japan?").fill(prompt);
  await btn(page, "Plan my trip").click();
  await expect(
    review(page).getByRole("button", { name: "“comfortable”", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    review(page).getByRole("button", { name: "“slow mornings”", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await review(page)
    .getByRole("group", { name: /Budget per person/ })
    .getByRole("button", { name: "Not sure yet", exact: true })
    .click();
  await btn(page, "Something else").click();
  await expect(page.getByLabel("What are you looking forward to?")).toHaveCount(
    0,
  );
  await btn(page, "Build my Japan plan").click();
  await expect(
    planner(page).getByRole("heading", { name: outline.title, level: 2 }),
  ).toBeVisible();
  expect(submitted[1].context).toEqual({
    ...supplied,
    interests: "",
    budget: "Not sure yet",
  });
});
