import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
const directory = mkdtempSync(join(tmpdir(), "gateleaf-plan-share-"));
process.env.GATELEAF_DATA_DIR = directory;
delete process.env.GATELEAF_ENCRYPTION_KEY;
delete process.env.GATELEAF_ORIGIN;
import { GET as shareGet, POST as sharePost } from "../src/app/api/share/route";
import { POST as workspacePost } from "../src/app/api/workspace/route";
import { sharedPlanFrom, type SharedPlan } from "../src/lib/plan-share";
import type { PlanningPlan } from "../src/lib/planning";
import { currentUser } from "../src/lib/server/auth";
import { database } from "../src/lib/server/db";
import {
  readShare,
  shareLifetime,
  shareOrigin,
  shareTrip,
} from "../src/lib/server/shares";
import { newTrip } from "../src/lib/trip";
import type { Reply, Trip } from "../src/lib/types";

after(() => {
  database().close();
  rmSync(directory, { recursive: true, force: true });
});

const origin = "http://127.0.0.1:3026";
const password = randomBytes(20).toString("hex");
const markers = {
  prompt: "PROMPT-MARKER-4d1c plan our honeymoon in Japan",
  timing: "TIMING-MARKER April",
  party: "PARTY-MARKER me and my partner",
  budget: "BUDGET-MARKER 2.5 lakh",
  summary: "SUMMARY-MARKER couple from Gurugram",
  assumption: "ASSUMPTION-MARKER travelling as a couple",
  question: "QUESTION-MARKER Ryokan or hotel?",
};
const outline: PlanningPlan = {
  title: "Synthetic Kyoto Gardens Plan",
  summary: markers.summary,
  assumptions: [markers.assumption],
  questions: [markers.question],
  days: [
    {
      day: 1,
      place: "Kyoto",
      activity: "Synthetic-activity-one: moss gardens and a slow tea.",
      base: "Kyoto",
      estimateInr: { low: 3000, high: 5000 },
    },
    {
      day: 2,
      place: "Nara",
      activity: "Synthetic-activity-two: deer park walk and Tōdai-ji.",
      base: "Kyoto",
    },
  ],
  transport: "Kintetsu trains link Kyoto and Nara.",
  tips: ["Carry coins for temple lockers."],
};

