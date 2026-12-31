import {
  BillingConflict,
  isCreditOffer,
  needsExclusiveCheckout,
  type CreditGrant,
  WEBHOOK_CLAIM_MS,
  type WebhookClaim,
  type BillingStore,
  type CheckoutRecord,
  type CheckoutLaunch,
  type CheckoutStatus,
  type GatewayId,
  type PaidPeriod,
  type SubscriptionRecord,
} from "./types";

/** App-specific effects that must happen together with a period change, such as granting credits. */
export type PeriodHooks = {
  creditsChanged?(grant: CreditGrant, delta: number): Promise<void> | void;
  periodRecorded?(period: PaidPeriod): Promise<void> | void;
  periodRevoked?(period: PaidPeriod): Promise<void> | void;
};

const HOLDS_PLAN = new Set(["active", "on_hold", "past_due", "paused"]);

/**
 * In-process store for tests and local runs without a billing database. It
 * keeps the same rules as the Postgres store. Data is lost on restart, so it
 * is never used on a hosted deployment.
 */
export class MemoryBillingStore implements BillingStore {
  readonly checkouts = new Map<string, CheckoutRecord>();
  private readonly grants = new Map<string, CreditGrant>();
  private readonly reversals = new Set<string>();
  readonly periods = new Map<string, PaidPeriod>();
  readonly subscriptions = new Map<string, SubscriptionRecord>();
  readonly customers = new Map<string, string>();
  readonly events = new Map<
    string,
    {
      type: string;
      receivedAt: string;
      processedAt: string | null;
      outcome: string | null;
      attempts: number;
      claimUntil: number;
    }
  >();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly hooks: PeriodHooks = {}) {}

  /** Serializes writes that must check and change state together. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => {});
    return run;
  }

  private accountCheckouts(userId: string, live: boolean) {
    return [...this.checkouts.values()]
      .reverse()
      .filter((c) => c.userId === userId && c.live === live);
  }

  async latestCheckout(userId: string, live: boolean, credits = false) {
    const latest = this.accountCheckouts(userId, live).find(
      (c) => isCreditOffer(c.planId) === credits,
    );
    return latest ? { ...latest } : null;
  }

  reserveCheckout(record: CheckoutRecord, fresh = false) {
    return this.exclusive(async () => {
      const credits = isCreditOffer(record.planId);
      if (credits) {
        if (!(await this.activePeriod(record.userId, record.createdAt, record.live))) return null;
      } else if (record.replacesPaymentId) {
        const active = await this.activePeriod(record.userId, record.createdAt, record.live);
        if (!active || active.gateway !== record.gateway || active.paymentId !== record.replacesPaymentId ||
            active.planId === record.planId) return null;
      } else {
        const current = await this.latestSubscription(record.userId, record.live);
        if (
          (current && HOLDS_PLAN.has(current.status)) ||
          (await this.activePeriod(record.userId, record.createdAt, record.live))
        )
          return null;
      }
      const open = this.accountCheckouts(record.userId, record.live).find((c) =>
        c.status === "open" && (
          (!fresh && c.planId === record.planId) ||
          ((needsExclusiveCheckout(c.gateway) || needsExclusiveCheckout(record.gateway)) && isCreditOffer(c.planId) === credits)
        ),
      );
      if (open) return { ...open };
      if (this.checkouts.has(record.id)) throw new Error("Duplicate checkout ID");
      this.checkouts.set(record.id, { ...record });
      return record;
    });
  }

  async setCheckoutSession(id: string, sessionId: string, launch: CheckoutLaunch, at: string) {
    const checkout = this.checkouts.get(id);
    if (!checkout || checkout.status !== "open" || checkout.sessionId) return false;
    Object.assign(checkout, { sessionId, launch, updatedAt: at });
    return true;
  }

  async abandonCheckout(id: string, at: string) {
    const checkout = this.checkouts.get(id);
    if (checkout && !checkout.sessionId && checkout.status === "open") {
      Object.assign(checkout, { status: "failed", updatedAt: at });
    }
  }

  async setCheckoutStatus(id: string, status: CheckoutStatus, at: string, paymentId?: string) {
    const checkout = this.checkouts.get(id);
    if (checkout && checkout.status !== "paid") {
      Object.assign(checkout, {
        status,
        paymentId: paymentId ?? null,
        launch: null,
        updatedAt: at,
      });
    }
  }

  async getCheckout(id: string) {
    const checkout = this.checkouts.get(id);
    return checkout ? { ...checkout } : null;
  }

  async findCheckoutBySession(gateway: GatewayId, sessionId: string) {
    for (const checkout of this.checkouts.values()) {
      if (checkout.gateway === gateway && checkout.sessionId === sessionId) {
        return { ...checkout };
      }
    }
    return null;
  }

  recordPeriod(period: PaidPeriod) {
    return this.exclusive(async () => {
      const key = `${period.gateway}:${period.paymentId}`;
      if (this.periods.has(key)) return false;
      if (this.reversals.has(key)) throw new BillingConflict("Payment already reversed");
      let previous: PaidPeriod | undefined;
      for (const other of this.periods.values()) {
        if (
          other.userId === period.userId &&
          other.live === period.live &&
          !other.revokedAt &&
          other.startsAt < period.endsAt &&
          other.endsAt > period.startsAt
        ) {
          if (other.paymentId === period.replacesPaymentId && other.gateway === period.gateway &&
              other.planId !== period.planId && other.subscriptionId !== period.subscriptionId) {
            previous = other;
            continue;
          }
          throw new BillingConflict("This account already has an overlapping paid month");
        }
      }
      await this.hooks.periodRecorded?.({ ...period });
      if (previous) this.periods.set(previous.gateway + ":" + previous.paymentId, {
        ...previous, revokedAt: period.startsAt, revokedReason: "switched:" + period.paymentId,
      });
      this.periods.set(key, { ...period });
      return true;
    });
  }

  recordCredits(grant: CreditGrant) {
    return this.exclusive(async () => {
      const key = `${grant.gateway}:${grant.paymentId}`;
      if (this.reversals.has(key)) throw new BillingConflict("Payment already reversed");
      if (
        this.grants.has(key) ||
        [...this.grants.values()].some((g) => g.checkoutId === grant.checkoutId)
      )
        return false;
      await this.hooks.creditsChanged?.(grant, grant.credits);
      this.grants.set(key, { ...grant });
      return true;
    });
  }

  async findCredits(gateway: GatewayId, paymentId: string) {
    const grant = this.grants.get(`${gateway}:${paymentId}`);
    return grant ? { ...grant } : null;
  }

  async creditBalance(userId: string, live: boolean) {
    return [...this.grants.values()]
      .filter((g) => g.userId === userId && g.live === live && !g.revokedAt)
      .reduce((sum, g) => sum + g.credits, 0);
  }

  revokePeriod(gateway: GatewayId, paymentId: string, reason: string, at: string) {
    return this.exclusive(async () => {
      const key = `${gateway}:${paymentId}`;
      const period = this.periods.get(key);
      const grant = this.grants.get(key);
      if (grant && !grant.revokedAt) {
        await this.hooks.creditsChanged?.(grant, -grant.credits);
        this.grants.set(key, { ...grant, revokedAt: at });
      }
      this.reversals.add(key);
      if (!period || (period.revokedAt && !period.revokedReason?.startsWith("switched:"))) return null;
      const revoked = { ...period, revokedAt: at, revokedReason: reason };
      await this.hooks.periodRevoked?.({ ...revoked });
      this.periods.set(`${gateway}:${paymentId}`, revoked);
      return { ...revoked };
    });
  }

  async findPeriod(gateway: GatewayId, paymentId: string) {
    const period = this.periods.get(`${gateway}:${paymentId}`);
    return period ? { ...period } : null;
  }

  async activePeriod(userId: string, at: string, live: boolean) {
    const time = Date.parse(at);
    const matches = [...this.periods.values()]
      .filter(
        (period) =>
          period.userId === userId &&
          period.live === live &&
          !period.revokedAt &&
          Date.parse(period.startsAt) <= time &&
          time < Date.parse(period.endsAt),
      )
      .sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt));
    return matches[0] ? { ...matches[0] } : null;
  }

  async saveSubscription(record: SubscriptionRecord) {
    const key = `${record.gateway}:${record.subscriptionId}`;
    const current = this.subscriptions.get(key);
    if (current && Date.parse(current.syncedAt) > Date.parse(record.syncedAt)) return;
    this.subscriptions.set(key, { ...record });
  }

  async getSubscription(gateway: GatewayId, subscriptionId: string) {
    const record = this.subscriptions.get(`${gateway}:${subscriptionId}`);
    return record ? { ...record } : null;
  }

  async latestSubscription(userId: string, live: boolean) {
    const rank = (record: SubscriptionRecord) => (HOLDS_PLAN.has(record.status) ? 0 : 1);
    const records = [...this.subscriptions.values()]
      .filter((record) => record.userId === userId && record.live === live)
      .sort((a, b) => rank(a) - rank(b) || Date.parse(b.syncedAt) - Date.parse(a.syncedAt));
    return records[0] ? { ...records[0] } : null;
  }

  async getCustomer(userId: string, gateway: GatewayId, live: boolean) {
    return this.customers.get(`${userId}:${gateway}:${live}`) ?? null;
  }

  async saveCustomer(userId: string, gateway: GatewayId, live: boolean, customerId: string) {
    this.customers.set(`${userId}:${gateway}:${live}`, customerId);
  }

  async claimEvent(
    gateway: GatewayId,
    eventId: string,
    type: string,
    at: string,
  ): Promise<WebhookClaim> {
    const key = `${gateway}:${eventId}`;
    const now = Date.parse(at);
    const claimUntil = now + WEBHOOK_CLAIM_MS;
    const event = this.events.get(key);
    if (event) {
      if (event.processedAt) return "processed";
      if (event.claimUntil > now) return "busy";
      event.claimUntil = claimUntil;
      return ++event.attempts;
    }
    this.events.set(key, {
      type,
      receivedAt: at,
      processedAt: null,
      outcome: null,
      attempts: 1,
      claimUntil,
    });
    return 1;
  }

  async releaseEvent(gateway: GatewayId, eventId: string, attempt: number) {
    const event = this.events.get(`${gateway}:${eventId}`);
    if (event?.attempts === attempt && !event.processedAt) event.claimUntil = 0;
  }

  async finishEvent(
    gateway: GatewayId,
    eventId: string,
    attempt: number,
    outcome: string,
    at: string,
  ) {
    const event = this.events.get(`${gateway}:${eventId}`);
    if (event?.attempts === attempt && !event.processedAt) {
      Object.assign(event, { processedAt: at, outcome, claimUntil: 0 });
    }
  }
}
