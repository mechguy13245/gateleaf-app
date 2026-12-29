import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Workspace, Trip } from "../../src/lib/types";
import { recoveryKey } from "../../src/lib/draft-recovery";

const flow = "fictional-google-flow-for-browser-check";
const googleUser = {
  username: "Traveler+Fictional",
  provider: "google" as const,
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function mockGoogle(
  context: BrowserContext,
  signedIn = false,
  switchAfterCompletion = false,
) {
  let workspace: Workspace = {
    user: signedIn ? googleUser : null,
    googleSignIn: true,
    trips: [],
    members: {},
  };
  const saves: Trip[] = [];
  const headers: string[] = [];
  const erasures: unknown[] = [];
  const cancellations: string[] = [];
  const completions: boolean[] = [];
  let completed = false;
  let completionReads = 0;
  await context.route("**/api/workspace", async (route) => {
    if (
      completed &&
      route.request().method() === "GET" &&
      ++completionReads > 1 &&
      switchAfterCompletion
    )
      workspace = {
        ...workspace,
        user: { ...googleUser, username: "Traveler+DifferentAccount" },
      };
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON();
      headers.push(route.request().headers()["x-gateleaf-user"] ?? "");
      if (data.action === "save") {
        const trip = { ...data.trip, version: data.trip.version + 1 };
        saves.push(trip);
        workspace = { ...workspace, trips: [trip] };
      } else if (data.action === "erase") {
        erasures.push(data);
        workspace = { ...workspace, user: null, trips: [] };
      }
    }
    await route.fulfill({ json: workspace });
  });
  await context.route("**/auth/google", async (route) => {
    headers.push(route.request().headers()["x-gateleaf-user"] ?? "");
    await route.fulfill({
      json: { url: "https://accounts.google.invalid/fictional-sign-in", flow },
    });
  });
  await context.route("https://accounts.google.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Fictional sign-in</title><p>Fictional provider page</p>",
    }),
  );
  await context.route("**/auth/google/complete", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ flow });
    const allowed = !cancellations.includes(flow);
    completions.push(allowed);
    if (!allowed) {
      await route.fulfill({
        status: 400,
        json: { error: "Google sign-in expired. Please start again." },
      });
      return;
    }
    workspace = { ...workspace, user: googleUser };
    completed = true;
    await route.fulfill({
      json: { ok: true, flow, username: googleUser.username },
    });
  });
  await context.route("**/auth/google/cancel", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ flow });
    cancellations.push(flow);
    await route.fulfill({ json: { cancelled: true } });
  });
  return { saves, headers, erasures, cancellations, completions };
}