type Session = { cookie: string; username: string };
async function workspace(session: Session, action: unknown, status = 200) {
  const response = await workspacePost(
    new Request(origin + "/api/workspace", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: session.cookie,
      },
      body: JSON.stringify(action),
    }),
  );
  const data = (await response.json()) as Reply & { error?: string };
  assert.equal(response.status, status, data.error);
  const cookie = response.headers.get("set-cookie");
  if (cookie) session.cookie = cookie.split(";")[0];
  return data;
}
async function register(username: string) {
  const session = { cookie: "", username };
  await workspace(session, { action: "register", username, password });
  return session;
}
function tripWithPlan(): Trip {
  const trip = newTrip("Synthetic trip");
  return {
    ...trip,
    planning: {
      prompt: markers.prompt,
      context: {
        timing: markers.timing,
        duration: "2 days",
        party: markers.party,
        departure: "",
        interests: "",
        budget: markers.budget,
        pace: "",
      },
      plan: outline,
      generatedFrom: markers.prompt,
      briefFrom: markers.prompt,
    },
  };
}
async function savedTrip(session: Session) {
  const trip = tripWithPlan();
  const reply = await workspace(session, { action: "save", trip });
  return reply.trips.find((saved) => saved.id === trip.id)!;
}
async function api(
  session: Session | null,
  body: unknown,
  {
    status = 200,
    headers = {},
  }: { status?: number; headers?: Record<string, string> } = {},
) {
  const response = await sharePost(
    new Request(origin + "/api/share", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        ...(session ? { cookie: session.cookie } : {}),
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  const data = await response.json();
  assert.equal(response.status, status, data.error);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  if (status !== 200) assert.deepEqual(Object.keys(data), ["error"]);
  return data;
}
async function list(session: Session, trip: string, status = 200) {
  const response = await shareGet(
    new Request(origin + "/api/share?trip=" + trip, {
      headers: {
        cookie: session.cookie,
        "X-Gateleaf-User": encodeURIComponent(session.username),
      },
    }),
  );
  const data = await response.json();
  assert.equal(response.status, status, data.error);
  return data;
}
const shared = () => sharedPlanFrom(outline);

test("a signed-in owner creates, reuses, updates and stops a read-only link", async () => {
  const owner = await register("ShareOwner");
  const trip = await savedTrip(owner);
  assert.deepEqual(await list(owner, trip.id), { link: null });

  const before = Date.now();
  const created = await api(owner, {
    action: "share",
    trip: trip.id,
    plan: shared(),
  });
  assert.equal(created.created, true);
  assert.match(created.token, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(created.url, `${origin}/p/${created.token}`);
  assert.deepEqual(created.plan, shared());
  assert.ok(created.expires >= before + shareLifetime - 1000);
  assert.ok(created.expires <= Date.now() + shareLifetime);

  const listed = await list(owner, trip.id);
  assert.equal(listed.link.token, created.token);
  assert.equal(listed.link.url, created.url);

  const visible = await readShare(created.token);
  assert.deepEqual(visible?.plan, shared());
  assert.deepEqual(Object.keys(visible!), ["plan", "updated", "expires"]);

  // A changed plan replaces the snapshot behind the same URL.
  const changed: SharedPlan = {
    ...shared(),
    title: "Synthetic Kyoto Gardens, revised",
  };
  const updated = await api(owner, {
    action: "share",
    trip: trip.id,
    plan: changed,
  });
  assert.equal(updated.created, false);
  assert.equal(updated.token, created.token);
  assert.equal((await readShare(created.token))?.plan.title, changed.title);

  // Only the signed-in owner is recognised on the public page.
  assert.deepEqual(
    await api(owner, { action: "owner", token: created.token }),
    {
      owner: true,
      expires: updated.expires,
    },
  );
  assert.deepEqual(await api(null, { action: "owner", token: created.token }), {
    owner: false,
  });
  const stranger = await register("ShareStranger");
  assert.deepEqual(
    await api(stranger, { action: "owner", token: created.token }),
    {
      owner: false,
    },
  );
  assert.deepEqual(
    await api(stranger, { action: "stop", token: created.token }),
    {
      stopped: false,
    },
  );
  assert.ok(await readShare(created.token));

  assert.deepEqual(await api(owner, { action: "stop", token: created.token }), {
    stopped: true,
  });
  assert.equal(await readShare(created.token), null);
  assert.deepEqual(await list(owner, trip.id), { link: null });

  // Stopping and sharing again issues a new, different link.
  const again = await api(owner, {
    action: "share",
    trip: trip.id,
    plan: shared(),
  });
  assert.equal(again.created, true);
  assert.notEqual(again.token, created.token);
  assert.equal(await readShare(created.token), null);
});

test("no prompt, brief, summary or token is readable in the stored database", async () => {
  const owner = await register("ShareLeakCheck");
  const trip = await savedTrip(owner);
  const created = await api(owner, {
    action: "share",
    trip: trip.id,
    plan: shared(),
  });
  // The client sends only the outline; a hostile client sending more is refused.
  await api(
    owner,
    {
      action: "share",
      trip: trip.id,
      plan: { ...shared(), summary: markers.summary },
    },
    { status: 400 },
  );
  const row = database()
    .prepare(
      "SELECT * FROM plan_shares WHERE digest IS NOT NULL ORDER BY updated DESC LIMIT 1",
    )
    .get() as Record<string, string>;
  assert.deepEqual(Object.keys(row), [
    "digest",
    "account",
    "trip",
    "token",
    "data",
    "updated",
    "expires",
  ]);
  const stored = JSON.stringify(row);
  database().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const disk = readFileSync(join(directory, "gateleaf.sqlite")).toString(
    "latin1",
  );
  for (const secret of [
    created.token,
    outline.title,
    "Synthetic-activity-one",
    "Kintetsu",
    ...Object.values(markers),
  ]) {
    assert.ok(!stored.includes(secret), secret);
    assert.ok(!disk.includes(secret), secret);
  }
  const page = JSON.stringify(await readShare(created.token));
  for (const secret of Object.values(markers))
    assert.ok(!page.includes(secret), secret);
});

test("requests are same-origin, signed in, bounded and privacy-checked", async () => {
  const owner = await register("ShareGuard");
  const trip = await savedTrip(owner);
  const body = { action: "share", trip: trip.id, plan: shared() };
  await api(null, body, { status: 401 });
  const foreign: Record<string, string>[] = [
    { origin: "https://not-gateleaf.invalid" },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
  ];
  for (const headers of foreign)
    await api(owner, body, { status: 403, headers });
  await api(owner, body, {
    status: 415,
    headers: { "content-type": "text/plain" },
  });
  await api(owner, "{", { status: 400 });
  await api(
    owner,
    { action: "share", trip: "../x", plan: shared() },
    { status: 400 },
  );
  await api(owner, { ...body, extra: true }, { status: 400 });
  await api(
    owner,
    { ...body, plan: { ...shared(), title: "x".repeat(140_000) } },
    { status: 413 },
  );
  await api(
    owner,
    {
      ...body,
      plan: {
        ...shared(),
        days: [
          { day: 1, place: "Kyoto", activity: "Book via https://example.com" },
        ],
      },
    },
    { status: 400 },
  );
  for (const activity of [
    "Passport number A1234567 at the desk.",
    "Hotel booking reference: QX7Z2K9 at check-in.",
    "Pay with card 4111 1111 1111 1111.",
  ]) {
    const result = await api(
      owner,
      {
        ...body,
        plan: { ...shared(), days: [{ day: 1, place: "Kyoto", activity }] },
      },
      { status: 422 },
    );
    assert.match(result.error, /Remove passport numbers/);
  }
  await api(owner, body, {
    status: 409,
    headers: { "X-Gateleaf-User": encodeURIComponent("SomeoneElse") },
  });
  // An unsaved (or someone else's) trip cannot be shared.
  const missing = await api(
    owner,
    { ...body, trip: newTrip("Unsaved").id },
    { status: 409 },
  );
  assert.match(missing.error, /Save this trip first/);
  const stranger = await register("ShareGuardStranger");
  await api(stranger, body, { status: 409 });
  // None of the refused requests stored anything.
  assert.equal(
    database()
      .prepare("SELECT COUNT(*) AS n FROM plan_shares WHERE trip=?")
      .get(trip.id)?.n,
    0,
  );
  // Guests and malformed tokens never reach a link.
  const guestList = await shareGet(
    new Request(origin + "/api/share?trip=" + trip.id),
  );
  assert.equal(guestList.status, 401);
  assert.equal(await readShare("not-a-token"), null);
  assert.equal(await readShare("A".repeat(22)), null);
});

test("creating links is rate limited per account", async () => {
  const owner = await register("ShareBurst");
  const trip = await savedTrip(owner);
  for (let attempt = 0; attempt < 30; attempt++)
    await api(owner, { action: "share", trip: trip.id, plan: shared() });
  await api(
    owner,
    { action: "share", trip: trip.id, plan: shared() },
    { status: 429 },
  );
});

test("links expire, never outlive their trip and vanish with the trip or account", async () => {
  const owner = await register("ShareLifetime");
  const trip = await savedTrip(owner);
  const user = (await currentUser(
    new Request(origin, { headers: { cookie: owner.cookie } }),
  ))!;
  const now = Date.now();
  const share = await shareTrip(user, trip.id, shared(), now);
  assert.ok(await readShare(share.token, now + shareLifetime - 1000));
  assert.equal(await readShare(share.token, now + shareLifetime + 1), null);
  // Reads purge expired rows at most every five minutes per instance.
  assert.ok(
    database().prepare("SELECT 1 FROM plan_shares WHERE trip=?").get(trip.id),
  );
  assert.equal(
    await readShare(share.token, now + shareLifetime + 6 * 60_000),
    null,
  );
  assert.equal(
    database().prepare("SELECT 1 FROM plan_shares WHERE trip=?").get(trip.id),
    undefined,
  );

  // A trip expiring sooner caps the link, and the date shown is that date.
  const soon = now + 3 * 86_400_000;
  database()
    .prepare("UPDATE trips SET expires=? WHERE id=?")
    .run(soon, trip.id);
  const capped = await shareTrip(user, trip.id, shared(), now);
  assert.equal(capped.expires, soon);
  // An expired trip that is not purged yet already hides its link.
  database()
    .prepare("UPDATE trips SET expires=? WHERE id=?")
    .run(now - 1, trip.id);
  assert.equal(await readShare(capped.token, now), null);
  database()
    .prepare("UPDATE trips SET expires=? WHERE id=?")
    .run(now + 30 * 86_400_000, trip.id);
  assert.ok(await readShare(capped.token, now));

  // Deleting the trip removes the link through the foreign key.
  const latest = (
    await workspace(owner, {
      action: "delete",
      tripId: trip.id,
      version: trip.version,
    })
  ).trips;
  assert.equal(latest.length, 0);
  assert.equal(await readShare(capped.token), null);

  const second = await savedTrip(owner);
  const kept = await shareTrip(user, second.id, shared());
  assert.ok(await readShare(kept.token));
  await workspace(owner, { action: "erase", password });
  assert.equal(await readShare(kept.token), null);
  assert.equal(
    database()
      .prepare("SELECT 1 FROM plan_shares WHERE account=?")
      .get(user.id),
    undefined,
  );
});

test("the public origin is the configured one, or a local address", () => {
  assert.equal(shareOrigin("127.0.0.1:3054"), "http://127.0.0.1:3054");
  assert.equal(shareOrigin("localhost:3026"), "http://localhost:3026");
  assert.equal(shareOrigin("evil.example"), null);
  assert.equal(shareOrigin(null), null);
  process.env.GATELEAF_ORIGIN = "https://gateleaf-app.vercel.app";
  try {
    assert.equal(
      shareOrigin("evil.example"),
      "https://gateleaf-app.vercel.app",
    );
  } finally {
    delete process.env.GATELEAF_ORIGIN;
  }
});
