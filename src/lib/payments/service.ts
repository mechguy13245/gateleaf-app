import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { paymentAnalytics } from "./analytics";
import { CREDIT_PACKS, receiptedCreditPack } from "./catalog";
import { parseRouting, pickGateway, type Weights } from "./router";
import { WebhookSignatureError } from "./standard-webhooks";
import {
  BillingConflict,
  CURRENCY,
  GatewayError,
  needsExclusiveCheckout,
  type CreditPack,
  type BillingStore,
  type BillingUser,
  type CheckoutApproval,
  type CheckoutOffer,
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
  checkoutHost?: string;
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
  creditPackIds: string[];
  /** False while gateways run in test mode. No real money moves in test mode. */
  live: boolean;
  plans: PlanSummary[];
  creditBalance?: number;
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
  live: boolean;
  status: "paid" | "processing" | "open" | "failed" | "inactive" | "review";
  planId: string;
  planName: string;
  credits?: number;
  period: { startsAt: string; endsAt: string } | null;
};

/** Subscription states that already hold or are recovering a paid plan. */
const HOLDS_PLAN: readonly SubscriptionStatus[] = ["active", "on_hold", "past_due", "paused"];
const DAY_MS = 86_400_000;

const silent: BillingLog = () => {};

export class BillingService {
  readonly app: string;
  private readonly checkoutHost?: string;
  private readonly reconciled = new Map<string, number>();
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
    this.checkoutHost = options.checkoutHost;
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

  private offer(id: string) {
    return (
      this.plan(id) ??
      this.plans.find((plan) => plan.key === id) ??
      CREDIT_PACKS.find((pack) => pack.id === id) ??
      null
    );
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

  private approval(gateway: PaymentGateway): Promise<CheckoutApproval> {
    if (!this.checkoutHost || !gateway.live || !gateway.checkoutApproval)
      return Promise.resolve("approved");
    return gateway.checkoutApproval(this.checkoutHost);
  }

  private routedGateways() {
    return this.gateways.filter((gateway) => (this.weights.get(gateway.id) ?? 0) > 0);
  }

  private supportsOffer(gateway: PaymentGateway, offer: CheckoutOffer) {
    return Boolean(gateway.productId(offer)) && (gateway.canStartCheckout?.(offer) ?? true);
  }

  private creditPacksFor(gateways: readonly PaymentGateway[]) {
    return CREDIT_PACKS.filter((pack) =>
      gateways.some((gateway) => this.supportsOffer(gateway, pack)),
    ).map((pack) => pack.id);
  }

  get configuredCreditPackIds() {
    return this.creditPacksFor(this.routedGateways());
  }

  async canCheckout() {
    const gateways = this.routedGateways().filter((gateway) =>
      this.plans.every((plan) => gateway.productId(plan)),
    );
    return (await Promise.all(gateways.map((gateway) => this.approval(gateway)))).includes(
      "approved",
    );
  }

  private async gatewaysForOffer(plan: CheckoutOffer) {
    const configured = this.routedGateways().filter((gateway) => this.supportsOffer(gateway, plan));
    const approvals = await Promise.all(configured.map((gateway) => this.approval(gateway)));
    const eligible = configured.filter((_, i) => approvals[i] === "approved");
    if (eligible.length) return eligible;
    if (approvals.includes("unreachable")) {
      throw new BillingError(
        503,
        "gateway_unavailable",
        "We couldn’t reach the payment provider. Try again in a moment.",
      );
    }
    if (approvals.includes("under_review")) {
      throw new BillingError(
        503,
        "checkout_under_review",
        "Our payment provider is reviewing this site. You can still use the app while we finish setting up payments.",
      );
    }
    throw new BillingError(
      503,
      "checkout_unavailable",
      "Payments are temporarily unavailable. Contact billing support for help.",
    );
  }

  /** Let guests know when a live offer is blocked before sending them to sign-in. */
  async checkGuestCheckout(planId: string) {
    if (!this.live) return;
    const plan = this.offer(planId);
    if (!plan) throw new BillingError(400, "unknown_plan", "Choose a plan from pricing.");
    await this.gatewaysForOffer(plan);
  }

  /** Repair missed renewals, refunds and cancellations on a billing visit. */
  private async reconcile(userId: string) {
    const now = this.now().getTime();
    if ((this.reconciled.get(userId) ?? 0) > now) return;
    if (this.reconciled.size >= 1000) this.reconciled.clear();
    this.reconciled.set(userId, now + 60_000);
    try {
      const current = await this.store.activePeriod(userId, this.at(), this.live);
      const subscription = current
        ? await this.store.getSubscription(current.gateway, current.subscriptionId)
        : await this.store.latestSubscription(userId, this.live);
      if (!subscription) return;
      const provider = this.gateway(subscription.gateway);
      if (!provider) return;
      const id =
        current?.paymentId ??
        (HOLDS_PLAN.includes(subscription.status)
          ? await provider.latestPaymentId?.(subscription.subscriptionId)
          : null);
      if (id) {
        const payment = await provider.getPayment(id);
        if (
          payment.subscriptionId === subscription.subscriptionId &&
          payment.customerId === subscription.customerId
        ) {
          if (!current || payment.disputeLost || payment.refundedCents >= payment.totalCents) {
            await this.applyPayment(provider, payment);
          }
        }
      }
      if (now - Date.parse(subscription.syncedAt) >= 60_000) {
        await this.syncSubscription(provider, subscription.subscriptionId);
      }
    } catch {
      this.reconciled.delete(userId);
      this.log("warn", "Billing reconciliation deferred");
    }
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
    const configured = this.routedGateways();
    const approvals = await Promise.all(configured.map((gateway) => this.approval(gateway)));
    const approved = configured.filter((_, i) => approvals[i] === "approved");
    const base = {
      checkoutAvailable: approved.some((gateway) => this.plans.every((plan) => gateway.productId(plan))),
      creditPackIds: this.creditPacksFor(approved),
      live: this.live,
      plans,
    };
    if (!userId) {
      return { ...base, current: null, subscription: null, canManage: false };
    }
    // A browser may close before returning and the delivery may be delayed.
    const recent = await Promise.all([
      this.store.latestCheckout(userId, this.live),
      this.store.latestCheckout(userId, this.live, true),
    ]);
    for (const latest of recent) {
      if (!latest?.sessionId || latest.status !== "open") continue;
      await this.confirmCheckout(userId, latest.id).catch(() => {
        this.log("warn", "Checkout reconciliation deferred", { checkout: latest.id });
      });
    }
    await this.reconcile(userId);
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
      creditBalance: await this.store.creditBalance(userId, this.live),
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
      canManage:
        !!customer ||
        (!!gateway?.stopRenewal && !!subscription && HOLDS_PLAN.includes(subscription.status)),
    };
  }

