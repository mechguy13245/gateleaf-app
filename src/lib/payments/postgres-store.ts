import {
  BillingConflict,
  isCreditOffer,
  needsExclusiveCheckout,
  type CreditGrant,
  GATEWAY_IDS,
  WEBHOOK_CLAIM_MS,
  type WebhookClaim,
  type BillingStore,
  type CheckoutRecord,
  type CheckoutLaunch,
  type CheckoutStatus,
  type GatewayId,
  type PaidPeriod,
  type SubscriptionRecord,
  type SubscriptionStatus,
} from "./types";

// Billing tables live in each app's own schema of the shared Supabase
// database (vidlash, gateleaf, siftwake). Each app connects with its own
// billing role, so no app can read or change another app's billing rows.

export type SqlRow = Record<string, unknown>;

/** The minimum a Postgres driver must provide. Adapters are in sql-clients.ts. */
export interface SqlClient {
  query(text: string, params?: readonly unknown[]): Promise<SqlRow[]>;
  transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T>;
}

export type SqlPeriodHooks = {
  /** Use an app's entitlement table for checkout. Undefined keeps the provider-period check. */
  planAccess?(tx: SqlClient, userId: string, at: string, live: boolean): Promise<boolean | undefined>;
  /** Runs in the same transaction that records the period. Throwing undoes both. */
  periodRecorded?(tx: SqlClient, period: PaidPeriod): Promise<void>;
  creditsChanged?(tx: SqlClient, grant: CreditGrant, delta: number): Promise<void>;
  periodRevoked?(tx: SqlClient, period: PaidPeriod): Promise<void>;
};

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

function identifier(name: string) {
  if (!IDENTIFIER.test(name)) throw new Error(`Invalid SQL identifier: ${name}`);
  return name;
}

