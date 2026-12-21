import { randomUUID } from "node:crypto";
import { parseRouting, pickGateway, type Weights } from "./router";
import { WebhookSignatureError } from "./standard-webhooks";
import {
  BillingConflict,
  CURRENCY,
  GatewayError,
  type BillingStore,
  type BillingUser,
  type CheckoutRecord,
  type GatewayEvent,
  type GatewayId,
  type CheckoutLaunch,
  type GatewayPayment,
  type PaidPeriod,
  type PaymentGateway,
  type Plan,
  type SubscriptionRecord,
  type SubscriptionStatus,
} from "./types";

export type BillingLog = (
  level: "info" | "warn" | "error",
  message: string,
  details?: Record<string, unknown>,
) => void;

/** A request-level failure with a safe, user-facing message. */
export class BillingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BillingError";
  }
}

export type BillingOptions = {
  /** Short app ID sent as checkout metadata: "vidlash", "gateleaf" or "siftwake". */
  app: string;
  plans: readonly Plan[];
  store: BillingStore;
  /** Fully configured gateways only. An empty list keeps checkout closed. */
  gateways: readonly PaymentGateway[];
  /** PAYMENT_GATEWAYS, for example "dodo:100". */
  routing?: string;
  now?: () => Date;
  newId?: () => string;
  random?: (max: number) => number;
  log?: BillingLog;
};

export type PlanSummary = {
  id: string;
  key: Plan["key"];
  name: string;
  priceCents: number;
  currency: typeof CURRENCY;
  interval: "month";
};

export type BillingStatus = {
  checkoutAvailable: boolean;
  /** False while gateways run in test mode. No real money moves in test mode. */
  live: boolean;
  plans: PlanSummary[];
  current: {
    planId: string;
    planName: string;
    startsAt: string;
    endsAt: string;
  } | null;
  subscription: {
    planId: string;
    status: SubscriptionStatus;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
  } | null;
  /** The customer can manage renewal with their payment provider. */
  canManage: boolean;
};

export type CheckoutOutcome = {
  checkoutId: string;
  status: "paid" | "processing" | "open" | "failed";
  planId: string;
  planName: string;
  period: { startsAt: string; endsAt: string } | null;
};

/** Subscription states that already hold or are recovering a paid plan. */
const HOLDS_PLAN: readonly SubscriptionStatus[] = ["active", "on_hold", "past_due", "paused"];
const DAY_MS = 86_400_000;

const silent: BillingLog = () => {};

export class BillingService {
  readonly app: string;
  readonly plans: readonly Plan[];
  readonly store: BillingStore;
  readonly live: boolean;
  private readonly gateways: readonly PaymentGateway[];
  private readonly weights: Weights;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly random?: (max: number) => number;
  private readonly log: BillingLog;
  private readonly confirmedAt = new Map<string, number>();

  constructor(options: BillingOptions) {
    this.app = options.app;
    this.plans = options.plans;
    this.store = options.store;
    this.gateways = options.gateways;
    this.weights = parseRouting(options.routing);
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? randomUUID;
    this.random = options.random;
    this.log = options.log ?? silent;
    const modes = new Set(options.gateways.map((gateway) => gateway.live));
    if (modes.size > 1) {
      throw new Error("All payment gateways must use the same mode (test or live).");
    }
    this.live = modes.has(true);
  }

  private at() {
    return this.now().toISOString();
  }

  plan(planId: string) {
    return this.plans.find((plan) => plan.id === planId) ?? null;
  }

  gateway(id: string) {
    return this.gateways.find((gateway) => gateway.id === id) ?? null;
  }

  get checkoutAvailable() {
    return this.gateways.some(
      (gateway) =>
        (this.weights.get(gateway.id) ?? 0) > 0 &&
        this.plans.every((plan) => gateway.productId(plan)),
    );
  }

