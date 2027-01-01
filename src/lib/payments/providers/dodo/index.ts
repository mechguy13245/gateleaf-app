import { z } from "zod";
import DodoPayments from "dodopayments";
import { CREDIT_PACKS_FOR_RECONCILIATION } from "../../catalog";
import { WebhookSignatureError } from "../../standard-webhooks";
import {
  CURRENCY,
  GatewayError,
  PLAN_KEYS,
  type CheckoutApproval,
  type GatewayCheckoutInput,
  type GatewayEvent,
  type GatewayPayment,
  type GatewaySubscription,
  type PaymentGateway,
  type CheckoutOffer,
  type PlanKey,
  type SubscriptionStatus,
} from "../../types";

// Dodo Payments gateway: hosted checkout sessions, Standard Webhooks and
// read-back verification of every payment. https://docs.dodopayments.com

export type DodoEnvironment = "test_mode" | "live_mode";

const API_BASE: Record<DodoEnvironment, string> = {
  test_mode: "https://test.dodopayments.com",
  live_mode: "https://live.dodopayments.com",
};

/** Events each app's Dodo webhook endpoint subscribes to. */
export const DODO_WEBHOOK_EVENTS = [
  "payment.succeeded",
  "payment.failed",
  "payment.cancelled",
  "refund.succeeded",
  "dispute.accepted",
  "dispute.lost",
  "subscription.active",
  "subscription.renewed",
  "subscription.updated",
  "subscription.on_hold",
  "subscription.past_due",
  "subscription.paused",
  "subscription.unpaused",
  "subscription.plan_changed",
  "subscription.cancelled",
  "subscription.expired",
  "subscription.failed",
] as const;

export type DodoConfig = {
  apiKey: string;
  webhookKey: string;
  environment: DodoEnvironment;
  products: Record<PlanKey, string>;
  creditProducts?: Record<string, string>;
  brandId: string | null;
  /** Test-only API host, such as a local Dodo stand-in. Ignored in live mode. */
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** Environment variable names. They are the same in every app. */
export const DODO_ENV = {
  apiKey: "DODO_PAYMENTS_API_KEY",
  webhookKey: "DODO_PAYMENTS_WEBHOOK_KEY",
  environment: "DODO_PAYMENTS_ENVIRONMENT",
  brandId: "DODO_PAYMENTS_BRAND_ID",
  baseUrl: "DODO_PAYMENTS_BASE_URL",
  credits: (offerId: string) =>
    `DODO_PAYMENTS_CREDITS_${offerId.replace(/^credit-/, "").replaceAll("-", "_")}`,
  product: (key: PlanKey) => `DODO_PAYMENTS_PRODUCT_${key.toUpperCase()}`,
} as const;

/**
 * Reads Dodo settings. Returns the missing variable names instead of a config
 * when Dodo is not fully set up, so checkout stays closed rather than half-open.
 */
export function dodoConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): { config: DodoConfig; missing: [] } | { config: null; missing: string[] } {
  const value = (name: string) => env[name]?.trim() || "";
  const missing: string[] = [];
  const apiKey = value(DODO_ENV.apiKey);
  const webhookKey = value(DODO_ENV.webhookKey);
  const environment = value(DODO_ENV.environment) || "test_mode";
  if (!apiKey) missing.push(DODO_ENV.apiKey);
  if (!webhookKey) missing.push(DODO_ENV.webhookKey);
  if (environment !== "test_mode" && environment !== "live_mode") {
    missing.push(DODO_ENV.environment);
  }
  const products = {} as Record<PlanKey, string>;
  for (const key of PLAN_KEYS) {
    const id = value(DODO_ENV.product(key));
    if (!id) missing.push(DODO_ENV.product(key));
    products[key] = id;
  }
  if (!missing.length && new Set(Object.values(products)).size !== PLAN_KEYS.length)
    missing.push("distinct Dodo product IDs");
  const creditProducts = Object.fromEntries(
    CREDIT_PACKS_FOR_RECONCILIATION.map((pack) => [pack.id, value(DODO_ENV.credits(pack.id))]),
  );
  const ids = [...Object.values(products), ...Object.values(creditProducts).filter(Boolean)];
  if (!missing.length && new Set(ids).size !== ids.length)
    missing.push("distinct Dodo product IDs");
  if (missing.length) return { config: null, missing };
  return {
    config: {
      apiKey,
      webhookKey,
      environment: environment as DodoEnvironment,
      products,
      creditProducts,
      brandId: value(DODO_ENV.brandId) || null,
      baseUrl: value(DODO_ENV.baseUrl) || undefined,
    },
    missing: [],
  };
}

