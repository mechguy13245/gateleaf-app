// Shared payments contract tests. The same file runs in every app.
import assert from "node:assert/strict";
import "./providers/razorpay/razorpay.test";
import "./providers/kelviq/kelviq.test";
import "./providers/whop/whop.test";

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative, sep } from "node:path";
import { after, before, describe, it } from "node:test";
import { analyticsVisitor, paymentAnalytics } from "./analytics";
import { definePlans, formatUsd } from "./catalog";
import { DodoGateway, dodoConfigFromEnv, type DodoConfig } from "./dodo";
import { billingRoutes } from "./http";
import { MemoryBillingStore } from "./memory-store";
import { billingTablesSql, PostgresBillingStore, type SqlClient } from "./postgres-store";
import { parseRouting, pickGateway } from "./router";
import { BillingService } from "./service";
import { pgliteClient } from "./sql-clients";
import { signWebhook, WebhookSignatureError } from "./standard-webhooks";
import { FakeDodo, FAKE_CARDS, startFakeDodo } from "./testing/fake-dodo";
import type { BillingStore, PaymentGateway } from "./types";

const plans = definePlans({ starter: "starter", business: "business", enterprise: "enterprise" });
const SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;

describe("payment analytics", () => {
  const visitor = "27e7a4af-5901-4113-b5a5-dfcc08549f15";
  const checkoutId = "39f633de-900c-4d8f-ac18-ce3cd62a7022";
  it("accepts only a participating browser ID and captures a de-identified live payment", async (test) => {
    const original = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_analytics_fixture";
    try {
      const request = (headers: Record<string, string>) => new Request("https://app.example.test", { headers });
      const cookie = "helion_analytics_id=" + visitor;
      assert.equal(analyticsVisitor(request({ cookie })), visitor);
      assert.equal(analyticsVisitor(request({ cookie: "helion_analytics_id=test@example.com" })), undefined);
      assert.equal(analyticsVisitor(request({ cookie: cookie + "; helion_analytics_optout=1" })), undefined);
      assert.equal(analyticsVisitor(request({ cookie, "Sec-GPC": "1" })), undefined);
      const sent: Record<string, unknown>[] = [];
      test.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)));
        return Response.json({ status: "Ok" });
      });
      const input = {
        event: "payment confirmed" as const,
        app: "vidlash",
        gateway: { live: true, id: "dodo" as const },
        checkout: { id: checkoutId },
        payment: {
          paymentId: "private-payment-id",
          createdAt: "2026-12-24T00:00:00.000Z",
          totalCents: 9900,
          chargeType: "new" as const,
          status: "succeeded" as const,
          metadata: { checkout_id: checkoutId, analytics_visitor: visitor, user_id: "private-account-id" },
        },
        offer: "starter",
      };
      paymentAnalytics({ ...input, gateway: { ...input.gateway, live: false } });
      paymentAnalytics({ ...input, payment: { ...input.payment, chargeType: "renewal" } });
      paymentAnalytics(input);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].distinct_id, visitor);
      assert.deepEqual(sent[0].properties, {
        product: "vidlash",
        surface: "app",
        gateway: "dodo",
        offer: "starter",
        purchase_type: "subscription",
        currency: "USD",
        amount_cents: 9900,
        $process_person_profile: false,
        $geoip_disable: true,
      });
      paymentAnalytics({
        ...input, event: "payment failed", payment: { ...input.payment, status: "failed" },
      });
      assert.equal(sent[1].event, "payment failed");
      assert.equal(sent[1].timestamp, input.payment.createdAt);
      assert.equal((sent[1].properties as Record<string, unknown>).reason, "failed");
      assert.notEqual(sent[0].uuid, sent[1].uuid);
      assert.doesNotMatch(JSON.stringify(sent), /private-|email/);
    } finally {
      if (original === undefined) delete process.env.POSTHOG_PROJECT_TOKEN;
      else process.env.POSTHOG_PROJECT_TOKEN = original;
    }
  });
});