  async status(userId: string | null): Promise<BillingStatus> {
    const plans = this.plans.map((plan) => ({
      id: plan.id,
      key: plan.key,
      name: plan.name,
      priceCents: plan.priceCents,
      currency: CURRENCY,
      interval: "month" as const,
    }));
    const base = {
      checkoutAvailable: this.checkoutAvailable,
      live: this.live,
      plans,
    };
    if (!userId) {
      return { ...base, current: null, subscription: null, canManage: false };
    }
    const period = await this.store.activePeriod(userId, this.at(), this.live);
    // Show the subscription behind the paid month, not a duplicate awaiting refund.
    const subscription =
      (period && (await this.store.getSubscription(period.gateway, period.subscriptionId))) ||
      (await this.store.latestSubscription(userId, this.live));
    const gatewayId = subscription?.gateway ?? period?.gateway ?? null;
    const gateway = gatewayId ? this.gateway(gatewayId) : null;
    const customer =
      gatewayId && gateway?.portalUrl
        ? await this.store.getCustomer(userId, gatewayId, this.live)
        : null;
    return {
      ...base,
      current: period
        ? {
            planId: period.planId,
            planName: this.plan(period.planId)?.name ?? period.planId,
            startsAt: period.startsAt,
            endsAt: period.endsAt,
          }
        : null,
      subscription: subscription
        ? {
            planId: subscription.planId,
            status: subscription.status,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
            currentPeriodEnd: subscription.currentPeriodEnd,
          }
        : null,
      canManage: !!customer || (!!gateway?.stopRenewal && !!subscription && HOLDS_PLAN.includes(subscription.status)),
    };
  }

