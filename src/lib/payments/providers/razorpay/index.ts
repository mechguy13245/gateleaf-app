import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { WebhookSignatureError } from "../../standard-webhooks";
import {
  CURRENCY,
  GatewayError,
  PLAN_KEYS,
  type GatewayCheckoutInput,
  type GatewayEvent,
  type GatewayPayment,
  type GatewaySubscription,
  type PaymentGateway,
  type CheckoutOffer,
  type PlanKey,
} from "../../types";

export const RAZORPAY_ENV = {
  keyId: "RAZORPAY_KEY_ID",
  keySecret: "RAZORPAY_KEY_SECRET",
  webhookSecret: "RAZORPAY_WEBHOOK_SECRET",
  // Set these only after confirming the U.S. account and USD payout setup.
  accountCountry: "RAZORPAY_ACCOUNT_COUNTRY",
  settlementCurrency: "RAZORPAY_SETTLEMENT_CURRENCY",
  product: (key: PlanKey) => `RAZORPAY_PLAN_${key.toUpperCase()}`,
} as const;

export const RAZORPAY_WEBHOOK_EVENTS = [
  "subscription.charged",
  "subscription.activated",
  "subscription.updated",
  "subscription.pending",
  "subscription.halted",
  "subscription.paused",
  "subscription.resumed",
  "subscription.cancelled",
  "subscription.completed",
  "payment.failed",
  "refund.processed",
  "payment.dispute.lost",
] as const;

type RazorpayConfig = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  products: Readonly<Record<PlanKey, string>>;
};

export function razorpayConfigFromEnv(env: Record<string, string | undefined>) {
  const read = (key: string) => env[key]?.trim() ?? "";
  const required = [
    RAZORPAY_ENV.keyId,
    RAZORPAY_ENV.keySecret,
    RAZORPAY_ENV.webhookSecret,
    RAZORPAY_ENV.accountCountry,
    RAZORPAY_ENV.settlementCurrency,
    ...PLAN_KEYS.map(RAZORPAY_ENV.product),
  ];
  const missing = required.filter((key) => !read(key));
  if (missing.length)
    return { config: null, missing, configured: missing.length !== required.length };
  const keyId = read(RAZORPAY_ENV.keyId);
  const products = Object.fromEntries(
    PLAN_KEYS.map((key) => [key, read(RAZORPAY_ENV.product(key))]),
  ) as Record<PlanKey, string>;
  if (
    !/^rzp_(test|live)_[a-zA-Z0-9]+$/.test(keyId) ||
    read(RAZORPAY_ENV.accountCountry) !== "US" ||
    read(RAZORPAY_ENV.settlementCurrency) !== CURRENCY ||
    !Object.values(products).every((id) => /^plan_[a-z\d]+$/i.test(id)) ||
    new Set(Object.values(products)).size !== PLAN_KEYS.length
  ) {
    return { config: null, missing, configured: true };
  }
  return {
    config: {
      keyId,
      keySecret: read(RAZORPAY_ENV.keySecret),
      webhookSecret: read(RAZORPAY_ENV.webhookSecret),
      products,
    },
    missing,
    configured: true,
  };
}