describe("standard webhooks", () => {
  const gateway = new DodoGateway({
    environment: "test_mode",
    apiKey: "fixture",
    webhookKey: SECRET,
    brandId: null,
    products: { starter: "s", business: "b", enterprise: "e" },
  });
  const body = JSON.stringify({
    type: "payment.succeeded",
    timestamp: new Date().toISOString(),
    data: { payment_id: "pay_1" },
  });
  const seconds = Math.floor(Date.now() / 1000);
  function headers(time = seconds, key = SECRET) {
    return new Headers({
      "webhook-id": "msg_1",
      "webhook-timestamp": String(time),
      "webhook-signature": "v1,AAAA " + signWebhook(key, "msg_1", time, body),
    });
  }
  it("accepts a valid signature among several using the Dodo SDK", () => {
    assert.equal(gateway.verifyWebhook(headers(), body).paymentId, "pay_1");
  });
  it("rejects tampering, other secrets, stale timestamps and missing headers", () => {
    const other = "whsec_" + Buffer.from("another-secret-key").toString("base64");
    for (const h of [
      headers(seconds - 310),
      headers(seconds + 310),
      headers(seconds, other),
      new Headers(),
    ]) {
      assert.throws(() => gateway.verifyWebhook(h, body), WebhookSignatureError);
    }
    assert.throws(() => gateway.verifyWebhook(headers(), body + " "), WebhookSignatureError);
    const changed = headers();
    changed.set("webhook-id", "msg_2");
    assert.throws(() => gateway.verifyWebhook(changed, body), WebhookSignatureError);
  });
  it("requires an approved checkout host on the matching live brand", async () => {
    const gateway = new DodoGateway({
      environment: "live_mode",
      apiKey: "fixture",
      webhookKey: SECRET,
      brandId: "my_brand",
      products: { starter: "s", business: "b", enterprise: "e" },
      creditProducts: { "credit-10000": "credits_low", "credit-50000-1999": "credits_mid" },
      fetch: async () =>
        Response.json({
          items: [{ brand_id: "my_brand", enabled: true, verification_status: "Success" }],
          website_domains: [
            { brand_id: "my_brand", domain_name: "example.com", status: "approved" },
            { brand_id: "other", domain_name: "app.example.com", status: "approved" },
            { brand_id: "my_brand", domain_name: "review.example.com", status: "under_review" },
          ],
        }),
    });
    assert.equal(await gateway.checkoutApproval("app.example.com"), "not_approved");
    assert.equal(await gateway.checkoutApproval("review.example.com"), "under_review");
    assert.equal(await gateway.checkoutApproval("example.com"), "approved");
    const store = new MemoryBillingStore();
    const approved = new BillingService({ app: "testapp", store, plans, gateways: [gateway], checkoutHost: "example.com" });
    assert.deepEqual((await approved.status(null)).creditPackIds, ["credit-10000", "credit-50000-1999"]);
    const blocked = new BillingService({ app: "testapp", store, plans, gateways: [gateway], checkoutHost: "app.example.com" });
    assert.deepEqual((await blocked.status(null)).creditPackIds, []);
  });
  it("tells guests about a pending live review before sending them to sign-in", async () => {
    for (const mode of ["under_review", "approved", "unreachable"] as const) {
      const origin = "https://app.example.com";
      let sentCheckout = false;
      const gateway = new DodoGateway({
        environment: "live_mode",
        apiKey: "fixture",
        webhookKey: SECRET,
        brandId: "my_brand",
        products: { starter: "s", business: "b", enterprise: "e" },
        fetch: async (input) => {
          if (String(input).includes("/checkouts")) sentCheckout = true;
          if (mode === "unreachable") throw new Error("Interrupted connection");
          return Response.json({
            items: [{ brand_id: "my_brand", enabled: true, verification_status: "Success" }],
            website_domains: [
              { brand_id: "my_brand", domain_name: "app.example.com", status: mode },
            ],
          });
        },
      });
      const service = new BillingService({
        app: "testapp",
        checkoutHost: "app.example.com",
        plans,
        store: new MemoryBillingStore(),
        gateways: [gateway],
      });
      const route = billingRoutes({
        service: async () => service,
        user: async () => null,
        origin: () => origin,
      });
      const response = await route.checkout.POST(
        new Request(origin + "/api/billing/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({ planId: "starter" }),
        }),
      );
      assert.equal(response.status, mode === "approved" ? 401 : 503);
      assert.equal(
        (await response.json()).code,
        {
          under_review: "checkout_under_review",
          approved: "sign_in_required",
          unreachable: "gateway_unavailable",
        }[mode],
      );
      assert.equal(sentCheckout, false);
    }
  });
});

describe("routing and catalog", () => {
  const gateway = (id: string) => ({ id }) as unknown as PaymentGateway;

  it("defaults to Dodo and validates the routing setting", () => {
    assert.deepEqual(
      [...parseRouting(undefined)],
      [
        ["dodo", 1],
        ["razorpay", 1],
      ],
    );
    assert.deepEqual([...parseRouting(" dodo : 3 ")], [["dodo", 3]]);
    assert.throws(() => parseRouting("stripe:50"), /unknown gateway/);
    assert.throws(() => parseRouting("dodo:-1"), /invalid weight/);
    assert.throws(() => parseRouting("dodo:1,dodo:2"), /twice/);
  });

  it("picks by weight and skips gateways without weight", () => {
    const dodo = gateway("dodo");
    assert.equal(
      pickGateway([dodo], parseRouting("dodo:5"), () => 4),
      dodo,
    );
    assert.equal(pickGateway([dodo], parseRouting("dodo:0")), null);
    assert.equal(pickGateway([], parseRouting("dodo:5")), null);
  });

  it("binds the shared USD catalog to app plan IDs", () => {
    assert.deepEqual(
      plans.map((plan) => [plan.key, plan.name, plan.priceCents]),
      [
        ["starter", "Starter", 9900],
        ["business", "Business", 49900],
        ["enterprise", "Enterprise", 99900],
      ],
    );
    assert.throws(
      () => definePlans({ starter: "a", business: "a", enterprise: "b" }),
      /Invalid plan ID/,
    );
    assert.equal(formatUsd(9900), "$99");
    assert.equal(formatUsd(9950), "$99.50");
  });

  it("reads Dodo settings and keeps live keys on Dodo's live API", () => {
    assert.deepEqual(dodoConfigFromEnv({}).missing.length, 5);
    const env = {
      DODO_PAYMENTS_API_KEY: "key",
      DODO_PAYMENTS_WEBHOOK_KEY: SECRET,
      DODO_PAYMENTS_PRODUCT_STARTER: "pdt_s",
      DODO_PAYMENTS_PRODUCT_BUSINESS: "pdt_b",
      DODO_PAYMENTS_PRODUCT_ENTERPRISE: "pdt_e",
    };
    const ok = dodoConfigFromEnv(env);
    assert.equal(ok.config?.environment, "test_mode");
    assert.throws(
      () =>
        new DodoGateway({ ...ok.config!, environment: "live_mode", baseUrl: "http://127.0.0.1:1" }),
      /only allowed for a local test-mode stand-in/,
    );
    assert.throws(
      () => new DodoGateway({ ...ok.config!, baseUrl: "https://example.com" }),
      /only allowed/,
    );
  });
});

// ---------- Full flows against the local Dodo stand-in ----------

type Harness = {
  fake: FakeDodo;
  service: BillingService;
  store: BillingStore;
  gateway: DodoGateway;
  config: DodoConfig;
  receiver: Server;
  close(): Promise<void>;
};

