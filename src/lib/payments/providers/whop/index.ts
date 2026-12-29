import { WhopClient, WhopEnvironment, type Whop } from "@whop/sdk";
import { unwrapWebhook } from "@whop/sdk/helpers";
import { z } from "zod";
import { CREDIT_PACKS_FOR_RECONCILIATION } from "../../catalog";
import { WebhookSignatureError } from "../../standard-webhooks";
import {
  GatewayError, PLAN_KEYS, type ChargeType, type CheckoutOffer, type GatewayCheckoutInput, type GatewayEvent,
  type GatewayPayment, type GatewaySubscription, type PaymentGateway, type PlanKey,
} from "../../types";

export const WHOP_API_VERSION = "2026-11-13-1";
export const WHOP_WEBHOOK_EVENTS = [
  "payment.succeeded", "payment.failed", "payment.requires_action",
  "membership.activated", "membership.deactivated", "membership.updated",
  "refund.created", "refund.updated", "dispute.created", "dispute.updated",
] as const;

const event = z.object({
  id: z.string().min(1),
  type: z.string(),
  timestamp: z.string().min(1),
  account_id: z.string().nullish(),
  company_id: z.string().nullish(),
  data: z.object({
    id: z.string().optional(),
    account_id: z.string().nullish(),
    account: z.object({ id: z.string() }).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    membership_id: z.string().nullish(),
    payment_id: z.string().nullish(),
    payment: z.object({ id: z.string() }).nullish(),
    status: z.string().nullish(),
  }),
});

const whopId = (value: string | null | undefined, prefix: string): value is string =>
  !!value && value.startsWith(prefix) && /^[a-zA-Z0-9_]+$/.test(value);
const lostDispute = (status?: string | null) => status === "lost" || status === "prevented";

const buyerCharge = z.object({
  amount_charged: z.object({ currency: z.string().min(1) }).nullish(),
});

type Config = {
  app: string;
  live: boolean;
  accountId: string;
  apiKey: string;
  signingSecret: string;
  variants: ReadonlyMap<string, string>;
  checkoutLimitCents?: number;
};

export function whopConfigFromEnv(app: string | undefined, env: Record<string, string | undefined>): Config | null {
  const mode = env.WHOP_ENVIRONMENT;
  const apiKey = env.WHOP_API_KEY?.trim();
  const accountId = env.WHOP_ACCOUNT_ID?.trim();
  const signingSecret = env.WHOP_WEBHOOK_SECRET?.trim();
  if (!app || (mode !== "sandbox" && mode !== "live") || !apiKey ||
      !whopId(accountId, "biz_") || !signingSecret?.startsWith("ws_") ||
      (mode === "live" && env.WHOP_USD_PAYOUT_VERIFIED !== "1")) return null;

  const rawLimit = env.WHOP_CHECKOUT_LIMIT_CENTS?.trim();
  const checkoutLimitCents = rawLimit === undefined ? undefined : Number(rawLimit);
  if (checkoutLimitCents !== undefined &&
      (!Number.isSafeInteger(checkoutLimitCents) || checkoutLimitCents <= 0)) return null;
  const variants = new Map<string, string>();
  for (const offer of [...PLAN_KEYS, ...CREDIT_PACKS_FOR_RECONCILIATION.map((pack) => pack.id)]) {
    const value = env[`WHOP_VARIANT_${offer.toUpperCase().replaceAll("-", "_")}`]?.trim();
    if (!value) continue;
    if (!whopId(value, "plan_") || [...variants.values()].includes(value)) return null;
    variants.set(offer, value);
  }
  return PLAN_KEYS.every((plan) => variants.has(plan))
    ? {
      app, live: mode === "live", apiKey, accountId, signingSecret, variants, checkoutLimitCents,
    }
    : null;
}

export function createWhopClient(apiKey: string, live: boolean, fetcher?: typeof fetch) {
  return new WhopClient({
    token: apiKey,
    environment: live ? WhopEnvironment.Production : WhopEnvironment.Sandbox,
    apiVersionDate: WHOP_API_VERSION,
    timeoutInSeconds: 4,
    maxRetries: 0,
    fetch: fetcher,
  });
}

function metadata(fields?: Record<string, unknown> | null): Record<string, string> {
  return Object.fromEntries(Object.entries(fields ?? {}).filter(
    (field): field is [string, string] => typeof field[1] === "string",
  ));
}

