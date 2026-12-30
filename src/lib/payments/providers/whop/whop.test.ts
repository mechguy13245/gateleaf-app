import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { CREDIT_PACKS, definePlans, receiptedCreditPack } from "../../catalog";
import { billingRoutes } from "../../http";
import { MemoryBillingStore } from "../../memory-store";
import { BillingService } from "../../service";
import { WebhookSignatureError } from "../../standard-webhooks";
import { WHOP_API_VERSION, WhopGateway, whopConfigFromEnv } from "./index";

const account = "biz_fixture";
const configId = "ch_fixture";
const key = "ws_fixtureWhopSigningKey";
const plans = definePlans({ starter: "fixture-starter", business: "fixture-business", enterprise: "fixture-enterprise" });
const env = {
  WHOP_ENVIRONMENT: "sandbox", WHOP_API_KEY: "fixtureKey",
  WHOP_ACCOUNT_ID: account, WHOP_WEBHOOK_SECRET: key,
  WHOP_VARIANT_STARTER: "plan_starter", WHOP_VARIANT_BUSINESS: "plan_business",
  WHOP_VARIANT_ENTERPRISE: "plan_enterprise", WHOP_VARIANT_CREDIT_10000: "plan_credits",
};
const config = whopConfigFromEnv("vidlash", env)!;
const tags = { app: "vidlash", user_id: "fixture-user", checkout_id: "our_checkout", plan_id: plans[0].id };
const started = "2026-12-29T00:00:00.000Z";
const paidAt = "2026-12-29T00:00:15.000Z";
const endsAt = "2027-01-28T00:00:00.000Z";

function sign(
  type: string, data: Record<string, unknown>, id = "msg_fixture",
  seconds = Math.floor(Date.now() / 1000), envelope = true,
) {
  const body = JSON.stringify({ id, type, account_id: envelope ? account : undefined, timestamp: paidAt, data });
  const signature = createHmac("sha256", key).update(`${id}.${seconds}.${body}`).digest("base64");
  return {
    body,
    headers: new Headers({
      "webhook-id": id, "webhook-timestamp": String(seconds), "webhook-signature": `v1,${signature}`,
    }),
  };
}

function fixture() {
  const dollars = (amount: string, currency = "usd") => ({ amount, currency, decimals: 2, display_decimals: 2 });
  const checkout = {
    id: configId, account_id: account, metadata: tags, created_at: started,
    purchase_url: `https://sandbox.whop.com/checkout/${configId}/`,
    variant: { id: "plan_starter", currency: "usd", adaptive_pricing_enabled: false,
      billing_type: "renewal", release_method: "buy_now", billing_period: 30,
      initial_price: 0, renewal_price: 99, trial_period_days: null, expiration_days: null },
  };
  const payment = {
    id: "pay_fixture", account_id: account, checkout_configuration_id: configId,
    membership_id: "mem_fixture", member_id: "mber_fixture", variant_id: "plan_starter",
    billing_reason: "subscription_create", created_at: started, paid_at: paidAt, currency: "usd",
    total: dollars("107.91"), presentment_total: dollars("107.91"), tax_amount: dollars("8.91"),
    presentment_tax_amount: dollars("8.91"), presentment_refunded_amount: dollars("0.00"),
    status: "paid", substatus: "succeeded", metadata: tags,
    line_items: [{ variant_id: "plan_starter", quantity: 1 }],
  };
  const membership = {
    id: "mem_fixture", account: { id: account }, member_id: "mber_fixture", variant_id: "plan_starter",
    current_period_start: started, current_period_end: endsAt, billing_period_days: 30,
    status: "active", cancel_at_period_end: false, metadata: tags,
  };
  const requests: { url: URL; method: string; headers: Headers; body: string | null }[] = [];
  const responses = { checkout, payment, membership, payments: () => [payment], closed: false };
  const fetcher: typeof fetch = async (resource, init) => {
    const input = new Request(resource, init);
    const url = new URL(input.url);
    requests.push({ url, method: input.method, headers: input.headers, body: input.body ? await input.text() : null });
    switch (url.pathname) {
      case "/api/v1/checkout_configurations": return Response.json(responses.checkout);
      case `/api/v1/checkout_configurations/${configId}`:
        if (input.method === "DELETE") {
          if (responses.closed) return Response.json({ error: {} }, { status: 404 });
          responses.closed = true;
          return Response.json({ id: configId });
        }
        return Response.json(responses.checkout);
      case "/api/v1/payments/pay_fixture": return Response.json(responses.payment);
      case "/api/v1/payments": return Response.json({ data: responses.payments(), page_info: { has_next_page: false } });
      case "/api/v1/memberships/mem_fixture":
        if (input.method === "PATCH") {
          responses.membership.cancel_at_period_end = JSON.parse(requests.at(-1)!.body!).cancel_at_period_end;
        }
        return Response.json(responses.membership);
      default: assert.fail(`Unexpected Whop call: ${url.pathname}`);
    }
  };
  const gateway = new WhopGateway(config, fetcher);
  const store = new MemoryBillingStore();
  let nextId = 0;
  const service = new BillingService({ app: "vidlash", plans, store, gateways: [gateway],
    routing: "whop:1", now: () => new Date(paidAt),
    newId: () => nextId++ === 0 ? tags.checkout_id : `our_checkout_${nextId}` });
  const checkoutInput = {
    checkoutId: tags.checkout_id, user: { id: tags.user_id }, productId: "plan_starter", plan: plans[0],
    returnUrl: "https://app.vidlash.si/billing/return?checkout=our_checkout",
    cancelUrl: "https://app.vidlash.si/billing", customerId: null, metadata: tags,
  };
  const start = () => service.startCheckout({
    user: checkoutInput.user, planId: plans[0].id, returnUrl: () => checkoutInput.returnUrl,
    cancelUrl: checkoutInput.cancelUrl,
  });
  return { gateway, store, service, checkoutInput, start, requests, responses, dollars };
}