async function toRequest(message: IncomingMessage, origin: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of message) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [key, value] of Object.entries(message.headers)) {
    if (typeof value === "string") headers.set(key, value);
  }
  return new Request(new URL(message.url ?? "/", origin), {
    method: message.method,
    headers,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
}

async function harness(
  makeStore: () => Promise<BillingStore>,
  options: { live?: boolean; brand?: boolean; webhooks?: boolean } = {},
): Promise<Harness> {
  const fake = await startFakeDodo();
  const brand = fake.addBrand("Test App");
  const products = Object.fromEntries(
    plans.map((plan) => [
      plan.key,
      fake.addProduct({
        name: `Test ${plan.name}`,
        priceCents: plan.priceCents,
        brandId: brand.brand_id,
      }).product_id,
    ]),
  ) as DodoConfig["products"];
  const store = await makeStore();
  let service: BillingService | null = null;
  const receiver = createServer((message, response) => {
    void (async () => {
      const request = await toRequest(message, "http://127.0.0.1");
      const result = await service!.handleWebhook("dodo", request.headers, await request.text());
      response.writeHead(result.status, { "content-type": "application/json" });
      response.end(JSON.stringify(result));
    })();
  });
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  const hook = fake.addWebhook(`http://127.0.0.1:${(receiver.address() as AddressInfo).port}/`);
  if (options.webhooks === false) fake.webhooks.clear();
  const config: DodoConfig = {
    apiKey: fake.apiKey,
    webhookKey: hook.secret,
    environment: "test_mode",
    products,
    brandId: options.brand === false ? null : brand.brand_id,
    baseUrl: fake.url,
  };
  // A live-mode gateway cannot use the local host, so route its calls to the fake.
  const gateway = options.live
    ? new DodoGateway({
        ...config,
        environment: "live_mode",
        baseUrl: undefined,
        fetch: (input, init) =>
          fetch(String(input).replace("https://live.dodopayments.com", fake.url), init),
      })
    : new DodoGateway(config);
  service = new BillingService({ app: "testapp", plans, store, gateways: [gateway] });
  return {
    fake,
    service,
    store,
    gateway,
    config,
    receiver,
    async close() {
      await fake.close();
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    },
  };
}

const user = (id = "user-1") => ({ id, email: `${id}@example.com` });

async function subscribe(
  h: Harness,
  userId = "user-1",
  planId = "starter",
  card: string = FAKE_CARDS.ok,
) {
  const started = await h.service.startCheckout({
    user: user(userId),
    planId,
    returnUrl: (id) => `https://app.example/billing/return?checkout=${id}`,
    cancelUrl: "https://app.example/",
  });
  const session = new URL(started.url).pathname.split("/").pop()!;
  const redirect = await h.fake.pay(session, { card });
  await h.fake.settle();
  return { ...started, session, redirect };
}

function contract(name: string, makeStore: () => Promise<BillingStore>) {
  describe(`billing flows (${name})`, () => {
    it("claims a webhook once, releases a failed claim and recovers an expired claim", async () => {
      const store = await makeStore();
      const id = "msg_lease";
      const at = "2026-12-20T00:00:00.000Z";
      const later = "2026-12-20T00:05:01.000Z";
      const parallel = await Promise.all(
        Array.from({ length: 5 }, () => store.claimEvent("dodo", id, "payment.succeeded", at)),
      );
      assert.equal(parallel.filter((claim) => claim === 1).length, 1);
      assert.equal(parallel.filter((claim) => claim === "busy").length, 4);
      await store.releaseEvent("dodo", id, 1);
      assert.equal(await store.claimEvent("dodo", id, "payment.succeeded", at), 2);
      assert.equal(await store.claimEvent("dodo", id, "payment.succeeded", later), 3);
      await store.releaseEvent("dodo", id, 2);
      await store.finishEvent("dodo", id, 2, "stale worker", later);
      assert.equal(await store.claimEvent("dodo", id, "payment.succeeded", later), "busy");
      await store.finishEvent("dodo", id, 3, "recorded", later);
      assert.equal(await store.claimEvent("dodo", id, "payment.succeeded", later), "processed");
    });

    it("requires a current paid period for a credit checkout, including on direct API calls", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        await assert.rejects(
          h.service.startCheckout({
            user: user(),
            planId: "credit-10000",
            returnUrl: () => "https://app.example/billing/return",
            cancelUrl: "https://app.example/",
          }),
          { status: 403, code: "active_plan_required" },
        );
        assert.equal(await h.store.latestCheckout(user().id, false, true), null);
        assert.equal(h.fake.requests.filter((request) => request.path === "/checkouts").length, 0);
      } finally {
        await h.close();
      }
    });

    for (const { pack, priceCents, credits, retired } of [
      { pack: "credit-100", priceCents: 999, credits: 100, retired: true },
      { pack: "credit-10000", priceCents: 99_900, credits: 10_000, retired: false },
      { pack: "credit-50000", priceCents: 499_900, credits: 50_000, retired: true },
      { pack: "credit-100000", priceCents: 999_900, credits: 100_000, retired: true },
      { pack: "credit-50000-2999", priceCents: 299_900, credits: 50_000, retired: true },
      { pack: "credit-100000-4998", priceCents: 499_800, credits: 100_000, retired: true },
      { pack: "credit-50000-1999", priceCents: 199_900, credits: 50_000, retired: false },
      { pack: "credit-100000-2999", priceCents: 299_900, credits: 100_000, retired: false },
    ]) {
      it(`reports a rejected ${pack} purchase and grants the verified pack once`, async (test) => {
        const h = await harness(makeStore, { webhooks: false });
        try {
          const subscription = await subscribe(h);
          assert.equal(
            (await h.service.confirmCheckout(user().id, subscription.checkoutId)).status,
            "paid",
          );
          if (retired) {
            await assert.rejects(
              h.service.startCheckout({ user: user(), planId: pack,
                returnUrl: () => "https://app.example/billing/return", cancelUrl: "https://app.example/" }),
              { status: 400, code: "unknown_plan" },
            );
          }
          const checkoutId = "27e7a4af-5901-4113-b5a5-dfcc08549f15";
          const sessionId = "credit-session";
          const productId = "credit-product";
          const at = new Date().toISOString();
          const gateway = new DodoGateway({ ...h.config, creditProducts: { [pack]: productId } });
          assert.equal(
            (
              await h.store.reserveCheckout({
                id: checkoutId,
                userId: user().id,
                planId: pack,
                gateway: "dodo",
                live: false,
                sessionId: null,
                launch: null,
                paymentId: null,
                status: "open",
                createdAt: at,
                updatedAt: at,
              })
            )?.id,
            checkoutId,
          );
          await h.store.setCheckoutSession(
            checkoutId,
            sessionId,
            { url: "https://example.test" },
            at,
          );
          const payment = {
            paymentId: "paid-credits",
            status: "succeeded" as const,
            checkoutSessionId: sessionId,
            subscriptionId: null,
            customerId: "customer",
            currency: "USD",
            settlementCurrency: "USD",
            totalCents: priceCents + 100,
            taxCents: 100,
            chargeType: null,
            servicePeriods: [],
            metadata: { app: "testapp", checkout_id: checkoutId, user_id: user().id, plan_id: pack },
            products: [{ productId, quantity: 1 }],
            refundedCents: 0,
            disputeLost: false,
            createdAt: at,
          };
          test.mock.method(gateway, "checkoutPaymentId", async () => payment.paymentId);
          test.mock.method(gateway, "getPayment", async () => ({ ...payment, currency: "INR" }));
          const reviewService = new BillingService({ app: "testapp", plans, store: h.store, gateways: [gateway] });
          const review = await reviewService.confirmCheckout(user().id, checkoutId);
          assert.equal(review.status, "review");
          assert.equal(review.credits, undefined);
          assert.match(
            await h.service.applyPayment(gateway, { ...payment, currency: "INR" }),
            /^rejected:/,
          );
          assert.match(
            await h.service.applyPayment(gateway, { ...payment, totalCents: priceCents + 101 }),
            /^rejected:/,
          );
          if (pack === "credit-100000-2999") {
            assert.match(
              await h.service.applyPayment(gateway, { ...payment, totalCents: 499_900 + payment.taxCents }),
              /^rejected:/,
            );
          }
          assert.match(
            await h.service.applyPayment(gateway, {
              ...payment,
              products: [{ productId, quantity: 2 }],
            }),
            /^rejected:/,
          );
          assert.equal(await h.store.creditBalance(user().id, false), 0);
          await Promise.all(
            Array.from({ length: 4 }, () => h.service.applyPayment(gateway, payment)),
          );
          assert.equal(await h.store.creditBalance(user().id, false), credits);
          assert.equal(await h.store.creditBalance(user().id, true), 0);
          const receipt = await h.service.confirmCheckout(user().id, checkoutId);
          assert.equal(receipt.credits, credits);
          assert.equal(receipt.period, null);
          await Promise.all(
            Array.from({ length: 4 }, () =>
              h.service.applyPayment(gateway, {
                ...payment,
                refundedCents: payment.totalCents,
              }),
            ),
          );
          await h.service.applyPayment(gateway, payment);
          assert.equal(await h.store.creditBalance(user().id, false), 0);
          assert.equal((await h.service.confirmCheckout(user().id, checkoutId)).status, "inactive");
        } finally {
          await h.close();
        }
      });
    }

    it("creates a USD-only hosted checkout with app metadata", async () => {
      const h = await harness(makeStore);
      try {
        const started = await h.service.startCheckout({
          user: user(),
          planId: "business",
          returnUrl: (id) => `https://app.example/billing/return?checkout=${id}`,
          cancelUrl: "https://app.example/",
        });
        const request = h.fake.requests.find((item) => item.path === "/checkouts")!;
        const body = request.body as Record<string, unknown>;
        assert.equal(request.idempotencyKey, `checkout:${started.checkoutId}`);
        assert.equal(body.billing_currency, "USD");
        assert.deepEqual(body.billing_address, { country: "US" });
        assert.deepEqual(body.feature_flags, {
          allow_currency_selection: false,
          allow_customer_editing_country: true,
          allow_discount_code: false,
          allow_customer_editing_email: true,
          redirect_immediately: true,
        });
        assert.deepEqual(body.product_cart, [
          { product_id: h.config.products.business, quantity: 1 },
        ]);
        assert.deepEqual(body.customer, { email: "user-1@example.com" });
        assert.deepEqual(body.metadata, {
          app: "testapp",
          checkout_id: started.checkoutId,
          user_id: "user-1",
          plan_id: "business",
        });
        assert.equal(
          body.return_url,
          `https://app.example/billing/return?checkout=${started.checkoutId}`,
        );
        assert.equal((await h.store.getCheckout(started.checkoutId))?.status, "open");
        await assert.rejects(
          h.service.startCheckout({
            user: user(),
            planId: "nope",
            returnUrl: () => "https://x/",
            cancelUrl: "https://x/",
          }),
          { code: "unknown_plan" },
        );
      } finally {
        await h.close();
      }
    });

    it("activates the plan from the signed webhook, once", async () => {
      const h = await harness(makeStore);
      try {
        const { checkoutId, redirect } = await subscribe(h);
        assert.match(redirect!, /subscription_id=sub_.*status=active/);
        const status = await h.service.status("user-1");
        assert.equal(status.current?.planId, "starter");
        assert.equal(status.subscription?.status, "active");
        assert.equal(status.canManage, true);
        assert.equal((await h.store.getCheckout(checkoutId))?.status, "paid");
        const paid = h.fake.deliveries.findIndex((item) => item.type === "payment.succeeded");
        h.fake.redeliver(paid);
        await h.fake.settle();
        const statuses = h.fake.deliveries.filter((item) => item.type === "payment.succeeded");
        assert.equal(statuses.length, 2);
        assert.ok(statuses.every((item) => item.delivered));
        const confirm = await h.service.confirmCheckout("user-1", checkoutId);
        assert.equal(confirm.status, "paid");
        assert.ok(confirm.period);
        await assert.rejects(h.service.confirmCheckout("user-2", checkoutId), /not found/);
        await assert.rejects(
          h.service.startCheckout({
            user: user(),
            planId: "starter",
            returnUrl: () => "https://x/",
            cancelUrl: "https://x/",
          }),
          (error: Error & { status?: number }) => error.status === 409,
        );
      } finally {
        await h.close();
      }
    });

    it("activates from the return page when no webhook arrives", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const { checkoutId } = await subscribe(h, "user-2", "enterprise");
        assert.equal(await h.store.activePeriod("user-2", new Date().toISOString(), false), null);
        const outcome = await h.service.confirmCheckout("user-2", checkoutId);
        assert.equal(outcome.status, "paid");
        assert.equal(outcome.planName, "Enterprise");
        assert.equal((await h.service.status("user-2")).current?.planId, "enterprise");
      } finally {
        await h.close();
      }
    });

    it("waits while the first payment is processing", async () => {
      const h = await harness(makeStore);
      try {
        // Control settlement explicitly. A wall-clock delay races slow CI workers.
        let release!: () => void;
        h.fake.settlementGate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const started = await h.service.startCheckout({
          user: user("user-3"),
          planId: "starter",
          returnUrl: (id) => `https://app.example/billing/return?checkout=${id}`,
          cancelUrl: "https://app.example/",
        });
        await h.fake.pay(new URL(started.url).pathname.split("/").pop()!);
        try {
          assert.equal(
            (await h.service.confirmCheckout("user-3", started.checkoutId)).status,
            "processing",
          );
        } finally {
          release();
        }
        await h.fake.settle();
        assert.equal((await h.service.status("user-3")).current?.planId, "starter");
      } finally {
        await h.close();
      }
    });

    it("renews, cancels at period end, refunds and loses disputes", async () => {
      const h = await harness(makeStore);
      try {
        await subscribe(h, "user-4");
        const subscription = [...h.fake.subscriptions.values()][0];
        const renewal = h.fake.renew(subscription.subscription_id);
        await h.fake.settle();
        const renewed = await h.store.findPeriod("dodo", renewal.payment_id);
        assert.equal(renewed?.planId, "starter");
        h.fake.cancel(subscription.subscription_id);
        await h.fake.settle();
        const status = await h.service.status("user-4");
        assert.equal(status.subscription?.cancelAtPeriodEnd, true);
        assert.ok(status.current, "cancelling keeps the paid month");
        h.fake.refund(renewal.payment_id, 100);
        await h.fake.settle();
        assert.equal((await h.store.findPeriod("dodo", renewal.payment_id))?.revokedAt, null);
        h.fake.refund(renewal.payment_id, renewal.total_amount - 100);
        await h.fake.settle();
        assert.equal(
          (await h.store.findPeriod("dodo", renewal.payment_id))?.revokedReason,
          "refunded",
        );
        const first = [...h.fake.payments.values()].find((item) => item.charge_type === "new")!;
        h.fake.loseDispute(first.payment_id);
        await h.fake.settle();
        assert.equal(
          (await h.store.findPeriod("dodo", first.payment_id))?.revokedReason,
          "dispute lost",
        );
        assert.equal((await h.service.status("user-4")).current, null);
      } finally {
        await h.close();
      }
    });

    it("rejects non-USD charges and accepts tax added on top", async () => {
      const h = await harness(makeStore);
      try {
        h.fake.chargeCurrency = "INR";
        await subscribe(h, "user-5");
        assert.equal((await h.service.status("user-5")).current, null);
        const outcome = [...h.fake.deliveries].find((item) => item.type === "payment.succeeded");
        assert.ok(outcome?.delivered, "rejected payments are acknowledged, not retried forever");
        h.fake.chargeCurrency = null;
        h.fake.taxCents = 1_782;
        await h.fake.settle();
        await subscribe(h, "user-6", "starter");
        const status = await h.service.status("user-6");
        assert.equal(status.current?.planId, "starter");
      } finally {
        await h.close();
      }
    });

    it("handles declines, failed renewals and stale subscriptions", async () => {
      const h = await harness(makeStore);
      try {
        const declined = await subscribe(h, "user-7", "starter", FAKE_CARDS.declined);
        assert.equal(declined.redirect, null);
        assert.equal((await h.store.getCheckout(declined.checkoutId))?.status, "failed");
        assert.equal(
          (await h.service.confirmCheckout("user-7", declined.checkoutId)).status,
          "failed",
        );
        await h.fake.pay(declined.session, { card: FAKE_CARDS.ok });
        await h.fake.settle();
        assert.equal(
          (await h.service.confirmCheckout("user-7", declined.checkoutId)).status,
          "paid",
        );
        const subscription = [...h.fake.subscriptions.values()][0];
        h.fake.failRenewal(subscription.subscription_id);
        await h.fake.settle();
        assert.equal((await h.service.status("user-7")).subscription?.status, "on_hold");
      } finally {
        await h.close();
      }
    });

    it("ignores other apps, other brands and bad signatures", async () => {
      const h = await harness(makeStore);
      try {
        const other = h.fake.addBrand("Other App");
        const product = h.fake.addProduct({
          name: "Other Starter",
          priceCents: 9900,
          brandId: other.brand_id,
        });
        const session = await fetch(`${h.fake.url}/checkouts`, {
          method: "POST",
          headers: { Authorization: `Bearer ${h.fake.apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            product_cart: [{ product_id: product.product_id, quantity: 1 }],
            return_url: "https://other.example/",
          }),
        }).then((response) => response.json() as Promise<{ session_id: string }>);
        await h.fake.pay(session.session_id, { email: "someone@example.com" });
        await h.fake.settle();
        assert.equal(
          h.fake.deliveries.every((item) => item.delivered),
          true,
        );
        assert.ok(
          h.fake.deliveries.every((item) => item.responses.at(-1)?.includes("another brand")),
        );
        const unsigned = await h.service.handleWebhook("dodo", new Headers(), "{}");
        assert.equal(unsigned.status, 401);
        const noBrand = await harness(makeStore, { brand: false });
        try {
          const foreign = noBrand.fake.addProduct({ name: "Foreign", priceCents: 9900 });
          const created = await fetch(`${noBrand.fake.url}/checkouts`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${noBrand.fake.apiKey}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              product_cart: [{ product_id: foreign.product_id, quantity: 1 }],
            }),
          }).then((response) => response.json() as Promise<{ session_id: string }>);
          await noBrand.fake.pay(created.session_id);
          await noBrand.fake.settle();
          const outcomes = noBrand.fake.deliveries.map((item) => item.responses.at(-1) ?? "");
          assert.ok(noBrand.fake.deliveries.every((item) => item.delivered));
          assert.ok(
            outcomes.length >= 2 && outcomes.every((text) => text.includes("ignored")),
            outcomes.join(" | "),
          );
        } finally {
          await noBrand.close();
        }
      } finally {
        await h.close();
      }
    });

    const request = (id: string, planId = "starter") => ({
      user: user(id),
      planId,
      returnUrl: (checkoutId: string) => `https://app.example/r?checkout=${checkoutId}`,
      cancelUrl: "https://app.example/",
    });

    function deliver(h: Harness, paymentId: string, id: string, type = "payment.succeeded") {
      const body = JSON.stringify({
        type,
        timestamp: new Date().toISOString(),
        data: { payment_id: paymentId },
      });
      const timestamp = Math.floor(Date.now() / 1000);
      return h.service.handleWebhook(
        "dodo",
        new Headers({
          "webhook-id": id,
          "webhook-timestamp": String(timestamp),
          "webhook-signature": signWebhook(h.config.webhookKey, id, timestamp, body),
        }),
        body,
      );
    }

    it("coordinates independent servers and resumes the same link after losing a response", async () => {
      const h = await harness(makeStore);
      try {
        const peer = new BillingService({
          app: "testapp",
          plans,
          store: h.store,
          gateways: [h.gateway],
        });
        const attempts = await Promise.all(
          Array.from({ length: 12 }, (_, i) =>
            (i % 2 ? h.service : peer).startCheckout(request("tabs")),
          ),
        );
        const first = await peer.startCheckout(request("tabs"));
        for (const result of attempts) assert.deepEqual(result, first);
        const business = await peer.startCheckout(request("tabs", "business"));
        assert.notEqual(business.checkoutId, first.checkoutId);
        assert.equal((await h.store.getCheckout(business.checkoutId))?.planId, "business");
        assert.equal((await h.store.getCheckout(first.checkoutId))?.status, "failed");
        assert.equal(h.fake.sessions.size, 2);
        const second = await peer.startCheckout(request("someone-else"));
        assert.notEqual(second.checkoutId, first.checkoutId);
        assert.notEqual(second.url, first.url);
        await assert.rejects(h.fake.pay(new URL(first.url).pathname.split("/").pop()!), /expired/);
        await h.fake.pay(new URL(business.url).pathname.split("/").pop()!);
        await h.fake.settle();
        await assert.rejects(peer.startCheckout(request("tabs", "business")), { code: "already_subscribed" });
        const old = [...h.fake.subscriptions.values()][0];
        const replacement = await peer.startCheckout(request("tabs", "enterprise"));
        assert.equal(old.status, "active");
        const session = new URL(replacement.url).pathname.split("/").pop()!;
        await h.fake.pay(session, { card: FAKE_CARDS.declined });
        await h.fake.settle();
        assert.equal(old.status, "active");
        assert.equal((await peer.status("tabs")).current?.planId, "business");
        await h.fake.pay(session);
        await h.fake.settle();
        assert.equal(old.status, "cancelled");
        assert.equal((await peer.status("tabs")).current?.planId, "enterprise");
      } finally {
        await h.close();
      }
    });

    it("opens the requested plan even when the gateway cannot expire the old checkout", async () => {
      const h = await harness(makeStore);
      try {
        const starter = await h.service.startCheckout(request("expiry-failure"));
        h.gateway.expireCheckout = async () => {
          throw new Error("Gateway could not expire the checkout");
        };
        const business = await h.service.startCheckout(request("expiry-failure", "business"));
        assert.notEqual(business.url, starter.url);
        assert.equal((await h.store.getCheckout(business.checkoutId))?.planId, "business");
        assert.equal((await h.store.getCheckout(starter.checkoutId))?.status, "open");
      } finally {
        await h.close();
      }
    });

    it("replaces an expired $999 credit link after Dodo reports CHECKOUT_SESSION_NOT_OPEN", async (t) => {
      const h = await harness(makeStore);
      try {
        await subscribe(h, "retry-pack");
        const pack = "credit-10000";
        const session = {
          id: "expired-pack", payment_id: null as string | null, payment_status: null as string | null,
          expires_at: new Date(Date.now() - 60_000).toISOString(),
        };
        const gateway = new DodoGateway({
          ...h.config, creditProducts: { [pack]: "pack" },
          fetch: async input => String(input).endsWith("/expire")
            ? Response.json({ code: "CHECKOUT_SESSION_NOT_OPEN" }, { status: 409 })
            : Response.json(session),
        });
        let count = 0;
        t.mock.method(gateway, "createCheckout", async () => ({
          sessionId: ++count === 1 ? session.id : "new-pack", url: "https://checkout.example/" + count,
        }));
        let clock = Date.now();
        const service = new BillingService({
          app: "testapp", plans, store: h.store, gateways: [gateway], now: () => new Date(clock),
        });
        const buy = () => service.startCheckout(request("retry-pack", pack));
        const old = await buy();
        clock += 86_401_000;
        const fresh = await buy();
        assert.notEqual(fresh.checkoutId, old.checkoutId);
        assert.equal((await h.store.getCheckout(old.checkoutId))?.status, "failed");
        assert.equal(count, 2);
        session.payment_id = "in-flight";
        assert.equal(await gateway.expireCheckout(session.id), false);
        session.payment_id = null;
        session.payment_status = "processing";
        assert.equal(await gateway.expireCheckout(session.id), false);
        session.payment_status = null;
        session.expires_at = new Date(Date.now() + 60_000).toISOString();
        assert.equal(await gateway.expireCheckout(session.id), false);
      } finally {
        await h.close();
      }
    });

    it("fences a crashed creator and replaces an expired unused link only after lookup", async () => {
      const h = await harness(makeStore);
      try {
        let clock = Date.now();
        const peer = new BillingService({
          app: "testapp",
          plans,
          store: h.store,
          gateways: [h.gateway],
          now: () => new Date(clock),
        });
        const at = new Date(clock).toISOString();
        const abandoned = {
          id: crypto.randomUUID(),
          userId: "crashed",
          planId: "starter",
          gateway: "dodo" as const,
          live: false,
          sessionId: null,
          paymentId: null,
          launch: null,
          status: "open" as const,
          createdAt: at,
          updatedAt: at,
        };
        await h.store.reserveCheckout(abandoned);
        clock += 61000;
        const fresh = await peer.startCheckout(request("crashed"));
        assert.equal(
          await h.store.setCheckoutSession(
            abandoned.id,
            "late",
            { url: "https://late.example" },
            at,
          ),
          false,
        );
        clock += 86401000;
        const next = await peer.startCheckout(request("crashed"));
        assert.notEqual(fresh.checkoutId, next.checkoutId);
        assert.equal((await h.store.getCheckout(fresh.checkoutId))?.status, "failed");
      } finally {
        await h.close();
      }
    });

    it("recovers on sign-in when both the browser return and the webhook were lost", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const { checkoutId } = await subscribe(h, "disconnected");
        assert.equal((await h.service.status("disconnected")).current?.planId, "starter");
        const payment = [...h.fake.payments.values()][0];
        h.fake.refund(payment.payment_id);
        await deliver(h, payment.payment_id, "msg_refund", "refund.succeeded");
        assert.equal(
          (await h.service.confirmCheckout("disconnected", checkoutId)).status,
          "inactive",
        );
        assert.equal((await h.service.status("disconnected")).current, null);
      } finally {
        await h.close();
      }
    });

    it("retries early success and reversal deliveries, even with an intervening database failure", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const { checkoutId } = await subscribe(h, "eventual");
        const payment = [...h.fake.payments.values()][0];
        const id = payment.payment_id;
        payment.status = "processing";
        assert.equal((await deliver(h, id, "msg_lag")).status, 500);
        assert.equal((await h.store.getCheckout(checkoutId))?.status, "open");
        payment.status = "succeeded";
        const save = h.store.saveCustomer.bind(h.store);
        h.store.saveCustomer = async () => {
          throw new Error("connection dropped after commit");
        };
        assert.equal((await deliver(h, id, "msg_lag")).status, 500);
        h.store.saveCustomer = save;
        assert.equal((await deliver(h, id, "msg_lag")).status, 200);
        assert.equal((await h.service.confirmCheckout("eventual", checkoutId)).status, "paid");
        assert.equal((await deliver(h, id, "msg_lag")).outcome, "duplicate");
        assert.equal((await deliver(h, id, "msg_reverse", "refund.succeeded")).status, 500);
        h.fake.refund(id);
        assert.equal(
          (await deliver(h, id, "msg_reverse", "refund.succeeded")).outcome,
          "revoked: refunded",
        );
        assert.equal((await h.service.status("eventual")).current, null);
      } finally {
        await h.close();
      }
    });

    it("repairs a missed renewal followed by a missed refund on a later visit", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const started = await subscribe(h, "missed");
        await h.service.confirmCheckout("missed", started.checkoutId);
        const sub = [...h.fake.subscriptions.keys()][0];
        const renewal = h.fake.renew(sub);
        const now = Date.parse([...h.fake.subscriptions.values()][0].previous_billing_date) + 1000;
        const visit = () =>
          new BillingService({
            app: "testapp",
            gateways: [h.gateway],
            store: h.store,
            plans,
            now: () => new Date(now),
          });
        assert.equal((await visit().status("missed")).current?.planId, "starter");
        h.fake.refund(renewal.payment_id);
        assert.equal((await visit().status("missed")).current, null);
      } finally {
        await h.close();
      }
    });

    it("blocks stale success after a full reversal arrives before the grant", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const { checkoutId } = await subscribe(h, "out-of-order");
        const id = [...h.fake.payments.keys()][0];
        const stale = await h.gateway.getPayment(id);
        h.fake.refund(id);
        assert.equal((await deliver(h, id, "msg_first", "refund.succeeded")).status, 200);
        assert.match(await h.service.applyPayment(h.gateway, stale), /already reversed/);
        assert.equal(await h.store.findPeriod("dodo", id), null);
        assert.equal(
          (await h.service.confirmCheckout("out-of-order", checkoutId)).status,
          "inactive",
        );
      } finally {
        await h.close();
      }
    });

    it("grants once for different event IDs racing the browser and rejects overlapping charges", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const { checkoutId } = await subscribe(h, "race");
        const id = [...h.fake.payments.keys()][0];
        const [events] = await Promise.all([
          Promise.all(Array.from({ length: 6 }, (_, index) => deliver(h, id, "msg_" + index))),
          h.service.confirmCheckout("race", checkoutId),
        ]);
        assert.ok(events.every((e) => e.status === 200));
        const original = (await h.store.findPeriod("dodo", id))!;
        assert.ok(original);
        await assert.rejects(
          h.store.recordPeriod({ ...original, paymentId: "another" }),
          /overlapping/,
        );
        await assert.rejects(
          h.store.recordPeriod({ ...original, paymentId: "third", subscriptionId: "second" }),
          /overlapping/,
        );
        await deliver(h, id, "msg_failed", "payment.failed");
        assert.equal((await h.service.confirmCheckout("race", checkoutId)).status, "paid");
      } finally {
        await h.close();
      }
    });

    it("checks the product before checkout and refuses wrong settlement, tax and ownership", async () => {
      const h = await harness(makeStore, { webhooks: false });
      try {
        const product = h.fake.products.get(h.config.products.starter)!;
        product.price.currency = "INR";
        await assert.rejects(h.service.startCheckout(request("guard")), {
          code: "checkout_failed",
        });
        assert.equal(h.fake.sessions.size, 0);
        product.price.currency = "USD";
        await subscribe(h, "guard");
        const id = [...h.fake.payments.keys()][0];
        const pay = await h.gateway.getPayment(id);
        await assert.rejects(
          h.service.applyPayment(h.gateway, { ...pay, settlementCurrency: null }),
          /Settlement currency/,
        );
        for (const override of [
          { settlementCurrency: "INR" },
          { taxCents: 10 },
          { customerId: "another" },
          { metadata: { ...pay.metadata, user_id: "other" } },
        ]) {
          await h.service.applyPayment(h.gateway, { ...pay, ...override });
          assert.equal(await h.store.findPeriod("dodo", id), null);
        }
      } finally {
        await h.close();
      }
    });

    it("keeps test-mode payments out of live access", async () => {
      const store = await makeStore();
      const test = await harness(async () => store);
      const live = await harness(async () => store, { live: true });
      try {
        await subscribe(test, "user-9");
        assert.equal((await test.service.status("user-9")).current?.planId, "starter");
        assert.equal(live.service.live, true);
        assert.equal((await live.service.status("user-9")).current, null);
        assert.equal((await live.service.status("user-9")).subscription, null);
      } finally {
        await test.close();
        await live.close();
      }
    });
  });
}

