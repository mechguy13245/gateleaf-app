import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { createBilling, definePlans, gatewaysFromEnv, RazorpayGateway, razorpayConfigFromEnv } from "../../index";
import { billingRoutes } from "../../http";
import { MemoryBillingStore } from "../../memory-store";
import { parseRouting, pickGateway } from "../../router";
import { BillingService } from "../../service";

const env = {
  RAZORPAY_KEY_ID: "rzp_test_Fixture",
  RAZORPAY_KEY_SECRET: "fixture-secret",
  RAZORPAY_WEBHOOK_SECRET: "fixture-signing-secret",
  RAZORPAY_ACCOUNT_COUNTRY: "US",
  RAZORPAY_SETTLEMENT_CURRENCY: "USD",
  RAZORPAY_PLAN_STARTER: "plan_Starter",
  RAZORPAY_PLAN_BUSINESS: "plan_Business",
  RAZORPAY_PLAN_ENTERPRISE: "plan_Enterprise",
};
const dodoEnv = {
  DODO_PAYMENTS_API_KEY: "fake-key",
  DODO_PAYMENTS_WEBHOOK_KEY: `whsec_${Buffer.from("fake-signing-key").toString("base64")}`,
  DODO_PAYMENTS_PRODUCT_STARTER: "pdt_starter",
  DODO_PAYMENTS_PRODUCT_BUSINESS: "pdt_business",
  DODO_PAYMENTS_PRODUCT_ENTERPRISE: "pdt_enterprise",
};
const plans = definePlans({ starter: "starter", business: "business", enterprise: "enterprise" });
const origin = "http://localhost:3000";
const user = { id: "sandbox-owner", email: "billing@example.com" };

function fixture() {
  const config = razorpayConfigFromEnv(env).config;
  assert.ok(config);
  let now = new Date("2026-12-21T12:00:00Z");
  const seconds = () => Math.floor(now.getTime() / 1000);
  let planCurrency = "USD";
  const activeSubscription = {
    id: "sub_Fixture",
    plan_id: config.products.starter,
    status: "created",
    customer_id: "cust_Fixture",
    current_start: seconds(),
    current_end: seconds() + 31 * 86400,
    notes: {} as Record<string, string>,
  };
  const invoices = new Map<string, Record<string, unknown>>();
  const payments = new Map<string, Record<string, unknown>>();
  const api: typeof fetch = async (target, init) => {
    const url = new URL(String(target));
    assert.equal(url.origin, "https://api.razorpay.com");
    const auth = new Headers(init?.headers).get("authorization");
    assert.equal(auth, "Basic " + Buffer.from(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET).toString("base64"));
    if (url.pathname === "/v1/plans/plan_Starter") {
      return Response.json({ id: config.products.starter, period: "monthly", interval: 1, item: { amount: 9900, currency: planCurrency } });
    }
    if (url.pathname === "/v1/subscriptions" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      assert.equal(body.plan_id, config.products.starter);
      assert.equal(body.quantity, 1);
      assert.equal(body.start_at, undefined);
      activeSubscription.notes = body.notes;
      return Response.json(activeSubscription);
    }
    if (url.pathname === "/v1/subscriptions/sub_Fixture/cancel") {
      assert.deepEqual(JSON.parse(String(init?.body)), { cancel_at_cycle_end: false });
      activeSubscription.status = "cancelled";
      return Response.json(activeSubscription);
    }
    if (url.pathname === "/v1/subscriptions/sub_Fixture") return Response.json(activeSubscription);
    if (url.pathname === "/v1/invoices" && url.searchParams.get("subscription_id") === "sub_Fixture") {
      return Response.json({ items: [...invoices.values()].reverse() });
    }
    if (url.pathname.startsWith("/v1/invoices/")) {
      const bill = invoices.get(url.pathname.split("/").at(-1)!);
      return Response.json(bill ?? {}, { status: bill ? 200 : 404 });
    }
    if (url.pathname.startsWith("/v1/payments/")) {
      const found = payments.get(url.pathname.split("/").at(-1)!);
      return Response.json(found ?? {}, { status: found ? 200 : 404 });
    }
    if (url.pathname === "/v1/disputes/disp_Fixture") {
      return Response.json({ id: "disp_Fixture", payment_id: "pay_Renewal", status: "lost" });
    }
    assert.fail(`Unexpected request ${init?.method} ${url.pathname}`);
  };
  const gateway = new RazorpayGateway(config, api);
  const store = new MemoryBillingStore();
  const service = new BillingService({
    app: "test-app", plans, store, gateways: [gateway], now: () => now, routing: "razorpay",
  });
  const routes = billingRoutes({ service: async () => service, user: async () => user, origin: () => origin });
  const checkout = () => routes.checkout.POST(new Request(origin + "/api/billing/checkout", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId: "starter" }),
  }));
  const manage = (subscriptionId?: string) => {
    const path = origin + "/api/billing/portal";
    return subscriptionId
      ? routes.portal.DELETE(new Request(path, {
          method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscriptionId }),
        }))
      : routes.portal.POST(new Request(path, { method: "POST" }));
  };
  const event = (type: string, payload: unknown, valid = true) => {
    const body = JSON.stringify({ event: type, created_at: seconds(), payload });
    const signature = createHmac("sha256", valid ? env.RAZORPAY_WEBHOOK_SECRET : "wrong").update(body).digest("hex");
    return routes.webhook("razorpay")(new Request(origin + "/api/billing/webhooks/razorpay", {
      method: "POST", body, headers: { "x-razorpay-signature": signature },
    }));
  };
  const addCharge = (suffix: string, options?: {
    currency?: string; status?: string; baseCurrency?: string; start?: number; amount?: number;
  }) => {
    const id = `pay_${suffix}`;
    const currency = options?.currency ?? "USD";
    const amount = options?.amount ?? 9900;
    const status = options?.status ?? "captured";
    const start = options?.start ?? seconds();
    const invoiceId = `inv_${suffix}`;
    invoices.set(invoiceId, {
      id: invoiceId, status: status === "failed" ? "issued" : "paid", currency,
      customer_id: "cust_Fixture", payment_id: status === "failed" ? null : id, subscription_id: "sub_Fixture",
      billing_start: start, billing_end: start + 31 * 86400, amount_paid: amount, tax_amount: 0,
    });
    payments.set(id, {
      id, status, amount, currency, base_currency: options?.baseCurrency ?? "USD",
      created_at: seconds(), invoice_id: invoiceId, amount_refunded: 0,
    });
    return id;
  };
  return {
    checkout, manage, routes, service, store, gateway, event, addCharge,
    payPayload: (paymentId: string) => ({ payment: { entity: { id: paymentId } } }),
    setPlanCurrency: (value: string) => { planCurrency = value; },
    activate: () => { activeSubscription.status = "active"; },
    advanceMonth: () => { now = new Date(now.getTime() + 31 * 86400_000); },
    refund: (paymentId: string, amount: number) => { payments.get(paymentId)!.amount_refunded = amount; },
  };
}

