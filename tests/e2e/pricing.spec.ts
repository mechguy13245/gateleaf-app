import { expect, test } from "@playwright/test";

for (const width of [1280, 390, 320]) {
  test(`pricing preserves an unfinished guest trip at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto("/");
    await page
      .getByRole("button", { name: "I already have bookings", exact: true })
      .click();
    const notes = page.getByLabel(/Paste booking text/);
    await notes.fill("Arrive in Japan on 2 March 2027.");
    const writes: string[] = [];
    page.on("request", (request) => {
      if (
        request.url().includes("/api/workspace") &&
        request.method() !== "GET"
      ) {
        writes.push(request.method());
      }
    });
    // Narrow screens keep Pricing in the header menu.
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    if (width <= 720) await menu.click();
    const pricing = page.getByRole("button", { name: "Pricing", exact: true });
    await pricing.click();
    const dialog = page.getByRole("dialog", { name: "Gateleaf pricing" });
    await expect(dialog).toBeVisible();
    // The same monthly plans in US dollars as VidLash (GL-059).
    await expect(dialog.getByRole("region", { name: "Monthly plans" })).toBeVisible();
    await expect(dialog.getByText("Prices in USD")).toBeVisible();
    for (const [name, price] of [
      ["Starter", "$99"],
      ["Business", "$499"],
      ["Enterprise", "$999"],
    ]) {
      const plan = dialog.getByRole("article", { name: `${name} plan` });
      await expect(plan.getByText(price, { exact: true })).toBeVisible();
      await expect(plan).toContainText("/ month");
      await expect(plan.getByRole("button", { name: `Choose ${name}` })).toBeEnabled();
    }
    await expect(
      dialog.getByRole("article", { name: "Business plan" }),
    ).toContainText("Recommended");
    await expect(dialog).toContainText(
      "Visa fees are separate: about $14 per person, paid at VFS.",
    );
    await expect(dialog).not.toContainText("₹");
    await expect(dialog).not.toContainText("per trip");
    await expect(dialog.getByRole("button", { name: /^Buy for/ })).toHaveCount(0);
    const benefit = dialog.getByText("Check flight and hotel dates");
    await expect(benefit).toBeHidden();
    await dialog.getByText("Included in every plan").click();
    await expect(benefit).toBeVisible();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(width <= 720 ? menu : pricing).toBeFocused();
    await expect(notes).toHaveValue("Arrive in Japan on 2 March 2027.");
    expect(writes).toEqual([]);
  });
}

for (const unavailable of [false, true]) {
  test(`pricing deep link works with workspace ${unavailable ? "unavailable" : "available"}`, async ({
    page,
  }) => {
    if (unavailable) {
      await page.route("**/api/workspace", (route) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Workspace unavailable" }),
        }),
      );
    }
    await page.goto("/#pricing");
    const dialog = page.getByRole("dialog", { name: "Gateleaf pricing" });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await dialog.getByRole("button", { name: "Continue to workspace" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Plan my trip", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Plan my trip", exact: true }),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });
}

test("one pricing click opens the checkout handoff and takes a guest to sign-in", async ({ page }) => {
  const plans: string[] = [];
  await page.route("**/api/billing/checkout", async (route) => {
    plans.push(route.request().postDataJSON().planId);
    await route.continue();
  });
  await page.goto("/#pricing");
  await page.getByRole("button", { name: "Choose Business", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Welcome back" })).toBeVisible();
  expect(plans).toEqual(["business"]);
});

test("pricing shows the credit balance and current plan before purchase choices", async ({ page }) => {
  await page.route("**/api/billing/status", route => route.fulfill({
    json: {
      signedIn: true,
      checkoutAvailable: true,
      creditPackIds: ["credit-10000", "credit-50000-1999"],
      creditBalance: 50,
      current: { planId: "business", planName: "Business", endsAt: "2027-01-24T12:00:00.000Z" },
      subscription: { status: "active", cancelAtPeriodEnd: true },
      canManage: true,
    },
  }));
  await page.goto("/#pricing");
  const dialog = page.getByRole("dialog", { name: "Gateleaf pricing" });
  const balance = dialog.getByRole("group", { name: "Credit balance" });
  await expect(balance.getByText("50 credits", { exact: true })).toBeVisible();
  await expect(balance).toContainText("Business · Ends");
  await expect(balance.getByRole("button", { name: "Manage billing" })).toBeEnabled();
  const business = dialog.getByRole("article", { name: "Business plan" });
  await expect(business.getByText("Current plan")).toBeVisible();
  await expect(business.getByRole("button", { name: "Choose Business" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Choose / })).toHaveCount(2);
  await expect(business.getByText("Recommended")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Monthly plans" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Buy credits" }).click();
  await expect(dialog.getByRole("button", { name: "Buy credits" })).toHaveAttribute("aria-pressed", "true");
  for (const [count, price] of [["10,000", "$999"], ["50,000", "$1,999"]]) {
    const buy = dialog.getByRole("button", { name: `Buy for ${price}, ${count} credits` });
    await expect(buy).toBeEnabled();
    await expect(buy).toContainText(price);
  }
  const largestPack = dialog.getByRole("article", { name: "100,000 credits" });
  await expect(largestPack).toContainText("$2,999 USD");
  await expect(largestPack).toContainText("Unavailable");
  await expect(largestPack.getByRole("button")).toHaveCount(0);
  await expect(dialog.getByRole("article").filter({ hasText: "50,000 credits" })).toContainText("Recommended");
  await dialog.getByRole("button", { name: "Monthly plans" }).click();
  await expect(business.getByText("Current plan")).toBeVisible();
});

test("one click opens the exact credit pack without a review hop or a second checkout", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/api/billing/status", route => route.fulfill({
    json: { signedIn: true, current: { planId: "business", planName: "Business", endsAt: "2027-01-24T00:00:00Z" }, creditBalance: 50, creditPackIds: ["credit-100000-2999"] },
  }));
  await page.route("**/api/billing/checkout", async route => {
    requests.push(route.request().postDataJSON().planId);
    await route.fulfill({ status: 201, json: { url: new URL("/test-payment", route.request().url()).href } });
  });
  await page.route("**/test-payment", route => route.fulfill({ body: "Hosted test payment" }));
  await page.goto("/#pricing");
  await page.getByRole("button", { name: "Buy credits" }).click();
  await expect(page.getByText("100,050 credits after purchase")).toBeVisible();
  await page.getByRole("button", { name: "Buy for $2,999, 100,000 credits" })
    .evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page).toHaveURL(/\/test-payment$/);
  expect(requests).toEqual(["credit-100000-2999"]);
  await page.goBack();
  await page.reload();
  expect(requests).toEqual(["credit-100000-2999"]);
});

test("dismissing stop renewal leaves billing usable without reopening pricing",async({page})=>{
  await page.route("**/api/billing/status",r=>r.fulfill({json:{signedIn:true,canManage:true,current:{planId:"starter",planName:"Starter",endsAt:"2027-02-01T12:00:00Z"},subscription:{status:"active",cancelAtPeriodEnd:false},creditBalance:0}}));
  const methods:string[]=[];
  await page.route("**/api/billing/portal",r=>{methods.push(r.request().method());return r.fulfill({json:{stopRenewal:true,subscriptionId:"fixture"}})});
  page.on("dialog",d=>d.dismiss());
  await page.goto("/#pricing");
  const manage=page.getByRole("button",{name:"Manage billing"});
  for(let attempt=1;attempt<=2;attempt++){
    await Promise.all([page.waitForEvent("dialog"),manage.click()]);
    await expect(manage).toBeEnabled();
    expect(methods).toEqual(Array(attempt).fill("POST"));
  }
});