  /** Starts a hosted checkout for a monthly plan and returns its link. */
  async startCheckout(input: {
    user: BillingUser;
    planId: string;
    returnUrl: (checkoutId: string) => string;
    cancelUrl: string;
  }): Promise<CheckoutLaunch & { checkoutId: string }> {
    const plan = this.plan(input.planId);
    if (!plan) {
      throw new BillingError(400, "unknown_plan", "Choose an available monthly plan.");
    }
    const at = this.at();
    const [period, stored] = await Promise.all([
      this.store.activePeriod(input.user.id, at, this.live),
      this.store.latestSubscription(input.user.id, this.live),
    ]);
    let subscription = stored;
    const holder = subscription ? this.gateway(subscription.gateway) : null;
    if (!period && subscription && holder && HOLDS_PLAN.includes(subscription.status)) {
      // A missed cancellation must not lock the account out of a new plan.
      await this.syncSubscription(holder, subscription.subscriptionId);
      subscription = await this.store.latestSubscription(input.user.id, this.live);
    }
    if (period || (subscription && HOLDS_PLAN.includes(subscription.status))) {
      throw new BillingError(
        409,
        "already_subscribed",
        "You already have a plan. Manage or cancel it from billing.",
      );
    }
    const gateway = pickGateway(
      this.gateways.filter((candidate) => candidate.productId(plan)),
      this.weights,
      this.random,
    );
    const productId = gateway?.productId(plan);
    if (!gateway || !productId) {
      throw new BillingError(
        503,
        "checkout_unavailable",
        "Checkout is not available right now. No payment was taken.",
      );
    }
    const record: CheckoutRecord = {
      id: this.newId(),
      userId: input.user.id,
      planId: plan.id,
      gateway: gateway.id,
      live: gateway.live,
      sessionId: null,
      status: "open",
      createdAt: at,
      updatedAt: at,
    };
    await this.store.createCheckout(record);
    const customerId = await this.store.getCustomer(input.user.id, gateway.id, gateway.live);
    const request = {
      checkoutId: record.id,
      plan,
      productId,
      user: input.user,
      customerId,
      returnUrl: input.returnUrl(record.id),
      cancelUrl: input.cancelUrl,
      metadata: {
        app: this.app,
        checkout_id: record.id,
        user_id: input.user.id,
        plan_id: plan.id,
      },
    };
    let session: CheckoutLaunch & { sessionId: string };
    try {
      session = await gateway.createCheckout(request).catch((error: unknown) => {
        // A saved customer can disappear, for example after switching modes.
        if (customerId && error instanceof GatewayError && error.status < 500) {
          return gateway.createCheckout({ ...request, customerId: null });
        }
        throw error;
      });
    } catch (error) {
      await this.store.setCheckoutStatus(record.id, "failed", this.at());
      this.log("error", "Checkout could not start", {
        gateway: gateway.id,
        checkout: record.id,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new BillingError(
        502,
        "checkout_failed",
        "Checkout could not start. No payment was taken. Try again shortly.",
      );
    }
    await this.store.setCheckoutSession(record.id, session.sessionId, this.at());
    this.log("info", "Checkout started", {
      gateway: gateway.id,
      checkout: record.id,
      plan: plan.id,
      live: gateway.live,
    });
    return {
      checkoutId: record.id, url: session.url,
      ...(session.razorpay ? { razorpay: session.razorpay } : {}),
    };
  }

  /**
   * Called by the return page. Reads the checkout back from the gateway and
   * applies a succeeded payment, so access does not wait for the webhook.
   */
  async confirmCheckout(userId: string, checkoutId: string): Promise<CheckoutOutcome> {
    let checkout = await this.store.getCheckout(checkoutId);
    if (!checkout || checkout.userId !== userId) {
      throw new BillingError(404, "checkout_not_found", "This checkout was not found.");
    }
    const plan = this.plan(checkout.planId);
    let status: CheckoutOutcome["status"] =
      checkout.status === "paid" ? "paid" : checkout.status === "failed" ? "failed" : "open";
    const gateway = this.gateway(checkout.gateway);
    const last = this.confirmedAt.get(checkoutId) ?? 0;
    const due = this.now().getTime() - last >= 1_500;
    if (status !== "paid" && checkout.sessionId && gateway?.live === checkout.live && due) {
      this.confirmedAt.set(checkoutId, this.now().getTime());
      if (this.confirmedAt.size > 1_000) this.confirmedAt.clear();
      const paymentId = await gateway.checkoutPaymentId(checkout.sessionId);
      if (paymentId) {
        const payment = await gateway.getPayment(paymentId);
        if (payment.status === "succeeded") {
          await this.applyPayment(gateway, payment);
        }
        checkout = (await this.store.getCheckout(checkoutId)) ?? checkout;
        status =
          checkout.status === "paid"
            ? "paid"
            : payment.status === "failed" || payment.status === "cancelled"
              ? "failed"
              : "processing";
      }
    }
    const period =
      status === "paid" ? await this.store.activePeriod(userId, this.at(), checkout.live) : null;
    return {
      checkoutId,
      status,
      planId: checkout.planId,
      planName: plan?.name ?? checkout.planId,
      period: period ? { startsAt: period.startsAt, endsAt: period.endsAt } : null,
    };
  }

  /** A link to the gateway's hosted portal to cancel, change card or see invoices. */
  async portal(userId: string, returnUrl: string) {
    const subscription = await this.managedSubscription(userId);
    const gateway = subscription
      ? this.gateway(subscription.gateway)
      : this.gateways.find((candidate) => candidate.live === this.live && candidate.portalUrl) ?? null;
    const customerId = gateway ? await this.store.getCustomer(userId, gateway.id, this.live) : null;
    if (!gateway?.portalUrl || !customerId) {
      throw new BillingError(
        404,
        "no_billing_account",
        "There is no billing account for this sign-in yet.",
      );
    }
    try {
      return await gateway.portalUrl(customerId, returnUrl);
    } catch (error) {
      this.log("error", "Billing portal unavailable", {
        gateway: gateway.id,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new BillingError(
        502,
        "portal_unavailable",
        "Billing is unavailable right now. Try again shortly.",
      );
    }
  }

  private async managedSubscription(userId: string) {
    const period = await this.store.activePeriod(userId, this.at(), this.live);
    const current = period && await this.store.getSubscription(period.gateway, period.subscriptionId);
    return current ?? this.store.latestSubscription(userId, this.live);
  }

  async manageBilling(userId: string, returnUrl: string) {
    const subscription = await this.managedSubscription(userId);
    const gateway = subscription && this.gateway(subscription.gateway);
    if (subscription && gateway?.stopRenewal && HOLDS_PLAN.includes(subscription.status)) {
      return { stopRenewal: true as const, subscriptionId: subscription.subscriptionId };
    }
    return { url: await this.portal(userId, returnUrl) };
  }

  async stopRenewal(userId: string, subscriptionId: string) {
    const subscription = await this.managedSubscription(userId);
    const gateway = subscription && this.gateway(subscription.gateway);
    if (!subscription || !gateway?.stopRenewal || subscription.subscriptionId !== subscriptionId) {
      throw new BillingError(404, "no_billing_account", "There is no renewable plan for this sign-in.");
    }
    if (HOLDS_PLAN.includes(subscription.status)) {
      const syncedAt = this.at();
      const refreshed = await gateway.stopRenewal(subscriptionId);
      await this.saveSubscriptionState(gateway, refreshed, userId, subscription.planId, syncedAt);
    }
  }

  /**
   * Verifies and processes one webhook delivery. Returns the HTTP status the
   * gateway should see: 2xx stops retries, anything else asks for a retry.
   */
  async handleWebhook(
    gatewayId: GatewayId,
    headers: Headers,
    rawBody: string,
  ): Promise<{ status: number; outcome: string }> {
    const gateway = this.gateway(gatewayId);
    if (!gateway) return { status: 404, outcome: "gateway not configured" };
    let event: GatewayEvent;
    try {
      event = gateway.verifyWebhook(headers, rawBody, this.now());
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        this.log("warn", "Rejected webhook", { gateway: gatewayId, reason: error.message });
        return { status: 401, outcome: "invalid signature" };
      }
      throw error;
    }
    // One business can sell several apps; other brands' events are not ours.
    if (gateway.brandId && event.brandId && event.brandId !== gateway.brandId) {
      return { status: 200, outcome: "ignored: another brand" };
    }
    const attempt = await this.store.claimEvent(gateway.id, event.id, event.type, this.at());
    if (attempt === "processed") return { status: 200, outcome: "duplicate" };
    if (attempt === "busy") return { status: 503, outcome: "retry" };
    let outcome: string;
    try {
      outcome = await this.dispatch(gateway, event);
    } catch (error) {
      this.log("error", "Webhook processing failed; the gateway will retry", {
        gateway: gateway.id,
        event: event.id,
        type: event.type,
        error: error instanceof Error ? error.message : String(error),
      });
      await this.store.releaseEvent(gateway.id, event.id, attempt).catch(() => {
        // If the database is still unavailable, the lease will expire.
      });
      return { status: 500, outcome: "retry" };
    }
    await this.store.finishEvent(gateway.id, event.id, attempt, outcome, this.at());
    this.log("info", "Webhook processed", {
      gateway: gateway.id,
      event: event.id,
      type: event.type,
      outcome,
    });
    return { status: 200, outcome };
  }

  private async dispatch(gateway: PaymentGateway, event: GatewayEvent) {
    switch (event.type) {
      case "payment.succeeded": {
        const payment = event.paymentId ? await this.readPayment(gateway, event.paymentId) : null;
        return payment ? this.applyPayment(gateway, payment) : "ignored: unknown payment";
      }
      case "payment.failed":
      case "payment.cancelled":
        if (!event.paymentId) return "ignored: no payment";
        return this.markFailed(gateway, event.paymentId);
      case "refund.succeeded":
      case "dispute.lost":
      case "dispute.accepted":
        if (!event.paymentId) return "ignored: no payment";
        return this.applyReversal(gateway, event.paymentId, event.type, event.disputeId);
      default:
        if (event.type.startsWith("subscription.") && event.subscriptionId) {
          return this.syncSubscription(gateway, event.subscriptionId);
        }
        return `ignored: ${event.type}`;
    }
  }

  /** Reads a payment, or null when the gateway does not know it (another mode or account). */
  private async readPayment(gateway: PaymentGateway, paymentId: string) {
    return gateway.getPayment(paymentId).catch((error: unknown) => {
      if (error instanceof GatewayError && error.status === 404) return null;
      throw error;
    });
  }

  /** Finds which of this app's accounts a gateway payment belongs to. */
  private async owner(gateway: PaymentGateway, payment: GatewayPayment) {
    const checkout = payment.checkoutSessionId
      ? await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId)
      : null;
    // A test-mode checkout never becomes a live paid month, or the reverse.
    if (checkout)
      return checkout.live === gateway.live ? { userId: checkout.userId, checkout } : null;
    if (payment.subscriptionId) {
      const known = await this.store.getSubscription(gateway.id, payment.subscriptionId);
      if (known)
        return known.live === gateway.live ? { userId: known.userId, checkout: null } : null;
    }
    if (payment.metadata.app === this.app && payment.metadata.checkout_id) {
      const tagged = await this.store.getCheckout(payment.metadata.checkout_id);
      if (
        tagged &&
        tagged.gateway === gateway.id &&
        tagged.live === gateway.live &&
        tagged.userId === payment.metadata.user_id
      ) {
        return { userId: tagged.userId, checkout: tagged };
      }
    }
    return null;
  }

  /**
   * Grants one paid month from a payment read back from the gateway. Money is
   * checked against the catalog: USD only, the plan's exact monthly amount and
   * a monthly service period. Safe to call repeatedly for the same payment.
   */
  async applyPayment(gateway: PaymentGateway, payment: GatewayPayment): Promise<string> {
    if (payment.status !== "succeeded") return `ignored: payment ${payment.status}`;
    if (!payment.subscriptionId) return "ignored: not a subscription payment";
    if (payment.refundedCents >= payment.totalCents || payment.disputeLost) {
      return "ignored: payment already refunded or disputed";
    }
    const existing = await this.store.findPeriod(gateway.id, payment.paymentId);
    if (existing) {
      // A retry after a partial failure still links the subscription to its account.
      if (!(await this.store.getSubscription(gateway.id, existing.subscriptionId))) {
        await this.store.saveCustomer(
          existing.userId,
          gateway.id,
          gateway.live,
          existing.customerId,
        );
        const current = await gateway.getSubscription(existing.subscriptionId);
        await this.saveSubscriptionState(gateway, current, existing.userId, existing.planId);
      }
      await this.markCheckoutPaid(gateway, payment);
      return "duplicate payment";
    }
    const owner = await this.owner(gateway, payment);
    if (!owner) return "ignored: not this app's payment";
    const subscription = await gateway.getSubscription(payment.subscriptionId);
    const key = gateway.planKeyForProduct(subscription.productId);
    const plan = key ? this.plans.find((candidate) => candidate.key === key) : null;
    if (!plan) return "ignored: not this app's product";
    if (owner.checkout && owner.checkout.planId !== plan.id) return "ignored: plan does not match checkout";
    const reject = (reason: string) => {
      this.log("error", "Payment not applied", {
        gateway: gateway.id,
        payment: payment.paymentId,
        reason,
      });
      return `rejected: ${reason}`;
    };
    if (payment.currency !== CURRENCY) {
      return reject(`charged in ${payment.currency}, expected ${CURRENCY}`);
    }
    const preTax = payment.totalCents - payment.taxCents;
    if (preTax !== plan.priceCents && payment.totalCents !== plan.priceCents) {
      return reject(
        `amount ${payment.totalCents} (tax ${payment.taxCents}) does not match ${plan.priceCents}`,
      );
    }
    if (payment.chargeType && payment.chargeType !== "new" && payment.chargeType !== "renewal") {
      return reject(`unsupported ${payment.chargeType} charge`);
    }
    const service =
      payment.servicePeriods.find((item) => item.subscriptionId === payment.subscriptionId) ??
      (payment.chargeType !== "renewal" &&
      subscription.previousBillingDate &&
      subscription.nextBillingDate
        ? {
            startsAt: subscription.previousBillingDate,
            endsAt: subscription.nextBillingDate,
          }
        : null);
    if (!service) return reject("no service period");
    const days = (Date.parse(service.endsAt) - Date.parse(service.startsAt)) / DAY_MS;
    if (!(days >= 27 && days <= 32)) {
      return reject(`service period of ${days.toFixed(1)} days is not one month`);
    }
    const period: PaidPeriod = {
      gateway: gateway.id,
      live: gateway.live,
      paymentId: payment.paymentId,
      subscriptionId: payment.subscriptionId,
      customerId: payment.customerId,
      userId: owner.userId,
      planId: plan.id,
      amountCents: plan.priceCents,
      taxCents: payment.taxCents,
      currency: CURRENCY,
      startsAt: service.startsAt,
      endsAt: service.endsAt,
      paidAt: payment.createdAt,
      revokedAt: null,
      revokedReason: null,
    };
    let recorded: boolean;
    try {
      recorded = await this.store.recordPeriod(period);
    } catch (error) {
      if (error instanceof BillingConflict) {
        return reject(`${error.message}; refund the duplicate subscription`);
      }
      throw error;
    }
    await this.store.saveCustomer(owner.userId, gateway.id, gateway.live, payment.customerId);
    await this.saveSubscriptionState(gateway, subscription, owner.userId, plan.id);
    if (owner.checkout) {
      await this.store.setCheckoutStatus(owner.checkout.id, "paid", this.at());
    } else {
      await this.markCheckoutPaid(gateway, payment);
    }
    return recorded ? `recorded ${plan.id} until ${service.endsAt}` : "duplicate payment";
  }

  private async markCheckoutPaid(gateway: PaymentGateway, payment: GatewayPayment) {
    if (!payment.checkoutSessionId) return;
    const checkout = await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId);
    if (checkout && checkout.status !== "paid") {
      await this.store.setCheckoutStatus(checkout.id, "paid", this.at());
    }
  }

  private async markFailed(gateway: PaymentGateway, paymentId: string) {
    const payment = await this.readPayment(gateway, paymentId);
    if (!payment?.checkoutSessionId) return "ignored: no checkout";
    const checkout = await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId);
    if (!checkout) return "ignored: not this app's payment";
    if (checkout.status === "open" && payment.status !== "succeeded") {
      await this.store.setCheckoutStatus(checkout.id, "failed", this.at());
      return "checkout failed";
    }
    return "ignored: checkout already settled";
  }

