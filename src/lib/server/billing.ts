import {
  BILLING_ENV,
  BillingError,
  billingRoutes,
  billingStorage,
  gatewaysFromEnv,
  definePlans,
  MemoryBillingStore,
  nodePgClient,
  PostgresBillingStore,
  type BillingLog,
  BillingService,
} from "@/lib/payments";
import { currentUser, expectedOrigin, GATELEAF_APP_ORIGIN } from "./auth";
import { postgresConnectionOptions } from "./postgres-config";

// Gateleaf's wiring of the shared payments core (src/lib/payments). Billing
// rows live in the gateleaf schema of the shared Supabase database under the
// gateleaf_billing role, separate from the gateleaf_app runtime role.

export const GATELEAF_PLANS = definePlans({
  starter: "starter",
  business: "business",
  enterprise: "enterprise",
});

const log: BillingLog = (level, message, details) =>
  console[level === "info" ? "log" : level](
    `[gateleaf billing] ${message}`,
    details ?? {},
  );

const state = globalThis as typeof globalThis & {
  gateleafBilling?: Promise<BillingService>;
  gateleafBillingMemory?: MemoryBillingStore;
};

async function build(): Promise<BillingService> {
  const storage = billingStorage();
  if (storage === "unavailable") {
    throw new BillingError(
      503,
      "billing_unavailable",
      "Checkout is not available yet. No payment was taken.",
    );
  }
  let store;
  if (storage === "memory") {
    // Local runs only; billing rows reset when the server restarts.
    store = state.gateleafBillingMemory ??= new MemoryBillingStore();
  } else {
    const { Pool } = await import("pg");
    const pool = new Pool({
      ...postgresConnectionOptions(
        process.env[BILLING_ENV.database]!,
        process.env.GATELEAF_DATABASE_SSL_CA,
      ),
      max: 2,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 10_000,
      statement_timeout: 15_000,
      application_name: "gateleaf-billing",
      allowExitOnIdle: true,
    });
    pool.on("error", () => {
      /* Request failures are reported per request; no connection strings in logs. */
    });
    store = new PostgresBillingStore(nodePgClient(pool), "gateleaf");
  }
  return new BillingService({
    app: "gateleaf",
    checkoutHost: new URL(GATELEAF_APP_ORIGIN).hostname,
    plans: GATELEAF_PLANS,
    gateways: gatewaysFromEnv(process.env, log, "gateleaf"),
    store,
    routing: process.env.PAYMENT_GATEWAYS,
    log,
  });
}

/** The configured billing service, created once per server instance. */
export function billing(): Promise<BillingService> {
  return (state.gateleafBilling ??= build().catch((error: unknown) => {
    delete state.gateleafBilling;
    throw error;
  }));
}

export const billingHandlers = billingRoutes({
  service: billing,
  // Gateleaf accounts have a username, not an email; checkout asks for one.
  user: async (request) => {
    const user = await currentUser(request);
    return user ? { id: user.id } : null;
  },
  origin: (request) => {
    const origin = expectedOrigin(request);
    if (!origin)
      throw new BillingError(
        503,
        "billing_unavailable",
        "Billing is unavailable right now.",
      );
    return origin;
  },
  cancelPath: "/#pricing",
  portalReturnPath: "/#pricing",
  log,
});
