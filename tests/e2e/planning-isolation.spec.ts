import { expect, test, type Page } from "@playwright/test";
import { openMyTrips } from "./scope";
import { newTrip } from "../../src/lib/trip";
import type { Trip, Workspace } from "../../src/lib/types";

const ownerA = "PlanningOwnerA";
const ownerB = "PlanningOwnerB";
const privateRequest = "Japan pottery trip for the first isolated account";
const otherRequest = "Japan gardens trip for the second isolated account";
const privateContext = {
  timing: "Flexible",
  duration: "1 day",
  party: "Solo",
  departure: "",
  interests: "Pottery",
  budget: "",
  pace: "Relaxed",
};
const lateOutline = {
  title: "Late outline belonging to the first account",
  summary: "A provisional route that must never reappear after sign-out.",
  assumptions: ["Dates remain unknown."],
  days: [{ day: 1, place: "Tokyo", activity: "Visit a pottery workshop." }],
  questions: ["How long would you like to travel?"],
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

function gate() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

async function isolatedWorkspace(page: Page) {
  const first: Trip = {
    ...newTrip("First account's private trip"),
    version: 1,
    planning: {
      prompt: privateRequest,
      context: privateContext,
      briefFrom: privateRequest,
      collecting: true,
    },
  };
  const second: Trip = {
    ...newTrip("Second account's private trip"),
    version: 1,
    planning: { prompt: otherRequest },
  };
  let workspace: Workspace = {
    user: { username: ownerA },
    trips: [first],
    members: {},
  };
  const logoutStarted = gate();
  const finishLogout = gate();
  const planStarted = gate();
  const finishPlan = gate();
  const planSettled = gate();
  const saves: { owner: string; trip: Trip }[] = [];
  await page.route("**/api/workspace", async (route) => {
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON();
      if (data.action === "logout") {
        logoutStarted.release();
        await finishLogout.pending;
        workspace = { user: null, trips: [], members: {} };
      } else if (data.action === "save") {
        const owner = route.request().headers()["x-gateleaf-user"] ?? "";
        saves.push({ owner, trip: data.trip });
        // Match the real account guard: a detached writer cannot use another
        // identity. Its failed response must not put the old draft back on screen.
        if (
          !workspace.user ||
          owner !== encodeURIComponent(workspace.user.username)
        ) {
          await route.fulfill({
            status: 401,
            json: { error: "The active account changed." },
          });
          return;
        }
        const trip = { ...data.trip, version: data.trip.version + 1 };
        workspace = { ...workspace, trips: [trip] };
      }
    }
    await route.fulfill({ json: workspace });
  });
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { provider: "bedrock", configured: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({
      mode: "plan",
      prompt: privateRequest,
      context: privateContext,
    });
    planStarted.release();
    await finishPlan.pending;
    try {
      await route.fulfill({ json: { plan: lateOutline } });
    } catch {
      // Correct cancellation can close the intercepted request before release.
    } finally {
      planSettled.release();
    }
  });
  return {
    logoutStarted,
    finishLogout,
    planStarted,
    finishPlan,
    planSettled,
    saves,
    switchIdentity() {
      workspace = { user: { username: ownerB }, trips: [second], members: {} };
    },
    readWorkspace() {
      return structuredClone(workspace);
    },
  };
}

async function beginDelayedPlan(
  page: Page,
  state: Awaited<ReturnType<typeof isolatedWorkspace>>,
) {
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Plan your Japan trip" }),
  ).toContainText(privateRequest);
  await page.clock.install();
  await button(page, "Build my Japan plan").click();
  await state.planStarted.pending;
  await expect(button(page, "Stop planning")).toBeVisible();
}

test("a planning response released during logout cannot queue a detached save or restore private text", async ({
  page,
}) => {
  const state = await isolatedWorkspace(page);
  try {
    await beginDelayedPlan(page, state);
    await page.getByRole("button", { name: new RegExp(ownerA) }).click();
    await button(page, "Sign out").click();
    await state.logoutStarted.pending;

    // Deliver the model response while the logout request is still in flight.
    // If accepted, it queues the writer whose debounce would fire after logout.
    state.finishPlan.release();
    await state.planSettled.pending;
    await page.clock.runFor(100);
    state.finishLogout.release();
    await expect(button(page, "Sign in")).toBeVisible();
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue("");

    // Exercise the late-writer window rather than checking only the first render.
    await page.clock.runFor(1_000);
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue("");
    await expect(
      page.getByRole("heading", { name: lateOutline.title }),
    ).toHaveCount(0);
    expect(state.saves).toEqual([]);
    expect(state.readWorkspace()).toEqual({
      user: null,
      trips: [],
      members: {},
    });
    expect(
      await page.evaluate(() => JSON.stringify(sessionStorage)),
    ).not.toContain(privateRequest);
    await page.reload();
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue("");
  } finally {
    state.finishPlan.release();
    state.finishLogout.release();
  }
});

test("an identity refresh drops the previous account's recovery copy and delayed planning output", async ({
  page,
}) => {
  const state = await isolatedWorkspace(page);
  try {
    await beginDelayedPlan(page, state);
    await expect
      .poll(async () => page.evaluate(() => JSON.stringify(sessionStorage)))
      .toContain(privateRequest);
    state.switchIdentity();
    await openMyTrips(page);
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue(otherRequest);
    await expect(
      page.getByRole("button", { name: new RegExp(ownerB) }),
    ).toBeVisible();

    state.finishPlan.release();
    await state.planSettled.pending;
    await page.clock.runFor(1_000);
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue(otherRequest);
    await expect(
      page.getByRole("heading", { name: lateOutline.title }),
    ).toHaveCount(0);
    expect(state.saves).toEqual([]);
    expect(state.readWorkspace().trips[0].planning?.prompt).toBe(otherRequest);
    const recovery = await page.evaluate(() => JSON.stringify(sessionStorage));
    expect(recovery).not.toContain(privateRequest);
    expect(recovery).not.toContain(lateOutline.title);
    await page.reload();
    await expect(
      page.getByLabel("What would you like to do in Japan?"),
    ).toHaveValue(otherRequest);
  } finally {
    state.finishPlan.release();
    state.finishLogout.release();
  }
});

test("a temporary workspace outage during reload preserves the recoverable request for the next successful load", async ({
  page,
}) => {
  let unavailable = false;
  await page.route("**/api/workspace", (route) =>
    route.fulfill(
      unavailable
        ? { status: 503, json: { error: "Temporary workspace outage." } }
        : { json: { user: null, trips: [], members: {} } },
    ),
  );
  await page.route("**/api/plan", (route) =>
    route.fulfill({ json: { provider: "bedrock", configured: true } }),
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  const input = page.getByLabel("What would you like to do in Japan?");
  const request = "My unsent Japan request must survive a temporary outage";
  await input.fill(request);
  await expect
    .poll(async () => page.evaluate(() => JSON.stringify(sessionStorage)))
    .toContain(request);

  unavailable = true;
  await page.reload();
  await expect(
    page.getByText(
      "Couldn’t connect to your workspace. Guest mode is still available.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain(
    request,
  );

  unavailable = false;
  await page.reload();
  await expect(input).toHaveValue(request);
});