contract("memory store", async () => new MemoryBillingStore());

// ---------- Postgres store on an in-process Postgres (PGlite) ----------

type Pglite = {
  exec(sql: string): Promise<unknown>;
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  transaction<T>(
    work: (tx: {
      query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
    }) => Promise<T>,
  ): Promise<T>;
  close(): Promise<void>;
};

async function pglite(): Promise<Pglite | null> {
  try {
    const engine = (await import("@electric-sql/pglite")) as { PGlite: new () => Pglite };
    return new engine.PGlite();
  } catch {
    return null;
  }
}

describe("billing tables on Postgres", async () => {
  const db = await pglite();
  let client: SqlClient;
  before(async () => {
    if (!db) return;
    await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
    await db.exec(billingTablesSql("testapp", "testapp_billing"));
    await db.exec(billingTablesSql("testapp", "testapp_billing"));
    await db.exec("SET ROLE testapp_billing");
    client = pgliteClient(db);
  });
  after(async () => {
    await db?.close();
  });

  it("is available", { skip: db ? false : "@electric-sql/pglite is not installed" }, async () => {
    const rows = await client.query("SELECT count(*)::int AS n FROM testapp.billing_periods");
    assert.deepEqual(rows, [{ n: 0 }]);
  });

  it("keeps billing rows away from Supabase API roles", { skip: !db }, async () => {
    await db!.exec("RESET ROLE; SET ROLE anon");
    await assert.rejects(db!.query("SELECT * FROM testapp.billing_periods"), /permission denied/);
    await db!.exec("RESET ROLE; SET ROLE testapp_billing");
  });

  if (db) {
    let schemaIndex = 0;
    contract("postgres store", async () => {
      // Each flow gets a clean schema with the same SQL and role.
      const schema = `flow_${++schemaIndex}`;
      await db.exec(
        `RESET ROLE; ${billingTablesSql(schema, "testapp_billing")} SET ROLE testapp_billing;`,
      );
      return new PostgresBillingStore(client, schema);
    });
  }
});

