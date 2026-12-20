import { z } from "zod";
import { verifyWebhook, WebhookSignatureError } from "../../standard-webhooks";
import {
  CURRENCY,
  GatewayError,
  PLAN_KEYS,
  type GatewayCheckoutInput,
  type GatewayEvent,
  type GatewayPayment,
  type GatewaySubscription,
  type PaymentGateway,
  type Plan,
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
  if (missing.length) return { config: null, missing };
  return {
    config: {
      apiKey,
      webhookKey,
      environment: environment as DodoEnvironment,
      products,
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
  total_amount: z.number().int(),
  tax: z.number().int().nullish(),
  charge_type: optionalText,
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
        amount: z.number().int().nullish(),
        is_partial: z.boolean().nullish(),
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
    totalCents: raw.total_amount,
    taxCents: raw.tax ?? 0,
    chargeType: CHARGE_TYPES.find((type) => type === raw.charge_type) ?? null,
    servicePeriods: (raw.service_periods ?? []).map((period) => ({
      subscriptionId: period.subscription_id,
      startsAt: iso(period.starts_at),
      endsAt: iso(period.ends_at),
    })),
    metadata: strings(raw.metadata),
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
  private readonly base: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly config: DodoConfig) {
    this.live = config.environment === "live_mode";
    this.brandId = config.brandId;
    this.base = apiBase(config);
    this.fetcher = config.fetch ?? fetch;
  }

  productId(plan: Plan) {
    return this.config.products[plan.key] || null;
  }

  planKeyForProduct(productId: string) {
    return PLAN_KEYS.find((key) => this.config.products[key] === productId) ?? null;
  }

  private async call<S extends z.ZodType>(
    method: "GET" | "POST",
    path: string,
    label: string,
    schema: S,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<z.infer<S>> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.apiKey}`,
      Accept: "application/json",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    // Reads and keyed writes are safe to repeat after a network or 5xx failure.
    const attempts = method === "GET" || idempotencyKey ? 3 : 1;
    let lastError: GatewayError | null = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (attempt > 1) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
      }
      let response: Response;
      try {
        response = await this.fetcher(this.base + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 15_000),
          cache: "no-store",
        });
      } catch {
        lastError = new GatewayError(`Dodo Payments did not respond to ${label}.`, 503);
        continue;
      }
      const payload = await response.text();
      if (response.status >= 500) {
        lastError = new GatewayError(`Dodo Payments failed ${label} (${response.status}).`, 502);
        continue;
      }
      let parsed: unknown = null;
      try {
        parsed = payload ? JSON.parse(payload) : null;
      } catch {
        throw new GatewayError(`Dodo Payments sent unreadable ${label} data.`, 502);
      }
      if (!response.ok) {
        const detail = z
          .object({ code: z.string().nullish(), message: z.string().nullish() })
          .safeParse(parsed);
        const code = detail.success ? (detail.data.code ?? null) : null;
        const message = detail.success ? detail.data.message : null;
        throw new GatewayError(
          `Dodo Payments rejected ${label} (${response.status}${code ? " " + code : ""})${message ? ": " + message.slice(0, 200) : ""}.`,
          response.status === 404 ? 404 : 502,
          code,
        );
      }
      const result = schema.safeParse(parsed);
      if (!result.success) {
        throw new GatewayError(`Dodo Payments sent unexpected ${label} data.`, 502);
      }
      return result.data;
    }
    throw lastError ?? new GatewayError(`Dodo Payments failed ${label}.`, 502);
  }

  async createCheckout(input: GatewayCheckoutInput) {
    const customer = input.customerId
      ? { customer_id: input.customerId }
      : input.user.email
        ? { email: input.user.email }
        : undefined;
    const session = await this.call(
      "POST",
      "/checkouts",
      "checkout creation",
      sessionCreated,
      {
        product_cart: [{ product_id: input.productId, quantity: 1 }],
        ...(customer ? { customer } : {}),
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
        metadata: input.metadata,
        // Charge in US dollars only. Adaptive currency must also stay off in
        // the Dodo dashboard; every payment is checked for USD before access.
        billing_currency: CURRENCY,
        feature_flags: {
          allow_currency_selection: false,
          allow_discount_code: false,
          allow_customer_editing_email: true,
          redirect_immediately: true,
        },
      },
      `checkout:${input.checkoutId}`,
    );
    if (!session.checkout_url) {
      throw new GatewayError("Dodo Payments returned no checkout link.", 502);
    }
    return { sessionId: session.session_id, url: session.checkout_url };
  }

  async checkoutPaymentId(sessionId: string) {
    const session = await this.call(
      "GET",
      `/checkouts/${encodeURIComponent(sessionId)}`,
      "checkout lookup",
      sessionStatus,
    );
    return session.payment_id || null;
  }

  async getPayment(paymentId: string) {
    return normalizePayment(
      await this.call(
        "GET",
        `/payments/${encodeURIComponent(paymentId)}`,
        "payment lookup",
        paymentSchema,
      ),
    );
  }

  async getSubscription(subscriptionId: string) {
    return normalizeSubscription(
      await this.call(
        "GET",
        `/subscriptions/${encodeURIComponent(subscriptionId)}`,
        "subscription lookup",
        subscriptionSchema,
      ),
    );
  }

  async portalUrl(customerId: string, returnUrl: string) {
    const query = new URLSearchParams({ return_url: returnUrl });
    const portal = await this.call(
      "POST",
      `/customers/${encodeURIComponent(customerId)}/customer-portal/session?${query}`,
      "billing portal",
      portalSchema,
    );
    return portal.link;
  }

  verifyWebhook(headers: Headers, rawBody: string, now?: Date): GatewayEvent {
    const delivery = verifyWebhook(this.config.webhookKey, headers, rawBody, now);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new WebhookSignatureError("The webhook body is not JSON.");
    }
    const event = webhookSchema.safeParse(body);
    if (!event.success) {
      throw new WebhookSignatureError("The webhook body has an unexpected shape.");
    }
    return {
      id: delivery.id,
      type: event.data.type,
      occurredAt: iso(event.data.timestamp),
      paymentId: event.data.data.payment_id ?? null,
      subscriptionId: event.data.data.subscription_id ?? null,
      brandId: event.data.data.brand_id ?? null,
    };
  }
}
