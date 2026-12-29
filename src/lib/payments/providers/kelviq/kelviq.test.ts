import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { definePlans } from "../../catalog";
import { MemoryBillingStore } from "../../memory-store";
import { BillingService } from "../../service";
import { KelviqGateway, kelviqConfigFromEnv } from "./index";

const now = new Date("2026-12-29T10:00:01Z");
const startsAt = "2026-12-29T10:00:00Z";
const endsAt = "2027-01-29T10:00:00Z";
const secret = "kq_whsec_fixture";
const key = "server-fixture";
const plans = definePlans({ starter: "starter", business: "business", enterprise: "enterprise" });

function signed(id: string, type: string, object: object, test = false) {
  const body = JSON.stringify({ id, type, data: { object }, created_at: startsAt, test });
  const timestamp = String(Math.floor(now.getTime() / 1_000));
  const signature = createHmac("sha256", secret).update(`${id}.${timestamp}.${body}`).digest("hex");
  return { body, headers: new Headers({
    "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": "v1," + signature,
  }) };
}

function setup(app: "vidlash" | "gateleaf" | "siftwake") {
  let metadata: Record<string, string> = {};
  let orderId: string | null = null;
  let currency = "USD";
  let refunded = 0;
  let orderStatus = "COMPLETE";
  let subStatus = "active";
  let orderPaidAt = startsAt;
  let clock = now;
  let hostedAmount = "99.00";
  let offer = app + "-starter";
  let amount = 9900;
  const owner = { id: "fixture-owner", email: "fixture@example.com" };
  const subscription = { id: "subscription-123", customerId: "kelviq-customer", plan: { identifier: app + "-starter" },
    status: subStatus, billingPeriodStartTime: startsAt, billingPeriodEndTime: endsAt };
  const fetcher: typeof fetch = async (target, init) => {
    const url = new URL(String(target));
    assert.equal(url.host, "sandboxapi.kelviq.com");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + key);
    if (url.pathname.endsWith("/checkout/")) {
      const input = JSON.parse(String(init?.body));
      metadata = input.metadata;
      offer = input.planIdentifier;
      assert.equal(input.currencyCode, "USD");
      assert.equal(input.customization.visibility.planSelector, false);
      if (offer.endsWith("credit-10000")) {
        assert.equal(input.chargePeriod, "ONE_TIME");
        hostedAmount = "999.00";
        amount = 99_900;
        orderId = null;
      } else {
        assert.equal(input.chargePeriod, "MONTHLY");
      }
      return Response.json({ checkoutSessionId: "cs_" + offer, checkoutUrl: "https://sandboxcheckout.kelviq.com/checkout/" + offer });
    }
    if (url.pathname.includes("/checkout/sessions/")) {
      return Response.json({ id: url.pathname.split("/").at(-2), metadata,
        amount: hostedAmount, currency, status: orderId ? "success" : "open", order: orderId ? { id: orderId } : null,
        subscription: offer.endsWith("credit-10000") ? null : subscription });
    }
    if (url.pathname.endsWith("/orders/")) {
      assert.equal(url.searchParams.get("search"), "kelviq-customer");
      const matching = {
        id: "ORD-missed-renewal", customer: { customerId: "kelviq-customer" },
        status: "COMPLETE", subscription: { id: subscription.id }, paidAt: orderPaidAt,
      };
      return url.searchParams.get("page") === "1" ? Response.json({
        next: "https://sandboxapi.kelviq.com/api/v1/orders/?page=2",
        results: [
          { ...matching, id: "ORD-other-subscription", subscription: { id: "other-subscription" } },
          { ...matching, id: "ORD-other-customer", customer: { customerId: "other-customer" } },
          { ...matching, id: "ORD-declined", status: "FAILED" },
        ],
      }) : Response.json({ next: null, results: [matching] });
    }
    if (url.pathname.includes("/orders/")) {
      return Response.json({ id: url.pathname.split("/").at(-2), customer: { customerId: "kelviq-customer" },
        saleCurrency: currency, amountTotalUnits: amount, amountTaxUnits: 0, refundedTotalUnits: refunded, status: orderStatus,
        plan: { identifier: offer }, billingType: offer.endsWith("credit-10000") ? "ONE_TIME" : "SUBSCRIPTION",
        subscription: { id: subscription.id }, paidAt: orderPaidAt });
    }
    if (url.pathname.includes("/subscriptions/")) return Response.json({ ...subscription, status: subStatus });
    throw Error("Unexpected Kelviq endpoint " + url.pathname);
  };
  const gateway = new KelviqGateway({ app, key, secret, live: false }, fetcher);
  const store = new MemoryBillingStore();
  const billing = new BillingService({ app, plans, store, gateways: [gateway], routing: "kelviq:1", now: () => clock });
  const begin = (planId = "starter") => billing.startCheckout({
    user: owner, planId, returnUrl: (checkoutId) => "https://example.com/billing/return?checkout=" + checkoutId,
    cancelUrl: "https://example.com/pricing",
  });
  function hook(id: string, type: string, object: object, test = false) {
    const { headers, body } = signed(id, type, object, test);
    return billing.handleWebhook("kelviq", headers, body);
  }
  return { begin, billing, store, gateway, owner, hook,
    setOrderId: (value: string) => { orderId = value; },
    setCurrency: (value: string) => { currency = value; },
    setSubStatus: (value: string) => { subStatus = value; },
    advanceToRenewal: () => { clock = new Date(Date.parse(endsAt) + 1000); },
    renew: () => {
      subscription.billingPeriodStartTime = endsAt;
      subscription.billingPeriodEndTime = "2027-02-28T10:00:00Z";
      orderPaidAt = endsAt;
    },
    refund: (value: number, status: string) => { refunded = value; orderStatus = status; },
  };
}