/** Tables, indexes and row security for one app's schema. Safe to run repeatedly. */
export function billingTablesSql(schema: string, role: string) {
  const s = identifier(schema);
  const r = identifier(role);
  const tables = [
    "billing_checkouts",
    "billing_customers",
    "billing_subscriptions",
    "billing_periods",
    "billing_events",
    "billing_reversals",
    "billing_credit_grants",
  ];
  const list = tables.map((table) => `${s}.${table}`).join(", ");
  return `-- The billing role starts without a login. The operator enables it with a
-- private password after reviewing this file; no credential belongs here.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN
    CREATE ROLE ${r} NOLOGIN NOINHERIT;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS ${s};
REVOKE ALL ON SCHEMA ${s} FROM PUBLIC;
GRANT USAGE ON SCHEMA ${s} TO ${r};

CREATE TABLE IF NOT EXISTS ${s}.billing_checkouts (
  id uuid PRIMARY KEY,
  user_id text NOT NULL,
  plan_id text NOT NULL,
  gateway text NOT NULL,
  livemode boolean NOT NULL,
  session_id text,
  status text NOT NULL CHECK (status IN ('open', 'paid', 'failed')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (gateway, session_id)
);
ALTER TABLE ${s}.billing_checkouts ADD COLUMN IF NOT EXISTS launch jsonb;
ALTER TABLE ${s}.billing_checkouts ADD COLUMN IF NOT EXISTS payment_id text;
CREATE INDEX IF NOT EXISTS billing_checkouts_user
  ON ${s}.billing_checkouts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ${s}.billing_customers (
  user_id text NOT NULL,
  gateway text NOT NULL,
  livemode boolean NOT NULL,
  customer_id text NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, gateway, livemode)
);

CREATE TABLE IF NOT EXISTS ${s}.billing_subscriptions (
  gateway text NOT NULL,
  subscription_id text NOT NULL,
  livemode boolean NOT NULL,
  user_id text NOT NULL,
  customer_id text NOT NULL,
  plan_id text NOT NULL,
  status text NOT NULL,
  cancel_at_period_end boolean NOT NULL,
  current_period_end timestamptz,
  synced_at timestamptz NOT NULL,
  PRIMARY KEY (gateway, subscription_id)
);
CREATE INDEX IF NOT EXISTS billing_subscriptions_user
  ON ${s}.billing_subscriptions (user_id, livemode, synced_at DESC);

CREATE TABLE IF NOT EXISTS ${s}.billing_periods (
  gateway text NOT NULL,
  payment_id text NOT NULL,
  livemode boolean NOT NULL,
  subscription_id text NOT NULL,
  customer_id text NOT NULL,
  user_id text NOT NULL,
  plan_id text NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  tax_cents integer NOT NULL CHECK (tax_cents >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  paid_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text,
  PRIMARY KEY (gateway, payment_id),
  CHECK (starts_at < ends_at AND ends_at <= starts_at + interval '32 days')
);
CREATE INDEX IF NOT EXISTS billing_periods_user
  ON ${s}.billing_periods (user_id, livemode, ends_at DESC);

CREATE TABLE IF NOT EXISTS ${s}.billing_credit_grants (
  gateway text NOT NULL,
  payment_id text NOT NULL,
  checkout_id uuid NOT NULL UNIQUE REFERENCES ${s}.billing_checkouts(id),
  user_id text NOT NULL,
  livemode boolean NOT NULL,
  credits integer NOT NULL CHECK (credits > 0),
  paid_at timestamptz NOT NULL,
  revoked_at timestamptz,
  PRIMARY KEY (gateway, payment_id)
);
CREATE INDEX IF NOT EXISTS billing_credit_grants_user
  ON ${s}.billing_credit_grants (user_id, livemode) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS ${s}.billing_reversals (
  gateway text NOT NULL,
  payment_id text NOT NULL,
  reason text NOT NULL,
  reversed_at timestamptz NOT NULL,
  PRIMARY KEY (gateway, payment_id)
);

CREATE TABLE IF NOT EXISTS ${s}.billing_events (
  gateway text NOT NULL,
  event_id text NOT NULL,
  type text NOT NULL,
  received_at timestamptz NOT NULL,
  processed_at timestamptz,
  outcome text,
  attempts integer NOT NULL DEFAULT 1,
  claim_until timestamptz,
  PRIMARY KEY (gateway, event_id)
);
ALTER TABLE ${s}.billing_events ADD COLUMN IF NOT EXISTS claim_until timestamptz;

${tables
  .map(
    (table) => `ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ${s}.${table} FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE ${s}.${table} TO ${r};
DROP POLICY IF EXISTS ${table}_billing_role ON ${s}.${table};
CREATE POLICY ${table}_billing_role ON ${s}.${table}
  FOR ALL TO ${r} USING (true) WITH CHECK (true);`,
  )
  .join("\n")}

-- Supabase's API roles must never reach billing rows.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE ${list} FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE ${list} FROM authenticated;
  END IF;
END $$;
`;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return new Date(value).toISOString();
  throw new Error("Expected a timestamp from the billing database");
}

function isoOrNull(value: unknown) {
  return value === null || value === undefined ? null : iso(value);
}

function str(value: unknown) {
  if (typeof value !== "string") throw new Error("Expected text from the billing database");
  return value;
}

function bool(value: unknown) {
  return value === true || value === "t" || value === "true" || value === 1;
}

function gatewayId(value: unknown): GatewayId {
  const id = str(value) as GatewayId;
  if (!GATEWAY_IDS.includes(id)) throw new Error(`Unknown gateway in billing database: ${id}`);
  return id;
}

