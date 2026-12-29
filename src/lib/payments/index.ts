import { DodoGateway, dodoConfigFromEnv } from "./dodo";
import { CASHFREE_USD_ROUTING_BLOCK } from "./providers/cashfree";
import { RazorpayGateway, razorpayConfigFromEnv } from "./providers/razorpay";
import { KelviqGateway, kelviqConfigFromEnv } from "./providers/kelviq";
import { WhopGateway, whopConfigFromEnv } from "./providers/whop";
import { parseRouting } from "./router";
import { BillingService, type BillingLog } from "./service";
import type { BillingStore, PaymentGateway, Plan } from "./types";

export { definePlans, formatUsd, MONTHLY_PLANS } from "./catalog";
export { DODO_ENV, DODO_WEBHOOK_EVENTS, DodoGateway, dodoConfigFromEnv } from "./dodo";
export {
  RAZORPAY_ENV,
  RAZORPAY_WEBHOOK_EVENTS,
  RazorpayGateway,
  razorpayConfigFromEnv,
} from "./providers/razorpay";
export { KelviqGateway, KELVIQ_WEBHOOK_EVENTS, kelviqConfigFromEnv } from "./providers/kelviq";
export { BILLING_PATHS, billingRoutes, type BillingRouteOptions } from "./http";
export { MemoryBillingStore, type PeriodHooks } from "./memory-store";
export {
  billingTablesSql,
  PostgresBillingStore,
  type SqlClient,
  type SqlPeriodHooks,
} from "./postgres-store";
export { DEFAULT_ROUTING, parseRouting, pickGateway } from "./router";
export {
  BillingError,
  BillingService,
  type BillingLog,
  type BillingStatus,
  type CheckoutOutcome,
} from "./service";
export { nodePgClient, pgliteClient, postgresJsClient } from "./sql-clients";
export * from "./types";

type Env = Record<string, string | undefined>;

/** Shared environment variable names that are not gateway-specific. */
export const BILLING_ENV = {
  routing: "PAYMENT_GATEWAYS",
  database: "BILLING_DATABASE_URL",
} as const;

/**
 * Where billing rows are kept. Hosted deployments must use the shared
 * Supabase database; local runs without one keep billing in memory.
 */
export function billingStorage(env: Env = process.env): "postgres" | "memory" | "unavailable" {
  if (env[BILLING_ENV.database]?.trim()) return "postgres";
  return env.VERCEL ||
    env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ||
    env.KELVIQ_ENVIRONMENT === "live" ||
    env.WHOP_ENVIRONMENT === "live" ||
    env.RAZORPAY_KEY_ID?.startsWith("rzp_live_")
    ? "unavailable"
    : "memory";
}

/** Gateways with complete credentials, in routing order. */
export function gatewaysFromEnv(env: Env = process.env, log?: BillingLog, app?: string): PaymentGateway[] {
  const gateways: PaymentGateway[] = [];
  const dodo = dodoConfigFromEnv(env);
  if (dodo.config) gateways.push(new DodoGateway(dodo.config));
  else if (dodo.missing.length < 5) {
    // Partly configured: say what is missing instead of silently staying closed.
    log?.("warn", "Dodo Payments is not fully configured", { missing: dodo.missing });
  }
  const razorpay = razorpayConfigFromEnv(env);
  if (razorpay.config) gateways.push(new RazorpayGateway(razorpay.config));
  else if (razorpay.configured) {
    log?.("warn", "Razorpay needs a U.S. account with USD settlement and a complete USD catalog", {
      missing: razorpay.missing,
    });
  }
  if ((parseRouting(env[BILLING_ENV.routing]).get("cashfree") ?? 0) > 0) {
    log?.("warn", CASHFREE_USD_ROUTING_BLOCK);
  }
  const kelviq = kelviqConfigFromEnv(app, env);
  if (kelviq) gateways.push(new KelviqGateway(kelviq));
  else if ((parseRouting(env[BILLING_ENV.routing]).get("kelviq") ?? 0) > 0) {
    log?.("warn", "Kelviq needs credentials and, for live payments, a verified USD payout account");
  }
  const whop = whopConfigFromEnv(app, env);
  if (whop) gateways.push(new WhopGateway(whop));
  else if ((parseRouting(env[BILLING_ENV.routing]).get("whop") ?? 0) > 0) {
    log?.("warn", "Whop needs credentials, USD variants and a verified USD payout account for live payments");
  }
  return gateways;
}

export function createBilling(options: {
  app: string;
  plans: readonly Plan[];
  store: BillingStore;
  env?: Env;
  log?: BillingLog;
}) {
  const env = options.env ?? process.env;
  return new BillingService({
    app: options.app,
    checkoutHost: (
      {
        vidlash: "app.vidlash.si",
        gateleaf: "gateleaf-app.vercel.app",
        siftwake: "siftwake-app.vercel.app",
      } as Record<string, string>
    )[options.app],
    plans: options.plans,
    store: options.store,
    gateways: gatewaysFromEnv(env, options.log, options.app),
    routing: env[BILLING_ENV.routing],
    log: options.log,
  });
}