function usdCents(money?: { amount: string; currency: string } | null): number | null {
  if (money?.currency !== "usd" || !/^\d+(?:\.\d{1,2})?$/.test(money.amount)) return null;
  const [whole, decimal = ""] = money.amount.split(".");
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

function chargeType(reason?: string | null): ChargeType {
  if (reason === "subscription_create") return "new";
  if (reason === "subscription_cycle") return "renewal";
  if (reason === "subscription_update" || reason === "variant_change") return "plan_change";
  return "on_demand";
}

function membershipStatus(status: string): GatewaySubscription["status"] {
  switch (status) {
    case "active": return "active";
    case "past_due": return "past_due";
    case "canceled": return "cancelled";
    case "expired": return "expired";
    case "unresolved": return "on_hold";
    case "trialing":
    case "scheduled": return "pending";
    default: return "unknown";
  }
}

export class WhopGateway implements PaymentGateway {
  readonly id = "whop" as const;
  readonly webhookEvents = WHOP_WEBHOOK_EVENTS;
  readonly live: boolean;
  readonly brandId: string;
  private readonly client: WhopClient;

  constructor(private readonly config: Config, fetcher?: typeof fetch) {
    this.live = config.live;
    this.brandId = config.accountId;
    this.client = createWhopClient(config.apiKey, config.live, fetcher);
  }

  productId(offer: CheckoutOffer) {
    return this.config.variants.get("key" in offer ? offer.key : offer.id) ?? null;
  }

  planKeyForProduct(productId: string): PlanKey | null {
    return PLAN_KEYS.find((key) => this.config.variants.get(key) === productId) ?? null;
  }

  private async request<T>(operation: () => PromiseLike<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      const status = error && typeof error === "object" && "statusCode" in error
        ? error.statusCode : undefined;
      throw new GatewayError("Whop could not verify the billing request.", status === 404 ? 404 : 502);
    }
  }

  canStartCheckout(offer: CheckoutOffer) {
    const limit = this.config.checkoutLimitCents;
    return limit === undefined ? !this.live || !("credits" in offer) : offer.priceCents <= limit;
  }

  async createCheckout(input: GatewayCheckoutInput) {
    if (!this.canStartCheckout(input.plan)) {
      throw new GatewayError("The offer exceeds Whop’s verified checkout limit.", 422);
    }
    const checkout = await this.request(() => this.client.checkoutConfigurations.create({
      account_id: this.brandId,
      variant_id: input.productId,
      redirect_url: input.returnUrl,
      metadata: input.metadata,
      payment_method_configuration: { enabled: ["card"], disabled: [], include_platform_defaults: false },
    }, { idempotencyKey: input.checkoutId, maxRetries: 1 }));
    const variant = checkout.variant;
    const credit = "credits" in input.plan;
    const expected = input.plan.priceCents / 100;
    if (checkout.account_id !== this.brandId || !whopId(checkout.id, "ch_") || !checkout.purchase_url ||
        variant?.id !== input.productId || variant.currency !== "usd" ||
        variant.adaptive_pricing_enabled !== false || variant.release_method !== "buy_now" ||
        !!variant.trial_period_days || variant.expiration_days != null ||
        (credit
          ? variant.billing_type !== "one_time" || variant.initial_price !== expected
          : variant.billing_type !== "renewal" || variant.initial_price !== 0 ||
            variant.renewal_price !== expected || variant.billing_period !== 30)) {
      throw new GatewayError("Whop returned an unexpected USD checkout variant.", 502);
    }
    const url = new URL(checkout.purchase_url);
    const validHost = this.live ? url.hostname === "whop.com" : url.hostname === "sandbox.whop.com";
    if (!validHost || url.origin !== `https://${url.hostname}` || url.username || url.password ||
        (url.pathname.replace(/\/$/, "") !== `/checkout/${checkout.id}` &&
          (!url.pathname.startsWith("/checkout/") || url.searchParams.get("session") !== checkout.id))) {
      throw new GatewayError("Whop returned an invalid hosted checkout link.", 502);
    }
    return { sessionId: checkout.id, url: url.href };
  }

  async checkoutPaymentId(sessionId: string) {
    if (!whopId(sessionId, "ch_")) return null;
    const checkout = await this.request(() => this.client.checkoutConfigurations.retrieve({ id: sessionId }));
    if (checkout.account_id !== this.brandId || checkout.id !== sessionId ||
        checkout.metadata?.app !== this.config.app || !whopId(checkout.variant?.id, "plan_"))
      return null;
    const query = {
      account_id: this.brandId,
      variant_id: checkout.variant.id,
      created_after: checkout.created_at,
      first: 50,
    };
    let page = await this.request(() => this.client.payments.list(query));
    for (let index = 0; index < 3; index++) {
      // A failed card attempt stays on the same link. No new link or grant is needed.
      const paid = page.data.find((payment) =>
        payment.account_id === this.brandId && payment.checkout_configuration_id === sessionId &&
        payment.status === "paid");
      if (paid) return paid.id;
      if (!page.hasNextPage() || index === 2) break;
      page = await this.request(() => page.getNextPage());
    }
    return null;
  }

  async latestPaymentId(subscriptionId: string) {
    if (!whopId(subscriptionId, "mem_")) return null;
    const page = await this.request(() => this.client.payments.list({
      account_id: this.brandId, membership_id: subscriptionId, status: "paid", first: 10,
    }));
    const candidate = page.data.find((payment) => payment.account_id === this.brandId &&
      payment.membership_id === subscriptionId &&
      ["new", "renewal"].includes(chargeType(payment.billing_reason)));
    return candidate?.id ?? null;
  }

  async getPayment(paymentId: string): Promise<GatewayPayment> {
    if (!whopId(paymentId, "pay_")) throw new GatewayError("Invalid Whop payment reference.", 404);
    const payment = await this.request(() => this.client.payments.retrieve({ id: paymentId }));
    if (payment.account_id !== this.brandId || payment.id !== paymentId)
      throw new GatewayError("Whop payment does not belong to this account.", 404);

    const paid = payment.status === "paid";
    const buyer = buyerCharge.safeParse(payment);
    const currency = (buyer.success ? buyer.data.amount_charged?.currency : undefined) ??
      payment.presentment_total?.currency ?? "";
    if (paid && !currency) throw new GatewayError("Whop has not confirmed the charge currency.", 502);
    const total = usdCents(payment.presentment_total ?? payment.total);
    const tax = usdCents(payment.presentment_tax_amount ?? payment.tax_amount);
    const refund = usdCents(payment.presentment_refunded_amount ?? payment.refunded_amount);
    const disputed = ["dispute_lost", "dispute_prevented"].includes(payment.substatus);
    const reason = chargeType(payment.billing_reason);
    // Whop can attach a completed membership to a one-time variant.
    const subscriptionId = payment.billing_reason === "one_time" ? null : payment.membership_id;
    const products = payment.line_items?.map((item) => ({
      productId: item.variant_id ?? "", quantity: item.quantity,
    })) ?? [];
    if (paid && currency === "usd" && payment.currency === "usd" &&
        (!total || !payment.paid_at || !payment.member_id || !products.length ||
          (payment.tax_amount != null && tax === null) ||
          (payment.refunded_amount != null && refund === null))) {
      throw new GatewayError("Whop has not confirmed the USD payment details.", 502);
    }
    const servicePeriods: GatewayPayment["servicePeriods"] = [];
    if (paid && !disputed && subscriptionId && (reason === "new" || reason === "renewal") &&
        refund !== total && payment.paid_at) {
      const [membership, latest] = await Promise.all([
        this.readMembership(subscriptionId), this.latestPaymentId(subscriptionId),
      ]);
      const { current_period_start: start, current_period_end: end } = membership;
      const paidAt = Date.parse(payment.paid_at);
      // The membership only exposes the current period. Never match a late event to a later period.
      if (latest === paymentId && start && end && membership.member_id === payment.member_id &&
          membership.variant_id === payment.variant_id && membership.billing_period_days === 30 &&
          products.length === 1 && products[0].productId === payment.variant_id &&
          products[0].quantity === 1 && paidAt >= Date.parse(start) - 120_000 && paidAt < Date.parse(end)) {
        servicePeriods.push({ subscriptionId, startsAt: start, endsAt: end });
      }
    }

    return {
      // A declined attempt on a reusable link can still be retried there.
      paymentId, status: paid ? "succeeded" : "processing",
      checkoutSessionId: payment.checkout_configuration_id ?? null, subscriptionId,
      customerId: payment.member_id ?? "", currency: currency.toUpperCase(),
      // Never substitute Whop's USD reporting total for the actual settlement currency.
      settlementCurrency: payment.currency?.toUpperCase() ?? null,
      totalCents: total ?? 0, taxCents: tax ?? 0, chargeType: reason, servicePeriods,
      metadata: metadata(payment.metadata), products,
      refundedCents: refund ?? 0, disputeLost: disputed,
      createdAt: payment.paid_at ?? payment.created_at,
    };
  }

  private async readMembership(subscriptionId: string) {
    if (!whopId(subscriptionId, "mem_")) throw new GatewayError("Invalid Whop membership reference.", 404);
    const membership = await this.request(() => this.client.memberships.retrieve({ id: subscriptionId }));
    if (membership.id !== subscriptionId || membership.account?.id !== this.brandId)
      throw new GatewayError("Whop membership does not belong to this account.", 404);
    return membership;
  }

  async getSubscription(subscriptionId: string): Promise<GatewaySubscription> {
    const membership = await this.readMembership(subscriptionId);
    return {
      subscriptionId, customerId: membership.member_id ?? "", productId: membership.variant_id ?? "",
      status: membershipStatus(membership.status), cancelAtPeriodEnd: membership.cancel_at_period_end,
      previousBillingDate: membership.current_period_start, nextBillingDate: membership.current_period_end,
      metadata: metadata(membership.metadata),
    };
  }

  async stopRenewal(subscriptionId: string) {
    await this.readMembership(subscriptionId);
    await this.request(() => this.client.memberships.update({ id: subscriptionId, cancel_at_period_end: true }));
    return this.getSubscription(subscriptionId);
  }

  async closePaidCheckout(sessionId: string) {
    // Only called by the shared service once this app's grant has been recorded.
    if (!whopId(sessionId, "ch_")) return;
    try {
      await this.request(() => this.client.checkoutConfigurations.delete({ id: sessionId }));
    } catch (error) {
      if (!(error instanceof GatewayError) || error.status !== 404) throw error;
    }
  }

  async isLostDispute(disputeId: string, paymentId: string) {
    const dispute = await this.request(() => this.client.disputes.retrieve({ id: disputeId }));
    return dispute.id === disputeId && dispute.account_id === this.brandId &&
      dispute.payment?.id === paymentId && lostDispute(dispute.status);
  }

  verifyWebhook(headers: Headers, rawBody: string): GatewayEvent {
    let delivery: z.infer<typeof event>;
    try {
      delivery = event.parse(unwrapWebhook(rawBody, {
        headers: Object.fromEntries(headers), key: this.config.signingSecret,
      }));
      if (headers.get("webhook-id") !== delivery.id) throw new Error("Delivery ID mismatch");
    } catch {
      throw new WebhookSignatureError("Invalid Whop webhook.");
    }
    const { id, type, timestamp, data } = delivery;
    // Whop's test delivery omits the envelope account ID. Payments still carry it in the signed data.
    const brandId = delivery.account_id ?? delivery.company_id ?? data.account_id ?? data.account?.id ?? null;
    const signed = { id, type, occurredAt: timestamp, brandId, paymentId: null, subscriptionId: null };
    if (!brandId) return { ...signed, type: "whop.unscoped_event" };
    if (typeof data.metadata?.app === "string" && data.metadata.app !== this.config.app)
      return { ...signed, type: "whop.other_app" };
    if (type === "payment.succeeded") return { ...signed, paymentId: data.id ?? null };
    if (type === "payment.failed" || type === "payment.requires_action") {
      return data.membership_id ? { ...signed, type: "subscription.updated", subscriptionId: data.membership_id }
        : { ...signed, type: "payment.attempt_incomplete" };
    }
    if (type.startsWith("membership.")) return { ...signed, type: "subscription.updated", subscriptionId: data.id ?? null };
    if (type.startsWith("refund.") && data.status === "succeeded") {
      return { ...signed, type: "refund.succeeded", paymentId: data.payment_id ?? null };
    }
    if (type.startsWith("dispute.") && lostDispute(data.status)) {
      return { ...signed, type: "dispute.lost", paymentId: data.payment_id ?? data.payment?.id ?? null, disputeId: data.id };
    }
    return signed;
  }
}
