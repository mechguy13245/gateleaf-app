import { expect, test, type Page } from "@playwright/test";
import { confirmNewDelhiRoute, openMyTrips } from "./scope";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const noOverflow = async (page: Page, width: number) =>
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(width);

test.describe("phone shell", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the header is one row and its menu holds My trips, Pricing and Help", async ({
    page,
  }) => {
    await page.goto("/");
    const header = page.locator("header.bar");
    expect((await header.boundingBox())!.height).toBeLessThan(70);
    await expect(button(page, "My trips")).toBeHidden();
    const menu = button(page, "Menu");
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    const nav = page.getByRole("navigation", { name: "Gateleaf" });
    for (const item of ["My trips", "Pricing", "Help & privacy"])
      await expect(nav.getByRole("button", { name: item })).toBeVisible();
    await expect(nav.getByRole("button", { name: "My trips" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();
    await menu.click();
    await nav.getByRole("button", { name: "Help & privacy" }).click();
    const help = page.getByRole("dialog", { name: "Help & privacy" });
    for (const heading of [
      "What Gateleaf does",
      "What leaves your device",
      "How long trips are kept",
    ])
      await expect(help.getByRole("heading", { name: heading })).toBeVisible();
    await expect(help).toContainText(
      "Saved trips are kept until 30 days after your trip ends, and always at least 30 days after your last change. A trip with no dates yet is kept 90 days after your last change.",
    );
    await expect(help).toContainText("a warning from 7 days before");
    await expect(help).toContainText("read-only view of the plan outline");
    await page.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    await expect(menu).toBeFocused();
    await noOverflow(page, 390);
  });

  test("tabs scroll with an edge hint and keep the selected tab in view", async ({
    page,
  }) => {
    await page.goto("/");
    // The example trip opens from My trips since the one-task Plan home (GL-038).
    await openMyTrips(page);
    await button(page, "Explore example trip").click();
    const wrap = page.locator(".tabs-wrap");
    await expect(wrap).toHaveAttribute("data-end", "true");
    await button(page, "After VFS").click();
    const tab = button(page, "After VFS");
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(wrap).toHaveAttribute("data-start", "true");
    const [row, selected] = await Promise.all([
      page.locator(".tabs").boundingBox(),
      tab.boundingBox(),
    ]);
    expect(selected!.x).toBeGreaterThanOrEqual(row!.x);
    expect(selected!.x + selected!.width).toBeLessThanOrEqual(
      row!.x + row!.width + 1,
    );
    // A long trip title stays within two lines.
    const title = page.locator(".tripName h1");
    const lines = await title.evaluate(
      (h) =>
        h.getBoundingClientRect().height /
        parseFloat(getComputedStyle(h).lineHeight),
    );
    expect(lines).toBeLessThan(2.5);
    await noOverflow(page, 390);
  });

  test("a Maharashtra resident is pointed to Mumbai, a Haryana resident gets the list", async ({
    page,
  }) => {
    await page.goto("/");
    // Build my checklist sits on the Documents tab, reached from the Plan home.
    await button(page, "I already have bookings").click();
    await button(page, "Build my checklist").click();
    const field = page.getByRole("combobox", {
      name: /state or union territory/,
    });
    await field.fill("Mumbai");
    await expect(page.getByRole("option").first()).toContainText("Maharashtra");
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Maharashtra");
    const exit = page.locator("#scope-links");
    await expect(exit).toContainText(
      "Traveler 1 applies through the Consulate-General of Japan in Mumbai",
    );
    await expect(exit).toContainText("Mumbai, Pune, Ahmedabad or Goa");
    await expect(
      exit.getByRole("link", { name: /Mumbai consulate visa page/ }),
    ).toHaveAttribute("href", /mumbai\.in\.emb-japan\.go\.jp/);
    await expect(
      exit.getByRole("link", { name: /VFS Mumbai documents/ }),
    ).toHaveAttribute("href", /visa\.vfsglobal\.com\/ind\/en\/jpn\/mumbai/);
    await expect(
      exit.getByRole("button", { name: "Plan the trip" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Download .*checklist/ }),
    ).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Next step" })).toContainText(
      "Consulate-General of Japan in Mumbai",
    );
    await confirmNewDelhiRoute(page, "Haryana");
    await expect(page.locator("#traveler-route")).toBeFocused();
    await expect(page.locator("#traveler-route")).toContainText("Haryana");
    await expect(
      page.getByRole("checkbox", { name: /^Current passport/ }),
    ).toBeVisible();
    await button(page, "Change answers").click();
    await page
      .getByRole("group", { name: /acting as guarantor/ })
      .getByRole("button", { name: "Yes", exact: true })
      .click();
    await expect(exit).toContainText("doesn’t fit Traveler 1’s application");
    await expect(
      page.getByRole("checkbox", { name: /^Current passport/ }),
    ).toHaveCount(0);
    await noOverflow(page, 390);
  });

  test("a toast never sits on the control in use", async ({ page }) => {
    await page.goto("/");
    // Build my checklist sits on the Documents tab, reached from the Plan home.
    await button(page, "I already have bookings").click();
    await button(page, "Build my checklist").click();
    const field = page.getByRole("combobox", {
      name: /state or union territory/,
    });
    await field.fill("Delhi");
    await page.keyboard.press("Enter");
    const toast = page.getByRole("status").filter({ hasText: "This tab only" });
    await expect(toast).toBeVisible();
    const [a, b] = await Promise.all([
      toast.boundingBox(),
      field.boundingBox(),
    ]);
    expect(a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y).toBe(true);
  });
});

