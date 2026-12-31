// Shared payments core. This folder is identical in VidLash, Gateleaf and
// Siftwake; see README.md before changing any file here.

/** Gateways this core can route a new checkout to. */
export const GATEWAY_IDS = ["dodo", "razorpay", "cashfree", "kelviq", "whop"] as const;
export type GatewayId = (typeof GATEWAY_IDS)[number];

/** These hosted checkouts may still be payable when the buyer switches offers. */
export function needsExclusiveCheckout(gateway: GatewayId) {
  return gateway === "kelviq" || gateway === "whop";
}

/** A failed delivery may retry immediately. A crashed worker's claim expires. */
export const WEBHOOK_CLAIM_MS = 5 * 60_000;
export type WebhookClaim = number | "busy" | "processed";

/** The three monthly plans every app sells. */
export type PlanKey = "starter" | "business" | "enterprise";
export const PLAN_KEYS: readonly PlanKey[] = ["starter", "business", "enterprise"];

/** Every plan bills monthly in US dollars. Customers are never charged in another currency. */
export const CURRENCY = "USD" as const;

export type Plan = {
  /** The app's own stable plan ID, stored with checkouts and paid periods. */
  id: string;
  /** Shared catalog key; selects the gateway product for the plan. */
  key: PlanKey;
  name: string;
  /** Monthly price in US cents, before any tax the gateway adds. */
  priceCents: number;
};

export type CreditPack = {
  id: string;
  name: string;
  /** Amount charged in USD cents before tax. */
  priceCents: number;
  credits: number;
};
export type CheckoutOffer = Plan | CreditPack;

export type CreditGrant = {
  gateway: GatewayId;
  paymentId: string;
  checkoutId: string;
  userId: string;
  live: boolean;
  credits: number;
  paidAt: string;
  revokedAt: string | null;
};

export function isCreditOffer(id: string) {
  return id.startsWith("credit-");
}

/** The signed-in person paying. `id` is the app's own account ID. */
export type BillingUser = {
  id: string;
  email?: string | null;
};

export type CheckoutStatus = "open" | "paid" | "failed";

export type CheckoutRecord = {
  replacesPaymentId?: string;
  /** Our ID. It is sent to the gateway as metadata and used in the return URL. */
  id: string;
  userId: string;
  planId: string;
  gateway: GatewayId;
  /** True for real-money checkouts. Test-mode rows never grant live access. */
  live: boolean;
  /** The gateway's checkout session ID, set once the session exists. */
  sessionId: string | null;
  launch: CheckoutLaunch | null;
  paymentId: string | null;
  status: CheckoutStatus;
  createdAt: string;
  updatedAt: string;
};

/** One verified, paid month. Access is granted only from these rows. */
export type PaidPeriod = {
  replacesPaymentId?: string;
  gateway: GatewayId;
  live: boolean;
  paymentId: string;
  subscriptionId: string;
  customerId: string;
  userId: string;
  planId: string;
  /** The plan amount in US cents, excluding tax. */
  amountCents: number;
  taxCents: number;
  currency: typeof CURRENCY;
  startsAt: string;
  endsAt: string;
  paidAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
};

export type SubscriptionStatus =
  "pending" | "active" | "on_hold" | "past_due" | "paused" | "cancelled" | "expired" | "failed";

export type SubscriptionRecord = {
  gateway: GatewayId;
  live: boolean;
  subscriptionId: string;
  customerId: string;
  userId: string;
  planId: string;
  status: SubscriptionStatus;
  /** The customer cancelled; access continues until the paid period ends. */
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  /** When this state was read from the gateway. Older reads never overwrite newer ones. */
  syncedAt: string;
};

export type GatewayCheckoutInput = {
  checkoutId: string;
  plan: CheckoutOffer;
  productId: string;
  user: BillingUser;
  /** A returning customer's gateway customer ID, when one is known. */
  customerId: string | null;
  returnUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
};

export type CheckoutLaunch = {
  url: string;
  razorpay?: {
    keyId: string;
    subscriptionId: string;
    appName: string;
    email?: string;
  };
};

export type ChargeType = "new" | "renewal" | "plan_change" | "on_demand";

/** A payment as read back from the gateway API. Webhook bodies are never trusted for money. */
export type GatewayPayment = {
  paymentId: string;
  status: "succeeded" | "processing" | "failed" | "cancelled" | "other";
  checkoutSessionId: string | null;
  subscriptionId: string | null;
  customerId: string;
  currency: string;
  settlementCurrency: string | null;
  totalCents: number;
  taxCents: number;
  chargeType: ChargeType | null;
  servicePeriods: {
    subscriptionId: string;
    startsAt: string;
    endsAt: string;
  }[];
  metadata: Record<string, string>;
  /** Sum of succeeded refunds, in the payment currency's smallest unit. */
  refundedCents: number;
  refundIds?: string[];
  products?: { productId: string; quantity: number }[];
  /** A dispute was lost or accepted. */
  disputeLost: boolean;
  createdAt: string;
};

export type GatewaySubscription = {
  subscriptionId: string;
  customerId: string;
  productId: string;
  status: SubscriptionStatus | "unknown";
  cancelAtPeriodEnd: boolean;
  nextBillingDate: string | null;
  previousBillingDate: string | null;
  metadata: Record<string, string>;
};

/** A verified webhook delivery, reduced to the IDs the service needs. */
export type GatewayEvent = {
  /** Stable identifier used to deduplicate retries. */
  id: string;
  type: string;
  occurredAt: string;
  paymentId: string | null;
  checkoutSessionId?: string;
  disputeId?: string;
  refundId?: string;
  subscriptionId: string | null;
  brandId: string | null;
};