function checkout(row: SqlRow): CheckoutRecord {
  return {
    id: str(row.id),
    userId: str(row.user_id),
    planId: str(row.plan_id),
    gateway: gatewayId(row.gateway),
    live: bool(row.livemode),
    sessionId: row.session_id === null ? null : str(row.session_id),
    launch: (typeof row.launch === "string"
      ? JSON.parse(row.launch)
      : (row.launch ?? null)) as CheckoutLaunch | null,
    paymentId: row.payment_id == null ? null : str(row.payment_id),
    status: str(row.status) as CheckoutStatus,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function period(row: SqlRow): PaidPeriod {
  return {
    gateway: gatewayId(row.gateway),
    live: bool(row.livemode),
    paymentId: str(row.payment_id),
    subscriptionId: str(row.subscription_id),
    customerId: str(row.customer_id),
    userId: str(row.user_id),
    planId: str(row.plan_id),
    amountCents: Number(row.amount_cents),
    taxCents: Number(row.tax_cents),
    currency: "USD",
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    paidAt: iso(row.paid_at),
    revokedAt: isoOrNull(row.revoked_at),
    revokedReason: row.revoked_reason === null ? null : str(row.revoked_reason),
  };
}

function subscription(row: SqlRow): SubscriptionRecord {
  return {
    gateway: gatewayId(row.gateway),
    live: bool(row.livemode),
    subscriptionId: str(row.subscription_id),
    customerId: str(row.customer_id),
    userId: str(row.user_id),
    planId: str(row.plan_id),
    status: str(row.status) as SubscriptionStatus,
    cancelAtPeriodEnd: bool(row.cancel_at_period_end),
    currentPeriodEnd: isoOrNull(row.current_period_end),
    syncedAt: iso(row.synced_at),
  };
}

function creditGrant(row: SqlRow): CreditGrant {
  return {
    gateway: row.gateway as GatewayId,
    paymentId: String(row.payment_id),
    checkoutId: String(row.checkout_id),
    userId: String(row.user_id),
    live: row.livemode === true,
    credits: Number(row.credits),
    paidAt: new Date(String(row.paid_at)).toISOString(),
    revokedAt: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
  };
}

export class PostgresBillingStore implements BillingStore {
  private readonly t: (table: string) => string;

  constructor(
    private readonly sql: SqlClient,
    schema: string,
    private readonly hooks: SqlPeriodHooks = {},
  ) {
    const s = identifier(schema);
    this.t = (table) => `${s}.${table}`;
  }

  private lockAccount(tx: SqlClient, userId: string) {
    return tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `${this.t("billing_periods")}:${userId}`,
    ]);
  }

  async latestCheckout(userId: string, live: boolean, credits = false) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_checkouts")} WHERE user_id = $1 AND livemode = $2
       AND (plan_id LIKE 'credit-%') = $3 ORDER BY created_at DESC, updated_at DESC LIMIT 1`,
      [userId, live, credits],
    );
    return rows[0] ? checkout(rows[0]) : null;
  }

  reserveCheckout(r: CheckoutRecord, fresh = false) {
    return this.sql.transaction(async (tx) => {
      await this.lockAccount(tx, r.userId);
      const credits = isCreditOffer(r.planId);
      const access = await this.hooks.planAccess?.(tx, r.userId, r.createdAt, r.live);
      if ((credits && access === false) || (!credits && access === true && !r.replacesPaymentId)) return null;
      if (credits && access === undefined) {
        const active = await tx.query(
          `SELECT 1 FROM ${this.t("billing_periods")}
           WHERE user_id = $1 AND livemode = $2 AND revoked_at IS NULL
             AND starts_at <= $3 AND ends_at > $3 LIMIT 1`,
          [r.userId, r.live, r.createdAt],
        );
        if (!active.length) return null;
      }
      if (r.replacesPaymentId) {
        const current = await tx.query(
          `SELECT 1 FROM ${this.t("billing_periods")} WHERE user_id=$1 AND livemode=$2
           AND starts_at <= $3 AND ends_at > $3 AND revoked_at IS NULL
           AND gateway=$4 AND payment_id=$5 AND plan_id <> $6`,
          [r.userId, r.live, r.createdAt, r.gateway, r.replacesPaymentId, r.planId],
        );
        if (!current.length) return null;
      }
      const held = credits || r.replacesPaymentId
        ? []
        : await tx.query(
            `SELECT 1 FROM ${this.t("billing_periods")}
         WHERE user_id = $1 AND livemode = $2 AND revoked_at IS NULL AND ends_at > $3
         UNION ALL SELECT 1 FROM ${this.t("billing_subscriptions")}
         WHERE user_id = $1 AND livemode = $2 AND status IN ('active','on_hold','past_due','paused')
         LIMIT 1`,
            [r.userId, r.live, r.createdAt],
          );
      if (held.length) return null;
      const open = await tx.query(
        `SELECT * FROM ${this.t("billing_checkouts")} WHERE user_id = $1 AND livemode = $2
         AND status = 'open'
         AND ((NOT $4::boolean AND plan_id = $3)
           OR ((gateway IN ('kelviq', 'whop') OR $5::boolean) AND (plan_id LIKE 'credit-%') = $6))
         ORDER BY created_at DESC, updated_at DESC LIMIT 1`,
        [r.userId, r.live, r.planId, fresh, needsExclusiveCheckout(r.gateway), credits],
      );
      if (open.length) return checkout(open[0]);
      await tx.query(
        `INSERT INTO ${this.t("billing_checkouts")}
          (id, user_id, plan_id, gateway, livemode, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'open', $6, $6)`,
        [r.id, r.userId, r.planId, r.gateway, r.live, r.createdAt],
      );
      return r;
    });
  }

  async setCheckoutSession(id: string, sessionId: string, launch: CheckoutLaunch, at: string) {
    const rows = await this.sql.query(
      `UPDATE ${this.t("billing_checkouts")} SET session_id = $2, launch = $3::text::jsonb, updated_at = $4
       WHERE id = $1 AND session_id IS NULL AND status = 'open' RETURNING id`,
      [id, sessionId, JSON.stringify(launch), at],
    );
    return rows.length === 1;
  }

  async abandonCheckout(id: string, at: string) {
    await this.sql.query(
      `UPDATE ${this.t("billing_checkouts")} SET status = 'failed', updated_at = $2
       WHERE id = $1 AND status = 'open' AND session_id IS NULL`,
      [id, at],
    );
  }

  async setCheckoutStatus(id: string, status: CheckoutStatus, at: string, paymentId?: string) {
    await this.sql.query(
      `UPDATE ${this.t("billing_checkouts")} SET status = $2, updated_at = $3, launch = NULL, payment_id = $4
       WHERE id = $1 AND status <> 'paid'`,
      [id, status, at, paymentId ?? null],
    );
  }

  async getCheckout(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_checkouts")} WHERE id = $1`,
      [id],
    );
    return rows[0] ? checkout(rows[0]) : null;
  }

  async findCheckoutBySession(gateway: GatewayId, sessionId: string) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_checkouts")} WHERE gateway = $1 AND session_id = $2`,
      [gateway, sessionId],
    );
    return rows[0] ? checkout(rows[0]) : null;
  }

  recordPeriod(p: PaidPeriod) {
    return this.sql.transaction(async (tx) => {
      await this.lockAccount(tx, p.userId);
      await this.lockPayment(tx, p.gateway, p.paymentId);
      const existing = await tx.query(
        `SELECT 1 FROM ${this.t("billing_periods")} WHERE gateway = $1 AND payment_id = $2`,
        [p.gateway, p.paymentId],
      );
      if (existing.length) return false;
      const reversed = await tx.query(
        `SELECT 1 FROM ${this.t("billing_reversals")} WHERE gateway = $1 AND payment_id = $2`,
        [p.gateway, p.paymentId],
      );
      if (reversed.length) throw new BillingConflict("Payment already reversed");
      if (p.replacesPaymentId) {
        const old = await tx.query(
          `UPDATE ${this.t("billing_periods")} SET revoked_at=$3, revoked_reason=$4
           WHERE user_id=$1 AND livemode=$2 AND revoked_at IS NULL AND ends_at > $3
             AND gateway=$5 AND payment_id=$6 AND subscription_id <> $7 AND plan_id <> $8
           RETURNING *`,
          [p.userId, p.live, p.startsAt, "switched:" + p.paymentId, p.gateway,
           p.replacesPaymentId, p.subscriptionId, p.planId],
        );
        if (old.length) await this.hooks.periodRevoked?.(tx, period(old[0]));
      }
      const overlap = await tx.query(
        `SELECT 1 FROM ${this.t("billing_periods")}
         WHERE user_id = $1 AND livemode = $2 AND revoked_at IS NULL
           AND starts_at < $4 AND ends_at > $3
         LIMIT 1`,
        [p.userId, p.live, p.startsAt, p.endsAt],
      );
      if (overlap.length) {
        throw new BillingConflict("This account already has an overlapping paid month");
      }
      await tx.query(
        `INSERT INTO ${this.t("billing_periods")}
          (gateway, payment_id, livemode, subscription_id, customer_id, user_id, plan_id,
           amount_cents, tax_cents, currency, starts_at, ends_at, paid_at, revoked_at, revoked_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NULL, NULL)`,
        [
          p.gateway,
          p.paymentId,
          p.live,
          p.subscriptionId,
          p.customerId,
          p.userId,
          p.planId,
          p.amountCents,
          p.taxCents,
          p.currency,
          p.startsAt,
          p.endsAt,
          p.paidAt,
        ],
      );
      await this.hooks.periodRecorded?.(tx, p);
      return true;
    });
  }

  recordCredits(grant: CreditGrant) {
    return this.sql.transaction(async (tx) => {
      await this.lockPayment(tx, grant.gateway, grant.paymentId);
      const reversed = await tx.query(
        `SELECT 1 FROM ${this.t("billing_reversals")} WHERE gateway = $1 AND payment_id = $2`,
        [grant.gateway, grant.paymentId],
      );
      if (reversed.length) throw new BillingConflict("Payment already reversed");
      const rows = await tx.query(
        `INSERT INTO ${this.t("billing_credit_grants")}
           (gateway, payment_id, checkout_id, user_id, livemode, credits, paid_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING RETURNING payment_id`,
        [
          grant.gateway,
          grant.paymentId,
          grant.checkoutId,
          grant.userId,
          grant.live,
          grant.credits,
          grant.paidAt,
        ],
      );
      if (rows.length === 0) return false;
      await this.hooks.creditsChanged?.(tx, grant, grant.credits);
      return true;
    });
  }

  async findCredits(gateway: GatewayId, paymentId: string) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_credit_grants")} WHERE gateway = $1 AND payment_id = $2`,
      [gateway, paymentId],
    );
    return rows[0] ? creditGrant(rows[0]) : null;
  }

  async creditBalance(userId: string, live: boolean) {
    const rows = await this.sql.query(
      `SELECT coalesce(sum(credits), 0) AS balance FROM ${this.t("billing_credit_grants")}
       WHERE user_id = $1 AND livemode = $2 AND revoked_at IS NULL`,
      [userId, live],
    );
    return Number(rows[0].balance);
  }

  private lockPayment(tx: SqlClient, gateway: GatewayId, paymentId: string) {
    return tx.query("SELECT pg_advisory_xact_lock(1, hashtext($1))", [
      `${this.t("billing_reversals")}:${gateway}:${paymentId}`,
    ]);
  }

  revokePeriod(gateway: GatewayId, paymentId: string, reason: string, at: string) {
    return this.sql.transaction(async (tx) => {
      await this.lockPayment(tx, gateway, paymentId);
      await tx.query(
        `INSERT INTO ${this.t("billing_reversals")} (gateway, payment_id, reason, reversed_at)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [gateway, paymentId, reason, at],
      );
      const rows = await tx.query(
        `UPDATE ${this.t("billing_periods")} SET revoked_at = $3, revoked_reason = $4
         WHERE gateway = $1 AND payment_id = $2 AND (revoked_at IS NULL OR revoked_reason LIKE 'switched:%')
         RETURNING *`,
        [gateway, paymentId, at, reason],
      );
      const credits = await tx.query(
        `UPDATE ${this.t("billing_credit_grants")} SET revoked_at = $3
         WHERE gateway = $1 AND payment_id = $2 AND revoked_at IS NULL RETURNING *`,
        [gateway, paymentId, at],
      );
      if (credits[0]) {
        const grant = creditGrant(credits[0]);
        await this.hooks.creditsChanged?.(tx, grant, -grant.credits);
      }
      if (!rows[0]) return null;
      const revoked = period(rows[0]);
      await this.hooks.periodRevoked?.(tx, revoked);
      return revoked;
    });
  }

  async findPeriod(gateway: GatewayId, paymentId: string) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_periods")} WHERE gateway = $1 AND payment_id = $2`,
      [gateway, paymentId],
    );
    return rows[0] ? period(rows[0]) : null;
  }

  async hasActivePlan(userId: string, at: string, live: boolean) {
    const access = await this.hooks.planAccess?.(this.sql, userId, at, live);
    return access ?? Boolean(await this.activePeriod(userId, at, live));
  }

  async activePeriod(userId: string, at: string, live: boolean) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_periods")}
       WHERE user_id = $1 AND livemode = $2 AND revoked_at IS NULL
         AND starts_at <= $3 AND ends_at > $3
       ORDER BY ends_at DESC LIMIT 1`,
      [userId, live, at],
    );
    return rows[0] ? period(rows[0]) : null;
  }

  async saveSubscription(r: SubscriptionRecord) {
    await this.sql.query(
      `INSERT INTO ${this.t("billing_subscriptions")}
        (gateway, subscription_id, livemode, user_id, customer_id, plan_id, status,
         cancel_at_period_end, current_period_end, synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (gateway, subscription_id) DO UPDATE SET
         customer_id = excluded.customer_id,
         plan_id = excluded.plan_id,
         status = excluded.status,
         cancel_at_period_end = excluded.cancel_at_period_end,
         current_period_end = excluded.current_period_end,
         synced_at = excluded.synced_at
       WHERE ${this.t("billing_subscriptions")}.synced_at <= excluded.synced_at
         AND ${this.t("billing_subscriptions")}.user_id = excluded.user_id
         AND ${this.t("billing_subscriptions")}.livemode = excluded.livemode`,
      [
        r.gateway,
        r.subscriptionId,
        r.live,
        r.userId,
        r.customerId,
        r.planId,
        r.status,
        r.cancelAtPeriodEnd,
        r.currentPeriodEnd,
        r.syncedAt,
      ],
    );
  }

  async getSubscription(gateway: GatewayId, subscriptionId: string) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_subscriptions")} WHERE gateway = $1 AND subscription_id = $2`,
      [gateway, subscriptionId],
    );
    return rows[0] ? subscription(rows[0]) : null;
  }

  async latestSubscription(userId: string, live: boolean) {
    const rows = await this.sql.query(
      `SELECT * FROM ${this.t("billing_subscriptions")}
       WHERE user_id = $1 AND livemode = $2
       ORDER BY CASE WHEN status IN ('active', 'on_hold', 'past_due', 'paused') THEN 0 ELSE 1 END,
         synced_at DESC
       LIMIT 1`,
      [userId, live],
    );
    return rows[0] ? subscription(rows[0]) : null;
  }

  async getCustomer(userId: string, gateway: GatewayId, live: boolean) {
    const rows = await this.sql.query(
      `SELECT customer_id FROM ${this.t("billing_customers")}
       WHERE user_id = $1 AND gateway = $2 AND livemode = $3`,
      [userId, gateway, live],
    );
    return rows[0] ? str(rows[0].customer_id) : null;
  }

  async saveCustomer(userId: string, gateway: GatewayId, live: boolean, customerId: string) {
    await this.sql.query(
      `INSERT INTO ${this.t("billing_customers")} (user_id, gateway, livemode, customer_id, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id, gateway, livemode) DO UPDATE
         SET customer_id = excluded.customer_id, updated_at = excluded.updated_at`,
      [userId, gateway, live, customerId],
    );
  }

  async claimEvent(
    gateway: GatewayId,
    eventId: string,
    type: string,
    at: string,
  ): Promise<WebhookClaim> {
    const events = this.t("billing_events");
    const claimUntil = new Date(Date.parse(at) + WEBHOOK_CLAIM_MS).toISOString();
    const rows = await this.sql.query(
      `INSERT INTO ${events} AS receipt (gateway, event_id, type, received_at, claim_until)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (gateway, event_id) DO UPDATE
         SET attempts = receipt.attempts + 1, claim_until = excluded.claim_until
       WHERE receipt.processed_at IS NULL
         AND (receipt.claim_until IS NULL OR receipt.claim_until <= excluded.received_at)
       RETURNING attempts`,
      [gateway, eventId, type, at, claimUntil],
    );
    if (rows.length) return Number(rows[0].attempts);
    const existing = await this.sql.query(
      `SELECT processed_at FROM ${events} WHERE gateway = $1 AND event_id = $2`,
      [gateway, eventId],
    );
    return existing[0]?.processed_at ? "processed" : "busy";
  }

  async releaseEvent(gateway: GatewayId, eventId: string, attempt: number) {
    await this.sql.query(
      `UPDATE ${this.t("billing_events")} SET claim_until = NULL
       WHERE gateway = $1 AND event_id = $2 AND attempts = $3 AND processed_at IS NULL`,
      [gateway, eventId, attempt],
    );
  }

  async finishEvent(
    gateway: GatewayId,
    eventId: string,
    attempt: number,
    outcome: string,
    at: string,
  ) {
    await this.sql.query(
      `UPDATE ${this.t("billing_events")} SET processed_at = $4, outcome = $5, claim_until = NULL
       WHERE gateway = $1 AND event_id = $2 AND attempts = $3 AND processed_at IS NULL`,
      [gateway, eventId, attempt, at, outcome.slice(0, 500)],
    );
  }
}