test("Whop is sandbox-only without a verified live USD payout account", () => {
  assert.equal(config.live, false);
  assert.equal(whopConfigFromEnv("vidlash", { ...env, WHOP_ENVIRONMENT: "live" }), null);
  assert.equal(whopConfigFromEnv("vidlash", { ...env, WHOP_VARIANT_BUSINESS: "plan_starter" }), null);
  assert.equal(whopConfigFromEnv("vidlash", { ...env, WHOP_WEBHOOK_SECRET: "" }), null);
});

test("Whop opens the exact USD variant with one idempotency key and rejects a setup fee or local currency", async () => {
  const { gateway, checkoutInput, requests, responses } = fixture();
  const result = await gateway.createCheckout(checkoutInput);
  assert.equal(result.sessionId, configId);
  assert.equal(requests[0].url.hostname, "sandbox-api.whop.com");
  assert.equal(requests[0].headers.get("idempotency-key"), tags.checkout_id);
  assert.equal(requests[0].headers.get("api-version-date"), WHOP_API_VERSION);
  assert.deepEqual(JSON.parse(requests[0].body!), {
    account_id: account, variant_id: "plan_starter", redirect_url: checkoutInput.returnUrl,
    metadata: tags, payment_method_configuration: { enabled: ["card"], disabled: [], include_platform_defaults: false },
  });
  responses.checkout.variant.initial_price = 99;
  await assert.rejects(gateway.createCheckout(checkoutInput), /unexpected USD checkout variant/);
  responses.checkout.variant.initial_price = 0;
  responses.checkout.variant.adaptive_pricing_enabled = true;
  await assert.rejects(gateway.createCheckout(checkoutInput), /unexpected USD checkout variant/);
});

test("Whop SDK signatures bind the request body, ID and timestamp", () => {
  const { gateway } = fixture();
  const signed = sign("payment.succeeded", { id: "pay_fixture" });
  assert.equal(gateway.verifyWebhook(signed.headers, signed.body).paymentId, "pay_fixture");
  assert.throws(() => gateway.verifyWebhook(signed.headers, signed.body + " "), WebhookSignatureError);
  const expired = sign("payment.succeeded", { id: "pay_fixture" }, "msg_old", 1);
  assert.throws(() => gateway.verifyWebhook(expired.headers, expired.body), WebhookSignatureError);
  const providerSample = sign("payment.failed", { id: "pay_fixture", account_id: account }, "msg_sample", undefined, false);
  assert.equal(gateway.verifyWebhook(providerSample.headers, providerSample.body).brandId, account);
  const unscoped = sign("payment.succeeded", { id: "pay_fixture" }, "msg_unscoped", undefined, false);
  assert.equal(gateway.verifyWebhook(unscoped.headers, unscoped.body).type, "whop.unscoped_event");
  const failure = sign("payment.failed", { id: "pay_fixture" });
  assert.equal(gateway.verifyWebhook(failure.headers, failure.body).type, "payment.attempt_incomplete");
});

test("Whop decline keeps one checkout, then return and signed webhook grant the paid month once", async () => {
  const { gateway, service, store, start, responses } = fixture();
  const checkout = await start();
  responses.payment.status = "open";
  const declined = sign("payment.failed", { id: "pay_fixture" }, "msg_decline");
  await service.handleWebhook(gateway.id, declined.headers, declined.body);
  assert.equal((await start()).checkoutId, checkout.checkoutId);
  assert.equal((await store.getCheckout(checkout.checkoutId))?.status, "open");

  responses.payment.status = "paid";
  const success = sign("payment.succeeded", { id: "pay_fixture" });
  await service.handleWebhook(gateway.id, success.headers, success.body);
  assert.equal((await service.confirmCheckout(tags.user_id, checkout.checkoutId)).status, "paid");
  const replay = sign("payment.succeeded", { id: "pay_fixture" }, "msg_replay");
  await service.handleWebhook(gateway.id, replay.headers, replay.body);
  assert.equal((await store.findPeriod("whop", "pay_fixture"))?.amountCents, 9_900);
  assert.equal(responses.closed, true);
});