export type CheckoutApproval = "approved" | "under_review" | "not_approved" | "unreachable";

export interface PaymentGateway {
  readonly id: GatewayId;
  /** True when this gateway charges real money. */
  readonly live: boolean;
  /** The gateway product for a plan, or null when the plan is not set up. */
  productId(plan: CheckoutOffer): string | null;
  /** The plan key a gateway product belongs to, or null for a product another app sells. */
  planKeyForProduct(productId: string): PlanKey | null;
  canStartCheckout?(offer: CheckoutOffer): boolean;
  createCheckout(input: GatewayCheckoutInput): Promise<CheckoutLaunch & { sessionId: string }>;
  /** The payment created by a checkout session, or null while the customer is still paying. */
  checkoutPaymentId(sessionId: string): Promise<string | null>;
  /** Prevent new attempts through a hosted link. True only if no payment has started. */
  expireCheckout?(sessionId: string): Promise<boolean>;
  /** Retire a reusable hosted link after the app records a verified purchase. */
  closePaidCheckout?(sessionId: string): Promise<void>;
  checkoutApproval?(host: string): Promise<CheckoutApproval>;
  latestPaymentId?(subscriptionId: string): Promise<string | null>;
  getPayment(paymentId: string, checkoutSessionId?: string): Promise<GatewayPayment>;
  getSubscription(subscriptionId: string): Promise<GatewaySubscription>;
  /** A short-lived link to the gateway's hosted billing portal. */
  portalUrl?(customerId: string, returnUrl: string): Promise<string>;
  /** Stop future charges when there is no hosted customer portal. */
  cancelReplaced?(subscriptionId: string): Promise<GatewaySubscription>;
  stopRenewal?(subscriptionId: string): Promise<GatewaySubscription>;
  isLostDispute?(disputeId: string, paymentId: string): Promise<boolean>;
  /** Verifies a webhook signature and parses the delivery. Throws WebhookSignatureError. */
  verifyWebhook(headers: Headers, rawBody: string, now?: Date): GatewayEvent;
  /** Events this app's endpoint should receive from the gateway. */
  readonly webhookEvents: readonly string[];
  /** The gateway brand for this app, when the business sells several apps. */
  readonly brandId: string | null;
}

/** A gateway API call failed. `status` is the HTTP status to report upstream. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

/** Thrown when a second subscription would overlap an active paid period. */
export class BillingConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BillingConflict";
  }
}

export interface BillingStore {
  /** Reuse an open checkout for the same offer or reserve a new one, atomically with the plan check. */
  reserveCheckout(record: CheckoutRecord, fresh?: boolean): Promise<CheckoutRecord | null>;
  latestCheckout(userId: string, live: boolean, credits?: boolean): Promise<CheckoutRecord | null>;
  setCheckoutSession(
    id: string,
    sessionId: string,
    launch: CheckoutLaunch,
    at: string,
  ): Promise<boolean>;
  /** Abandon an unpublished attempt only if a concurrent writer has not published it. */
  abandonCheckout(id: string, at: string): Promise<void>;
  setCheckoutStatus(
    id: string,
    status: CheckoutStatus,
    at: string,
    paymentId?: string,
  ): Promise<void>;
  getCheckout(id: string): Promise<CheckoutRecord | null>;
  findCheckoutBySession(gateway: GatewayId, sessionId: string): Promise<CheckoutRecord | null>;
  /**
   * Records a paid month once per gateway payment. Returns false when the
   * payment was already recorded. Throws BillingConflict when the period
   * overlaps an existing paid month or a reversal has already arrived.
   */
  recordPeriod(period: PaidPeriod): Promise<boolean>;
  /** Revokes a recorded period. Returns the period when this call revoked it. */
  revokePeriod(
    gateway: GatewayId,
    paymentId: string,
    reason: string,
    at: string,
  ): Promise<PaidPeriod | null>;
  recordCredits(grant: CreditGrant): Promise<boolean>;
  findCredits(gateway: GatewayId, paymentId: string): Promise<CreditGrant | null>;
  creditBalance(userId: string, live: boolean): Promise<number>;
  findPeriod(gateway: GatewayId, paymentId: string): Promise<PaidPeriod | null>;
  /** Whether the app recognizes an active plan for checkout. Defaults to a provider-funded period. */
  hasActivePlan?(userId: string, at: string, live: boolean): Promise<boolean>;
  /** The unrevoked period of this mode covering `at`, latest end first. */
  activePeriod(userId: string, at: string, live: boolean): Promise<PaidPeriod | null>;
  /** Saves gateway state unless a newer read is already stored. */
  saveSubscription(record: SubscriptionRecord): Promise<void>;
  getSubscription(gateway: GatewayId, subscriptionId: string): Promise<SubscriptionRecord | null>;
  /** The user's most relevant subscription of this mode: live states first, then newest. */
  latestSubscription(userId: string, live: boolean): Promise<SubscriptionRecord | null>;
  getCustomer(userId: string, gateway: GatewayId, live: boolean): Promise<string | null>;
  saveCustomer(
    userId: string,
    gateway: GatewayId,
    live: boolean,
    customerId: string,
  ): Promise<void>;
  /** Claims a delivery and returns the attempt number for guarded completion. */
  claimEvent(gateway: GatewayId, eventId: string, type: string, at: string): Promise<WebhookClaim>;
  releaseEvent(gateway: GatewayId, eventId: string, attempt: number): Promise<void>;
  finishEvent(
    gateway: GatewayId,
    eventId: string,
    attempt: number,
    outcome: string,
    at: string,
  ): Promise<void>;
}
