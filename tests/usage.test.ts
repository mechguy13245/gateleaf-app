import {
  HostedBillingStore,
  LocalBillingStore,
} from "../src/lib/server/usage-store";
import { billingTablesSql, pgliteClient } from "../src/lib/payments";
import { PGlite } from "@electric-sql/pglite";

import assert from "node:assert/strict";
import { test, after } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { POST } from "../src/app/api/workspace/route";
import { POST as analyze } from "../src/app/api/analyze/route";
import { POST as plan } from "../src/app/api/plan/route";
import { POST as rewrite } from "../src/app/api/itinerary/route";
import { billing } from "../src/lib/server/billing";
import { currentUser } from "../src/lib/server/auth";
import { database } from "../src/lib/server/db";
const dir = mkdtempSync(join(tmpdir(), "gateleaf-usage-"));
process.env.GATELEAF_DATA_DIR = dir;
for (const key of [
  "BILLING_DATABASE_URL",
  "GATELEAF_DATABASE_URL",
  "GATELEAF_ORIGIN",
  "VERCEL",
  "GATELEAF_ENCRYPTION_KEY",
])
  delete process.env[key];
Object.assign(process.env, {
  AI_PROVIDER: "anthropic",
  ANTHROPIC_API_KEY: "fixture",
  ANTHROPIC_MODEL_ID: "fixture",
});
after(() => {
  database().close();
  rmSync(dir, { recursive: true, force: true });
});
const origin = "http://127.0.0.1:39849";
async function account() {
  const username = "guest" + randomUUID().slice(0, 8),
    password = randomUUID();
  let cookie = "";
  const request = (body: unknown) =>
    new Request(origin + "/api/workspace", {
      method: "POST",
      headers: { origin, cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const reg = await POST(request({ action: "register", username, password }));
  assert.equal(reg.status, 200);
  cookie = reg.headers.get("set-cookie")!.split(";")[0];
  const user = (await currentUser(request({})))!;
  return {
    user,
    cookie,
    erase: () => POST(request({ action: "erase", password })),
  };
}
test("erasure preserves access while renewal is active, then allows a confirmed cancellation", async () => {
  const { user, erase } = await account();
  const { store } = await billing();
  const sub = {
    userId: user.id,
    gateway: "dodo" as const,
    live: false,
    subscriptionId: randomUUID(),
    customerId: "fixture",
    planId: "starter",
    status: "active" as const,
    cancelAtPeriodEnd: false,
    currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
    syncedAt: new Date().toISOString(),
  };
  await store.saveSubscription(sub);
  assert.equal((await erase()).status, 409);
  await store.saveSubscription({
    ...sub,
    cancelAtPeriodEnd: true,
    syncedAt: new Date(Date.now() + 1).toISOString(),
  });
  assert.equal((await erase()).status, 200);
});
test("signed-in AI work without funds never reaches a provider", async (t) => {
  const { user, cookie } = await account();
  const calls = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}, { status: 400 }),
  );
  const headers = {
    origin,
    cookie,
    "X-Gateleaf-User": encodeURIComponent(user.username),
  };
  const form = new FormData();
  form.set("text", "Flight to Tokyo on 1 January 2027.");
  const doc = new Request(origin + "/api/analyze", {
    method: "POST",
    headers,
    body: form,
  });
  doc.headers.set(
    "content-length",
    String((await doc.clone().arrayBuffer()).byteLength),
  );
  const json = (body: unknown) =>
    new Request(origin, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const responses = [
    await analyze(doc),
    await plan(
      json({
        mode: "plan",
        prompt: "Japan trip",
        context: { duration: "3 days", timing: "May", party: "Solo" },
      }),
    ),
    await rewrite(json({ days: [{ day: 1, activity: "Explore Ueno Park." }] })),
  ];
  assert.deepEqual(
    responses.map((r) => r.status),
    [402, 402, 402],
  );
  assert.equal(calls.mock.callCount(), 0);
});

for (const hosted of [false, true])
  test(
    (hosted ? "Postgres" : "Memory") +
      " credit holds serialize the last credit, release failures and settle once",
    async (t) => {
      const userId = randomUUID(),
        checkoutId = randomUUID();
      let store: HostedBillingStore | LocalBillingStore;
      if (hosted) {
        const pg = new PGlite();
        t.after(() => pg.close());
        await pg.exec(billingTablesSql("gateleaf", "gateleaf_billing"));
        await pg.exec(
          "CREATE TABLE gateleaf.schema_migrations(version text PRIMARY KEY)",
        );
        const migration = readFileSync(
          "supabase/migrations/202612300001_gateleaf_ai_usage.sql",
          "utf8",
        );
        await pg.exec(migration);
        await pg.exec(migration);
        await pg.exec("SET ROLE gateleaf_billing");
        await pg.query(
          "INSERT INTO gateleaf.billing_checkouts(id,user_id,plan_id,gateway,livemode,status,created_at,updated_at) VALUES($1,$2,'credit-10000','dodo',false,'open',now(),now())",
          [checkoutId, userId],
        );
        store = new HostedBillingStore(pgliteClient(pg));
        assert.equal(await store.pendingBilling(userId), true);
        await store.setCheckoutStatus(
          checkoutId,
          "paid",
          new Date().toISOString(),
        );
        assert.equal(await store.pendingBilling(userId), false);
      } else store = new LocalBillingStore();
      await store.recordCredits({
        gateway: "dodo",
        paymentId: "grant",
        checkoutId,
        userId,
        live: false,
        credits: 1,
        paidAt: new Date().toISOString(),
        revokedAt: null,
      });
      const req = {
        userId,
        live: false,
        operation: "plan" as const,
        requestId: randomUUID(),
      };
      const results = await Promise.allSettled([
        store.reserveCredit(req),
        store.reserveCredit({ ...req, requestId: randomUUID() }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const win = results.find((r) => r.status === "fulfilled")!;
      assert.equal(await store.creditBalance(userId, false), 0);
      await win.value(false);
      assert.equal(await store.creditBalance(userId, false), 1);
      const finish = await store.reserveCredit(req);
      await win.value(false);
      await finish(true);
      await finish(true);
      await finish(false);
      assert.equal(await store.creditBalance(userId, false), 0);
      await assert.rejects(store.reserveCredit(req), { status: 409 });
      await assert.rejects(store.reserveCredit({ ...req, live: true }), {
        status: 402,
      });
    },
  );

test("open checkout prevents erasure and a stale checkout cannot start after deletion", async () => {
  const { user, erase } = await account();
  const { store } = await billing();
  const now = new Date().toISOString();
  const row = {
    userId: user.id,
    live: false,
    planId: "starter",
    id: randomUUID(),
    gateway: "dodo" as const,
    sessionId: null,
    paymentId: null,
    launch: null,
    status: "open" as const,
    createdAt: now,
    updatedAt: now,
  };
  await store.reserveCheckout(row);
  assert.equal((await erase()).status, 409);
  await store.abandonCheckout(row.id, now);
  assert.equal((await erase()).status, 200);
  await assert.rejects(store.reserveCheckout({ ...row, id: randomUUID() }), {
    status: 401,
  });
});

test("plans, document reviews and useful rewrites cost one each, including streamed plans; failures and duplicate submissions cost nothing", async (t) => {
  const { user, cookie } = await account();
  const service = await billing();
  await service.store.recordCredits({
    gateway: "dodo",
    paymentId: randomUUID(),
    checkoutId: randomUUID(),
    userId: user.id,
    live: false,
    credits: 5,
    paidAt: new Date().toISOString(),
    revokedAt: null,
  });
  const balance = () => service.store.creditBalance(user.id, false);
  const headers = {
    origin,
    cookie,
    "X-Gateleaf-User": encodeURIComponent(user.username),
  };
  const request = (body: unknown, key = randomUUID(), stream = false) =>
    new Request(origin, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
        ...(stream ? { Accept: "application/x-ndjson" } : {}),
      },
      body: JSON.stringify(body),
    });
  const day = {
    day: 1,
    place: "Tokyo",
    base: "Tokyo",
    activity: "Visit Ueno Park.",
  };
  const context = { timing: "May", duration: "1 day", party: "Solo" };
  const input = {
    mode: "plan",
    prompt: "May in Tokyo solo for 1 day",
    context,
  };
  const evidence = "Arrive in Tokyo on 2027-04-03.";
  let invalid = false,
    noChange = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, opts: RequestInit) => {
      const name = JSON.parse(String(opts.body)).tool_choice.name;
      const data = invalid
        ? {}
        : name === "record_paperwork"
          ? {
              status: "ok",
              kind: "flight",
              fields: [
                { key: "arrival", value: "2027-04-03", evidence, page: 1 },
              ],
              days: [],
              warnings: [],
            }
          : name === "write_visa_itinerary"
            ? {
                days: noChange
                  ? []
                  : [{ day: 1, activity: "Visit Ueno Park." }],
              }
            : name === "prepare_japan_trip_brief"
              ? { outcome: "brief", brief: { context } }
              : {
                  outcome: "plan",
                  plan: {
                    title: "Tokyo",
                    summary: "Explore Tokyo.",
                    assumptions: ["Dates are flexible."],
                    days: [day],
                    questions: [],
                  },
                };
      return Response.json({
        id: "fixture",
        type: "message",
        role: "assistant",
        model: "fixture",
        content: [{ type: "tool_use", id: "fixture", name, input: data }],
        stop_reason: "tool_use",
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    },
  );
  const brief = await plan(request({ mode: "brief", prompt: input.prompt }));
  assert.equal(brief.status, 200, await brief.text());
  assert.equal(await balance(), 5);
  const key = randomUUID();
  const result = await plan(request(input, key));
  assert.equal(result.status, 200, await result.text());
  assert.equal((await plan(request(input, key))).status, 409);
  assert.equal(await balance(), 4);
  const streamed = await plan(request(input, randomUUID(), true));
  assert.match(await streamed.text(), /"type":"plan"/);
  assert.equal(await balance(), 3);
  const form = new FormData();
  form.set("text", evidence);
  const doc = new Request(origin, { method: "POST", headers, body: form });
  doc.headers.set(
    "content-length",
    String((await doc.clone().arrayBuffer()).byteLength),
  );
  const reviewed = await analyze(doc);
  assert.equal(reviewed.status, 200, await reviewed.text());
  assert.equal(await balance(), 2);
  const activities = {
    days: [
      { day: 1, activity: "Visit Ueno Park and enjoy a leisurely stroll." },
    ],
  };
  const edited = await rewrite(request(activities));
  assert.equal(edited.status, 200, await edited.text());
  assert.equal(await balance(), 1);
  noChange = true;
  assert.equal((await rewrite(request(activities))).status, 200);
  invalid = true;
  assert.equal((await rewrite(request(activities))).ok, false);
  assert.equal(await balance(), 1);
});

test("a failed billing lookup leaves the account available for another attempt", async (t) => {
  const { erase } = await account();
  const { store } = await billing();
  const lookup = t.mock.method(store, "pendingBilling", async () => {
    throw Error("test outage");
  });
  assert.equal((await erase()).status, 503);
  lookup.mock.restore();
  assert.equal((await erase()).status, 200);
});

test("an abandoned hold expires and its old lease cannot charge its replacement", async (t) => {
  const store = new LocalBillingStore();
  const req = {
    userId: randomUUID(),
    requestId: randomUUID(),
    live: false,
    operation: "review" as const,
  };
  await store.recordCredits({
    gateway: "dodo",
    paymentId: "expiry",
    checkoutId: randomUUID(),
    userId: req.userId,
    live: false,
    credits: 1,
    paidAt: new Date().toISOString(),
    revokedAt: null,
  });
  const old = await store.reserveCredit(req);
  const later = Date.now() + 181000;
  t.mock.method(Date, "now", () => later);
  assert.equal(await store.creditBalance(req.userId, false), 1);
  const fresh = await store.reserveCredit(req);
  await assert.rejects(old(true), { status: 409 });
  await old(false);
  assert.equal(await store.creditBalance(req.userId, false), 0);
  await fresh(false);
  assert.equal(await store.creditBalance(req.userId, false), 1);
});