const id = z.string().regex(/^[a-z][a-z_]*_[a-z\d]+$/i);
const cents = z.number().int().nonnegative();
const timestamp = z.number().int().nonnegative().max(253402300799);
const payment = z.object({
  id,
  status: z.string(),
  invoice_id: id.nullish(),
  customer_id: id.nullish(),
  amount: cents,
  amount_refunded: cents.optional(),
  currency: z.string(),
  base_currency: z.string().nullish(),
  created_at: timestamp,
});
const invoice = z.object({
  id,
  subscription_id: id.nullish(),
  payment_id: id.nullish(),
  customer_id: id.nullish(),
  status: z.string(),
  currency: z.string(),
  amount_paid: cents,
  tax_amount: cents.nullish(),
  billing_start: timestamp.nullish(),
  billing_end: timestamp.nullish(),
});
const subscription = z.object({
  id,
  plan_id: id,
  customer_id: id.nullish(),
  status: z.string(),
  current_start: timestamp.nullish(),
  current_end: timestamp.nullish(),
  notes: z.union([z.record(z.string(), z.string()), z.tuple([])]).nullish(),
});
const plan = z.object({
  id,
  period: z.string(),
  interval: z.number().int(),
  item: z.object({ amount: cents, currency: z.string() }),
});
const statuses: Record<string, GatewaySubscription["status"]> = {
  created: "pending",
  authenticated: "pending",
  active: "active",
  pending: "past_due",
  halted: "on_hold",
  paused: "paused",
  cancelled: "cancelled",
  completed: "expired",
  expired: "expired",
};
const webhook = z.object({
  event: z.string(),
  created_at: timestamp,
  payload: z.object({
    payment: z.object({ entity: z.object({ id }) }).optional(),
    subscription: z.object({ entity: z.object({ id }) }).optional(),
    refund: z.object({ entity: z.object({ payment_id: id }) }).optional(),
    dispute: z.object({ entity: z.object({ id, payment_id: id }) }).optional(),
  }),
});
const eventTypes: Record<string, string> = {
  "subscription.charged": "payment.succeeded",
  "refund.processed": "refund.succeeded",
  "payment.dispute.lost": "dispute.lost",
};
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export class RazorpayGateway implements PaymentGateway {
  readonly id = "razorpay" as const;
  readonly brandId = null;
  readonly live: boolean;
  readonly webhookEvents = RAZORPAY_WEBHOOK_EVENTS;

  constructor(
    private readonly config: RazorpayConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.live = config.keyId.startsWith("rzp_live_");
  }

  productId(plan: CheckoutOffer) {
    if ("credits" in plan) return null;
    return this.config.products[plan.key];
  }

  planKeyForProduct(product: string) {
    return PLAN_KEYS.find((key) => this.config.products[key] === product) ?? null;
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: Record<string, unknown>,
  ): Promise<T> {
    const response = await this.fetcher(`https://api.razorpay.com/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " +
          Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString("base64"),
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    }).catch(() => {
      throw new GatewayError("Razorpay could not be reached.", 502);
    });
    if (!response.ok) {
      throw new GatewayError(
        `Razorpay API returned HTTP ${response.status}.`,
        response.status === 404 ? 404 : 502,
      );
    }
    const result = schema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new GatewayError("Razorpay sent unexpected data.", 502);
    return result.data;
  }

  async createCheckout(input: GatewayCheckoutInput) {
    const product = await this.request(`/plans/${encodeURIComponent(input.productId)}`, plan);
    if (
      product.id !== input.productId ||
      product.item.currency !== CURRENCY ||
      product.item.amount !== input.plan.priceCents ||
      product.period !== "monthly" ||
      product.interval !== 1
    ) {
      throw new GatewayError("The Razorpay plan does not match the USD monthly catalog.", 502);
    }
    const created = await this.request("/subscriptions", subscription, {
      plan_id: product.id,
      total_count: 120,
      quantity: 1,
      customer_notify: false,
      expire_by: Math.floor(Date.now() / 1000) + 86400,
      notes: input.metadata,
    });
    if (created.plan_id !== product.id)
      throw new GatewayError("Razorpay returned a different plan.", 502);
    return {
      sessionId: created.id,
      url: input.returnUrl,
      razorpay: {
        keyId: this.config.keyId,
        subscriptionId: created.id,
        appName: input.metadata.app,
        email: input.user.email ?? undefined,
      },
    };
  }

  async checkoutPaymentId(sessionId: string) {
    const query = new URLSearchParams({ subscription_id: sessionId, count: "10" });
    const { items } = await this.request(
      `/invoices?${query}`,
      z.object({ items: z.array(invoice) }),
    );
    return (
      items.find(
        (item) => item.subscription_id === sessionId && item.status === "paid" && item.payment_id,
      )?.payment_id ?? null
    );
  }

  latestPaymentId(subscriptionId: string) {
    return this.checkoutPaymentId(subscriptionId);
  }

  async getPayment(paymentId: string): Promise<GatewayPayment> {
    const raw = await this.request(`/payments/${encodeURIComponent(paymentId)}`, payment);
    if (raw.id !== paymentId) throw new GatewayError("Razorpay returned a different payment.", 502);
    const bill = raw.invoice_id
      ? await this.request(`/invoices/${encodeURIComponent(raw.invoice_id)}`, invoice)
      : null;
    const sub = bill?.subscription_id ?? null;
    const captured = raw.status === "captured" || raw.status === "refunded";
    if (captured && raw.base_currency && raw.base_currency !== CURRENCY) {
      throw new GatewayError("Razorpay reported a non-USD base currency.", 502);
    }
    if (captured && sub && (bill?.payment_id !== raw.id || bill.status !== "paid")) {
      throw new GatewayError(
        "Razorpay has not linked the captured payment to a paid invoice yet.",
        502,
      );
    }
    if (
      captured &&
      sub &&
      (bill?.currency !== raw.currency ||
        bill.amount_paid !== raw.amount ||
        bill.billing_start == null ||
        bill.billing_end == null ||
        !(bill.customer_id ?? raw.customer_id))
    ) {
      throw new GatewayError(
        "Razorpay invoice does not confirm the payment and service period.",
        502,
      );
    }
    return {
      paymentId: raw.id,
      status: captured ? "succeeded" : raw.status === "failed" ? "failed" : "processing",
      checkoutSessionId: sub,
      subscriptionId: sub,
      customerId: bill?.customer_id ?? raw.customer_id ?? "",
      currency: raw.currency,
      settlementCurrency: raw.base_currency ?? null,
      totalCents: raw.amount,
      taxCents: bill?.tax_amount ?? 0,
      chargeType: null,
      servicePeriods:
        sub && bill?.billing_start != null && bill.billing_end != null
          ? [
              {
                subscriptionId: sub,
                startsAt: iso(bill.billing_start),
                endsAt: iso(bill.billing_end),
              },
            ]
          : [],
      metadata: {},
      refundedCents: raw.amount_refunded ?? 0,
      disputeLost: false,
      createdAt: iso(raw.created_at),
    };
  }

  private normalize(raw: z.infer<typeof subscription>): GatewaySubscription {
    return {
      subscriptionId: raw.id,
      customerId: raw.customer_id ?? "",
      productId: raw.plan_id,
      status: statuses[raw.status] ?? "unknown",
      cancelAtPeriodEnd: false,
      previousBillingDate: raw.current_start == null ? null : iso(raw.current_start),
      nextBillingDate: raw.current_end == null ? null : iso(raw.current_end),
      metadata: Array.isArray(raw.notes) ? {} : (raw.notes ?? {}),
    };
  }

  async getSubscription(subscriptionId: string) {
    const raw = await this.request(
      `/subscriptions/${encodeURIComponent(subscriptionId)}`,
      subscription,
    );
    if (raw.id !== subscriptionId)
      throw new GatewayError("Razorpay returned a different subscription.", 502);
    return this.normalize(raw);
  }

  async stopRenewal(subscriptionId: string) {
    // Stop future charges promptly. The app keeps the already-paid month.
    const raw = await this.request(
      `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      subscription,
      {
        cancel_at_cycle_end: false,
      },
    );
    if (raw.id !== subscriptionId || raw.status !== "cancelled") {
      throw new GatewayError("Razorpay did not confirm subscription cancellation.", 502);
    }
    return this.normalize(raw);
  }

  async isLostDispute(disputeId: string, paymentId: string) {
    const dispute = await this.request(
      `/disputes/${encodeURIComponent(disputeId)}`,
      z.object({
        id,
        payment_id: id,
        status: z.string(),
      }),
    );
    return (
      dispute.id === disputeId && dispute.payment_id === paymentId && dispute.status === "lost"
    );
  }

  verifyWebhook(headers: Headers, rawBody: string): GatewayEvent {
    const supplied = headers.get("x-razorpay-signature") ?? "";
    const expected = createHmac("sha256", this.config.webhookSecret).update(rawBody).digest();
    if (
      !/^[0-9a-f]{64}$/i.test(supplied) ||
      !timingSafeEqual(expected, Buffer.from(supplied, "hex"))
    ) {
      throw new WebhookSignatureError("Invalid Razorpay webhook signature.");
    }
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new WebhookSignatureError("Invalid Razorpay webhook JSON.");
    }
    const event = webhook.safeParse(body);
    if (!event.success) throw new WebhookSignatureError("Unexpected Razorpay webhook shape.");
    const { event: type, payload, created_at } = event.data;
    return {
      // The delivery-ID header isn't covered by Razorpay's payload signature.
      id: createHash("sha256").update(rawBody).digest("hex"),
      type: eventTypes[type] ?? type,
      occurredAt: iso(created_at),
      paymentId:
        payload.refund?.entity.payment_id ??
        payload.dispute?.entity.payment_id ??
        payload.payment?.entity.id ??
        null,
      disputeId: payload.dispute?.entity.id,
      subscriptionId: payload.subscription?.entity.id ?? null,
      brandId: null,
    };
  }
}