test("Whop rejects a stale period, a different latest payment, and non-USD settlement", async () => {
  const { gateway, responses, dollars, start, service, store } = fixture();
  await start();
  responses.membership.current_period_start = endsAt;
  assert.equal((await gateway.getPayment("pay_fixture")).servicePeriods.length, 0);
  responses.membership.current_period_start = started;
  responses.payments = () => [{ ...responses.payment, id: "pay_other" }, responses.payment];
  assert.equal((await gateway.getPayment("pay_fixture")).servicePeriods.length, 0);
  responses.payments = () => [responses.payment];
  responses.payment.currency = "eur";
  responses.payment.total = dollars("101.00", "eur");
  const signed = sign("payment.succeeded", { id: "pay_fixture" });
  await service.handleWebhook(gateway.id, signed.headers, signed.body);
  assert.equal(await store.findPeriod("whop", "pay_fixture"), null);
});

test("Whop readback preserves a partial refund then revokes a full refund", async () => {
  const { service, store, start, responses, dollars } = fixture();
  await start();
  const success = sign("payment.succeeded", { id: "pay_fixture" });
  await service.handleWebhook("whop", success.headers, success.body);
  responses.payment.presentment_refunded_amount = dollars("3.00");
  const partial = sign("refund.updated", { id: "ref_partial", status: "succeeded", payment_id: "pay_fixture" }, "msg_partial");
  await service.handleWebhook("whop", partial.headers, partial.body);
  assert.equal((await store.findPeriod("whop", "pay_fixture"))?.revokedAt, null);
  responses.payment.presentment_refunded_amount = dollars("107.91");
  const full = sign("refund.updated", { id: "ref_full", status: "succeeded", payment_id: "pay_fixture" }, "msg_full");
  await service.handleWebhook("whop", full.headers, full.body);
  assert.ok((await store.findPeriod("whop", "pay_fixture"))?.revokedAt);
});

test("Whop credit readback validates the exact variant and excludes completed one-time memberships", async () => {
  const { gateway, responses, dollars } = fixture();
  responses.payment.billing_reason = "one_time";
  responses.payment.variant_id = "plan_credits";
  responses.payment.line_items = [{ variant_id: "plan_credits", quantity: 1 }];
  responses.payment.presentment_total = dollars("999.00");
  responses.payment.total = dollars("999.00");
  responses.payment.presentment_tax_amount = dollars("0.00");
  responses.payment.tax_amount = dollars("0.00");
  const payment = await gateway.getPayment("pay_fixture");
  assert.equal(payment.subscriptionId, null);
  assert.equal(payment.totalCents, 99_900);
  assert.deepEqual(payment.products, [{ productId: "plan_credits", quantity: 1 }]);
});

test("Whop routing honors the account limit without losing a variant's receipt mapping", () => {
  const limited = whopConfigFromEnv("vidlash", {
    ...env, WHOP_ENVIRONMENT: "live", WHOP_USD_PAYOUT_VERIFIED: "1", WHOP_CHECKOUT_LIMIT_CENTS: "250000",
    WHOP_VARIANT_CREDIT_50000_1999: "plan_large",
    WHOP_VARIANT_CREDIT_50000: "plan_retired",
  });
  assert.ok(limited);
  const gateway = new WhopGateway(limited);
  assert.equal(gateway.canStartCheckout(CREDIT_PACKS[0]), true);
  assert.equal(gateway.canStartCheckout(CREDIT_PACKS[1]), true);
  assert.equal(gateway.canStartCheckout(CREDIT_PACKS[2]), false);
  assert.equal(gateway.productId(CREDIT_PACKS[1]), "plan_large");
  assert.equal(gateway.productId(receiptedCreditPack("credit-50000")!), "plan_retired");
});

test("Whop portal stops renewal only for the account's membership and keeps the paid month", async () => {
  const { service, start, responses } = fixture();
  const checkout = await start();
  await service.confirmCheckout(tags.user_id, checkout.checkoutId);
  const origin = "https://app.vidlash.si";
  const { portal } = billingRoutes({
    service: async () => service,
    user: async () => ({ id: tags.user_id }),
    origin: () => origin,
  });
  const url = origin + "/api/billing/portal";
  const management = await portal.POST(new Request(url, { method: "POST" }));
  assert.deepEqual(await management.json(), { stopRenewal: true, subscriptionId: "mem_fixture" });
  const cancel = (subscriptionId: string) => portal.DELETE(new Request(url, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subscriptionId }),
  }));
  assert.equal((await cancel("mem_other")).status, 404);
  assert.equal(responses.membership.cancel_at_period_end, false);
  assert.equal((await cancel("mem_fixture")).status, 200);
  assert.equal(responses.membership.cancel_at_period_end, true);
  assert.equal((await service.status(tags.user_id)).current?.endsAt, endsAt);
});
