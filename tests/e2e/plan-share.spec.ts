import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { newTrip } from "../../src/lib/trip";
import type { PlanningPlan } from "../../src/lib/planning";

// Synthetic plan and brief. Markers must never reach a PDF, link or page.
const markers = {
  prompt: "PROMPT-MARKER japan trip in april with my partner",
  timing: "TIMING-MARKER April 2027",
  party: "PARTY-MARKER me and my partner",
  budget: "BUDGET-MARKER 2.5 lakh each",
  summary: "SUMMARY-MARKER a relaxed couple from Gurugram",
  assumption: "ASSUMPTION-MARKER travelling as a couple",
  question: "QUESTION-MARKER Would you like a ryokan night?",
};
const plan: PlanningPlan = {
  title: "Kyoto and Nara at a Gentle Pace",
  summary: markers.summary,
  assumptions: [markers.assumption],
  questions: [markers.question],
  days: [
    {
      day: 1,
      place: "Kyoto",
      activity:
        "Arrive, settle in near Gion and take an evening walk by the river.",
      base: "Kyoto",
      estimateInr: { low: 3000, high: 5000 },
    },
    {
      day: 2,
      place: "Kyoto",
      activity: "Moss gardens in the morning, then a vegetarian temple lunch.",
      base: "Kyoto",
      estimateInr: { low: 3500, high: 6000 },
    },
    {
      day: 3,
      place: "Nara",
      activity: "Deer park walk and Tōdai-ji, back to Kyoto for dinner.",
      base: "Kyoto",
      estimateInr: { low: 2500, high: 4500 },
    },
  ],
  transport: "Kintetsu trains link Kyoto and Nara in about 45 minutes.",
  tips: ["Carry coins for temple lockers."],
};
const fileName = "Japan-trip-plan-Kyoto-and-Nara-at-a-Gentle-Pace.pdf";
const context = {
  timing: markers.timing,
  duration: "3 days",
  party: markers.party,
  departure: "",
  interests: "",
  budget: markers.budget,
  pace: "",
};
const trip = {
  ...newTrip(plan.title),
  title: plan.title,
  planning: {
    prompt: markers.prompt,
    context,
    plan,
    generatedFrom: markers.prompt,
    briefFrom: markers.prompt,
  },
};
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Share your plan" });