  /** Full refunds and lost disputes end the paid month they paid for. */
  private async applyReversal(gateway: PaymentGateway, paymentId: string, type: string, disputeId?: string) {
    const period = await this.store.findPeriod(gateway.id, paymentId);
    if (!period) return "ignored: no paid period for this payment";
    if (period.revokedAt) return "already revoked";
    const payment = await this.readPayment(gateway, paymentId);
    if (!payment) return "ignored: unknown payment";
    const full = payment.refundedCents >= payment.totalCents;
    const disputeLost = payment.disputeLost || !!(disputeId && await gateway.isLostDispute?.(disputeId, paymentId));
    if (!full && !disputeLost) {
      return "partial refund; access kept";
    }
    const reason = disputeLost ? "dispute lost" : "refunded";
    const revoked = await this.store.revokePeriod(gateway.id, paymentId, reason, this.at());
    this.log("warn", "Paid period revoked", {
      gateway: gateway.id,
      payment: paymentId,
      type,
      reason,
    });
    return revoked ? `revoked: ${reason}` : "already revoked";
  }

  private async saveSubscriptionState(
    gateway: PaymentGateway,
    subscription: Awaited<ReturnType<PaymentGateway["getSubscription"]>>,
    userId: string,
    planId: string,
    syncedAt = this.at(),
  ) {
    if (subscription.status === "unknown") return;
    const record: SubscriptionRecord = {
      gateway: gateway.id,
      live: gateway.live,
      subscriptionId: subscription.subscriptionId,
      customerId: subscription.customerId,
      userId,
      planId,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      currentPeriodEnd: subscription.nextBillingDate,
      syncedAt,
    };
    await this.store.saveSubscription(record);
  }