function apiBase(config: DodoConfig) {
  if (!config.baseUrl) return API_BASE[config.environment];
  const url = new URL(config.baseUrl);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  // A live key must never be sent anywhere except Dodo's live API.
  if (config.environment !== "test_mode" || !loopback) {
    throw new Error("DODO_PAYMENTS_BASE_URL is only allowed for a local test-mode stand-in.");
  }
  return url.origin;
}

const text = z.string().min(1);
const optionalText = z.string().nullish();
const metadata = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).nullish();

const sessionCreated = z.object({
  session_id: text,
  checkout_url: z.url().nullish(),
});
const sessionStatus = z.object({
  expires_at: optionalText,
  id: text,
  payment_id: optionalText,
  payment_status: optionalText,
});
const paymentSchema = z.object({
  payment_id: text,
  status: optionalText,
  checkout_session_id: optionalText,
  subscription_id: optionalText,
  customer: z.object({ customer_id: text }),
  currency: text,
  settlement_currency: optionalText,
  payout_currency: optionalText,
  total_amount: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative().nullish(),
  charge_type: optionalText,
  product_cart: z.array(z.object({ product_id: text, quantity: z.number().int() })).nullish(),
  service_periods: z
    .array(
      z.object({
        subscription_id: text,
        starts_at: text,
        ends_at: text,
      }),
    )
    .nullish(),
  metadata,
  refund_status: optionalText,
  refunds: z
    .array(
      z.object({
        status: optionalText,
        amount: z.number().int().nonnegative().nullish(),
        is_partial: z.boolean().nullish(),
        refund_id: optionalText,
      }),
    )
    .nullish(),
  disputes: z.array(z.object({ dispute_status: optionalText })).nullish(),
  created_at: text,
});
const subscriptionSchema = z.object({
  subscription_id: text,
  customer: z.object({ customer_id: text }),
  product_id: text,
  status: text,
  cancel_at_next_billing_date: z.boolean().nullish(),
  next_billing_date: optionalText,
  previous_billing_date: optionalText,
  metadata,
});
const portalSchema = z.object({ link: z.url() });
const webhookSchema = z.object({
  type: text,
  timestamp: text,
  data: z.looseObject({
    payment_id: optionalText,
    subscription_id: optionalText,
    brand_id: optionalText,
    refund_id: optionalText,
  }),
});

const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "pending",
  "active",
  "on_hold",
  "past_due",
  "paused",
  "cancelled",
  "expired",
  "failed",
];
const CHARGE_TYPES = ["new", "renewal", "plan_change", "on_demand"] as const;

function strings(value: z.infer<typeof metadata>) {
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value ?? {})) out[key] = String(item);
  return out;
}

function iso(value: string) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    throw new GatewayError("Dodo Payments returned an invalid date.", 502);
  }
  return new Date(time).toISOString();
}