test("the Checks badge waits for facts and turns orange only for a conflict", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await button(page, "Build my checklist").click();
  const badge = page.locator(".tabs .count");
  await expect(badge).toHaveCount(0);
  await button(page, "Documents").click();
  await button(page, "Enter manually").click();
  await page.getByLabel("Arrive in Japan", { exact: true }).fill("2027-04-03");
  await page.getByLabel("Depart Japan", { exact: true }).fill("2027-04-13");
  await button(page, "Check details").click();
  await expect(badge).toBeVisible();
  await expect(badge).not.toHaveClass(/alert/);
  const example = await page.context().newPage();
  await example.goto("/");
  await openMyTrips(example);
  await button(example, "Explore example trip").click();
  const conflict = example.locator(".tabs .count");
  await expect(conflict).toHaveClass(/alert/);
  await expect(conflict).toContainText("1 conflict");
});

test("After VFS stays out of the way until someone has applied", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await button(page, "Build my checklist").click();
  await expect(button(page, "After VFS")).toHaveCount(0);
  await button(page, "Applied? Record what you submitted").click();
  await expect(button(page, "After VFS")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText("Nothing recorded yet")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "If the embassy asks for more" }),
  ).toBeVisible();
  await expect(page.getByLabel("Your response")).toHaveCount(0);
  await expect(page.getByText(/Filing record|Follow-up request/)).toHaveCount(
    0,
  );
});

test("the startup screen is branded in the first HTML", async ({ request }) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain('class="startup"');
  expect(html).toContain("startup-plane");
  expect(html).toContain("Opening Gateleaf…");
  expect(html).not.toMatch(/<img[^>]+startup/);
});

test("the header doesn't repeat the plan title on the Plan tab", async ({
  page,
}) => {
  const title = "April in Japan: Street Food and Quiet Gardens";
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { provider: "bedrock", configured: true } });
    const body = route.request().postDataJSON();
    return route.fulfill({
      json:
        body.mode === "brief"
          ? {
              brief: {
                context: {
                  timing: "April 2027",
                  duration: "2 days",
                  party: "Partner",
                  departure: "",
                  interests: "",
                  budget: "",
                  pace: "",
                },
              },
            }
          : {
              plan: {
                title,
                summary: "Tokyo at an easy pace.",
                assumptions: ["Dates stay flexible."],
                days: [
                  { day: 1, place: "Tokyo", activity: "Settle in near Ueno." },
                  { day: 2, place: "Tokyo", activity: "Gardens and a market." },
                ],
                questions: [],
              },
            },
    });
  });
  await page.goto("/");
  await page
    .getByLabel("What would you like to do in Japan?")
    .fill("Two days in April 2027 with my partner.");
  await button(page, "Plan my trip").click();
  await button(page, "Build my Japan plan").click();
  await expect(page.locator("h2", { hasText: title })).toBeVisible();
  await expect(page.locator("h1.sr-only", { hasText: title })).toHaveCount(1);
  await page.reload();
  await expect(page.locator("h2", { hasText: title })).toBeVisible();
  await expect(page.locator("h1.sr-only", { hasText: title })).toHaveCount(1);
  await page.locator(".tabs button", { hasText: "Checks" }).click();
  await expect(page.locator(".tripName h1", { hasText: title })).toBeVisible();
  await expect(page.locator(".tabs .count")).toHaveCount(0);
});