// Recover a guest planning draft from tab storage, as after a reload.
async function seedGuest(page: Page, value: PlanningPlan = plan) {
  const record = JSON.stringify({
    owner: null,
    section: "Plan",
    trip: {
      id: trip.id,
      title: value.title,
      version: 0,
      planning: { ...trip.planning, plan: value },
    },
  });
  await page.addInitScript(`
    if (!sessionStorage.getItem("gateleaf.intake-draft.v1")) {
      const record = ${record};
      record.expires = Date.now() + 3600000;
      sessionStorage.setItem("gateleaf.intake-draft.v1", JSON.stringify(record));
    }
  `);
}
// A phone that can share files: record what reaches the share sheet.
async function mockShareSheet(page: Page) {
  await page.addInitScript(`
    window.__shared = [];
    Object.defineProperty(navigator, "canShare", { configurable: true, value: function (data) { return !!(data && ((data.files && data.files.length) || data.url)); } });
    Object.defineProperty(navigator, "share", { configurable: true, value: async function (data) {
      window.__shared.push({ title: data.title, text: data.text, url: data.url, files: (data.files || []).map(function (f) { return { name: f.name, type: f.type, size: f.size }; }) });
    } });
  `);
}
async function pdfText(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: bytes,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    let text = "";
    for (let index = 1; index <= pdf.numPages; index++) {
      const content = await (await pdf.getPage(index)).getTextContent();
      text += content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
    }
    return text.replace(/\s+/g, " ");
  } finally {
    await task.destroy();
  }
}
// A signed-in owner whose trip (with its plan) is saved on the server.
async function signedInOwner(page: Page, baseURL: string) {
  const username = "Sharer" + randomBytes(4).toString("hex");
  const password = randomBytes(18).toString("hex");
  const headers = { origin: baseURL, "content-type": "application/json" };
  await page.goto("/");
  expect(
    (
      await page.request.post("/api/workspace", {
        headers,
        data: { action: "register", username, password },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await page.request.post("/api/workspace", {
        headers,
        data: { action: "save", trip },
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: plan.title, level: 2 }),
  ).toBeVisible();
  return username;
}
async function createLink(page: Page) {
  await btn(page, "Share").click();
  await btn(page, "Create share link").click();
  const field = dialog(page).getByLabel("Your link");
  await expect(field).toBeFocused();
  return field.inputValue();
}
async function visit(browser: Browser, url: string, width: number) {
  const visitor = await browser.newContext({
    viewport: { width, height: width > 500 ? 900 : 844 },
  });
  const page = await visitor.newPage();
  const response = await page.goto(url);
  return { visitor, page, response };
}

test("a guest downloads a designed PDF and sends it through the share sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockShareSheet(page);
  await seedGuest(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: plan.title, level: 2 }),
  ).toBeVisible();
  await expect(btn(page, "Download plan")).toHaveCount(0);

  const pending = page.waitForEvent("download");
  await btn(page, "Download PDF").click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(fileName);
  const bytes = new Uint8Array(await readFile((await download.path())!));
  const text = await pdfText(bytes);
  for (const expected of [
    plan.title,
    "Provisional ideas — no bookings are confirmed.",
    "Moss gardens",
    "Overnight: Kyoto",
    "₹9,000–15,500",
    "Kintetsu",
  ])
    expect(text).toContain(expected);
  for (const marker of Object.values(markers))
    expect(text).not.toContain(marker);

  await btn(page, "Share").click();
  await expect(dialog(page)).toContainText(
    "not your request, answers, documents or account",
  );
  const sharePdf = btn(page, "Share PDF…");
  await expect(sharePdf).toBeEnabled();
  await sharePdf.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __shared: unknown[] }).__shared.length,
      ),
    )
    .toBe(1);
  const [shared] = await page.evaluate(
    () =>
      (
        window as unknown as {
          __shared: {
            title: string;
            text: string;
            url?: string;
            files: { name: string; type: string; size: number }[];
          }[];
        }
      ).__shared,
  );
  expect(shared.title).toBe(plan.title);
  expect(shared.text).toBe(
    `${plan.title}\n3 days in Japan · Kyoto\nProvisional ideas, nothing booked yet.`,
  );
  expect(shared.files).toEqual([
    { name: fileName, type: "application/pdf", size: expect.any(Number) },
  ]);
  expect(shared.files[0].size).toBeGreaterThan(20_000);
  // A link needs an account, so the owner can always stop sharing it.
  await expect(btn(page, "Sign in to create a link")).toBeVisible();
  await expect(btn(page, "Create share link")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("an owner's link opens for anyone, previews well and stops on request", async ({
  page,
  browser,
  request,
  baseURL,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const username = await signedInOwner(page, baseURL!);
  const url = await createLink(page);
  expect(url).toMatch(new RegExp(`^${baseURL}/p/[A-Za-z0-9_-]{22}$`));
  const until = new Date(Date.now() + 30 * 86_400_000).toLocaleDateString(
    "en-IN",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
    },
  );
  await expect(dialog(page)).toContainText(
    `Anyone with this link can view the plan until ${until}`,
  );
  await expect(dialog(page).getByRole("status")).toHaveText("Link created.");
  const whatsapp = await dialog(page)
    .getByRole("link", { name: "Share on WhatsApp" })
    .getAttribute("href");
  expect(whatsapp).toBe(
    "https://wa.me/?text=" +
      encodeURIComponent(
        `*${plan.title}*\n3 days in Japan · Kyoto\nProvisional ideas, nothing booked yet.\n${url}`,
      ),
  );
  await btn(page, "Copy link").click();
  await expect(dialog(page).getByRole("status")).toHaveText("Link copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

  for (const width of [1440, 390]) {
    const {
      visitor,
      page: shared,
      response,
    } = await visit(browser, url, width);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(
      shared.getByRole("heading", { level: 1, name: plan.title }),
    ).toBeVisible();
    await expect(
      shared.getByRole("note", { name: "Provisional plan" }),
    ).toContainText("Provisional ideas — no bookings are confirmed.");
    await expect(
      shared.getByRole("heading", { level: 3, name: "Day 3: Nara" }),
    ).toBeVisible();
    await expect(shared.getByText("Overnight: Kyoto").first()).toBeVisible();
    await expect(
      shared.getByText("Rough spend ₹3,000–5,000 per person"),
    ).toBeVisible();
    await expect(
      shared.getByRole("link", { name: "Plan your own Japan trip" }),
    ).toHaveAttribute("href", "/");
    await expect(
      shared.getByRole("region", { name: "Your shared link" }),
    ).toHaveCount(0);
    const html = await shared.content();
    for (const secret of [...Object.values(markers), username, "lakh"])
      expect(html).not.toContain(secret);
    expect(
      await shared.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await visitor.close();
  }

  // Link previews: WhatsApp and Instagram's crawler read the head without JS.
  for (const agent of ["WhatsApp/2.23.20.0 A", "facebookexternalhit/1.1"]) {
    const preview = await request.get(url, {
      headers: { "user-agent": agent },
    });
    const head = (await preview.text()).split("</head>")[0];
    expect(head).toContain(
      `<meta property="og:title" content="${plan.title}"/>`,
    );
    expect(head).toContain(
      '<meta property="og:description" content="A 3-day provisional Japan plan: Kyoto. Ideas to discuss, nothing booked yet."/>',
    );
    expect(head).toContain(
      `<meta property="og:image" content="${baseURL}/plan-share/og.jpg"/>`,
    );
    expect(head).toContain(`<meta property="og:url" content="${url}"/>`);
    expect(head).toContain(
      '<meta name="twitter:card" content="summary_large_image"/>',
    );
    expect(head).toMatch(
      /<meta name="robots" content="noindex, nofollow, nocache"\/>/,
    );
    for (const marker of Object.values(markers))
      expect(head).not.toContain(marker);
  }
  const image = await request.get("/plan-share/og.jpg");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/jpeg");

  await dialog(page)
    .getByRole("button", { name: "Stop sharing this link" })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Stop sharing", exact: true })
    .click();
  await expect(dialog(page).getByRole("status")).toHaveText(
    "Sharing stopped. The link no longer works for anyone.",
  );
  await expect(btn(page, "Create share link")).toBeFocused();
  for (const width of [1440, 390]) {
    const { visitor, page: gone, response } = await visit(browser, url, width);
    expect(response?.status()).toBe(404);
    await expect(gone.getByRole("heading", { level: 1 })).toHaveText(
      "This plan link isn’t available.",
    );
    await expect(
      gone.getByRole("link", { name: "Plan your own Japan trip" }),
    ).toBeVisible();
    expect(await gone.content()).not.toContain(plan.title);
    await visitor.close();
  }
  const stopped = await request.get(url, {
    headers: { "user-agent": "WhatsApp/2.23.20.0 A" },
  });
  expect(await stopped.text()).not.toContain(plan.title);
});

test("the owner can stop sharing from the shared page and update the link after edits", async ({
  page,
  browser,
  baseURL,
}) => {
  await signedInOwner(page, baseURL!);
  const url = await createLink(page);
  await dialog(page).getByRole("button", { name: "Close" }).click();

  // Editing a day makes the snapshot stale until the owner updates it.
  await page.getByRole("button", { name: "Edit day" }).first().click();
  await page
    .getByLabel("Day 1 ideas")
    .fill("Arrive and walk the Kamo river at dusk.");
  await btn(page, "Done").click();
  await btn(page, "Share").click();
  await expect(dialog(page)).toContainText(
    "Your plan has changed since you shared it.",
  );
  await btn(page, "Update the shared plan").click();
  await expect(dialog(page).getByRole("status")).toHaveText(
    "Shared plan updated. The same link now shows this version.",
  );
  expect(await dialog(page).getByLabel("Your link").inputValue()).toBe(url);
  const { visitor, page: fresh } = await visit(browser, url, 1440);
  await expect(
    fresh.getByText("Arrive and walk the Kamo river at dusk."),
  ).toBeVisible();
  await visitor.close();

  // The owner's own session recognises the link; nobody else's does.
  const own = await page.context().newPage();
  await own.goto(url);
  const bar = own.getByRole("region", { name: "Your shared link" });
  await expect(bar).toContainText("You shared this plan.");
  await bar.getByRole("button", { name: "Stop sharing" }).click();
  await expect(bar).toContainText("Stop sharing this link?");
  await bar.getByRole("button", { name: "Stop sharing" }).click();
  await expect(bar.getByRole("status")).toContainText("Sharing stopped.");
  const after = await visit(browser, url, 390);
  expect(after.response?.status()).toBe(404);
  await after.visitor.close();
});

test("identifiers in a plan keep it out of every share", async ({ page }) => {
  await mockShareSheet(page);
  await seedGuest(page, {
    ...plan,
    days: plan.days.map((day, index) =>
      index
        ? day
        : {
            ...day,
            activity: "Check in with passport number A1234567 at the desk.",
          },
    ),
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: plan.title, level: 2 }),
  ).toBeVisible();
  await btn(page, "Share").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Remove passport numbers, booking references, personal identifiers and financial details",
  );
  await expect(btn(page, "Share PDF…")).toBeDisabled();
});

test("unknown and malformed links show the same friendly page", async ({
  page,
  request,
}) => {
  for (const path of ["/p/AAAAAAAAAAAAAAAAAAAAAA", "/p/not-a-real-token"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This plan link isn’t available.",
    );
  }
  // A link preview for a missing plan is generic and carries no plan details.
  const preview = await request.get("/p/AAAAAAAAAAAAAAAAAAAAAA", {
    headers: { "user-agent": "WhatsApp/2.23.20.0 A" },
  });
  expect(preview.status()).toBe(404);
  const head = (await preview.text()).split("</head>")[0];
  expect(head).toContain("<title>Gateleaf — Plan your Japan trip</title>");
  expect(head).toContain('<meta name="robots" content="noindex"/>');
  expect(head).not.toContain("og:image");
});
