import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PLAN_KEYS, GatewayError, type CheckoutOffer, type GatewayCheckoutInput,
  type GatewayEvent, type GatewayPayment, type GatewaySubscription,
  type PaymentGateway, type PlanKey } from "../../types";
import { WebhookSignatureError } from "../../standard-webhooks";

export const KELVIQ_WEBHOOK_EVENTS = [
  "checkout.completed", "invoice.paid", "invoice.payment_failed",
  "order.refunded", "order.updated", "subscription.created",
  "subscription.updated", "subscription.cancelled", "subscription.plan_changed",
] as const;

type Config = { key: string; secret: string; app: string; live: boolean };
const id = z.string().min(1).max(160);
const metadata = z.record(z.string(), z.unknown()).nullish();
const customer = z.object({ id: id.nullish(), customerId: id.nullish() });
const period = z.object({
  id,
  billingPeriodStartTime: z.string().nullish(),
  billingPeriodEndTime: z.string().nullish(),
});
const subscription = period.extend({
  customerId: id, plan: z.object({ identifier: id }), status: id,
  endDate: z.string().nullish(), metadata,
});
const session = z.object({
  id, amount: z.string().nullish(), currency: z.string().nullish(), status: id,
  metadata, order: z.object({ id, status: id.optional() }).nullish(), subscription: period.nullish(),
});
const order = z.object({
  id, status: id, customer, plan: z.object({ identifier: id.nullish() }).nullish(),
  billingType: z.enum(["ONE_TIME", "SUBSCRIPTION"]).nullish(),
  subscription: z.object({ id: id.nullish() }).nullish(),
  amountTotalUnits: z.number().int().nonnegative().nullish(),
  amountTaxUnits: z.number().int().nonnegative().nullish(),
  refundedTotalUnits: z.number().int().nonnegative().nullish(),
  saleCurrency: id, paidAt: z.string().nullish(),
  isTrial: z.boolean().optional(),
});
const orderSearch = z.object({
  results: z.array(order.pick({ id: true, customer: true, status: true, subscription: true, paidAt: true })),
  next: z.string().nullish(),
});
const paidOrderStatuses = new Set(["COMPLETE", "REFUNDED", "PARTIAL_REFUND", "FRAUDULENT"]);
const createdCheckout = z.object({ checkoutSessionId: id, checkoutUrl: z.string().url() });
const createdPortal = z.object({ customerPortalUrl: z.string().url(), token: id });
const ledger = z.object({ results: z.array(z.object({
  order: z.object({ id, status: id.optional() }).nullish(), transactionType: id, status: id, currency: id,
})) });
const eventBody = z.object({
  id, type: id, created_at: z.string(), test: z.boolean().optional(),
  data: z.object({ object: z.object({ id: id.optional(), order_id: id.nullish(),
    subscription_id: id.nullish(), status: id.optional() }) }),
});

export function kelviqConfigFromEnv(app: string | undefined, env: Record<string, string | undefined>): Config | null {
  const key = env.KELVIQ_SERVER_API_KEY?.trim();
  const secret = env.KELVIQ_WEBHOOK_SECRET?.trim();
  const mode = env.KELVIQ_ENVIRONMENT;
  if (!key?.startsWith("server-") || !secret?.startsWith("kq_whsec_") ||
      !["vidlash", "gateleaf", "siftwake"].includes(app ?? "")) return null;
  if (mode !== "sandbox" && mode !== "live") return null;
  if (mode === "live" && env.KELVIQ_USD_PAYOUT_VERIFIED !== "1") return null;
  return { key, secret, app: app!, live: mode === "live" };
}

function fields(object: Record<string, unknown> | null | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(object ?? {}).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
}

function state(raw: string): GatewaySubscription["status"] {
  switch (raw) {
    case "active": return "active";
    case "past_due": return "past_due";
    case "paused": return "paused";
    case "canceled":
    case "cancelled": return "cancelled";
    case "superseded":
    case "expired":
    case "incomplete_expired": return "expired";
    case "unpaid": return "on_hold";
    case "incomplete":
    case "trialing": return "pending";
    default: return "unknown";
  }
}

export class KelviqGateway implements PaymentGateway {
  readonly id = "kelviq";
  readonly brandId = null;
  readonly webhookEvents = KELVIQ_WEBHOOK_EVENTS;
  readonly live: boolean;
  private readonly base: string;

  constructor(private readonly config: Config, private readonly request: typeof fetch = fetch) {
    this.live = config.live;
    this.base = config.live ? "https://api.kelviq.com/api/v1/" : "https://sandboxapi.kelviq.com/api/v1/";
  }

  productId(plan: CheckoutOffer): string | null {
    if ("credits" in plan) {
      return this.config.app === "siftwake" ? null : `${this.config.app}-${plan.id}`;
    }
    return `${this.config.app}-${plan.key}`;
  }

  planKeyForProduct(identifier: string): PlanKey | null {
    return PLAN_KEYS.find(key => `${this.config.app}-${key}` === identifier) ?? null;
  }

