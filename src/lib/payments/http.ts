import { z } from "zod";
import { analyticsVisitor } from "./analytics";
import { BillingError, type BillingLog, type BillingService } from "./service";
import { GatewayError, type BillingUser, type GatewayId } from "./types";

// Request handlers shared by every app. Each app mounts them at the same
// paths and supplies only its sign-in check and public origin:
//
//   POST /api/billing/checkout          start a hosted checkout   { planId }
//   GET  /api/billing/checkout?id=      confirm after returning   (polled)
//   GET  /api/billing/status            plans, current plan and subscription
//   POST /api/billing/portal            link to the gateway's billing portal
//   POST /api/billing/webhooks/<gateway> signed gateway events

export const BILLING_PATHS = {
  checkout: "/api/billing/checkout",
  status: "/api/billing/status",
  portal: "/api/billing/portal",
  webhook: (gateway: GatewayId) => `/api/billing/webhooks/${gateway}`,
  returnPage: "/billing/return",
} as const;

export type BillingRouteOptions = {
  /** Resolves the configured service, or throws BillingError(503) when billing is off. */
  service: () => Promise<BillingService>;
  /** The signed-in account, or null. */
  user: (request: Request) => Promise<BillingUser | null>;
  /** The app's trusted public origin, for example https://app.vidlash.si. */
  origin: (request: Request) => string;
  /** Where to send people who leave checkout without paying. Default "/". */
  cancelPath?: string;
  /** Where the billing portal returns to. Default "/". */
  portalReturnPath?: string;
  log?: BillingLog;
};

const MAX_WEBHOOK_BYTES = 256 * 1024;
const startBody = z.object({ planId: z.string().min(1).max(40) }).strict();
const checkoutId = z.uuid();
const stopRenewalBody = z
  .object({
    subscriptionId: z.string().regex(/^(?:sub_[a-z0-9]+|mem_[a-z0-9_]+)$/i),
  })
  .strict();

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function problem(status: number, code: string, error: string) {
  return reply({ error, code }, status);
}

/** Browser requests must come from the app itself. */
function sameOrigin(request: Request, origin: string) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const sent = request.headers.get("origin");
  return !sent || sent === origin;
}