  /** Starts hosted checkout for a subscription or a credit pack. */
  async startCheckout(input: {
    user: BillingUser;
    planId: string;
    analyticsVisitor?: string;
    returnUrl: (checkoutId: string) => string;
    cancelUrl: string;
  }): Promise<CheckoutLaunch & { checkoutId: string }> {
    const plan = this.offer(input.planId);
    if (!plan) {
      throw new BillingError(400, "unknown_plan", "Choose an available plan or credit pack.");
    }
    const at = this.at();
    const buyingCredits = "credits" in plan;
    let replacesPaymentId: string | undefined;
    if (buyingCredits) {
      const active = this.store.hasActivePlan
        ? await this.store.hasActivePlan(input.user.id, at, this.live)
        : Boolean(await this.store.activePeriod(input.user.id, at, this.live));
      if (!active) {
        throw new BillingError(
          403,
          "active_plan_required",
          "An active paid plan is required to buy credits.",
        );
      }
    } else {
      const [period, stored] = await Promise.all([
        this.store.hasActivePlan
          ? this.store.hasActivePlan(input.user.id, at, this.live)
          : this.store.activePeriod(input.user.id, at, this.live),
        this.store.latestSubscription(input.user.id, this.live),
      ]);
      let subscription = stored;
      const holder = subscription ? this.gateway(subscription.gateway) : null;
      if (!period && subscription && holder && HOLDS_PLAN.includes(subscription.status)) {
        // A missed cancellation must not lock the account out of a new plan.
        await this.syncSubscription(holder, subscription.subscriptionId);
        subscription = await this.store.latestSubscription(input.user.id, this.live);
      }
      const active = period && await this.store.activePeriod(input.user.id, at, this.live);
      if (active && active.planId !== plan.id && active.gateway === "dodo" &&
          this.gateway(active.gateway)?.cancelReplaced) {
        replacesPaymentId = active.paymentId;
      } else if (period || (subscription && HOLDS_PLAN.includes(subscription.status))) {
        throw new BillingError(
          409,
          "already_subscribed",
          "This plan is already active or awaiting resolution. Check billing for details.",
        );
      }
    }
    if (
      this.live &&
      this.checkoutHost &&
      new URL(input.cancelUrl).origin !== "https://" + this.checkoutHost
    ) {
      throw new BillingError(
        503,
        "checkout_unavailable",
        "Open billing on the official app domain.",
      );
    }
    // Both reads must complete before reserving or creating a checkout.
    const [eligible, prior] = await Promise.all([
      this.gatewaysForOffer(plan),
      this.store.latestCheckout(input.user.id, this.live, buyingCredits),
    ]);
    const gateway = pickGateway(replacesPaymentId ? eligible.filter(g => g.id === "dodo") : eligible, this.weights, this.random);
    const productId = gateway?.productId(plan);
    if (!gateway || !productId) {
      throw new BillingError(503, "checkout_unavailable", "Payments are temporarily unavailable.");
    }
    const record: CheckoutRecord = {
      replacesPaymentId,
      id: this.newId(),
      userId: input.user.id,
      planId: plan.id,
      gateway: gateway.id,
      live: gateway.live,
      sessionId: null,
      launch: null,
      paymentId: null,
      status: "open",
      createdAt: at,
      updatedAt: at,
    };
    const blocked = () => buyingCredits
      ? new BillingError(403, "active_plan_required", "An active paid plan is required to buy credits.")
      : new BillingError(409, "already_subscribed", "You already have a plan. Manage it from billing.");
    let previous = await this.store.reserveCheckout(record);
    if (!previous) throw blocked();

    if (previous.id !== record.id) {
      const age = this.now().getTime() - Date.parse(previous.updatedAt);
      // Give a simultaneous request a brief chance to share its hosted link.
      if (!previous.sessionId && age < 60_000) {
        for (let i = 0; i < 3 && !previous.sessionId && previous.status === "open"; i++) {
          await delay(150);
          previous = await this.store.getCheckout(previous.id) ?? previous;
        }
      }
      const provider = this.gateway(previous.gateway);
      if (previous.planId === plan.id && previous.sessionId && previous.launch?.url && provider && eligible.includes(provider) &&
          (this.weights.get(previous.gateway) ?? 0) > 0 && (age < DAY_MS || previous.gateway === "whop")) {
        const outcome = await this.confirmCheckout(input.user.id, previous.id, true).catch(() => null);
        const expired = outcome?.status === "open" && previous.gateway === "kelviq" &&
          await provider.expireCheckout?.(previous.sessionId).catch(() => false);
        if (expired) {
          await this.store.setCheckoutStatus(previous.id, "failed", this.at());
          previous = { ...previous, status: "failed" };
        } else if (outcome?.status === "open") return { ...previous.launch, checkoutId: previous.id };
        if (outcome?.status === "review") {
          throw new BillingError(409, "payment_processing", "A previous credit purchase needs review. Contact billing support before trying again.");
        }
        if (outcome?.status === "processing") {
          throw new BillingError(409, "payment_processing", "Your payment is being confirmed. Check billing for an update.");
        }
      }
      if ((needsExclusiveCheckout(record.gateway) || needsExclusiveCheckout(previous.gateway)) && previous.status === "open") {
        if (!previous.sessionId && age >= 60_000) {
          await this.store.abandonCheckout(previous.id, this.at());
        } else if (previous.sessionId && await provider?.expireCheckout?.(previous.sessionId).catch(() => false)) {
          await this.store.setCheckoutStatus(previous.id, "failed", this.at());
        } else {
          throw new BillingError(409, "checkout_in_progress", "Finish your open checkout before choosing another offer.");
        }
      }
      if ((await this.store.reserveCheckout(record, true))?.id !== record.id) throw blocked();
    }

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
        ...(replacesPaymentId ? { replaces_payment: replacesPaymentId } : {}),
        ...(input.analyticsVisitor && gateway.live ? { analytics_visitor: input.analyticsVisitor } : {}),
      },
    };
    let session: CheckoutLaunch & { sessionId: string };
    try {
      session = await gateway.createCheckout(request);
    } catch (error) {
      await this.store.abandonCheckout(record.id, this.at());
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
    const launch = {
      url: session.url,
      ...(session.razorpay ? { razorpay: session.razorpay } : {}),
    };
    if (!(await this.store.setCheckoutSession(record.id, session.sessionId, launch, this.at())))
      throw new BillingError(502, "checkout_failed", "Checkout could not start. Try again shortly.");
    // An older link must never prevent the new session. Only close it locally
    // after the provider confirms that no payment began. A payment already in
    // flight remains eligible for normal webhook reconciliation.
    const old = previous.id === record.id ? prior : previous;
    if (old?.status === "open" && old.id !== record.id) {
      const provider = this.gateway(old.gateway);
      if (!old.sessionId && this.now().getTime() - Date.parse(old.updatedAt) >= 60_000) {
        await this.store.abandonCheckout(old.id, this.at()).catch(() => {});
      } else if (old.sessionId && provider?.expireCheckout) {
        const expired = await provider.expireCheckout(old.sessionId).catch(() => false);
        if (expired) await this.store.setCheckoutStatus(old.id, "failed", this.at()).catch(() => {});
      }
    }
    this.log("info", "Checkout started", {
      gateway: gateway.id,
      checkout: record.id,
      plan: plan.id,
      live: gateway.live,
    });
    return { checkoutId: record.id, ...launch };
  }

  /**
   * Called by the return page. Reads the checkout back from the gateway and
   * applies a succeeded payment, so access does not wait for the webhook.
   */
  async confirmCheckout(
    userId: string,
    checkoutId: string,
    force = false,
  ): Promise<CheckoutOutcome> {
    let checkout = await this.store.getCheckout(checkoutId);
    if (!checkout || checkout.userId !== userId || checkout.live !== this.live) {
      throw new BillingError(404, "checkout_not_found", "This checkout was not found.");
    }
    const plan = this.offer(checkout.planId) ?? receiptedCreditPack(checkout.planId);
    const gateway = this.gateway(checkout.gateway);
    const last = this.confirmedAt.get(checkoutId);
    const due = force || last === undefined || this.now().getTime() - last >= 1_500;
    let status: CheckoutOutcome["status"] = checkout.status;
    if (status !== "paid" && checkout.sessionId && gateway && due) {
      this.confirmedAt.set(checkoutId, this.now().getTime());
      if (this.confirmedAt.size > 1_000) this.confirmedAt.clear();
      const paymentId = await gateway.checkoutPaymentId(checkout.sessionId);
      if (paymentId) {
        const payment = await gateway.getPayment(paymentId, checkout.sessionId);
        if (payment.checkoutSessionId !== checkout.sessionId) {
          throw new GatewayError("Payment does not belong to this checkout.", 502);
        }
        status = "processing";
        if (payment.status === "succeeded") {
          const result = await this.applyPayment(gateway, payment);
          if (payment.disputeLost || payment.refundedCents >= payment.totalCents)
            status = "inactive";
          else if (plan && "credits" in plan && result.startsWith("rejected:")) {
            this.log("warn", "Credit payment needs review", { gateway: gateway.id, checkout: checkout.id, reason: result });
            status = "review";
            this.confirmedAt.delete(checkoutId);
          }
        } else if (payment.status === "failed" || payment.status === "cancelled") {
          await this.store.setCheckoutStatus(checkoutId, "failed", this.at());
          this.captureFailure(gateway, payment, checkout);
          status = "failed";
        }
        checkout = (await this.store.getCheckout(checkoutId)) ?? checkout;
      }
    }
    let period: PaidPeriod | null = null;
    let credits: number | undefined;
    if (checkout.status === "paid" && plan && "credits" in plan) {
      const grant = checkout.paymentId
        ? await this.store.findCredits(checkout.gateway, checkout.paymentId)
        : null;
      status =
        grant &&
        !grant.revokedAt &&
        grant.userId === userId &&
        grant.live === this.live &&
        grant.checkoutId === checkout.id
          ? "paid"
          : "inactive";
      if (status === "paid") credits = grant!.credits;
    } else if (checkout.status === "paid") {
      // A different purchase by the same user cannot validate an old receipt.
      period = checkout.paymentId
        ? await this.store.findPeriod(checkout.gateway, checkout.paymentId)
        : null;
      const now = this.now().getTime();
      status =
        !period ||
        period.revokedAt ||
        period.userId !== userId ||
        period.live !== this.live ||
        period.planId !== checkout.planId ||
        Date.parse(period.endsAt) <= now
          ? "inactive"
          : Date.parse(period.startsAt) > now
            ? "processing"
            : "paid";
    }
    return {
      checkoutId,
      live: this.live,
      status,
      planId: checkout.planId,
      ...(credits ? { credits } : {}),
      planName: plan?.name ?? checkout.planId,
      period:
        status === "paid" && period ? { startsAt: period.startsAt, endsAt: period.endsAt } : null,
    };
  }

  /** A link to the gateway's hosted portal to cancel, change card or see invoices. */
  async portal(userId: string, returnUrl: string) {
    const subscription = await this.managedSubscription(userId);
    const gateway = subscription
      ? this.gateway(subscription.gateway)
      : (this.gateways.find((candidate) => candidate.live === this.live && candidate.portalUrl) ??
        null);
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
    const current =
      period && (await this.store.getSubscription(period.gateway, period.subscriptionId));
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
      throw new BillingError(
        404,
        "no_billing_account",
        "There is no renewable plan for this sign-in.",
      );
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
      case "checkout.completed": {
        if (!event.checkoutSessionId) return "ignored: no checkout session";
        const checkout = await this.store.findCheckoutBySession(gateway.id, event.checkoutSessionId);
        if (!checkout || checkout.live !== gateway.live) return "ignored: not this app's checkout";
        const paymentId = await gateway.checkoutPaymentId(event.checkoutSessionId);
        if (!paymentId) throw new GatewayError("Checkout order is not confirmed yet.", 502);
        const payment = await gateway.getPayment(paymentId, event.checkoutSessionId);
        if (payment.checkoutSessionId !== event.checkoutSessionId || payment.status !== "succeeded")
          throw new GatewayError("Checkout payment is not confirmed yet.", 502);
        return this.applyPayment(gateway, payment);
      }
      case "payment.succeeded": {
        if (!event.paymentId) throw new GatewayError("Success event lacks a payment ID.", 502);
        const payment = await gateway.getPayment(event.paymentId);
        if (payment.status !== "succeeded")
          throw new GatewayError("Payment is not confirmed yet.", 502);
        return this.applyPayment(gateway, payment);
      }
      case "payment.failed":
      case "payment.cancelled":
        if (!event.paymentId) return "ignored: no payment";
        return this.markFailed(gateway, event.paymentId);
      case "refund.succeeded":
      case "dispute.lost":
      case "dispute.accepted":
        if (!event.paymentId) return "ignored: no payment";
        return this.applyReversal(
          gateway,
          event.paymentId,
          event.type,
          event.disputeId,
          event.refundId,
        );
      default:
        if (event.type.startsWith("subscription.") && event.subscriptionId) {
          return this.syncSubscription(gateway, event.subscriptionId);
        }
        return `ignored: ${event.type}`;
    }
  }

  /** Finds which of this app's accounts a gateway payment belongs to. */
  private async owner(gateway: PaymentGateway, payment: GatewayPayment) {
    const checkout = payment.checkoutSessionId
      ? await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId)
      : null;
    // A test-mode checkout never becomes a live paid month, or the reverse.
    if (payment.metadata.app && payment.metadata.app !== this.app) return null;
    if (checkout) {
      if (payment.metadata.checkout_id && payment.metadata.checkout_id !== checkout.id) return null;
      if (payment.metadata.user_id && payment.metadata.user_id !== checkout.userId) return null;
      if (gateway.id === "whop" && payment.chargeType === "new" &&
          checkout.paymentId && checkout.paymentId !== payment.paymentId) return null;
      return checkout.live === gateway.live ? { userId: checkout.userId, checkout } : null;
    }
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
        (!tagged.sessionId ||
          !payment.checkoutSessionId ||
          tagged.sessionId === payment.checkoutSessionId) &&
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
    if (!payment.subscriptionId) {
      const owner = await this.owner(gateway, payment);
      const checkout = owner?.checkout;
      const pack = checkout && receiptedCreditPack(checkout.planId);
      if (!checkout || !pack || !gateway.productId(pack))
        return "ignored: not this app's credit payment";
      return this.applyCreditPayment(gateway, payment, checkout, pack);
    }
    if ((payment.totalCents > 0 && payment.refundedCents >= payment.totalCents) || payment.disputeLost) {
      await this.reverseVerified(gateway, payment, payment.disputeLost);
      return "ignored: payment already refunded or disputed";
    }
    const existing = await this.store.findPeriod(gateway.id, payment.paymentId);
    if (existing) {
      if (
        existing.live !== gateway.live ||
        existing.subscriptionId !== payment.subscriptionId ||
        existing.customerId !== payment.customerId ||
        existing.revokedAt
      )
        return "ignored: inconsistent or reversed payment";
      // A retry after a partial failure still links the subscription to its account.
      if (!(await this.store.getSubscription(gateway.id, existing.subscriptionId))) {
        await this.store.saveCustomer(
          existing.userId,
          gateway.id,
          gateway.live,
          existing.customerId,
        );
        const syncedAt = this.at();
        const current = await gateway.getSubscription(existing.subscriptionId);
        await this.saveSubscriptionState(
          gateway,
          current,
          existing.userId,
          existing.planId,
          syncedAt,
        );
      }
      await this.finishSwitch(gateway, payment, existing);
      await this.markCheckoutPaid(gateway, payment);
      return "duplicate payment";
    }
    const owner = await this.owner(gateway, payment);
    if (!owner) return "ignored: not this app's payment";
    const syncedAt = this.at();
    const subscription = await gateway.getSubscription(payment.subscriptionId);
    const linked = await this.store.getSubscription(gateway.id, payment.subscriptionId);
    if (
      !payment.customerId ||
      subscription.customerId !== payment.customerId ||
      (linked && (linked.userId !== owner.userId || linked.live !== gateway.live)) ||
      (subscription.metadata.app && subscription.metadata.app !== this.app) ||
      (subscription.metadata.user_id && subscription.metadata.user_id !== owner.userId)
    ) {
      return "rejected: inconsistent payment owner";
    }
    const key = gateway.planKeyForProduct(subscription.productId);
    const plan = key ? this.plans.find((candidate) => candidate.key === key) : null;
    if (!plan) return "ignored: not this app's product";
    if (owner.checkout && owner.checkout.planId !== plan.id)
      return "ignored: plan does not match checkout";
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
    if (!payment.settlementCurrency)
      throw new GatewayError("Settlement currency not yet confirmed.", 502);
    if (payment.settlementCurrency !== CURRENCY) return reject("USD settlement not confirmed");
    const preTax = payment.totalCents - payment.taxCents;
    if (preTax !== plan.priceCents) {
      return reject(
        `amount ${payment.totalCents} (tax ${payment.taxCents}) does not match ${plan.priceCents}`,
      );
    }
    if (payment.chargeType && payment.chargeType !== "new" && payment.chargeType !== "renewal") {
      return reject(`unsupported ${payment.chargeType} charge`);
    }
    const service = payment.servicePeriods.find(
      (item) => item.subscriptionId === payment.subscriptionId,
    );
    if (!service) throw new GatewayError("The payment has no confirmed service period yet.", 502);
    const days = (Date.parse(service.endsAt) - Date.parse(service.startsAt)) / DAY_MS;
    if (!(days >= 27 && days <= 32)) {
      return reject(`service period of ${days.toFixed(1)} days is not one month`);
    }
    const replacesPaymentId = gateway.cancelReplaced && owner.checkout &&
      owner.checkout.sessionId === payment.checkoutSessionId && payment.chargeType === "new"
      ? payment.metadata.replaces_payment : undefined;
    const period: PaidPeriod = {
      replacesPaymentId,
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
        return reject(error.message);
      }
      throw error;
    }
    await this.store.saveCustomer(owner.userId, gateway.id, gateway.live, payment.customerId);
    await this.saveSubscriptionState(gateway, subscription, owner.userId, plan.id, syncedAt);
    await this.finishSwitch(gateway, payment, period);
    if (owner.checkout && payment.chargeType !== "renewal") {
      await this.store.setCheckoutStatus(owner.checkout.id, "paid", this.at(), payment.paymentId);
      if (owner.checkout.sessionId === payment.checkoutSessionId && payment.checkoutSessionId)
        await gateway.closePaidCheckout?.(payment.checkoutSessionId);
    } else {
      await this.markCheckoutPaid(gateway, payment);
    }
    if (recorded && owner.checkout) {
      paymentAnalytics({
        event: "payment confirmed", app: this.app, gateway, payment,
        checkout: owner.checkout, offer: plan.key,
      });
    }
    return recorded ? `recorded ${plan.id} until ${service.endsAt}` : "duplicate payment";
  }

  private async applyCreditPayment(
    gateway: PaymentGateway,
    payment: GatewayPayment,
    checkout: CheckoutRecord,
    pack: CreditPack,
  ) {
    if (
      !checkout.sessionId ||
      checkout.sessionId !== payment.checkoutSessionId ||
      checkout.id !== payment.metadata.checkout_id ||
      checkout.userId !== payment.metadata.user_id ||
      payment.metadata.app !== this.app ||
      payment.metadata.plan_id !== pack.id
    )
      return "rejected: credit payment does not match checkout";
    if (payment.disputeLost || (payment.totalCents > 0 && payment.refundedCents >= payment.totalCents)) {
      return this.reverseVerified(gateway, payment, payment.disputeLost);
    }
    if (!payment.settlementCurrency || !payment.products)
      throw new GatewayError("The payment provider has not confirmed the credit purchase details yet.", 502);
    const [item] = payment.products;
    if (
      payment.currency !== CURRENCY ||
      payment.settlementCurrency !== CURRENCY ||
      payment.totalCents - payment.taxCents !== pack.priceCents ||
      payment.products.length !== 1 ||
      item?.productId !== gateway.productId(pack) ||
      item?.quantity !== 1
    )
      return "rejected: credit purchase product or USD amount mismatch";
    let recorded: boolean;
    try {
      recorded = await this.store.recordCredits({
        gateway: gateway.id,
        paymentId: payment.paymentId,
        checkoutId: checkout.id,
        userId: checkout.userId,
        live: gateway.live,
        credits: pack.credits,
        paidAt: payment.createdAt,
        revokedAt: null,
      });
    } catch (error) {
      if (error instanceof BillingConflict) return `rejected: ${error.message}`;
      throw error;
    }
    const grant = await this.store.findCredits(gateway.id, payment.paymentId);
    if (grant?.checkoutId !== checkout.id) return "rejected: credit checkout already paid";
    await this.store.saveCustomer(checkout.userId, gateway.id, gateway.live, payment.customerId);
    await this.markCheckoutPaid(gateway, payment);
    if (recorded) {
      paymentAnalytics({
        event: "payment confirmed", app: this.app, gateway, payment, checkout, offer: pack.id,
      });
    }
    return recorded ? `recorded ${pack.credits} credits` : "duplicate payment";
  }

  // Retry after a lost provider response without granting another paid month.
  private async finishSwitch(gateway: PaymentGateway, payment: GatewayPayment, paid: PaidPeriod) {
    const id = payment.metadata.replaces_payment;
    if (!id || !gateway.cancelReplaced || payment.chargeType !== "new") return;
    const old = await this.store.findPeriod(gateway.id, id);
    if (!old || old.userId !== paid.userId || old.live !== paid.live ||
        old.subscriptionId === paid.subscriptionId || old.revokedReason !== "switched:" + paid.paymentId) return;
    const prior = await this.store.getSubscription(gateway.id, old.subscriptionId);
    if (prior?.status === "cancelled") return;
    const syncedAt = this.at();
    const cancelled = await gateway.cancelReplaced(old.subscriptionId);
    await this.saveSubscriptionState(gateway, cancelled, old.userId, old.planId, syncedAt);
  }

  private async markCheckoutPaid(gateway: PaymentGateway, payment: GatewayPayment) {
    if (!payment.checkoutSessionId) return;
    const checkout = await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId);
    if (!checkout) return;
    if (checkout.status !== "paid") {
      await this.store.setCheckoutStatus(checkout.id, "paid", this.at(), payment.paymentId);
    }
    await gateway.closePaidCheckout?.(payment.checkoutSessionId);
  }

  private captureFailure(gateway: PaymentGateway, payment: GatewayPayment, checkout: CheckoutRecord) {
    const offer = this.offer(checkout.planId) ?? receiptedCreditPack(checkout.planId);
    if (!offer) return;
    paymentAnalytics({
      event: "payment failed", app: this.app, gateway, payment, checkout,
      offer: "credits" in offer ? offer.id : offer.key,
    });
  }

  private async markFailed(gateway: PaymentGateway, paymentId: string) {
    const payment = await gateway.getPayment(paymentId);
    if (!payment?.checkoutSessionId) return "ignored: no checkout";
    const checkout = await this.store.findCheckoutBySession(gateway.id, payment.checkoutSessionId);
    if (!checkout || checkout.live !== gateway.live) return "ignored: not this app's payment";
    if (payment.status === "processing" || payment.status === "other")
      throw new GatewayError("Failure not confirmed.", 502);
    if (
      checkout.status === "open" &&
      (payment.status === "failed" || payment.status === "cancelled")
    ) {
      const current = await gateway.checkoutPaymentId(payment.checkoutSessionId);
      if (current && current !== paymentId) return "ignored: superseded payment attempt";
      await this.store.setCheckoutStatus(checkout.id, "failed", this.at());
      this.captureFailure(gateway, payment, checkout);
      return "checkout failed";
    }
    return "ignored: checkout already settled";
  }

  /** Full refunds and lost disputes end the paid month they paid for. */
  private async applyReversal(
    gateway: PaymentGateway,
    paymentId: string,
    type: string,
    disputeId?: string,
    refundId?: string,
  ) {
    const payment = await gateway.getPayment(paymentId);
    const lost =
      payment.disputeLost || !!(disputeId && (await gateway.isLostDispute?.(disputeId, paymentId)));
    if (!lost && payment.refundedCents < payment.totalCents) {
      if (
        type !== "refund.succeeded" ||
        !payment.refundedCents ||
        (refundId && payment.refundIds && !payment.refundIds.includes(refundId))
      ) {
        throw new GatewayError("Reversal is not visible at the gateway yet.", 502);
      }
      return "partial refund; access kept";
    }
    return this.reverseVerified(gateway, payment, lost);
  }

  private async reverseVerified(gateway: PaymentGateway, payment: GatewayPayment, lost: boolean) {
    const period = await this.store.findPeriod(gateway.id, payment.paymentId);
    const grant = period ?? await this.store.findCredits(gateway.id, payment.paymentId);
    if (grant ? grant.live !== gateway.live : !(await this.owner(gateway, payment))) {
      return "ignored: not this app's payment";
    }
    if (period?.revokedAt) return "already revoked";
    const reason = lost ? "dispute lost" : "refunded";
    // A reversal may arrive before the success worker commits its grant.
    const revoked = await this.store.revokePeriod(gateway.id, payment.paymentId, reason, this.at());
    if (!period && payment.checkoutSessionId) {
      const checkout = await this.store.findCheckoutBySession(
        gateway.id,
        payment.checkoutSessionId,
      );
      if (checkout && checkout.live === gateway.live) {
        await this.store.setCheckoutStatus(checkout.id, "paid", this.at(), payment.paymentId);
      }
    }
    return revoked ? `revoked: ${reason}` : "reversal recorded";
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
    const syncedAt = this.at();
    const subscription = await gateway.getSubscription(subscriptionId);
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
        checkout.planId === plan.id &&
        checkout.userId === subscription.metadata.user_id
      ) {
        userId = checkout.userId;
      }
    }
    // The first payment links the subscription to its checkout and account.
    if (!userId) return "deferred: waiting for the first payment";
    if (subscription.customerId)
      await this.store.saveCustomer(userId, gateway.id, gateway.live, subscription.customerId);
    await this.saveSubscriptionState(gateway, subscription, userId, plan.id, syncedAt);
    return `subscription ${subscription.status}${subscription.cancelAtPeriodEnd ? " (cancels at period end)" : ""}`;
  }
}