  private async api<T>(path: string, schema: z.ZodType<T>, body?: object): Promise<T> {
    const response = await this.request(this.base + path, {
      method: body ? "POST" : "GET", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: "Bearer " + this.config.key, Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new GatewayError("Kelviq API returned " + response.status, response.status);
    const result = schema.safeParse(await response.json());
    if (!result.success) throw new GatewayError("Kelviq returned an unexpected response.", 502);
    return result.data;
  }

  private checkout(sessionId: string) {
    return this.api(`checkout/sessions/${encodeURIComponent(sessionId)}/`, session);
  }

  async createCheckout(input: GatewayCheckoutInput) {
    const customerId = `helion-${this.config.app}-${createHash("sha256").update(input.user.id).digest("hex").slice(0, 32)}`;
    const checkout = await this.api("checkout/", createdCheckout, {
      planIdentifier: input.productId,
      chargePeriod: "credits" in input.plan ? "ONE_TIME" : "MONTHLY",
      successUrl: input.returnUrl, cancelUrl: input.cancelUrl, currencyCode: "USD",
      customerId, email: input.user.email ?? undefined,
      lockEmail: Boolean(input.user.email),
      discountsEnabled: false, metadata: input.metadata,
      customization: { visibility: { planSelector: false, discountCodeField: false } },
    });
    const url = new URL(checkout.checkoutUrl);
    const hosts = this.live ? ["checkout.kelviq.com", "www.kelviq.com", "kelviq.com"] : ["sandboxcheckout.kelviq.com"];
    if (url.protocol !== "https:" || !hosts.includes(url.hostname) ||
        url.username || url.password || url.port || !url.pathname.startsWith("/checkout/"))
      throw new GatewayError("Unexpected Kelviq checkout origin.", 502);
    const readback = await this.checkout(checkout.checkoutSessionId);
    if (readback.currency?.toUpperCase() !== "USD" || Math.round(Number(readback.amount) * 100) !== input.plan.priceCents)
      throw new GatewayError("Kelviq checkout does not match the USD catalog.", 502);
    return { url: url.href, sessionId: checkout.checkoutSessionId };
  }

  async checkoutPaymentId(sessionId: string) {
    const checkout = await this.checkout(sessionId);
    if (checkout.status === "open" && checkout.order?.status === "PENDING") return null;
    return checkout.order?.id ?? null;
  }

  // Kelviq exposes the status but no API to cancel an open hosted session.
  async expireCheckout(sessionId: string) {
    const existing = await this.checkout(sessionId);
    return existing.status === "expired" && !existing.order;
  }

  private subscription(subscriptionId: string) {
    return this.api(`subscriptions/${encodeURIComponent(subscriptionId)}/`, subscription);
  }

  async getSubscription(subscriptionId: string): Promise<GatewaySubscription> {
    const current = await this.subscription(subscriptionId);
    return {
      subscriptionId: current.id, customerId: current.customerId,
      productId: current.plan.identifier, status: state(current.status),
      cancelAtPeriodEnd: Boolean(current.endDate) && current.status === "active",
      nextBillingDate: current.billingPeriodEndTime ?? null,
      previousBillingDate: current.billingPeriodStartTime ?? null,
      metadata: fields(current.metadata),
    };
  }

  async latestPaymentId(subscriptionId: string): Promise<string | null> {
    const current = await this.subscription(subscriptionId);
    if (current.id !== subscriptionId || !this.planKeyForProduct(current.plan.identifier)) return null;

    // Kelviq lists orders newest paid first and searches by customer, not by
    // subscription. Filter each page locally to avoid cross-subscription grants.
    for (let page = 1; page <= 3; page++) {
      const query = new URLSearchParams({
        search: current.customerId, billing_type: "SUBSCRIPTION", page_size: "50", page: String(page),
      });
      const listing = await this.api("orders/?" + query, orderSearch);
      const latest = listing.results.find(item =>
        item.subscription?.id === subscriptionId &&
        (item.customer.customerId ?? item.customer.id) === current.customerId &&
        Boolean(item.paidAt) && paidOrderStatuses.has(item.status),
      );
      if (latest) return latest.id;
      if (!listing.next) return null;
    }
    return null;
  }

  async getPayment(paymentId: string, sessionId?: string): Promise<GatewayPayment> {
    const [paid, checkout] = await Promise.all([
      this.api(`orders/${encodeURIComponent(paymentId)}/`, order),
      sessionId ? this.checkout(sessionId) : null,
    ]);
    if (paid.id !== paymentId || (checkout && (checkout.id !== sessionId || checkout.order?.id !== paid.id)))
      throw new GatewayError("Kelviq order does not belong to this session.", 502);
    const customerId = paid.customer.customerId ?? paid.customer.id;
    if (!customerId) throw new GatewayError("Kelviq order lacks a customer ID.", 502);
    const subscriptionId = paid.billingType === "SUBSCRIPTION" ? paid.subscription?.id ?? null : null;
    const success = Boolean(paid.paidAt) && paidOrderStatuses.has(paid.status);
    if (success && (paid.amountTotalUnits == null || paid.amountTaxUnits == null || !paid.plan?.identifier ||
        (paid.billingType !== "ONE_TIME" && subscriptionId === null)))
      throw new GatewayError("Kelviq order details are not available yet.", 502);
    const current = success && subscriptionId && !["REFUNDED", "FRAUDULENT"].includes(paid.status)
      ? checkout?.subscription ?? await this.subscription(subscriptionId) : null;
    const startsAt = current?.billingPeriodStartTime;
    const endsAt = current?.billingPeriodEndTime;
    const paidAt = Date.parse(paid.paidAt ?? "");
    const servicePeriods = startsAt && endsAt && current?.id === subscriptionId &&
      paidAt >= Date.parse(startsAt) - 300_000 && paidAt < Date.parse(endsAt)
      ? [{ subscriptionId: current.id, startsAt, endsAt }] : [];
    // The live ledger reports the currency credited for a charge. The account
    // payout check is separate, because Kelviq can convert on bank transfer.
    const charge = this.live && success && paid.customer.customerId
      ? (await this.api(`transaction/?search=${encodeURIComponent(paid.customer.customerId)}&page_size=100`, ledger))
        .results.find(item => item.order?.id === paid.id && item.transactionType === "CHARGE" && item.status === "success")
      : null;
    return {
      paymentId: paid.id, status: success ? "succeeded" : paid.status === "FAILED" ? "failed" :
        paid.status === "CANCELLED" ? "cancelled" : "processing",
      checkoutSessionId: checkout?.id ?? null, subscriptionId,
      customerId, currency: paid.saleCurrency.toUpperCase(),
      // Sandbox orders simulate a charge only. Live routing requires a verified USD payout account.
      settlementCurrency: this.live ? charge?.currency.toUpperCase() ?? null : paid.saleCurrency.toUpperCase(),
      totalCents: paid.amountTotalUnits ?? 0, taxCents: paid.amountTaxUnits ?? 0,
      chargeType: paid.isTrial ? "plan_change" : subscriptionId ? (checkout ? "new" : "renewal") : "on_demand",
      servicePeriods, metadata: fields(checkout?.metadata),
      refundedCents: paid.refundedTotalUnits ?? 0, disputeLost: paid.status === "FRAUDULENT",
      products: paid.plan?.identifier ? [{ productId: paid.plan.identifier, quantity: 1 }] : [],
      createdAt: paid.paidAt ?? "",
    };
  }

  async portalUrl(customerId: string): Promise<string> {
    const portal = await this.api("portal/session/", createdPortal, { customerId });
    const url = new URL(portal.customerPortalUrl);
    if (url.protocol !== "https:" || !["www.kelviq.com", "portal.kelviq.com", "sandboxportal.kelviq.com"].includes(url.hostname) ||
        url.username || url.password || url.port)
      throw new GatewayError("Unexpected Kelviq portal origin.", 502);
    url.searchParams.set("token", portal.token);
    return url.href;
  }

  verifyWebhook(headers: Headers, rawBody: string, now = new Date()): GatewayEvent {
    const delivery = headers.get("webhook-id");
    const timestamp = headers.get("webhook-timestamp");
    const signature = headers.get("webhook-signature")?.match(/^v1,([a-f0-9]{64})$/i)?.[1];
    if (!delivery || !timestamp || !/^\d+$/.test(timestamp) || !signature ||
        Math.abs(now.getTime() / 1000 - Number(timestamp)) > 300)
      throw new WebhookSignatureError("Invalid Kelviq webhook headers.");
    const expected = createHmac("sha256", this.config.secret).update(`${delivery}.${timestamp}.${rawBody}`).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex")))
      throw new WebhookSignatureError("Invalid Kelviq signature.");
    let parsed: unknown;
    try { parsed = JSON.parse(rawBody); } catch { throw new WebhookSignatureError("Invalid webhook JSON."); }
    const payload = eventBody.safeParse(parsed);
    if (!payload.success || payload.data.id !== delivery) throw new WebhookSignatureError("Invalid Kelviq event.");
    const { type, data, test } = payload.data;
    const object = data.object;
    const output: GatewayEvent = {
      id: delivery, type: "kelviq.ignored", occurredAt: payload.data.created_at,
      paymentId: null, subscriptionId: null, brandId: null,
    };
    if (test) return output;
    if (type === "checkout.completed" && object.id) {
      return { ...output, type, checkoutSessionId: object.id };
    }
    if (type === "invoice.paid" && object.order_id) {
      return { ...output, type: "payment.succeeded", paymentId: object.order_id };
    }
    if (type === "order.refunded" && object.id) {
      return { ...output, type: "refund.succeeded", paymentId: object.id };
    }
    if (type === "order.updated" && object.status === "FRAUDULENT" && object.id) {
      return { ...output, type: "dispute.lost", paymentId: object.id };
    }
    if (type === "invoice.payment_failed" && object.subscription_id) {
      return { ...output, type: "subscription.updated", subscriptionId: object.subscription_id };
    }
    if (type.startsWith("subscription.") && object.id) {
      return { ...output, type, subscriptionId: object.id };
    }
    return output;
  }
}