function normalizePayment(raw: z.infer<typeof paymentSchema>): GatewayPayment {
  const status =
    raw.status === "succeeded" ||
    raw.status === "processing" ||
    raw.status === "failed" ||
    raw.status === "cancelled"
      ? raw.status
      : "other";
  const refunded = (raw.refunds ?? [])
    .filter((refund) => refund.status === "succeeded")
    .reduce(
      (sum, refund) => sum + (refund.amount ?? (refund.is_partial ? 0 : raw.total_amount)),
      0,
    );
  return {
    paymentId: raw.payment_id,
    status,
    checkoutSessionId: raw.checkout_session_id ?? null,
    subscriptionId: raw.subscription_id ?? null,
    customerId: raw.customer.customer_id,
    currency: raw.currency.toUpperCase(),
    settlementCurrency:
      raw.payout_currency && raw.payout_currency !== CURRENCY
        ? raw.payout_currency
        : (raw.settlement_currency ?? null),
    totalCents: raw.total_amount,
    taxCents: raw.tax ?? 0,
    chargeType: CHARGE_TYPES.find((type) => type === raw.charge_type) ?? null,
    products: raw.product_cart?.map((p) => ({ productId: p.product_id, quantity: p.quantity })),
    servicePeriods: (raw.service_periods ?? []).map((period) => ({
      subscriptionId: period.subscription_id,
      startsAt: iso(period.starts_at),
      endsAt: iso(period.ends_at),
    })),
    metadata: strings(raw.metadata),
    refundIds: (raw.refunds ?? []).flatMap((refund) =>
      refund.status === "succeeded" && refund.refund_id ? [refund.refund_id] : [],
    ),
    refundedCents: raw.refund_status === "full" ? raw.total_amount : refunded,
    disputeLost: (raw.disputes ?? []).some(
      (dispute) =>
        dispute.dispute_status === "dispute_lost" || dispute.dispute_status === "dispute_accepted",
    ),
    createdAt: iso(raw.created_at),
  };
}

function normalizeSubscription(raw: z.infer<typeof subscriptionSchema>): GatewaySubscription {
  return {
    subscriptionId: raw.subscription_id,
    customerId: raw.customer.customer_id,
    productId: raw.product_id,
    status: SUBSCRIPTION_STATUSES.find((status) => status === raw.status) ?? "unknown",
    cancelAtPeriodEnd: raw.cancel_at_next_billing_date ?? false,
    nextBillingDate: raw.next_billing_date ? iso(raw.next_billing_date) : null,
    previousBillingDate: raw.previous_billing_date ? iso(raw.previous_billing_date) : null,
    metadata: strings(raw.metadata),
  };
}

export class DodoGateway implements PaymentGateway {
  readonly id = "dodo" as const;
  readonly live: boolean;
  readonly brandId: string | null;
  readonly webhookEvents = DODO_WEBHOOK_EVENTS;
  private readonly sdk: DodoPayments;

  constructor(private readonly config: DodoConfig) {
    this.live = config.environment === "live_mode";
    this.brandId = config.brandId;
    this.sdk = new DodoPayments({
      bearerToken: config.apiKey,
      webhookKey: config.webhookKey,
      baseURL: apiBase(config),
      fetch: config.fetch ?? fetch,
      fetchOptions: { cache: "no-store", redirect: "error" },
      timeout: config.timeoutMs ?? 10_000,
      maxRetries: 2,
      logLevel: "off",
    });
  }

  productId(plan: CheckoutOffer) {
    return (
      ("credits" in plan
        ? this.config.creditProducts?.[plan.id]
        : this.config.products[plan.key]) || null
    );
  }

  planKeyForProduct(productId: string) {
    return PLAN_KEYS.find((key) => this.config.products[key] === productId) ?? null;
  }

  // Keep runtime validation at the gateway boundary even with SDK types.
  private async read<S extends z.ZodType>(
    request: Promise<unknown>,
    schema: S,
  ): Promise<z.infer<S>> {
    const payload = await request.catch((error: unknown) => {
      const status = error instanceof DodoPayments.APIError ? error.status : undefined;
      throw new GatewayError("Dodo Payments request failed.", status ?? 502);
    });
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new GatewayError("Unexpected Dodo Payments response.", 502);
    return parsed.data;
  }

  private approval?: { host: string; until: number; result: Promise<CheckoutApproval> };

