import { expect, test } from "@playwright/test";
import { confirmNewDelhiRoute } from "./scope";

test("usage counters only send anonymous, bodyless events in an enabled build", async ({
  page,
}) => {
  const events: string[] = [];
  const invalid: string[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/api/metrics")) return;
    const request = response.request();
    events.push(request.headers()["x-gateleaf-event"]);
    if (
      request.postData() ||
      request.headers().cookie ||
      request.headers().referer ||
      response.status() !== 204
    )
      invalid.push("Unexpected payload or status " + response.status());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "I already have bookings" }).click();
  await page.getByRole("button", { name: "Travelers", exact: true }).click();
  await confirmNewDelhiRoute(page);
  if (process.env.NEXT_PUBLIC_GATELEAF_METRICS === "1") {
    await expect
      .poll(() => events.slice().sort())
      .toEqual(["checklist", "first_under_60s", "opened"]);
  } else {
    expect(events).toEqual([]);
    const disabled = await page.request.post("/api/metrics");
    expect(disabled.status()).toBe(404);
  }
  expect(invalid).toEqual([]);
});
