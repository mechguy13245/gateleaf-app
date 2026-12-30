import { randomUUID } from "node:crypto";
import {
  MemoryBillingStore,
  PostgresBillingStore,
  type SqlClient,
  type CheckoutRecord,
  BillingError,
} from "../payments";
import { StoreError, transaction } from "./db";

export type Operation = "plan" | "review" | "rewrite";
export type Usage = {
  userId: string;
  live: boolean;
  requestId: string;
  operation: Operation;
};
export type Settle = (success: boolean) => Promise<void>;
const duplicate = () =>
  new StoreError(
    409,
    "This AI request is already running or complete. Check your trip before starting another.",
  );
const insufficient = () =>
  new StoreError(
    402,
    "You need 1 available credit. Open Pricing to check your balance and credit packs.",
  );
const expired = () =>
  new StoreError(409, "The credit hold expired. Please try again.");
// Outlast the longest AI handler (120 seconds), including its internal retries.
const lifetime = 180_000;

// Serialize only the reservation with account removal. A checkout authorized
// before erasure must leave a visible reservation or find the account gone.
// The gateway request runs after this transaction releases the workspace lock.
function forExistingAccount<T>(userId: string, reserve: () => Promise<T>) {
  return transaction(async (db) => {
    if (!(await db.prepare("SELECT 1 FROM users WHERE id=?").get(userId)))
      throw new BillingError(
        401,
        "sign_in_required",
        "Sign in again to continue.",
      );
    return reserve();
  });
}

export class LocalBillingStore extends MemoryBillingStore {
  private usage = new Map<
    string,
    { usage: Usage; expires: number; charged: boolean }
  >();
  private purge() {
    for (const [id, row] of this.usage)
      if (!row.charged && row.expires <= Date.now()) this.usage.delete(id);
  }
  override async creditBalance(user: string, live: boolean) {
    const gross = await super.creditBalance(user, live);
    return this.remaining(user, live, gross);
  }
  private remaining(user: string, live: boolean, gross: number) {
    this.purge();
    let used = 0;
    for (const row of this.usage.values())
      if (row.usage.userId === user && row.usage.live === live) used++;
    return Math.max(0, gross - used);
  }
  async reserveCredit(usage: Usage): Promise<Settle> {
    const { userId, live, requestId } = usage;
    const key = JSON.stringify([userId, live, requestId]);
    // Check and insert in the same synchronous turn, after reading grants.
    const gross = await super.creditBalance(userId, live);
    const remaining = this.remaining(userId, live, gross);
    if (this.usage.has(key)) throw duplicate();
    if (remaining <= 0) throw insufficient();
    const row = { usage, expires: Date.now() + lifetime, charged: false };
    this.usage.set(key, row);
    return async (success) => {
      if (row.charged) return;
      this.purge();
      if (this.usage.get(key) !== row) {
        if (success) throw expired();
        return;
      }
      if (success) row.charged = true;
      else this.usage.delete(key);
    };
  }
  override reserveCheckout(record: CheckoutRecord, fresh = false) {
    return forExistingAccount(record.userId, () =>
      super.reserveCheckout(record, fresh),
    );
  }
  async pendingBilling(userId: string) {
    for (const s of this.subscriptions.values())
      if (
        s.userId === userId &&
        !s.cancelAtPeriodEnd &&
        !["cancelled", "expired", "failed"].includes(s.status)
      )
        return true;
    for (const c of this.checkouts.values())
      if (c.userId === userId && c.status === "open") return true;
    for (const p of this.periods.values())
      if (
        p.userId === userId &&
        !p.revokedAt &&
        Date.parse(p.endsAt) > Date.now() &&
        !(await this.getSubscription(p.gateway, p.subscriptionId))
      )
        return true;
    return false;
  }
}

async function available(sql: SqlClient, user: string, live: boolean) {
  const [row] = await sql.query(
    `SELECT
 (SELECT coalesce(sum(credits),0) FROM gateleaf.billing_credit_grants WHERE user_id=$1 AND livemode=$2 AND revoked_at IS NULL)
 - (SELECT count(*) FROM gateleaf.ai_usage WHERE user_id=$1 AND livemode=$2 AND (charged_at IS NOT NULL OR expires_at>now())) AS balance`,
    [user, live],
  );
  return Math.max(0, Number(row.balance));
}

export class HostedBillingStore extends PostgresBillingStore {
  constructor(private readonly client: SqlClient) {
    super(client, "gateleaf");
  }
  override creditBalance(user: string, live: boolean) {
    return available(this.client, user, live);
  }
  override reserveCheckout(record: CheckoutRecord, fresh = false) {
    return forExistingAccount(record.userId, () =>
      super.reserveCheckout(record, fresh),
    );
  }
  async pendingBilling(user: string) {
    const rows = await this.client.query(
      `SELECT 1 FROM gateleaf.billing_subscriptions
   WHERE user_id=$1 AND NOT cancel_at_period_end AND status NOT IN ('cancelled','expired','failed')
   UNION ALL SELECT 1 FROM gateleaf.billing_checkouts WHERE user_id=$1 AND status='open'
   UNION ALL SELECT 1 FROM gateleaf.billing_periods p WHERE p.user_id=$1 AND p.revoked_at IS NULL AND p.ends_at>now()
   AND NOT EXISTS (SELECT 1 FROM gateleaf.billing_subscriptions s WHERE s.gateway=p.gateway AND s.subscription_id=p.subscription_id AND s.user_id=p.user_id)
   LIMIT 1`,
      [user],
    );
    return rows.length > 0;
  }
  async reserveCredit({
    userId,
    live,
    requestId,
    operation,
  }: Usage): Promise<Settle> {
    const lease = randomUUID();
    const key = [userId, live, requestId, lease];
    await this.client.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(31042,hashtext($1))", [
        userId,
      ]);
      await tx.query(
        "DELETE FROM gateleaf.ai_usage WHERE user_id=$1 AND charged_at IS NULL AND expires_at<=now()",
        [userId],
      );
      const prior = await tx.query(
        "SELECT 1 FROM gateleaf.ai_usage WHERE user_id=$1 AND livemode=$2 AND request_id=$3",
        key.slice(0, 3),
      );
      if (prior.length) throw duplicate();
      if (!(await available(tx, userId, live))) throw insufficient();
      await tx.query(
        `INSERT INTO gateleaf.ai_usage(user_id,livemode,request_id,lease,operation,expires_at)
       VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 millisecond')`,
        [...key, operation, lifetime],
      );
    });
    const where =
      "WHERE user_id=$1 AND livemode=$2 AND request_id=$3 AND lease=$4";
    return async (success) => {
      if (!success) {
        await this.client.query(
          "DELETE FROM gateleaf.ai_usage " + where + " AND charged_at IS NULL",
          key,
        );
        return;
      }
      const rows = await this.client.query(
        "UPDATE gateleaf.ai_usage SET charged_at=coalesce(charged_at,now()) " +
          where +
          " AND (charged_at IS NOT NULL OR expires_at>now()) RETURNING 1",
        key,
      );
      if (!rows.length) throw expired();
    };
  }
}