describe("Kelviq USD checkout", () => {
  it("requires a verified USD payout account for live routing", () => {
    const env = { KELVIQ_SERVER_API_KEY: key, KELVIQ_WEBHOOK_SECRET: secret, KELVIQ_ENVIRONMENT: "live" };
    assert.equal(kelviqConfigFromEnv("vidlash", env), null);
    assert.equal(kelviqConfigFromEnv("vidlash", { ...env, KELVIQ_ENVIRONMENT: "sandbox" })?.live, false);
  });

  for (const app of ["vidlash", "gateleaf", "siftwake"] as const) {
    it(`applies payment once for ${app} and handles cancellation and refunds`, async () => {
      const h = setup(app);
      const launch = await h.begin();
      assert.equal((await h.begin()).checkoutId, launch.checkoutId);
      await assert.rejects(h.begin("business"), { code: "checkout_in_progress" });
      h.setOrderId("ORD-initial");
      const session = { id: "cs_" + app + "-starter" };
      const deliveries = await Promise.all([
        h.hook("checkout-evt", "checkout.completed", session),
        h.billing.confirmCheckout(h.owner.id, launch.checkoutId),
      ]);
      assert.equal(deliveries[0].status, 200);
      assert.equal((await h.billing.confirmCheckout(h.owner.id, launch.checkoutId)).status, "paid");
      assert.equal((await h.hook("checkout-evt", "checkout.completed", session)).outcome, "duplicate");
      assert.equal((await h.hook("invoice-evt", "invoice.paid", { order_id: "ORD-initial" })).outcome, "duplicate payment");
      assert.equal(await h.store.activePeriod(h.owner.id, startsAt, true), null);
      h.setSubStatus("past_due");
      await h.hook("failed-invoice", "invoice.payment_failed", { subscription_id: "subscription-123" });
      assert.equal((await h.store.getSubscription("kelviq", "subscription-123"))?.status, "past_due");
      h.setSubStatus("canceled");
      await h.hook("cancelled", "subscription.cancelled", { id: "subscription-123" });
      assert.equal((await h.store.getSubscription("kelviq", "subscription-123"))?.status, "cancelled");
      assert.ok(await h.store.activePeriod(h.owner.id, startsAt, false));
      h.refund(500, "PARTIAL_REFUND");
      assert.equal((await h.hook("partial", "order.refunded", { id: "ORD-initial" })).outcome, "partial refund; access kept");
      h.refund(9900, "REFUNDED");
      assert.equal((await h.hook("full", "order.refunded", { id: "ORD-initial" })).outcome, "revoked: refunded");
      assert.equal(await h.store.activePeriod(h.owner.id, startsAt, false), null);
    });
  }

  it("reconciles a recurring invoice with the existing subscription owner", async () => {
    const h = setup("gateleaf");
    const launch = await h.begin();
    h.setOrderId("ORD-initial");
    await h.billing.confirmCheckout(h.owner.id, launch.checkoutId);
    h.renew();
    const result = await h.hook("renewal-invoice", "invoice.paid", { order_id: "ORD-renewal" });
    assert.match(result.outcome, /recorded starter/);
    assert.equal((await h.store.activePeriod(h.owner.id, endsAt, false))?.paymentId, "ORD-renewal");
    const replay = await h.hook("renewal-duplicate", "invoice.paid", { order_id: "ORD-renewal" });
    assert.equal(replay.outcome, "duplicate payment");
  });

  it("recovers a missed renewal and refund when the buyer checks billing", async () => {
    const h = setup("gateleaf");
    const launch = await h.begin();
    h.setOrderId("ORD-initial");
    await h.billing.confirmCheckout(h.owner.id, launch.checkoutId);
    h.renew();
    h.advanceToRenewal();
    assert.equal((await h.billing.status(h.owner.id)).current?.startsAt, endsAt);
    assert.equal((await h.store.activePeriod(h.owner.id, endsAt, false))?.paymentId, "ORD-missed-renewal");

    h.refund(9900, "REFUNDED");
    const nextVisit = new BillingService({
      app: "gateleaf", plans, store: h.store, gateways: [h.gateway], routing: "kelviq:1",
      now: () => new Date(Date.parse(endsAt) + 61_000),
    });
    assert.equal((await nextVisit.status(h.owner.id)).current, null);
  });

  it("rejects a forged or sample webhook and grants nothing in another currency", async () => {
    const h = setup("vidlash");
    const launch = await h.begin();
    h.setOrderId("ORD-initial");
    const object = { id: "cs_vidlash-starter" };
    const { headers, body } = signed("bad", "checkout.completed", object);
    assert.equal((await h.billing.handleWebhook("kelviq", headers, body + " ")).status, 401);
    assert.match((await h.hook("sample", "checkout.completed", object, true)).outcome, /ignored/);
    h.setCurrency("EUR");
    assert.match((await h.hook("real", "checkout.completed", object)).outcome, /expected USD/);
    assert.equal(await h.store.activePeriod(h.owner.id, startsAt, false), null);
    assert.notEqual((await h.billing.confirmCheckout(h.owner.id, launch.checkoutId)).status, "paid");
  });

  it("confirms and reverses a single VidLash credit grant", async () => {
    const h = setup("vidlash");
    const plan = await h.begin();
    h.setOrderId("ORD-initial");
    await h.billing.confirmCheckout(h.owner.id, plan.checkoutId);
    const purchase = await h.begin("credit-10000");
    h.setOrderId("ORD-credits");
    const event = { id: "cs_vidlash-credit-10000" };
    assert.match((await h.hook("credit", "checkout.completed", event)).outcome, /recorded/);
    assert.equal((await h.billing.confirmCheckout(h.owner.id, purchase.checkoutId)).credits, 10_000);
    assert.equal((await h.hook("credit-retry", "checkout.completed", event)).outcome, "duplicate payment");
    assert.equal(await h.store.creditBalance(h.owner.id, false), 10_000);
    h.refund(99_900, "REFUNDED");
    await h.hook("credit-refund", "order.refunded", { id: "ORD-credits" });
    assert.equal(await h.store.creditBalance(h.owner.id, false), 0);
  });
});