export function billingRoutes(options: BillingRouteOptions) {
  const log = options.log ?? (() => {});

  async function guard(
    request: Request,
    run: (service: BillingService, user: BillingUser) => Promise<Response>,
  ) {
    try {
      const user = await options.user(request);
      if (!user) return problem(401, "sign_in_required", "Sign in to manage your plan.");
      return await run(await options.service(), user);
    } catch (error) {
      return failure(error);
    }
  }

  function failure(error: unknown) {
    if (error instanceof BillingError) return problem(error.status, error.code, error.message);
    if (error instanceof GatewayError) {
      log("error", "Payment gateway request failed", {
        error: error.message,
        status: error.status,
      });
      return problem(
        502,
        "gateway_unavailable",
        "The payment provider is unavailable. Try again shortly.",
      );
    }
    log("error", "Billing request failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return problem(500, "billing_error", "Billing is unavailable right now. Try again shortly.");
  }

  /** The trusted origin, or null when the app has none configured for this request. */
  function trustedOrigin(request: Request) {
    try {
      return options.origin(request);
    } catch (error) {
      log("error", "Billing origin unavailable", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  async function startCheckout(request: Request) {
    const origin = trustedOrigin(request);
    if (!origin) return problem(503, "billing_unavailable", "Billing is unavailable right now.");
    if (!sameOrigin(request, origin)) {
      return problem(403, "cross_site", "Open the app directly to choose a plan.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return problem(415, "json_required", "Send a JSON request.");
    }
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return problem(400, "invalid_body", "Send a JSON body.");
    }
    const body = startBody.safeParse(raw);
    if (!body.success) return problem(400, "invalid_body", "Choose an available monthly plan.");
    try {
      const user = await options.user(request);
      const service = await options.service();
      if (!user) {
        await service.checkGuestCheckout(body.data.planId);
        return problem(401, "sign_in_required", "Sign in to continue to secure checkout.");
      }
      const started = await service.startCheckout({
        user,
        planId: body.data.planId,
        analyticsVisitor: analyticsVisitor(request),
        returnUrl: (id) =>
          new URL(
            `${BILLING_PATHS.returnPage}?checkout=${encodeURIComponent(id)}`,
            origin,
          ).toString(),
        cancelUrl: new URL(options.cancelPath ?? "/", origin).toString(),
      });
      return reply(started, 201);
    } catch (error) {
      return failure(error);
    }
  }

  async function confirmCheckout(request: Request) {
    const id = checkoutId.safeParse(new URL(request.url).searchParams.get("id"));
    if (!id.success) return problem(400, "invalid_checkout", "This checkout link is not valid.");
    return guard(request, async (service, user) =>
      reply(await service.confirmCheckout(user.id, id.data)),
    );
  }

  async function status(request: Request) {
    try {
      const user = await options.user(request);
      const service = await options.service().catch((error: unknown) => {
        if (error instanceof BillingError && error.status === 503) return null;
        throw error;
      });
      if (!service) {
        return reply({
          checkoutAvailable: false,
          creditPackIds: [],
          signedIn: !!user,
          current: null,
          subscription: null,
          canManage: false,
        });
      }
      return reply({ ...(await service.status(user?.id ?? null)), signedIn: !!user });
    } catch (error) {
      return failure(error);
    }
  }

  async function portal(request: Request) {
    const origin = trustedOrigin(request);
    if (!origin) return problem(503, "billing_unavailable", "Billing is unavailable right now.");
    if (!sameOrigin(request, origin)) {
      return problem(403, "cross_site", "Open the app directly to manage billing.");
    }
    return guard(request, async (service, user) =>
      reply(
        await service.manageBilling(
          user.id,
          new URL(options.portalReturnPath ?? "/", origin).toString(),
        ),
      ),
    );
  }

  async function stopRenewal(request: Request) {
    const origin = trustedOrigin(request);
    if (!origin) return problem(503, "billing_unavailable", "Billing is unavailable right now.");
    if (!sameOrigin(request, origin)) {
      return problem(403, "cross_site", "Open the app directly to manage billing.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return problem(415, "json_required", "Send a JSON request.");
    }
    return guard(request, async (service, user) => {
      const input = stopRenewalBody.safeParse(await request.json().catch(() => null));
      if (!input.success)
        return problem(400, "invalid_subscription", "Choose a subscription to cancel.");
      await service.stopRenewal(user.id, input.data.subscriptionId);
      return reply({ cancelled: true });
    });
  }

  function webhook(gateway: GatewayId) {
    return async (request: Request) => {
      const declared = Number(request.headers.get("content-length") ?? "0");
      if (declared > MAX_WEBHOOK_BYTES) return problem(413, "too_large", "Payload too large.");
      const raw = await request.text();
      if (Buffer.byteLength(raw) > MAX_WEBHOOK_BYTES) {
        return problem(413, "too_large", "Payload too large.");
      }
      try {
        const service = await options.service();
        const result = await service.handleWebhook(gateway, request.headers, raw);
        return reply({ received: result.status < 300, outcome: result.outcome }, result.status);
      } catch (error) {
        // Unconfigured billing or a storage outage: ask the gateway to retry.
        log("error", "Webhook could not be processed", {
          gateway,
          error: error instanceof Error ? error.message : String(error),
        });
        return problem(503, "billing_unavailable", "Billing is unavailable; retry later.");
      }
    };
  }

  return {
    checkout: { POST: startCheckout, GET: confirmCheckout },
    status: { GET: status },
    portal: { POST: portal, DELETE: stopRenewal },
    webhook,
  };
}