  /** Mirrors the gateway's subscription state. Access still comes only from paid periods. */
  async syncSubscription(gateway: PaymentGateway, subscriptionId: string) {
    const subscription = await gateway.getSubscription(subscriptionId).catch((error: unknown) => {
      if (error instanceof GatewayError && error.status === 404) return null;
      throw error;
    });
    if (!subscription) return "ignored: unknown subscription";
    const key = gateway.planKeyForProduct(subscription.productId);
    const plan = key ? this.plans.find((candidate) => candidate.key === key) : null;
    if (!plan) return "ignored: not this app's product";
    const known = await this.store.getSubscription(gateway.id, subscriptionId);
    if (known && known.live !== gateway.live) return "ignored: other mode";
    let userId = known?.userId ?? null;
    if (!userId && subscription.metadata.app === this.app && subscription.metadata.checkout_id) {
      const checkout = await this.store.getCheckout(subscription.metadata.checkout_id);
      if (
        checkout &&
        checkout.gateway === gateway.id &&
        checkout.live === gateway.live &&
        checkout.userId === subscription.metadata.user_id
      ) {
        userId = checkout.userId;
      }
    }
    // The first payment links the subscription to its checkout and account.
    if (!userId) return "deferred: waiting for the first payment";
    if (subscription.customerId) await this.store.saveCustomer(userId, gateway.id, gateway.live, subscription.customerId);
    await this.saveSubscriptionState(gateway, subscription, userId, plan.id);
    return `subscription ${subscription.status}${subscription.cancelAtPeriodEnd ? " (cancels at period end)" : ""}`;
  }
}