test("Google popup preserves a guest trip and unconfirmed notes through same-origin completion", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockGoogle(context);
  const pendingNote = "Unconfirmed travel notes for this account";
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await button(page, "Enter manually").click();
  for (const [label, value] of [
    ["Depart India", "2028-06-01"],
    ["Arrive in Japan", "2028-06-02"],
    ["Depart Japan", "2028-06-03"],
    ["Check-in", "2028-06-02"],
    ["Checkout", "2028-06-03"],
    ["Accommodation", "Fictional Nara Stay"],
    ["Contact in Japan", "stay@example.org"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await button(page, "Check details").click();
  await button(page, "Documents").click();
  await page.getByLabel(/Paste booking text/).fill(pendingNote);
  await button(page, "Save trip").click();
  await expect(
    page.getByRole("dialog", { name: "Save your trip" }),
  ).toBeVisible();
  const popupPromise = page.waitForEvent("popup");
  await button(page, "Continue with Google").click();
  const popup = await popupPromise;
  await expect(popup.getByText("Fictional provider page")).toBeVisible();
  await page.evaluate(() => {
    const channel = new BroadcastChannel("gateleaf-google-sign-in");
    channel.postMessage({ auth: "google-success", flow: "different-flow" });
    channel.close();
  });
  await expect(page.locator(".account")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await popup.goto(String(baseURL) + "/?auth=google-ready&flow=" + flow, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator(".account")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel(/Paste booking text/)).toHaveValue(
    pendingNote,
  );
  expect(state.saves).toHaveLength(1);
  expect(state.saves[0].facts.hotel).toBe("Fictional Nara Stay");
  expect(state.headers).toContain(encodeURIComponent(googleUser.username));
  const recovery = await page.evaluate(
    (key) => JSON.parse(sessionStorage.getItem(key) ?? "null"),
    recoveryKey,
  );
  expect(recovery.owner).toBe(googleUser.username);
  expect(recovery.trip.intake.notes).toBe(pendingNote);
  expect(recovery.expires).toBeGreaterThan(Date.now());
  expect(recovery.trip).not.toHaveProperty("facts");
  expect(recovery.trip).not.toHaveProperty("sources");
  expect(recovery.trip).not.toHaveProperty("days");
  expect(JSON.stringify(recovery)).not.toContain("Fictional Nara Stay");
  expect(JSON.stringify(recovery)).not.toContain("stay@example.org");
  expect(state.saves[0].sources).toEqual([]);
});

test("an account change after Google completion preserves the pending guest save", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockGoogle(context, false, true);
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await button(page, "Enter manually").click();
  await page
    .getByLabel("Accommodation", { exact: true })
    .fill("Private guest hotel");
  await button(page, "Check details").click();
  await button(page, "Save trip").click();
  const popupPromise = page.waitForEvent("popup");
  await button(page, "Continue with Google").click();
  const popup = await popupPromise;
  await expect(popup.getByText("Fictional provider page")).toBeVisible();
  await popup.goto(String(baseURL) + "/?auth=google-ready&flow=" + flow, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "The signed-in account changed",
  );
  await expect(page.locator(".account")).toHaveCount(0);
  expect(state.saves).toHaveLength(0);
  await button(page, "Close").click();
  await expect(button(page, "Save trip")).toBeVisible();
  await expect(
    page.getByText("Private guest hotel", { exact: true }),
  ).toBeVisible();
});

test("cancelling Google rejects a late callback and leaves the guest notes available", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockGoogle(context);
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await page.getByLabel(/Paste booking text/).fill("Unsaved travel notes");
  await button(page, "Sign in").click();
  const popupPromise = page.waitForEvent("popup");
  await button(page, "Continue with Google").click();
  const popup = await popupPromise;
  await expect(popup.getByText("Fictional provider page")).toBeVisible();
  await button(page, "Cancel Google sign-in").click();
  await expect(button(page, "Continue with Google")).toBeEnabled();
  expect(state.cancellations).toEqual([flow]);
  await expect(
    page.getByText(/Close the Google window if your browser keeps it open/),
  ).toBeVisible();
  // COOP may keep the provider's tab open. A late return must fail even then.
  const late = popup.isClosed() ? await context.newPage() : popup;
  await late.goto(String(baseURL) + "/?auth=google-ready&flow=" + flow, {
    waitUntil: "domcontentloaded",
  });
  await expect(late.getByRole("dialog").getByRole("alert")).toContainText(
    "Google sign-in wasn’t completed",
  );
  await expect(page.locator(".account")).toHaveCount(0);
  expect(state.completions).toEqual([false]);
  expect(state.saves).toHaveLength(0);
  await button(page, "Close").click();
  await expect(page.getByLabel(/Paste booking text/)).toHaveValue(
    "Unsaved travel notes",
  );
  await late.close();
});

test("cancelling while Google starts revokes the flow returned after cancellation", async ({
  page,
  context,
}) => {
  const state = await mockGoogle(context);
  let releaseStart!: () => void;
  const release = new Promise<void>((resolve) => {
    releaseStart = resolve;
  });
  await context.route("**/auth/google", async (route) => {
    await release;
    await route.fulfill({
      json: { url: "https://accounts.google.invalid/fictional-sign-in", flow },
    });
  });
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await page
    .getByLabel(/Paste booking text/)
    .fill("Guest notes before the provider opens");
  await button(page, "Sign in").click();
  await button(page, "Continue with Google").click();
  await button(page, "Cancel Google sign-in").click();
  await expect(button(page, "Continue with Google")).toBeEnabled();
  releaseStart();
  await expect.poll(() => state.cancellations).toEqual([flow]);
  expect(state.completions).toHaveLength(0);
  await button(page, "Close").click();
  await expect(page.getByLabel(/Paste booking text/)).toHaveValue(
    "Guest notes before the provider opens",
  );
  await expect(page.locator(".account")).toHaveCount(0);
});

test("Google accounts use explicit local deletion and cannot claim a reauthentication before completion", async ({
  page,
  context,
}) => {
  const state = await mockGoogle(context, true);
  await page.goto("/");
  await button(page, "My account").click();
  const account = page.getByRole("dialog", { name: "My account" });
  await expect(account.getByText("Signed in with Google")).toBeVisible();
  await expect(account.getByRole("button", { name: "Get recovery code" })).toHaveCount(0);
  await expect(page.getByText(googleUser.username, { exact: true })).toHaveCount(0);
  await button(page, "Delete account").click();
  await expect(page.getByLabel("Confirm password")).toHaveCount(0);
  const popupPromise = page.waitForEvent("popup");
  await button(page, "Sign in with Google again").click();
  const popup = await popupPromise;
  await expect(popup.getByText("Fictional provider page")).toBeVisible();
  await expect(button(page, "I’ve finished signing in")).toHaveCount(0);
  await expect(page.getByText("Google sign-in confirmed.")).toHaveCount(0);
  await expect(button(page, "Permanently delete account")).toBeDisabled();
  await button(page, "Cancel Google sign-in").click();
  await page.getByLabel("Type DELETE to confirm").fill("delete");
  await button(page, "Permanently delete account").click();
  expect(state.erasures).toHaveLength(0);
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button(page, "Permanently delete account").click();
  await expect(button(page, "Sign in")).toBeVisible();
  expect(state.erasures).toEqual([{ action: "erase", confirmation: "DELETE" }]);
  expect(state.headers).toContain(encodeURIComponent(googleUser.username));
});

test("the mobile Google account menu opens pricing and restores focus without showing the alias", async ({
  page,
  context,
}) => {
  await mockGoogle(context, true);
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/");
  const opener = button(page, "My account");
  await opener.click();
  const account = page.getByRole("dialog", { name: "My account" });
  await expect(account.getByText("Signed in with Google")).toBeVisible();
  await expect(account).not.toContainText(googleUser.username);
  await account.getByRole("button", { name: "Plans and pricing" }).click();
  const pricing = page.getByRole("dialog", { name: "Gateleaf pricing" });
  await expect(pricing).toBeVisible();
  await expect(pricing.getByRole("button", { name: "Choose Starter" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pricing).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("an unavailable Google provider leaves local sign-in and recovery available", async ({
  page,
}) => {
  await page.route("**/api/workspace", (route) =>
    route.fulfill({
      json: { user: null, googleSignIn: false, trips: [], members: {} },
    }),
  );
  await page.goto("/");
  await button(page, "Sign in").click();
  await expect(button(page, "Continue with Google")).toHaveCount(0);
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await button(page, "Forgot password?").click();
  await expect(page.getByLabel("Recovery code", { exact: true })).toBeVisible();
});

// GL-043: Google first, with Google's own mark; account creation by default.
test("new visitors start with an account and see Continue with Google first", async ({
  page,
  context,
}) => {
  await mockGoogle(context);
  await page.goto("/");
  await button(page, "I already have bookings").click();
  await page
    .getByLabel(/Paste booking text/)
    .fill("Arrive in Tokyo on 3 April 2027.");
  await button(page, "Sign in to review").click();
  const dialog = page.getByRole("dialog", { name: "Create your account" });
  const google = dialog.getByRole("button", { name: "Continue with Google" });
  await expect(google).toBeVisible();
  for (const colour of ["#EA4335", "#4285F4", "#FBBC05", "#34A853"])
    await expect(google.locator(`svg path[fill="${colour}"]`)).toHaveCount(1);
  // Username sign-up stays one tap away.
  await expect(dialog.getByLabel("Username")).toHaveCount(0);
  await button(page, "Use a username and password instead").click();
  await expect(dialog.getByLabel("Username")).toBeVisible();
  await expect(dialog).toContainText(
    "Save this code somewhere safe — it’s the only way to reset your password if you forget it.",
  );
  await expect(dialog).not.toContainText("losing your saved trips");
  await button(page, "Already have an account? Sign in").click();
  const signIn = page.getByRole("dialog", { name: "Welcome back" });
  await expect(signIn.getByLabel("Username")).toBeVisible();
  await expect(
    signIn.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
});

test("a blocked popup falls back to a same-tab Google redirect that brings the plan back", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockGoogle(context);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  const prompt = "Help me plan ten relaxed days in Japan in April";
  await page.goto("/");
  await page
    .getByLabel("What would you like to do in Japan?", { exact: true })
    .fill(prompt);
  await button(page, "Sign in").click();
  await button(page, "Continue with Google").click();
  await page.waitForURL("https://accounts.google.invalid/**");
  await expect(page.getByText("Fictional provider page")).toBeVisible();
  await page.goto(String(baseURL) + "/?auth=google-ready&flow=" + flow);
  await expect(page.locator(".account")).toBeVisible();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].planning?.prompt).toBe(prompt);
  expect(state.headers).toContain(encodeURIComponent(googleUser.username));
  await expect(
    page.getByLabel("What would you like to do in Japan?", { exact: true }),
  ).toHaveValue(prompt);
  await expect(page.getByText(/close this window/)).toHaveCount(0);
});

test.describe("inside an in-app browser", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 361.0.0.35.82",
  });
  test("Google uses the same tab and first names work that would not come back", async ({
    page,
    context,
  }) => {
    let popups = 0;
    context.on("page", () => popups++);
    await mockGoogle(context);
    await page.goto("/");
    // Wait for the page before choosing: the Plan home offers the bookings
    // link, while the Documents tab shows Enter manually directly.
    const bookings = button(page, "I already have bookings");
    const manual = button(page, "Enter manually");
    await expect(bookings.or(manual).first()).toBeVisible();
    if (await bookings.isVisible()) await bookings.click();
    await manual.click();
    await page
      .getByLabel("Accommodation", { exact: true })
      .fill("Fictional Kyoto Stay");
    await button(page, "Check details").click();
    await button(page, "Save trip").click();
    const dialog = page.getByRole("dialog", { name: "Save your trip" });
    await expect(dialog).toContainText("You’re in Instagram’s browser");
    await button(page, "Continue with Google").click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Google opens in this tab.",
    );
    await expect(dialog.getByRole("alert")).toContainText(
      "the dates and hotels you entered",
    );
    await expect(dialog.getByLabel("Username")).toHaveCount(0);
    await button(page, "Use a username instead").click();
    await expect(dialog.getByLabel("Username")).toBeVisible();
    await button(page, "Close").click();
    // Notes the privacy check flags are not kept by tab recovery, so the
    // choice names them too.
    await button(page, "Documents").click();
    await page
      .getByLabel(/Paste booking text/)
      .fill("Hotel booking PNR ABC1234 for 3 April");
    await button(page, "Save trip").click();
    await button(page, "Continue with Google").click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Nothing in this tab is kept while you are away.",
    );
    await expect(dialog.getByRole("alert")).toContainText(
      "your unfinished plan and notes",
    );
    await button(page, "Continue to Google").click();
    await page.waitForURL("https://accounts.google.invalid/**");
    // No popup window was opened; Google ran in the same tab.
    expect(popups).toBe(0);
  });
});