  async checkoutApproval(host: string): Promise<CheckoutApproval> {
    if (!this.live) return "approved";
    if (!this.brandId) return "not_approved";
    if (this.approval?.host === host && this.approval.until > Date.now())
      return this.approval.result;
    const result = this.sdk.brands
      .list({}, { maxRetries: 0, timeout: 5000 })
      .then((response): CheckoutApproval => {
        const domains =
          response.website_domains?.filter(
            (domain) => domain.domain_name === host.replace(/^www\./, ""),
          ) ?? [];
        const brand = response.items.find((item) => item.brand_id === this.brandId);
        if (
          brand?.enabled &&
          brand.verification_status === "Success" &&
          !brand.archived_at &&
          domains.some((domain) => domain.brand_id === this.brandId && domain.status === "approved")
        )
          return "approved";
        if (domains.some((domain) => domain.status === "under_review")) return "under_review";
        return "not_approved";
      })
      .catch((): CheckoutApproval => {
        // A network interruption should be retryable right away.
        if (this.approval?.result === result) this.approval = undefined;
        return "unreachable";
      });
    this.approval = { host, until: Date.now() + 60_000, result };
    return result;
  }

  async latestPaymentId(subscriptionId: string) {
    const page = await this.sdk.payments.list(
      { subscription_id: subscriptionId, status: "succeeded", sort_order: "desc", page_size: 5 },
      { maxRetries: 0, timeout: 5000 },
    );
    return (
      page.items.find(
        (p) =>
          p.subscription_id === subscriptionId &&
          (p.charge_type === "new" || p.charge_type === "renewal") &&
          p.service_periods?.length,
      )?.payment_id ?? null
    );
  }

  async createCheckout(input: GatewayCheckoutInput) {
    const credits = "credits" in input.plan ? input.plan : null;
    const product = await this.read(
      this.sdk.products.retrieve(input.productId),
      z.object({
        product_id: z.literal(input.productId),
        brand_id: optionalText,
        is_recurring: z.literal(!credits),
        metadata,
        price: z.object({
          type: z.literal(credits ? "one_time_price" : "recurring_price"),
          currency: z.literal(CURRENCY),
          price: z.literal(input.plan.priceCents),
          tax_inclusive: z.literal(false),
          purchasing_power_parity: z.literal(false),
          discount: z.literal(0),
          discount_bps: z.literal(0).optional(),
          ...(credits
            ? { pay_what_you_want: z.literal(false) }
            : {
                payment_frequency_count: z.literal(1),
                payment_frequency_interval: z.literal("Month"),
                subscription_period_count: z.literal(20),
                subscription_period_interval: z.literal("Year"),
                trial_period_days: z.literal(0),
              }),
        }),
      }),
    );
    if (
      (this.brandId && product.brand_id !== this.brandId) ||
      (product.metadata?.app && product.metadata.app !== input.metadata.app) ||
      (credits
        ? product.metadata?.credit_pack !== credits.id ||
          product.metadata?.app !== input.metadata.app
        : !!(
            product.metadata?.plan_key &&
            "key" in input.plan &&
            product.metadata.plan_key !== input.plan.key
          ))
    ) {
      throw new GatewayError("Dodo product does not match this app and plan.", 502);
    }
    const customer = input.customerId
      ? { customer_id: input.customerId }
      : input.user.email
        ? { email: input.user.email }
        : undefined;
    const session = await this.read(
      this.sdk.checkoutSessions.create(
        {
          product_cart: [{ product_id: input.productId, quantity: 1 }],
          ...(customer ? { customer } : {}),
          return_url: input.returnUrl,
          cancel_url: input.cancelUrl,
          metadata: input.metadata,
          // Charge in US dollars only. Adaptive currency must also stay off in
          // the Dodo dashboard; every payment is checked for USD before access.
          billing_currency: CURRENCY,
          billing_address: { country: "US" },
          feature_flags: {
            allow_currency_selection: false,
            allow_customer_editing_country: true,
            allow_discount_code: false,
            allow_customer_editing_email: true,
            redirect_immediately: true,
          },
        },
        { idempotencyKey: `checkout:${input.checkoutId}` },
      ),
      sessionCreated,
    );
    if (!session.checkout_url) {
      throw new GatewayError("Dodo Payments returned no checkout link.", 502);
    }
    return { sessionId: session.session_id, url: session.checkout_url };
  }