describe("route handlers", () => {
  it("protect checkout, report status and accept signed webhooks", async () => {
    const h = await harness(async () => new MemoryBillingStore());
    try {
      let signedIn: { id: string; email: string } | null = null;
      const routes = billingRoutes({
        service: async () => h.service,
        user: async () => signedIn,
        origin: () => "https://app.example",
      });
      const post = (body: unknown, headers: Record<string, string> = {}) =>
        new Request("https://app.example/api/billing/checkout", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://app.example",
            ...headers,
          },
          body: JSON.stringify(body),
        });
      assert.equal((await routes.checkout.POST(post({ planId: "starter" }))).status, 401);
      signedIn = user("user-10");
      assert.equal(
        (
          await routes.checkout.POST(
            post({ planId: "starter" }, { origin: "https://evil.example" }),
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await routes.checkout.POST(
            new Request("https://app.example/api/billing/checkout", {
              method: "POST",
              body: "planId=starter",
            }),
          )
        ).status,
        415,
      );
      assert.equal((await routes.checkout.POST(post({ planId: "starter", extra: 1 }))).status, 400);
      const created = await routes.checkout.POST(post({ planId: "starter" }));
      assert.equal(created.status, 201);
      assert.equal(created.headers.get("cache-control"), "no-store");
      const { checkoutId, url } = (await created.json()) as { checkoutId: string; url: string };
      await h.fake.pay(new URL(url).pathname.split("/").pop()!);
      await h.fake.settle();
      const confirm = await routes.checkout.GET(
        new Request(`https://app.example/api/billing/checkout?id=${checkoutId}`),
      );
      assert.equal(((await confirm.json()) as { status: string }).status, "paid");
      assert.equal(
        (await routes.checkout.GET(new Request("https://app.example/api/billing/checkout?id=x")))
          .status,
        400,
      );
      const status = (await (
        await routes.status.GET(new Request("https://app.example/api/billing/status"))
      ).json()) as {
        current: { planId: string };
        signedIn: boolean;
        plans: unknown[];
      };
      assert.equal(status.current.planId, "starter");
      assert.equal(status.signedIn, true);
      assert.equal(status.plans.length, 3);
      const portal = await routes.portal.POST(
        new Request("https://app.example/api/billing/portal", {
          method: "POST",
          headers: { origin: "https://app.example" },
        }),
      );
      assert.match(((await portal.json()) as { url: string }).url, /\/portal\/cus_/);
      const webhook = routes.webhook("dodo");
      const body = JSON.stringify({
        type: "subscription.updated",
        timestamp: new Date().toISOString(),
        data: {},
      });
      assert.equal(
        (await webhook(new Request("https://app.example/w", { method: "POST", body }))).status,
        401,
      );
      const seconds = Math.floor(Date.now() / 1000);
      const signed = await webhook(
        new Request("https://app.example/w", {
          method: "POST",
          body,
          headers: {
            "webhook-id": "msg_route",
            "webhook-timestamp": String(seconds),
            "webhook-signature": signWebhook(h.config.webhookKey, "msg_route", seconds, body),
          },
        }),
      );
      assert.equal(signed.status, 200);
    } finally {
      await h.close();
    }
  });
});

describe("shared folder", () => {
  it("matches MANIFEST.sha256 (identical in every app)", () => {
    const root = dirname(new URL(import.meta.url).pathname);
    const walk = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return walk(path);
        return entry.name === "MANIFEST.sha256" || entry.name === ".DS_Store" ? [] : [path];
      });
    const lines = walk(root)
      .map((path) => {
        const name = relative(root, path).split(sep).join("/");
        return `${createHash("sha256").update(readFileSync(path)).digest("hex")}  ${name}`;
      })
      .sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
    assert.equal(
      readFileSync(join(root, "MANIFEST.sha256"), "utf8"),
      lines.join("\n") + "\n",
      "Sync lib/payments across VidLash, Gateleaf and Siftwake, then run cli/manifest.mjs --write",
    );
  });
});
