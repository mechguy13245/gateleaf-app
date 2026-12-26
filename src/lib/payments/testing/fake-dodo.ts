import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { signWebhook } from "../standard-webhooks";

// A local stand-in for the Dodo Payments test API, hosted checkout page,
// customer portal and signed webhooks. Tests and local end-to-end runs use it
// when no sandbox key is available. Responses follow the documented API
// shapes for the fields this integration reads.
//
// Test cards: 4242 4242 4242 4242 pays; 4000 0000 0000 0002 is declined.

type Json = Record<string, unknown>;

export type FakeDodoOptions = {
  apiKey?: string;
  port?: number;
  /** The first payment of a subscription stays "processing" this long. */
  firstPaymentDelayMs?: number;
  /** Currency actually charged, to rehearse a misconfigured dashboard. */
  chargeCurrency?: string;
  /** Tax added on top of each charge, in cents. */
  taxCents?: number;
  /** Webhook retry delays in milliseconds after a failed delivery. */
  retryDelaysMs?: number[];
  log?: (line: string) => void;
};

export type Delivery = {
  endpoint: string;
  messageId: string;
  type: string;
  body: string;
  statuses: number[];
  /** Response bodies, one per attempt. */
  responses: string[];
  delivered: boolean;
};

type Product = Json & { product_id: string; name: string; brand_id: string; price: Json };
type Session = {
  id: string;
  product_id: string;
  customer: { customer_id?: string; email?: string } | null;
  return_url: string | null;
  cancel_url: string | null;
  metadata: Json;
  created_at: string;
  payment_id: string | null;
  payment_status: string | null;
  customer_email: string | null;
  error: string | null;
  expired?: boolean;
};
type Subscription = Json & {
  subscription_id: string;
  product_id: string;
  status: string;
  next_billing_date: string;
  previous_billing_date: string;
  cancel_at_next_billing_date: boolean;
  customer: Json & { customer_id: string; email: string };
  metadata: Json;
  brand_id: string;
};
type Payment = Json & {
  payment_id: string;
  status: string;
  subscription_id: string | null;
  total_amount: number;
  currency: string;
  refunds: Json[];
  disputes: Json[];
  brand_id: string;
  metadata: Json;
};

const BUSINESS = "bus_fake_local";
const CARD_OK = "4242424242424242";
const CARD_DECLINED = "4000000000000002";

function id(prefix: string) {
  return `${prefix}_${randomBytes(9).toString("base64url")}`;
}

/** One calendar month later, clamped to the month's last day (Jan 31 -> Feb 28). */
export function addMonth(iso: string, months = 1) {
  const date = new Date(iso);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0));
  const day = Math.min(date.getUTCDate(), target.getUTCDate());
  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  ).toISOString();
}