describe("Razorpay USD subscriptions", () => {
  it("excludes unsupported or incomplete gateways and picks each eligible weighted interval", () => {
    const warnings: string[] = [];
    const both = gatewaysFromEnv({ ...dodoEnv, ...env, PAYMENT_GATEWAYS: "dodo:2,razorpay:3,cashfree:100" },
      (_level, message) => warnings.push(message));
    assert.deepEqual(both.map((g) => g.id), ["dodo", "razorpay"]);
    assert.match(warnings.join(), /Cashfree/);
    const weights = parseRouting("dodo:2,razorpay:3,cashfree:100");
    assert.deepEqual([0, 1, 2, 3, 4].map((ticket) => pickGateway(both, weights, (max) => {
      assert.equal(max, 5);
      return ticket;
    })?.id), ["dodo", "dodo", "razorpay", "razorpay", "razorpay"]);
    assert.equal(createBilling({ app: "test", plans, store: new MemoryBillingStore(), env: { PAYMENT_GATEWAYS: "cashfree:1" } }).checkoutAvailable, false);
    assert.equal(razorpayConfigFromEnv({ ...env, RAZORPAY_SETTLEMENT_CURRENCY: "INR" }).config, null);
    assert.equal(razorpayConfigFromEnv({ ...env, RAZORPAY_ACCOUNT_COUNTRY: "IN" }).config, null);
    assert.equal(razorpayConfigFromEnv({ ...env, RAZORPAY_WEBHOOK_SECRET: "" }).config, null);
  });

  it("verifies the initial invoice, a renewal, partial/full refunds and cancellation", async () => {
    const h = fixture();
    const response = await h.checkout();
    assert.equal(response.status, 201);
    const checkout = await response.json();
    assert.equal(checkout.razorpay.subscriptionId, "sub_Fixture");
    assert.equal(checkout.razorpay.keyId, env.RAZORPAY_KEY_ID);
    assert.ok(!JSON.stringify(checkout).includes(env.RAZORPAY_KEY_SECRET));
    assert.equal((await h.store.getCheckout(checkout.checkoutId))?.gateway, "razorpay");
    assert.equal((await h.service.confirmCheckout(user.id, checkout.checkoutId)).status, "open");

    h.activate();
    const first = h.addCharge("First");
    assert.equal((await h.event("subscription.charged", h.payPayload(first), false)).status, 401);
    assert.match((await (await h.event("subscription.charged", h.payPayload(first))).json()).outcome, /^recorded/);
    assert.equal((await (await h.event("subscription.charged", h.payPayload(first))).json()).outcome, "duplicate");
    assert.equal((await h.service.confirmCheckout(user.id, checkout.checkoutId)).status, "paid");
    assert.equal((await h.store.findPeriod("razorpay", first))?.live, false);
    assert.equal(await h.store.activePeriod(user.id, new Date("2027-01-01").toISOString(), true), null);

    h.advanceMonth();
    const renewal = h.addCharge("Renewal");
    const renewalEvent = await h.event("subscription.charged", h.payPayload(renewal));
    assert.match((await renewalEvent.json()).outcome, /^recorded/);
    const manage = await h.manage();
    assert.deepEqual(await manage.json(), { stopRenewal: true, subscriptionId: "sub_Fixture" });
    assert.equal((await h.manage("sub_Other")).status, 404);
    assert.equal((await h.manage("sub_Fixture")).status, 200);
    assert.equal((await h.service.status(user.id)).subscription?.status, "cancelled");
    assert.ok((await h.service.status(user.id)).current);

    const refundPayload = { refund: { entity: { payment_id: renewal } } };
    h.refund(renewal, 100);
    assert.equal((await (await h.event("refund.processed", refundPayload)).json()).outcome, "partial refund; access kept");
    h.refund(renewal, 9900);
    const fullRefund = { refund: { entity: { payment_id: renewal, id: "rfnd_Full" } } };
    assert.equal((await (await h.event("refund.processed", fullRefund)).json()).outcome, "revoked: refunded");
    assert.equal((await h.service.status(user.id)).current, null);
  });

  it("reconciles a successful return without a webhook and verifies a lost dispute", async () => {
    const h = fixture();
    const { checkoutId } = await (await h.checkout()).json();
    h.activate();
    const paymentId = h.addCharge("Renewal");
    assert.equal((await h.service.confirmCheckout(user.id, checkoutId)).status, "paid");
    const dispute = { dispute: { entity: { id: "disp_Fixture", payment_id: paymentId } } };
    assert.equal((await (await h.event("payment.dispute.lost", dispute)).json()).outcome, "revoked: dispute lost");
  });

  it("fails closed on non-USD plans, conversion, wrong amounts and declined payments", async () => {
    const h = fixture();
    h.setPlanCurrency("INR");
    assert.equal((await h.checkout()).status, 502);

    h.setPlanCurrency("USD");
    const { checkoutId } = await (await h.checkout()).json();
    const wrongAmount = h.addCharge("Amount", { amount: 999 });
    const wrongCurrency = h.addCharge("Currency", { currency: "INR" });
    const wrongSettlement = h.addCharge("Base", { baseCurrency: "INR" });
    for (const id of [wrongAmount, wrongCurrency, wrongSettlement]) {
      await h.event("subscription.charged", h.payPayload(id));
      assert.equal(await h.store.findPeriod("razorpay", id), null);
    }
    const stale = h.addCharge("Stale", { status: "failed" });
    assert.equal((await (await h.event("payment.failed",h.payPayload(stale))).json()).outcome,"ignored: superseded payment attempt");
    assert.equal((await h.store.getCheckout(checkoutId))?.status,"open");
  });

  it("marks a decline on a fresh subscription and grants nothing", async () => {
    const h = fixture();
    const { checkoutId } = await (await h.checkout()).json();
    const declined = h.addCharge("Declined", { status: "failed" });
    const result = await h.event("payment.failed", h.payPayload(declined));
    assert.equal((await result.json()).outcome, "checkout failed");
    assert.equal((await h.store.getCheckout(checkoutId))?.status, "failed");
    assert.equal((await h.service.status(user.id)).current, null);
  });
});