  async expireCheckout(sessionId: string) {
    try {
      const session = await this.read(
        this.sdk.post("/checkouts/" + encodeURIComponent(sessionId) + "/expire", { timeout: 3_500, maxRetries: 0 }),
        sessionStatus,
      );
      if (session.id !== sessionId) throw new GatewayError("Dodo checkout mismatch.", 502);
      return !session.payment_id && !session.payment_status;
    } catch (error) {
      if (!(error instanceof GatewayError) || error.status !== 409) throw error;
      // Dodo also returns 409 for a naturally expired link. A conflict alone
      // cannot distinguish it from a checkout where payment has started.
      const current = await this.read(this.sdk.checkoutSessions.retrieve(sessionId), sessionStatus);
      return current.id === sessionId && current.payment_id === null && current.payment_status === null &&
        !!current.expires_at && Date.parse(current.expires_at) <= Date.now();
    }
  }

  async checkoutPaymentId(sessionId: string) {
    const session = await this.read(this.sdk.checkoutSessions.retrieve(sessionId), sessionStatus);
    if (session.id !== sessionId) throw new GatewayError("Dodo checkout mismatch.", 502);
    return session.payment_id || null;
  }

  async getPayment(paymentId: string) {
    const payment = await this.read(this.sdk.payments.retrieve(paymentId), paymentSchema);
    if (payment.payment_id !== paymentId) throw new GatewayError("Dodo payment mismatch.", 502);
    return normalizePayment(payment);
  }

  async getSubscription(subscriptionId: string) {
    const sub = await this.read(
      this.sdk.subscriptions.retrieve(subscriptionId),
      subscriptionSchema,
    );
    if (sub.subscription_id !== subscriptionId)
      throw new GatewayError("Dodo subscription mismatch.", 502);
    return normalizeSubscription(sub);
  }

  async cancelReplaced(subscriptionId: string) {
    const current = await this.getSubscription(subscriptionId);
    if (["cancelled", "expired", "failed"].includes(current.status)) return current;
    const sub = await this.read(
      this.sdk.subscriptions.update(subscriptionId, { status: "cancelled" }),
      subscriptionSchema,
    );
    if (sub.subscription_id !== subscriptionId || sub.status !== "cancelled")
      throw new GatewayError("Previous subscription cancellation unconfirmed.", 502);
    return normalizeSubscription(sub);
  }

  async portalUrl(customerId: string, returnUrl: string) {
    const portal = await this.read(
      this.sdk.customers.customerPortal.create(customerId, {
        return_url: returnUrl,
        send_email: false,
      }),
      portalSchema,
    );
    return portal.link;
  }

  verifyWebhook(headers: Headers, rawBody: string): GatewayEvent {
    const id = headers.get("webhook-id") ?? "";
    const stamp = headers.get("webhook-timestamp") ?? "";
    if (!/^[!-~]{1,255}$/.test(id) || !/^\d{1,12}$/.test(stamp)) {
      throw new WebhookSignatureError("Invalid Dodo webhook headers.");
    }
    let body: unknown;
    try {
      body = this.sdk.webhooks.unwrap(rawBody, {
        headers: {
          "webhook-id": id,
          "webhook-timestamp": stamp,
          "webhook-signature": headers.get("webhook-signature") ?? "",
        },
      });
    } catch {
      throw new WebhookSignatureError("Invalid Dodo webhook.");
    }
    const event = webhookSchema.safeParse(body);
    if (!event.success) {
      throw new WebhookSignatureError("The webhook body has an unexpected shape.");
    }
    return {
      id,
      refundId: event.data.data.refund_id ?? undefined,
      type: event.data.type,
      occurredAt: iso(event.data.timestamp),
      paymentId: event.data.data.payment_id ?? null,
      subscriptionId: event.data.data.subscription_id ?? null,
      brandId: event.data.data.brand_id ?? null,
    };
  }
}