function publicHook(hook: { id: string; url: string; filter_types: string[] }) {
  return { id: hook.id, url: hook.url, filter_types: hook.filter_types, disabled: false };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export class FakeDodo {
  readonly apiKey: string;
  url = "";
  readonly products = new Map<string, Product>();
  readonly brands = new Map<string, Json>();
  readonly webhooks = new Map<
    string,
    { id: string; url: string; secret: string; filter_types: string[] }
  >();
  readonly customers = new Map<string, Json & { customer_id: string; email: string }>();
  readonly sessions = new Map<string, Session>();
  readonly subscriptions = new Map<string, Subscription>();
  readonly payments = new Map<string, Payment>();
  readonly deliveries: Delivery[] = [];
  readonly requests: {
    method: string;
    path: string;
    body: unknown;
    idempotencyKey: string | null;
  }[] = [];
  firstPaymentDelayMs: number;
  settlementGate?: Promise<void>;
  chargeCurrency: string | null;
  taxCents: number;
  private readonly retryDelays: number[];
  private readonly idempotent = new Map<string, { status: number; body: unknown }>();
  private readonly pending = new Set<Promise<void>>();
  private server: Server | null = null;
  private readonly log: (line: string) => void;

  constructor(private readonly options: FakeDodoOptions = {}) {
    this.apiKey = options.apiKey ?? "fake_test_key";
    this.firstPaymentDelayMs = options.firstPaymentDelayMs ?? 0;
    this.chargeCurrency = options.chargeCurrency ?? null;
    this.taxCents = options.taxCents ?? 0;
    this.retryDelays = options.retryDelaysMs ?? [50, 200];
    this.log = options.log ?? (() => {});
  }

  async start() {
    this.server = createServer((request, response) => {
      this.route(request, response).catch((error: unknown) => {
        this.log(`fake-dodo error: ${error instanceof Error ? error.stack : String(error)}`);
        if (!response.headersSent)
          this.send(response, 500, { code: "INTERNAL", message: "fake failure" });
      });
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(this.options.port ?? 0, "127.0.0.1", resolve),
    );
    const { port } = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  async close() {
    await this.settle();
    await new Promise<void>((resolve) =>
      this.server ? this.server.close(() => resolve()) : resolve(),
    );
  }

  /** Waits until every queued webhook delivery (and its retries) has finished. */
  async settle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  // ---------- Setup helpers ----------

  addBrand(name: string) {
    const brand = {
      brand_id: id("bnd"),
      business_id: BUSINESS,
      name,
      enabled: true,
      verification_status: "Success",
    };
    this.brands.set(brand.brand_id, brand);
    return brand;
  }

  addProduct(input: {
    name: string;
    priceCents: number;
    brandId?: string;
    metadata?: Json;
    taxInclusive?: boolean;
  }) {
    const product: Product = {
      product_id: id("pdt"),
      business_id: BUSINESS,
      brand_id: input.brandId ?? "bnd_primary",
      name: input.name,
      description: null,
      is_recurring: true,
      tax_category: "saas",
      metadata: input.metadata ?? {},
      price: {
        type: "recurring_price",
        currency: "USD",
        price: input.priceCents,
        discount: 0,
        purchasing_power_parity: false,
        payment_frequency_count: 1,
        payment_frequency_interval: "Month",
        subscription_period_count: 20,
        subscription_period_interval: "Year",
        tax_inclusive: input.taxInclusive ?? false,
        trial_period_days: 0,
      },
      created_at: new Date().toISOString(),
    };
    this.products.set(product.product_id, product);
    return product;
  }

  addWebhook(url: string, filterTypes: string[] = []) {
    const hook = {
      id: id("wh"),
      url,
      secret: `whsec_${randomBytes(24).toString("base64")}`,
      filter_types: filterTypes,
    };
    this.webhooks.set(hook.id, hook);
    return hook;
  }

  // ---------- Customer actions (what the hosted page does) ----------

  /** Pays an open checkout session as the customer would. Returns the redirect URL. */
  async pay(sessionId: string, input: { email?: string; card?: string } = {}) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Unknown checkout session");
    if (session.expired) throw new Error("This checkout has expired");
    if (session.payment_status === "succeeded" || session.payment_status === "processing") {
      throw new Error("This checkout is already paid");
    }
    const product = this.products.get(session.product_id)!;
    const card = (input.card ?? CARD_OK).replace(/\s+/g, "");
    const email =
      input.email ||
      session.customer?.email ||
      (session.customer?.customer_id
        ? this.customers.get(session.customer.customer_id)?.email
        : undefined) ||
      "customer@example.com";
    const customer = this.customerFor(session, email);
    const now = new Date().toISOString();
    const price = Number(product.price.price);
    const tax = this.taxCents;
    const total = product.price.tax_inclusive ? price : price + tax;
    const currency = this.chargeCurrency ?? String(product.price.currency);
    if (card !== CARD_OK) {
      const failed = this.payment({
        status: "failed",
        checkout_session_id: session.id,
        subscription_id: null,
        customer,
        total,
        tax,
        currency,
        charge_type: "new",
        service_periods: [],
        metadata: session.metadata,
        brand_id: product.brand_id,
        error_code: card === CARD_DECLINED ? "CARD_DECLINED" : "INVALID_CARD",
        error_message: "Your card was declined.",
      });
      session.payment_id = failed.payment_id;
      session.payment_status = "failed";
      session.error = "Your card was declined. Try another card.";
      this.emit("payment.failed", "Payment", failed);
      return null;
    }
    const end = addMonth(now);
    const subscription: Subscription = {
      subscription_id: id("sub"),
      business_id: BUSINESS,
      brand_id: product.brand_id,
      product_id: product.product_id,
      quantity: 1,
      status: "active",
      customer: this.limitedCustomer(customer),
      currency,
      recurring_pre_tax_amount: price,
      tax_inclusive: !!product.price.tax_inclusive,
      payment_frequency_count: 1,
      payment_frequency_interval: "Month",
      subscription_period_count: 20,
      subscription_period_interval: "Year",
      previous_billing_date: now,
      next_billing_date: end,
      cancel_at_next_billing_date: false,
      cancelled_at: null,
      created_at: now,
      metadata: { ...session.metadata },
      trial_period_days: 0,
      on_demand: false,
    };
    this.subscriptions.set(subscription.subscription_id, subscription);
    const delayed = !!this.settlementGate || this.firstPaymentDelayMs > 0;
    const payment = this.payment({
      status: delayed ? "processing" : "succeeded",
      checkout_session_id: session.id,
      subscription_id: subscription.subscription_id,
      customer,
      total,
      tax,
      currency,
      charge_type: "new",
      service_periods: [
        {
          subscription_id: subscription.subscription_id,
          starts_at: now,
          ends_at: end,
          proration_factor: "1",
        },
      ],
      metadata: session.metadata,
      brand_id: product.brand_id,
    });
    session.payment_id = payment.payment_id;
    session.payment_status = payment.status;
    session.customer_email = email;
    session.error = null;
    this.emit("subscription.active", "Subscription", subscription);
    const succeed = () => {
      payment.status = "succeeded";
      session.payment_status = "succeeded";
      this.emit("payment.succeeded", "Payment", payment);
    };
    if (this.settlementGate) this.track(this.settlementGate.then(succeed));
    else if (delayed)
      this.track(
        new Promise<void>((resolve) =>
          setTimeout(() => (succeed(), resolve()), this.firstPaymentDelayMs),
        ),
      );
    else succeed();
    if (!session.return_url) return null;
    const back = new URL(session.return_url);
    back.searchParams.set("subscription_id", subscription.subscription_id);
    back.searchParams.set("status", "active");
    back.searchParams.set("email", email);
    return back.toString();
  }

  // ---------- Lifecycle helpers for tests ----------

  /**
   * Charges the next month. With `now`, the current month is moved back so the
   * renewal starts at the real current time, as a renewal on its billing date does.
   */
  renew(subscriptionId: string, options: { now?: boolean } = {}) {
    const subscription = this.mustSubscription(subscriptionId);
    if (options.now) {
      const start = new Date().toISOString();
      subscription.previous_billing_date = start;
      subscription.next_billing_date = addMonth(start);
    } else {
      subscription.previous_billing_date = subscription.next_billing_date;
      subscription.next_billing_date = addMonth(subscription.next_billing_date);
    }
    subscription.status = "active";
    const product = this.products.get(subscription.product_id)!;
    const price = Number(product.price.price);
    const tax = this.taxCents;
    const payment = this.payment({
      status: "succeeded",
      checkout_session_id: null,
      subscription_id: subscription.subscription_id,
      customer: this.customers.get(subscription.customer.customer_id)!,
      total: product.price.tax_inclusive ? price : price + tax,
      tax,
      currency: String(subscription.currency),
      charge_type: "renewal",
      service_periods: [
        {
          subscription_id: subscription.subscription_id,
          starts_at: subscription.previous_billing_date,
          ends_at: subscription.next_billing_date,
          proration_factor: "1",
        },
      ],
      metadata: {},
      brand_id: subscription.brand_id,
    });
    this.emit("payment.succeeded", "Payment", payment);
    this.emit("subscription.renewed", "Subscription", {
      ...subscription,
      payment_id: payment.payment_id,
    });
    return payment;
  }

  failRenewal(subscriptionId: string) {
    const subscription = this.mustSubscription(subscriptionId);
    const product = this.products.get(subscription.product_id)!;
    const payment = this.payment({
      status: "failed",
      checkout_session_id: null,
      subscription_id: subscriptionId,
      customer: this.customers.get(subscription.customer.customer_id)!,
      total: Number(product.price.price),
      tax: 0,
      currency: String(subscription.currency),
      charge_type: "renewal",
      service_periods: [],
      metadata: {},
      brand_id: subscription.brand_id,
    });
    subscription.status = "on_hold";
    this.emit("payment.failed", "Payment", payment);
    this.emit("subscription.on_hold", "Subscription", subscription);
    return payment;
  }

  cancel(subscriptionId: string, options: { now?: boolean } = {}) {
    const subscription = this.mustSubscription(subscriptionId);
    if (options.now) {
      subscription.status = "cancelled";
      subscription.cancelled_at = new Date().toISOString();
      this.emit("subscription.cancelled", "Subscription", subscription);
    } else {
      subscription.cancel_at_next_billing_date = true;
      this.emit("subscription.updated", "Subscription", subscription);
    }
    return subscription;
  }

  expire(subscriptionId: string) {
    const subscription = this.mustSubscription(subscriptionId);
    subscription.status = "expired";
    this.emit("subscription.expired", "Subscription", subscription);
    return subscription;
  }

  refund(paymentId: string, amount?: number) {
    const payment = this.payments.get(paymentId);
    if (!payment) throw new Error("Unknown payment");
    const value = amount ?? payment.total_amount;
    const refund = {
      refund_id: id("ref"),
      business_id: BUSINESS,
      payment_id: paymentId,
      amount: value,
      currency: payment.currency,
      is_partial: value < payment.total_amount,
      status: "succeeded",
      reason: "Requested by customer",
      created_at: new Date().toISOString(),
    };
    payment.refunds.push(refund);
    const refunded = payment.refunds.reduce((sum, item) => sum + Number(item.amount), 0);
    payment.refund_status = refunded >= payment.total_amount ? "full" : "partial";
    this.emit("refund.succeeded", "Refund", { ...refund, brand_id: payment.brand_id });
    return refund;
  }

  loseDispute(paymentId: string) {
    const payment = this.payments.get(paymentId);
    if (!payment) throw new Error("Unknown payment");
    const dispute = {
      dispute_id: id("dsp"),
      business_id: BUSINESS,
      payment_id: paymentId,
      amount: String(payment.total_amount),
      currency: payment.currency,
      dispute_stage: "dispute",
      dispute_status: "dispute_lost",
      created_at: new Date().toISOString(),
    };
    payment.disputes.push(dispute);
    this.emit("dispute.lost", "Dispute", { ...dispute, brand_id: payment.brand_id });
    return dispute;
  }

  /** Delivers an earlier message again with its original ID, as a gateway retry does. */
  redeliver(index: number) {
    const original = this.deliveries[index];
    if (!original) throw new Error("Unknown delivery");
    const hook = [...this.webhooks.values()].find((item) => item.url === original.endpoint);
    if (!hook) throw new Error("Endpoint removed");
    const copy: Delivery = { ...original, statuses: [], responses: [], delivered: false };
    this.deliveries.push(copy);
    this.track(this.deliver(hook, copy));
    return copy;
  }

  // ---------- Internals ----------

  private customerFor(session: Session, email: string) {
    if (session.customer?.customer_id) {
      const known = this.customers.get(session.customer.customer_id);
      if (known) return known;
    }
    const existing = [...this.customers.values()].find((item) => item.email === email);
    if (existing) return existing;
    const customer = {
      customer_id: id("cus"),
      business_id: BUSINESS,
      email,
      name: email.split("@")[0],
      phone_number: null,
      metadata: {},
      created_at: new Date().toISOString(),
    };
    this.customers.set(customer.customer_id, customer);
    return customer;
  }

  private limitedCustomer(customer: Json & { customer_id: string; email: string }) {
    return {
      customer_id: customer.customer_id,
      email: customer.email,
      name: customer.name,
      phone_number: null,
      metadata: {},
    };
  }

  private payment(input: {
    status: string;
    checkout_session_id: string | null;
    subscription_id: string | null;
    customer: Json & { customer_id: string; email: string };
    total: number;
    tax: number;
    currency: string;
    charge_type: string;
    service_periods: Json[];
    metadata: Json;
    brand_id: string;
    error_code?: string;
    error_message?: string;
  }): Payment {
    const payment: Payment = {
      payment_id: id("pay"),
      business_id: BUSINESS,
      brand_id: input.brand_id,
      status: input.status,
      checkout_session_id: input.checkout_session_id,
      subscription_id: input.subscription_id,
      subscription_ids: input.subscription_id ? [input.subscription_id] : [],
      is_multi_subscription: false,
      customer: this.limitedCustomer(input.customer),
      currency: input.currency,
      settlement_currency: input.currency,
      total_amount: input.total,
      settlement_amount: input.total,
      tax: input.tax,
      charge_type: input.charge_type,
      service_periods: input.service_periods,
      metadata: { ...input.metadata },
      refunds: [],
      refund_status: null,
      disputes: [],
      error_code: input.error_code ?? null,
      error_message: input.error_message ?? null,
      payment_method: "card",
      card_last_four: "4242",
      created_at: new Date().toISOString(),
      updated_at: null,
    };
    this.payments.set(payment.payment_id, payment);
    return payment;
  }

  private mustSubscription(subscriptionId: string) {
    const subscription = this.subscriptions.get(subscriptionId);
    if (!subscription) throw new Error("Unknown subscription");
    return subscription;
  }

  private track(promise: Promise<void>) {
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
  }

  private emit(type: string, payloadType: string, object: Json) {
    const body = JSON.stringify({
      business_id: BUSINESS,
      type,
      timestamp: new Date().toISOString(),
      data: { payload_type: payloadType, ...structuredClone(object) },
    });
    for (const hook of this.webhooks.values()) {
      if (hook.filter_types.length && !hook.filter_types.includes(type)) continue;
      const delivery: Delivery = {
        endpoint: hook.url,
        messageId: id("msg"),
        type,
        body,
        statuses: [],
        responses: [],
        delivered: false,
      };
      this.deliveries.push(delivery);
      this.track(this.deliver(hook, delivery));
    }
  }

  private async deliver(hook: { url: string; secret: string }, delivery: Delivery) {
    // Deliveries are sequential per message, like the real service's retries.
    for (let attempt = 0; attempt <= this.retryDelays.length; attempt++) {
      if (attempt > 0)
        await new Promise((resolve) => setTimeout(resolve, this.retryDelays[attempt - 1]));
      const timestamp = Math.floor(Date.now() / 1000);
      try {
        const response = await fetch(hook.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "webhook-id": delivery.messageId,
            "webhook-timestamp": String(timestamp),
            "webhook-signature": signWebhook(
              hook.secret,
              delivery.messageId,
              timestamp,
              delivery.body,
            ),
          },
          body: delivery.body,
          signal: AbortSignal.timeout(30_000),
        });
        delivery.statuses.push(response.status);
        delivery.responses.push(await response.text().catch(() => ""));
        if (response.ok) {
          delivery.delivered = true;
          this.log(`webhook ${delivery.type} -> ${response.status}`);
          return;
        }
      } catch {
        delivery.statuses.push(0);
        delivery.responses.push("");
      }
    }
    this.log(`webhook ${delivery.type} failed after retries`);
  }

  private send(response: ServerResponse, status: number, body: unknown) {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  }

  private html(response: ServerResponse, status: number, body: string) {
    response.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Checkout · Test mode</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#111}label{display:block;margin:.8rem 0 .2rem;font-weight:600}input{width:100%;padding:.6rem;font:inherit;border:1px solid #888;border-radius:6px;box-sizing:border-box}button{margin-top:1.2rem;width:100%;padding:.8rem;font:inherit;font-weight:700;background:#111;color:#fff;border:0;border-radius:6px;cursor:pointer}.banner{background:#fde68a;padding:.4rem .8rem;border-radius:6px;font-size:.9rem}.error{color:#b91c1c}</style></head><body>${body}</body></html>`);
  }

  private redirect(response: ServerResponse, location: string) {
    response.writeHead(303, { location });
    response.end();
  }

  private async route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", this.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const method = request.method ?? "GET";
    const raw = method === "GET" ? "" : await readBody(request);

    // Hosted checkout page and customer portal, opened by the customer's browser.
    if (parts[0] === "session" && parts[1]) return this.checkoutPage(method, parts, raw, response);
    if (parts[0] === "portal" && parts[1]) return this.portalPage(method, url, parts, response);
    if (parts[0] === "__fake") return this.admin(method, parts, raw, response);

    if (request.headers.authorization !== `Bearer ${this.apiKey}`) {
      return this.send(response, 401, { code: "UNAUTHORIZED", message: "Invalid API key" });
    }
    let body: Json = {};
    if (raw) {
      try {
        body = JSON.parse(raw) as Json;
      } catch {
        return this.send(response, 400, { code: "INVALID_JSON", message: "Body is not JSON" });
      }
    }
    const key = request.headers["x-idempotency-key"] ?? request.headers["idempotency-key"];
    const idempotencyKey = typeof key === "string" ? key : null;
    this.requests.push({ method, path: url.pathname, body, idempotencyKey });
    if (idempotencyKey && method !== "GET") {
      const cached = this.idempotent.get(idempotencyKey);
      if (cached) return this.send(response, cached.status, cached.body);
    }
    const result = this.api(method, parts, url, body);
    if (idempotencyKey && method !== "GET" && result.status < 500) {
      this.idempotent.set(idempotencyKey, result);
    }
    return this.send(response, result.status, result.body);
  }

  private api(
    method: string,
    parts: string[],
    url: URL,
    body: Json,
  ): { status: number; body: unknown } {
    const notFound = { status: 404, body: { code: "NOT_FOUND", message: "Not found" } };
    const invalid = (message: string) => ({
      status: 422,
      body: { code: "INVALID_REQUEST_BODY", message },
    });
    const [resource, ref, action] = parts;
    if (resource === "brands" && method === "POST") {
      return { status: 200, body: this.addBrand(String(body.name ?? "Brand")) };
    }
    if (resource === "brands" && method === "GET" && !ref) {
      return { status: 200, body: { items: [...this.brands.values()] } };
    }
    if (resource === "products" && method === "POST") {
      const price = body.price as Json | undefined;
      if (!body.name || !price || typeof price.price !== "number")
        return invalid("name and price are required");
      if (
        price.payment_frequency_interval !== "Month" ||
        price.subscription_period_interval !== "Year"
      ) {
        return invalid("monthly price with a yearly subscription period expected");
      }
      const product = this.addProduct({
        name: String(body.name),
        priceCents: price.price,
        brandId: typeof body.brand_id === "string" ? body.brand_id : undefined,
        metadata: (body.metadata as Json) ?? {},
        taxInclusive: price.tax_inclusive === true,
      });
      return { status: 200, body: product };
    }
    if (resource === "products" && method === "GET") {
      if (ref)
        return this.products.get(ref) ? { status: 200, body: this.products.get(ref) } : notFound;
      // List items carry the amount and currency at the top level, as the real API does.
      const items = [...this.products.values()].map((product) => ({
        product_id: product.product_id,
        business_id: product.business_id,
        name: product.name,
        description: product.description,
        is_recurring: true,
        metadata: product.metadata,
        price: product.price.price,
        currency: product.price.currency,
        price_detail: product.price,
        tax_category: product.tax_category,
        tax_inclusive: product.price.tax_inclusive,
        created_at: product.created_at,
      }));
      return { status: 200, body: { items } };
    }
    if (resource === "webhooks" && method === "POST") {
      if (typeof body.url !== "string") return invalid("url is required");
      const hook = this.addWebhook(
        body.url,
        Array.isArray(body.filter_types) ? body.filter_types.map(String) : [],
      );
      return {
        status: 200,
        body: { id: hook.id, url: hook.url, filter_types: hook.filter_types, disabled: false },
      };
    }
    if (resource === "webhooks" && method === "GET" && !ref) {
      return { status: 200, body: { data: [...this.webhooks.values()].map(publicHook) } };
    }
    if (resource === "webhooks" && method === "GET" && action === "secret") {
      const hook = this.webhooks.get(ref);
      return hook ? { status: 200, body: { secret: hook.secret } } : notFound;
    }
    if (resource === "checkouts" && method === "POST" && action === "expire") {
      const session = this.sessions.get(ref);
      if (!session) return notFound;
      session.expired = true;
      return { status: 200, body: { id: session.id, payment_id: session.payment_id, payment_status: session.payment_status } };
    }
    if (resource === "checkouts" && method === "POST") return this.createSession(body);
    if (resource === "checkouts" && method === "GET" && ref) {
      const session = this.sessions.get(ref);
      if (!session) return notFound;
      return {
        status: 200,
        body: {
          id: session.id,
          created_at: session.created_at,
          customer_email: session.customer_email,
          customer_name: null,
          payment_id: session.payment_id,
          payment_status: session.payment_status,
        },
      };
    }
    if (resource === "payments" && method === "GET" && !ref) {
      const items = [...this.payments.values()].reverse().filter(p=>p.subscription_id === url.searchParams.get("subscription_id") && p.status==="succeeded");
      return {status:200,body:{items}};
    }
    if (resource === "payments" && method === "GET" && ref) {
      const payment = this.payments.get(ref);
      return payment ? { status: 200, body: payment } : notFound;
    }
    if (resource === "subscriptions" && ref) {
      const subscription = this.subscriptions.get(ref);
      if (!subscription) return notFound;
      if (method === "PATCH") {
        if (body.cancel_at_next_billing_date === true) this.cancel(ref);
        if (body.status === "cancelled") this.cancel(ref, { now: true });
      }
      return { status: 200, body: subscription };
    }
    if (resource === "refunds" && method === "POST") {
      if (typeof body.payment_id !== "string" || !this.payments.has(body.payment_id))
        return invalid("unknown payment");
      return { status: 200, body: this.refund(body.payment_id) };
    }
    if (resource === "customers" && ref && action === "customer-portal" && method === "POST") {
      const customer = this.customers.get(ref);
      if (!customer) return notFound;
      const link = new URL(`/portal/${encodeURIComponent(ref)}`, this.url);
      const back = url.searchParams.get("return_url");
      if (back) link.searchParams.set("return_url", back);
      return { status: 200, body: { link: link.toString() } };
    }
    return notFound;
  }

  private createSession(body: Json): { status: number; body: unknown } {
    const invalid = (message: string) => ({
      status: 422,
      body: { code: "INVALID_REQUEST_BODY", message },
    });
    const cart = body.product_cart as { product_id?: string; quantity?: number }[] | undefined;
    if (!Array.isArray(cart) || cart.length !== 1 || cart[0].quantity !== 1) {
      return invalid("one product with quantity 1 expected");
    }
    const product = this.products.get(String(cart[0].product_id));
    if (!product)
      return { status: 404, body: { code: "PRODUCT_NOT_FOUND", message: "Product not found" } };
    const customer = body.customer as { customer_id?: string; email?: string } | undefined;
    if (customer?.customer_id && !this.customers.has(customer.customer_id)) {
      return { status: 404, body: { code: "CUSTOMER_NOT_FOUND", message: "Customer not found" } };
    }
    if (body.billing_currency !== undefined && body.billing_currency !== "USD") {
      return invalid("this fake only charges USD");
    }
    const session: Session = {
      id: id("cks"),
      product_id: product.product_id,
      customer: customer ?? null,
      return_url: typeof body.return_url === "string" ? body.return_url : null,
      cancel_url: typeof body.cancel_url === "string" ? body.cancel_url : null,
      metadata: (body.metadata as Json) ?? {},
      created_at: new Date().toISOString(),
      payment_id: null,
      payment_status: null,
      customer_email: customer?.email ?? null,
      error: null,
    };
    this.sessions.set(session.id, session);
    return {
      status: 200,
      body: { session_id: session.id, checkout_url: `${this.url}/session/${session.id}` },
    };
  }

  private async checkoutPage(
    method: string,
    parts: string[],
    raw: string,
    response: ServerResponse,
  ) {
    const session = this.sessions.get(parts[1]);
    if (!session) return this.html(response, 404, "<h1>Checkout not found</h1>");
    if (parts[2] === "cancel") return this.redirect(response, session.cancel_url ?? "/");
    if (method === "POST" && parts[2] === "pay") {
      const form = new URLSearchParams(raw);
      const location = await this.pay(session.id, {
        email: form.get("email") ?? undefined,
        card: form.get("card") ?? undefined,
      }).catch((error: unknown) => {
        session.error = error instanceof Error ? error.message : "Payment failed";
        return null;
      });
      if (location) return this.redirect(response, location);
      return this.redirect(response, `/session/${session.id}`);
    }
    const product = this.products.get(session.product_id)!;
    const brand = this.brands.get(product.brand_id);
    const price = (Number(product.price.price) / 100).toFixed(2);
    const email = session.customer_email ?? "";
    const paid = session.payment_status === "succeeded" || session.payment_status === "processing";
    return this.html(
      response,
      200,
      `<p class="banner">Test mode · local Dodo Payments stand-in</p>
<h1>${escapeHtml(String(brand?.name ?? "Checkout"))}</h1>
<p><strong>${escapeHtml(product.name)}</strong> · $${price} USD / month</p>
${session.error ? `<p class="error" role="alert">${escapeHtml(session.error)}</p>` : ""}
${
  paid
    ? "<p>This checkout is already paid.</p>"
    : `<form method="post" action="/session/${session.id}/pay">
<label for="email">Email</label><input id="email" name="email" type="email" required value="${escapeHtml(email)}">
<label for="card">Card number</label><input id="card" name="card" inputmode="numeric" autocomplete="cc-number" required placeholder="4242 4242 4242 4242">
<button type="submit">Subscribe · $${price} / month</button></form>`
}
${session.cancel_url ? `<p><a href="/session/${session.id}/cancel">Back to the app</a></p>` : ""}`,
    );
  }

  private portalPage(method: string, url: URL, parts: string[], response: ServerResponse) {
    const customerId = decodeURIComponent(parts[1]);
    const back = url.searchParams.get("return_url");
    if (method === "POST" && parts[2] === "cancel" && parts[3]) {
      const subscription = this.subscriptions.get(parts[3]);
      if (subscription && subscription.customer.customer_id === customerId)
        this.cancel(subscription.subscription_id);
      return this.redirect(
        response,
        `/portal/${encodeURIComponent(customerId)}${back ? `?return_url=${encodeURIComponent(back)}` : ""}`,
      );
    }
    const subscriptions = [...this.subscriptions.values()].filter(
      (item) => item.customer.customer_id === customerId,
    );
    const rows = subscriptions
      .map((item) => {
        const product = this.products.get(item.product_id);
        const state = item.cancel_at_next_billing_date
          ? "Cancels at the end of this period"
          : item.status;
        const action =
          item.status === "active" && !item.cancel_at_next_billing_date
            ? `<form method="post" action="/portal/${encodeURIComponent(customerId)}/cancel/${item.subscription_id}${back ? `?return_url=${encodeURIComponent(back)}` : ""}"><button type="submit">Cancel subscription</button></form>`
            : "";
        return `<li><strong>${escapeHtml(product?.name ?? item.product_id)}</strong> · ${escapeHtml(state)}${action}</li>`;
      })
      .join("");
    return this.html(
      response,
      200,
      `<p class="banner">Test mode · local billing portal</p><h1>Billing</h1><ul>${rows || "<li>No subscriptions</li>"}</ul>${back ? `<p><a href="${escapeHtml(back)}">Return to the app</a></p>` : ""}`,
    );
  }

  private admin(method: string, parts: string[], raw: string, response: ServerResponse) {
    const [, action, ref] = parts;
    const ok = (body: unknown) => this.send(response, 200, body);
    if (method === "GET" && action === "state") {
      return ok({
        products: [...this.products.values()],
        brands: [...this.brands.values()],
        webhooks: [...this.webhooks.values()].map(publicHook),
        sessions: [...this.sessions.values()],
        subscriptions: [...this.subscriptions.values()],
        payments: [...this.payments.values()],
      });
    }
    if (method === "GET" && action === "deliveries") {
      return ok(
        this.deliveries.map((item, index) => ({
          index,
          endpoint: item.endpoint,
          messageId: item.messageId,
          type: item.type,
          statuses: item.statuses,
          responses: item.responses,
          delivered: item.delivered,
        })),
      );
    }
    if (method !== "POST") return this.send(response, 405, { message: "POST required" });
    const options = raw ? (JSON.parse(raw) as Json) : {};
    try {
      switch (action) {
        case "settings":
          if (typeof options.firstPaymentDelayMs === "number")
            this.firstPaymentDelayMs = options.firstPaymentDelayMs;
          if (options.chargeCurrency === null || typeof options.chargeCurrency === "string") {
            this.chargeCurrency = options.chargeCurrency as string | null;
          }
          if (typeof options.taxCents === "number") this.taxCents = options.taxCents;
          return ok({
            firstPaymentDelayMs: this.firstPaymentDelayMs,
            chargeCurrency: this.chargeCurrency,
            taxCents: this.taxCents,
          });
        case "pay":
          return this.pay(ref, {
            email: options.email as string | undefined,
            card: options.card as string | undefined,
          }).then((redirect) => ok({ redirect }));
        case "renew":
          return ok(this.renew(ref, { now: options.now === true }));
        case "fail-renewal":
          return ok(this.failRenewal(ref));
        case "cancel":
          return ok(this.cancel(ref, { now: options.now === true }));
        case "expire":
          return ok(this.expire(ref));
        case "refund":
          return ok(
            this.refund(ref, typeof options.amount === "number" ? options.amount : undefined),
          );
        case "dispute-lost":
          return ok(this.loseDispute(ref));
        case "redeliver":
          return ok(this.redeliver(Number(ref)));
        case "settle":
          return this.settle().then(() => ok({ settled: true }));
        default:
          return this.send(response, 404, { message: "Unknown action" });
      }
    } catch (error) {
      return this.send(response, 400, {
        message: error instanceof Error ? error.message : "Failed",
      });
    }
  }
}

/** Starts a fake on a random local port. */
export async function startFakeDodo(options: FakeDodoOptions = {}) {
  return new FakeDodo(options).start();
}

export const FAKE_CARDS = { ok: CARD_OK, declined: CARD_DECLINED } as const;
